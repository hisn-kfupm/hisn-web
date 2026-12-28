/*
  What may be sent to Sentry (A-15, spec §8.8). Developers can read Sentry, so no talent answer, CV path, upload link
  or talent key may reach it (HR-1). These keep what is known to be safe and drop the rest, so a field a new SDK
  version adds stays out until someone adds it here. Used in the browser too: no server-only import.
*/

type Fields = Record<string, unknown>

const isFields = (value: unknown): value is Fields => typeof value === 'object' && value !== null && !Array.isArray(value)

const pick = (from: unknown, keys: readonly string[]): Fields =>
  isFields(from) ? Object.fromEntries(keys.filter((key) => from[key] !== undefined).map((key) => [key, scrubValue(from[key])])) : {}

/** every string inside `value`, scrubbed; only for values whose keys are already known to be safe */
function scrubValue(value: unknown): unknown {
  if (typeof value === 'string') return scrubText(value)
  if (Array.isArray(value)) return value.map(scrubValue)
  if (isFields(value)) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, scrubValue(inner)]))
  return value
}

const UUID = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}'

/** Removes what can be recognised inside a text. An answer in a sentence can't be: see scrubEvent. */
export function scrubText(text: string): string {
  return (
    text
      // the query string and fragment of an address: upload links, cancel links, attendance codes
      .replace(/((?:https?:\/)?\/[^\s?#"'<>]*)[?#][^\s"'<>]*/g, '$1')
      // a CV's place in storage, then the same path alone, then the name of a file the person chose
      .replace(/(talent-cvs(?:\/|%2F))[^\s"'<>]+/gi, '$1[removed]')
      .replace(new RegExp(`${UUID}(?:/|%2F)${UUID}(?:\\.pdf)?`, 'gi'), '[removed]')
      .replace(/"[^"\n]*\.pdf"|[^\s"'<>]+\.pdf\b/gi, '[removed]')
      // Supabase keys and signed tokens, in both formats
      .replace(/eyJ[\w-]+(?:\.[\w-]+)*/g, '[removed]')
      .replace(/sb_(?:publishable|secret)_[\w-]+/g, '[removed]')
      // the row or value a Postgres error repeats
      .replace(/Failing row contains[\s\S]*/g, 'Failing row [removed]')
      .replace(/(Key \([^)]*\)=)\([\s\S]*?\)/g, '$1([removed])')
      .replace(/[^\s@"'<>()]+@[^\s@"'<>()]+\.[a-z]{2,}/gi, '[removed]')
  )
}

/** the page, its route or its actions; not the storage bucket talent-cvs */
const TALENT_PLACE = /\/talent(?![\w-])/

function isTalent(event: Fields): boolean {
  const { request, contexts, tags, transaction } = event as { request?: Fields; contexts?: { nextjs?: Fields }; tags?: Fields; transaction?: unknown }
  if (tags?.area === 'talent') return true
  return [request?.url, transaction, contexts?.nextjs?.request_path, contexts?.nextjs?.router_path].some((place) => typeof place === 'string' && TALENT_PLACE.test(place))
}

/** the talent actions' own reports (app/talent/actions.ts): what failed and a code */
const OWN_MESSAGE = /^(?:talent (?:own answers|CV link|submission|withdrawal|access check) failed: \w{1,40}|unauthenticated)$/

const FRAME = ['filename', 'abs_path', 'function', 'module', 'lineno', 'colno', 'in_app', 'pre_context', 'context_line', 'post_context', 'platform', 'debug_id', 'module_metadata']

const CONTEXTS: Record<string, readonly string[]> = {
  trace: ['trace_id', 'span_id', 'parent_span_id', 'op', 'status', 'origin'],
  nextjs: ['request_path', 'router_kind', 'router_path', 'route_type'],
  react: ['componentStack'],
  app: ['app_start_time', 'app_memory', 'free_memory'],
  browser: ['name', 'version'],
  cloud_resource: ['cloud.provider', 'cloud.region'],
  culture: ['locale', 'timezone'],
  device: ['arch', 'family', 'model', 'memory_size', 'free_memory', 'processor_count'],
  os: ['name', 'version', 'kernel_version'],
  runtime: ['name', 'version'],
}

/** Sentry's beforeSend: the event with only what may be sent. */
export function scrubEvent<E extends { request?: { data?: unknown; cookies?: unknown; headers?: Record<string, string> }; extra?: Record<string, unknown> }>(e: E): E {
  const event: Fields = { ...e }
  // An answer inside a sentence can't be recognised, so an error on the talent form keeps its type and stack only.
  const talent = isTalent(event)
  const message = (text: unknown) => (typeof text !== 'string' || (talent && !OWN_MESSAGE.test(text)) ? '[removed]' : scrubText(text))

  for (const key of ['user', 'threads', 'spans', 'logentry']) delete event[key]
  if (event.message !== undefined) event.message = message(event.message)
  if (event.transaction !== undefined) event.transaction = scrubValue(event.transaction)
  if (event.tags !== undefined) event.tags = scrubValue(event.tags)
  if (event.extra !== undefined) event.extra = pick(event.extra, ['route'])
  if (isFields(event.request)) {
    const { headers } = event.request
    event.request = pick(event.request, ['url', 'method'])
    if (headers !== undefined) (event.request as Fields).headers = pick(headers, ['User-Agent', 'user-agent'])
  }
  if (isFields(event.contexts)) {
    event.contexts = Object.fromEntries(Object.entries(event.contexts).flatMap(([name, context]) => (Object.hasOwn(CONTEXTS, name) ? [[name, pick(context, CONTEXTS[name])]] : [])))
  }
  if (isFields(event.exception) && Array.isArray(event.exception.values)) {
    event.exception = {
      values: event.exception.values.filter(isFields).map((exception) => {
        const kept = pick(exception, ['type', 'module', 'thread_id'])
        if (exception.value !== undefined) kept.value = message(exception.value)
        if (exception.mechanism) kept.mechanism = pick(exception.mechanism, ['type', 'handled', 'synthetic', 'exception_id', 'parent_id', 'is_exception_group', 'source'])
        const frames = isFields(exception.stacktrace) && exception.stacktrace.frames
        // never frame.vars: the local variables hold the answers
        if (Array.isArray(frames)) kept.stacktrace = { frames: frames.map((frame) => pick(frame, FRAME)) }
        return kept
      }),
    }
  }
  if (Array.isArray(event.breadcrumbs)) event.breadcrumbs = event.breadcrumbs.flatMap((crumb) => scrubBreadcrumb(crumb) ?? [])
  return event as E
}

/**
 * Requests and page changes only. Not console (whatever was logged), clicks (which question was answered), database
 * calls (the inserted row) or Sentry's own (an earlier error's message).
 */
const CRUMBS = ['fetch', 'xhr', 'http', 'navigation']

/** Sentry's beforeBreadcrumb: null drops it. */
export function scrubBreadcrumb<B extends { category?: string; data?: Record<string, unknown> }>(crumb: B): B | null {
  if (!CRUMBS.includes(crumb.category ?? '')) return null
  return { ...pick(crumb, ['category', 'type', 'level', 'timestamp']), data: pick(crumb.data, ['method', 'http.method', 'url', 'status_code', 'from', 'to']) } as unknown as B
}

const ATTRIBUTES = /^(?:sentry\.[\w.]+|http\.(?:request\.method|response\.status_code|route)|url\.(?:full|path|domain|scheme)|server\.\w+|next\.\w+|os\.\w+|browser\.(?:name|version)|process\.runtime\.[\w.]+)$/

/** Sentry's beforeSendSpan: a trace's step, with the names of its address and method but no query, body or header. */
export function scrubSpan<S extends { name: string; attributes?: Record<string, unknown> }>(span: S): S {
  const attributes = Object.fromEntries(Object.entries(span.attributes ?? {}).flatMap(([key, value]) => (ATTRIBUTES.test(key) ? [[key, scrubValue(value)]] : [])))
  const op = attributes['sentry.op']
  // a click's or a paint's span is named after its element, and so after the question
  const onElement = /^ui\./.test(String(isFields(op) ? op.value : op))
  return { ...span, name: onElement ? '[removed]' : scrubText(span.name), attributes }
}

/**
 * Spread last into every Sentry.init (A-15). @sentry/nextjs 11 has no sendDefaultPii: without dataCollection it
 * collects request bodies, headers, inserted rows and local variables.
 */
export const sentryPrivacy = {
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: { request: { allow: ['user-agent'] }, response: false },
    httpBodies: [],
    urlQueryParams: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    frameContextLines: 5,
  },
  beforeSend: scrubEvent,
  beforeBreadcrumb: scrubBreadcrumb,
  beforeSendSpan: scrubSpan,
  // console output and Sentry.logger go out as logs, past beforeSend
  beforeSendLog: () => null,
}
