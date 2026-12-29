// A-15, spec §8.8 and HR-1: nothing sent to Sentry holds a talent answer, a CV's path, an upload link or the talent key.
// The shapes are those @sentry/nextjs 11 makes from this site's calls.
import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { scrubBreadcrumb, scrubEvent, scrubSpan, scrubText, sentryPrivacy } from '@/lib/monitoring/scrub'
import { otherKey, talentSections } from '@/lib/talent/fields'

const USER = '3f0c9a52-7d1e-4b8a-9c55-0a1b2c3d4e5f'
const FILE = 'b81d4fae-7dec-41d0-a765-00a0c91e6bf6'
const PATH = `${USER}/${FILE}.pdf`
const KEY = 'eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.c2lnbmF0dXJl-_x'
const LINK = `https://hisn-talent.supabase.co/storage/v1/object/upload/sign/talent-cvs/${PATH}?token=${KEY}`
const RPC = 'https://hisn-talent.supabase.co/rest/v1/rpc/own_talent_entry'

/** every question of the form, "other" fields included, each with an answer that can be searched for */
const answers = Object.fromEntries(
  talentSections.flatMap((s) => s.fields.flatMap((f) => (f.allowOther ? [f.key, otherKey(f.key)] : [f.key]))).map((key) => [key, `ANSWER-${key}`]),
)

const SECRETS = /ANSWER|3f0c9a52|b81d4fae|eyJ|c2lnbmF0|sb_publishable_|\.pdf/

/** the whole thing as it would be sent */
const sent = (value: unknown) => JSON.stringify(value)

/** an error with secrets in every place the SDK, or a careless call, can put them */
const leaky = (): Record<string, unknown> => ({
  level: 'error',
  transaction: `POST /ar/talent?draft=${answers.phone}`,
  message: `saving ${sent(answers)}`,
  logentry: { message: 'saving %s', params: [answers] },
  user: { id: USER, email: 'a@b.com' },
  request: {
    url: `https://hisn-sa.org/ar/talent?cv=${PATH}`,
    method: 'POST',
    data: answers,
    cookies: { session: KEY },
    query_string: `cv=${PATH}`,
    env: { KEY },
    headers: { cookie: KEY, authorization: `Bearer ${KEY}`, apikey: KEY, referer: LINK, 'User-Agent': 'Firefox' },
  },
  tags: { area: 'talent', path: PATH },
  extra: { ...answers, answers, cvPath: PATH, url: LINK, nested: { deep: [answers] }, __serialized__: { code: '23514', details: `Failing row contains (${sent(answers)})` } },
  contexts: {
    os: { name: 'Linux' },
    nextjs: { request_path: `/ar/talent?cv=${PATH}`, router_path: '/[locale]/talent' },
    state: { state: { type: 'redux', value: answers } },
    PostgrestError: { details: sent(answers) },
  },
  exception: {
    values: [
      {
        type: 'Error',
        value: `insert failed: ${sent(answers)} ${LINK}`,
        mechanism: { type: 'generic', handled: true, data: { target: answers, url: LINK } },
        stacktrace: { frames: [{ filename: 'app/talent/actions.ts', function: 'submitTalent', lineno: 90, vars: { answers, cvPath: PATH, link: { url: LINK } } }] },
      },
    ],
  },
  threads: { values: [{ stacktrace: { frames: [{ vars: { answers } }] } }] },
  spans: [{ description: `PUT ${LINK}`, data: { 'url.full': LINK } }],
  breadcrumbs: [
    { category: 'xhr', type: 'http', data: { method: 'PUT', url: LINK, status_code: 200, request_body_size: 5 } },
    { category: 'http', data: { url: RPC, 'http.query': `cv=${PATH}`, body: answers } },
    { category: 'console', message: `answers ${sent(answers)}`, data: { arguments: [answers], logger: 'console' } },
    { category: 'ui.click', message: 'input#a-skills[type="checkbox"][name="skills"][title="ANSWER"]' },
    { category: 'db.insert', data: { body: { answers, cv_path: PATH } } },
    { category: 'sentry.event', message: `insert failed: ${sent(answers)}` },
  ],
})

