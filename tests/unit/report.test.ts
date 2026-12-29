// A-15: reportError sends to Sentry at the level and with the tags the alert rules match on.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const sentry = vi.hoisted(() => ({ captureException: vi.fn() }))
vi.mock('@sentry/nextjs', () => sentry)

import { reportError } from '@/lib/monitoring/report'

beforeEach(() => {
  sentry.captureException.mockClear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('reportError', () => {
  it('a sign-in failure reaches Sentry as fatal, with the tag its alert rule matches', () => {
    const error = new Error('x')
    reportError(error, { level: 'fatal', tags: { alert: 'sign-in' } })
    expect(sentry.captureException).toHaveBeenCalledTimes(1)
    expect(sentry.captureException).toHaveBeenCalledWith(error, { level: 'fatal', tags: { alert: 'sign-in' } })
  })

  it('works without tags', () => {
    reportError(new Error('x'), { level: 'error' })
    expect(sentry.captureException).toHaveBeenCalledWith(expect.any(Error), { level: 'error', tags: undefined })
  })

  // Supabase answers with a plain object. Sentry names every one of those "Object captured as exception with keys: …"
  it("a database error arrives with its code and message, without the row in its details", () => {
    reportError({ code: '23514', message: 'violates check "x"', details: 'Failing row contains (Sara)', hint: null }, { level: 'error' })
    const [sent] = sentry.captureException.mock.calls[0] as [Error]
    expect(sent).toBeInstanceOf(Error)
    expect(sent.message).toBe('23514: violates check "x"')
    expect(JSON.stringify([sent, sent.message, sent.cause])).not.toContain('Sara')
  })

  it.each([['a string', 'boom'], ['nothing', undefined]])('passes on %s as it is', (_, thrown) => {
    reportError(thrown, { level: 'error' })
    expect(sentry.captureException).toHaveBeenCalledWith(thrown, { level: 'error', tags: undefined })
  })
})
