import * as Sentry from '@sentry/nextjs'

/** Supabase answers with a plain object, which Sentry would name only by its keys. Not its details: they repeat the row. */
function asError(err: unknown): unknown {
  if (err instanceof Error || typeof err !== 'object' || err === null || !('message' in err)) return err
  const code = 'code' in err && err.code ? `${err.code}: ` : ''
  return new Error(`${code}${err.message}`)
}

/**
 * Sends an error to Sentry (A-15), through lib/monitoring/scrub.ts, and to the log. 'fatal' is a high-priority alert
 * (spec §11), e.g. a sign-in code that could not be sent.
 */
export function reportError(err: unknown, opts: { level: 'fatal' | 'error'; tags?: Record<string, string> }): void {
  console.error('[reportError]', opts.level, opts.tags, err)
  Sentry.captureException(asError(err), { level: opts.level, tags: opts.tags })
}