/** the message an error is sent with, when it happens at `where` */
const messageAt = (where: Record<string, unknown>, text: string) => {
  const event: Record<string, unknown> = { ...where, exception: { values: [{ type: 'Error', value: text }] } }
  return (scrubEvent(event) as { exception: { values: { value: string }[] } }).exception.values[0].value
}

describe('scrubEvent', () => {
  it('an error from the talent form, with secrets everywhere, is sent with none', () => {
    expect(sent(leaky())).toMatch(SECRETS)
    expect(sent(scrubEvent(leaky()))).not.toMatch(SECRETS)
  })

  it('still says what failed, and where', () => {
    const event = scrubEvent(leaky()) as ReturnType<typeof leaky>
    expect(event).toMatchObject({
      level: 'error',
      transaction: 'POST /ar/talent',
      request: { url: 'https://hisn-sa.org/ar/talent', method: 'POST', headers: { 'User-Agent': 'Firefox' } },
      tags: { area: 'talent' },
      contexts: { os: { name: 'Linux' }, nextjs: { request_path: '/ar/talent', router_path: '/[locale]/talent' } },
      exception: { values: [{ type: 'Error', mechanism: { type: 'generic', handled: true }, stacktrace: { frames: [{ filename: 'app/talent/actions.ts', function: 'submitTalent', lineno: 90 }] } }] },
    })
  })

  it('drops the request body, the cookies and extra values; keeps extra.route (A-15)', () => {
    const event = scrubEvent({ request: { data: { email: 'a@b.com' }, cookies: 'x', headers: { cookie: 'y', authorization: 'z' } }, extra: { answers: { a: 1 }, route: '/talent' } })
    expect(event).toEqual({ request: { headers: {} }, extra: { route: '/talent' } })
  })

  it.each(Object.keys(answers))('never sends the answer to %s from extra', (key) => {
    expect(scrubEvent({ extra: { [key]: 'x', route: '/ar' } }).extra).toEqual({ route: '/ar' })
  })

  // an answer inside a sentence can't be recognised, so on the talent page only our own fixed messages are kept
  it.each([
    ['the page', { request: { url: 'https://hisn-sa.org/ar/talent' } }],
    ['the route', { transaction: 'POST /[locale]/talent' }],
    ['the request path', { contexts: { nextjs: { request_path: '/en/talent?x=1' } } }],
    ["the action's tag", { tags: { area: 'talent' } }],
  ])("replaces an unknown error's message when %s says talent", (_, where) => {
    const value = (text: string) => messageAt(where, text)
    expect(value('Sara Ahmed knows welding')).not.toMatch(/Sara|welding/)
    expect(value('talent submission failed: 23514')).toBe('talent submission failed: 23514')
    expect(value('talent submission failed: Sara Ahmed')).not.toContain('Sara')
  })

  it("keeps other pages' messages, without addresses, links or the row a database error repeats", () => {
    const value = (text: string) => messageAt({ request: { url: 'https://hisn-sa.org/ar/account' } }, text)
    expect(value('fetch failed')).toBe('fetch failed')
    expect(value('no mail to a@b.com')).not.toContain('a@b.com')
    expect(value(`PUT ${LINK} failed`)).not.toMatch(SECRETS)
    expect(value('new row violates check. Failing row contains (1, Sara, 2)')).not.toContain('Sara')
    expect(value('duplicate key. Key (email)=(a@b.com) already exists')).not.toContain('a@b.com')
  })

  it('takes an event with nothing in it', () => {
    expect(scrubEvent({})).toEqual({})
  })
})

describe('scrubBreadcrumb', () => {
  it('the CV upload keeps its method and status, never its path or link', () => {
    const crumb = scrubBreadcrumb({ category: 'xhr', type: 'http', data: { method: 'PUT', url: LINK, status_code: 403 } })
    expect(crumb).toMatchObject({ category: 'xhr', data: { method: 'PUT', status_code: 403 } })
    expect(sent(crumb)).toContain('talent-cvs')
    expect(sent(crumb)).not.toMatch(SECRETS)
  })

  it("cuts a page's query string: cancel links and attendance codes", () => {
    expect(scrubBreadcrumb({ category: 'navigation', data: { from: '/ar/registrations/cancel?token=abc', to: '/ar/events/1/attend?c=12345678#x' } })?.data).toEqual({
      from: '/ar/registrations/cancel',
      to: '/ar/events/1/attend',
    })
  })

  // console: whatever was logged; ui: which question was clicked; sentry: an earlier error's message
  it.each(['console', 'ui.click', 'ui.input', 'sentry.event', 'db.insert', 'something.new', undefined])('drops %s', (category) => {
    expect(scrubBreadcrumb({ category, message: 'ANSWER', data: { arguments: ['ANSWER'] } })).toBeNull()
  })
})

describe('scrubSpan', () => {
  it('a trace of the upload and of the talent insert holds none either', () => {
    const typed = (value: unknown) => ({ value, type: 'string' })
    const span = scrubSpan({
      name: `PUT ${LINK}`,
      span_id: 'a1',
      attributes: {
        'sentry.op': typed('http.client'),
        'http.request.method': 'PUT',
        'url.full': typed(LINK),
        'url.path': new URL(LINK).pathname,
        'url.query': typed(`cv=${PATH}`),
        'http.request.body.data': typed(sent(answers)),
        'http.request.header.apikey': typed(KEY),
        'db.query.parameter.0': sent(answers),
      },
    })
    expect(span).toMatchObject({ span_id: 'a1', attributes: { 'sentry.op': { value: 'http.client' }, 'http.request.method': 'PUT' } })
    expect(sent(span)).not.toMatch(SECRETS)
  })

  it('a click is not named after the question clicked', () => {
    const span = { name: 'input[name="skills"]', attributes: { 'sentry.op': { value: 'ui.interaction.click' }, 'sentry.segment.name': '/ar/talent' } }
    expect(sent(scrubSpan(span))).not.toContain('skills')
  })
})

describe('scrubText', () => {
  it.each([
    ['a path', PATH],
    ['an encoded path', `talent-cvs%2F${USER}%2F${FILE}.pdf`],
    ['a link', LINK],
    ['a relative link', new URL(LINK).pathname + new URL(LINK).search],
    ['the key', `apikey ${KEY}`],
    ['a new-style key', 'sb_publishable_AbC-123_x'],
    ["the chosen file's name", 'cannot read "Sara CV.pdf"'],
  ])('removes %s', (_, text) => {
    expect(scrubText(text)).not.toMatch(SECRETS)
  })

  it('leaves an ordinary sentence alone', () => {
    expect(scrubText('Did it fail? Yes: 23514 at /ar/events/3.')).toBe('Did it fail? Yes: 23514 at /ar/events/3.')
  })
})

describe('sentryPrivacy, the options both Sentry.init calls spread', () => {
  it('runs the scrubbers on everything sent', () => {
    expect(sentryPrivacy).toMatchObject({ beforeSend: scrubEvent, beforeBreadcrumb: scrubBreadcrumb, beforeSendSpan: scrubSpan })
  })

  it('sends no logs, which beforeSend never sees', () => {
    expect(sentryPrivacy.beforeSendLog()).toBeNull()
  })

  it('collects no bodies, cookies, query strings, database values or local variables (v11 collects them all by default)', () => {
    expect(sentryPrivacy.dataCollection).toMatchObject({ userInfo: false, cookies: false, httpBodies: [], urlQueryParams: false, databaseQueryData: false, stackFrameVariables: false })
  })

  it('every Sentry.init spreads them, and none sets one itself or adds an integration that records more', () => {
    const files = readdirSync(process.cwd()).filter((name) => /^(?:sentry\.|instrumentation).*\.[jt]s$/.test(name))
    expect(files.sort()).toEqual(['instrumentation-client.ts', 'instrumentation.ts', 'sentry.edge.config.ts', 'sentry.server.config.ts'])
    for (const file of files) {
      const source = readFileSync(file, 'utf8')
      if (/\binit\(/.test(source)) expect(source, file).toContain('...sentryPrivacy')
      expect(source, file).not.toMatch(/dataCollection|beforeSend|beforeBreadcrumb|enableLogs|replay|extraErrorData|captureConsole|supabaseIntegration/i)
    }
  })
})
