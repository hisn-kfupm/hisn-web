// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Locale } from '@/lib/i18n/locale'

const auth = vi.hoisted(() => ({ signInWithOtp: vi.fn(), verifyOtp: vi.fn() }))
vi.mock('@/lib/db/prod', () => ({ supabaseProdServer: async () => ({ auth }) }))
const attempts = vi.hoisted(() => ({ startCodeAttempt: vi.fn(), rememberBrowser: vi.fn(), undo: vi.fn(), wrong: vi.fn() }))
vi.mock('@/lib/auth/code-attempts', () => ({ startCodeAttempt: attempts.startCodeAttempt, rememberBrowser: attempts.rememberBrowser }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))

import { redirect } from 'next/navigation'
import { reportError } from '@/lib/monitoring/report'
import { sendCode, verifyCode } from '@/app/sign-in/actions'

/** a well-formed address of exactly `length` characters */
const addressOf = (length: number) => `${'a'.repeat(64)}@${`${'b'.repeat(49)}.`.repeat(3)}${'c'.repeat(length - 219)}.com`

beforeEach(() => {
  vi.clearAllMocks()
  auth.signInWithOtp.mockResolvedValue({ data: {}, error: null })
  auth.verifyOtp.mockResolvedValue({ data: { user: {}, session: {} }, error: null })
  attempts.undo.mockResolvedValue(undefined)
  attempts.wrong.mockResolvedValue(undefined)
  attempts.rememberBrowser.mockResolvedValue(undefined)
  attempts.startCodeAttempt.mockResolvedValue({ undo: attempts.undo, wrong: attempts.wrong })
})

// puts back console.warn after the tests that watch it
afterEach(() => {
  vi.restoreAllMocks()
})

/* dev-2 D2-5, spec §7.1 */
describe('sendCode', () => {
  it('rejects something that is not an email without asking Supabase', async () => {
    expect(await sendCode('bad', 'ar')).toStrictEqual({ ok: false, reason: 'invalid' })
    expect(auth.signInWithOtp).not.toHaveBeenCalled()
  })

  // 254 is the longest address that can receive mail, and the database's limit; Supabase itself refuses only from 256
  it('rejects an address over 254 characters without asking Supabase or alerting', async () => {
    expect(await sendCode(addressOf(255), 'ar')).toStrictEqual({ ok: false, reason: 'too_long' })
    expect(auth.signInWithOtp).not.toHaveBeenCalled()
    expect(reportError).not.toHaveBeenCalled()
  })

  it('accepts exactly 254 characters, not counting spaces around them', async () => {
    expect(await sendCode(` ${addressOf(254)} `, 'ar')).toStrictEqual({ ok: true })
    expect(auth.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ email: addressOf(254) }))
  })

  // an address our check lets through but Supabase refuses (its answers, the first two from local Supabase): the
  // person's typo, not an outage
  it.each([
    ['validation_failed', 'Unable to validate email address: invalid format', 'invalid'],
    ['validation_failed', 'An email address is too long', 'too_long'],
    ['email_address_invalid', 'Email address "a@example.com" is invalid', 'invalid'],
  ])('answers an address Supabase refuses (%s: %s) with %s, without an alert', async (code, message, reason) => {
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: { status: 400, code, message } })
    expect(await sendCode('a@gmail.com', 'ar')).toStrictEqual({ ok: false, reason })
    expect(reportError).not.toHaveBeenCalled()
  })

  // a 400 that isn't about the address is still a failure of ours, so it still alerts
  it.each([
    ['email_address_not_authorized', 'Email address "a@gmail.com" cannot be used as it is not authorized'],
    ['validation_failed', 'Only an email address or phone number should be provided'],
    ['email_provider_disabled', 'Email logins are disabled'],
  ])('keeps the fatal alert for any other refusal (%s: %s)', async (code, message) => {
    const error = { status: 400, code, message }
    auth.signInWithOtp.mockResolvedValue({ data: {}, error })
    expect(await sendCode('a@gmail.com', 'ar')).toStrictEqual({ ok: false, reason: 'send_failed' })
    expect(reportError).toHaveBeenCalledWith(error, { level: 'fatal', tags: { alert: 'sign-in' } })
  })

  // so its wrong codes are counted apart from everyone else's (review of #85)
  it('remembers the browser a code was sent for, and no other', async () => {
    await sendCode(' A@Gmail.com ', 'ar')
    expect(attempts.rememberBrowser.mock.calls).toStrictEqual([['a@gmail.com']])
    auth.signInWithOtp.mockResolvedValue({ data: {}, error: { status: 429, message: 'you can only request this after 30 seconds.' } })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await sendCode('b@gmail.com', 'ar')
    expect(attempts.rememberBrowser).toHaveBeenCalledTimes(1)
  })

  it('sends to the normalized address, creating the account, with the page language', async () => {
    expect(await sendCode(' A@Gmail.com ', 'ar')).toStrictEqual({ ok: true })
    expect(auth.signInWithOtp).toHaveBeenCalledWith({ email: 'a@gmail.com', options: { shouldCreateUser: true, data: { locale: 'ar' } } })
  })

  it('asks for the English code email from /en', async () => {
    await sendCode('a@gmail.com', 'en')
    expect(auth.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ options: { shouldCreateUser: true, data: { locale: 'en' } } }))
  })

  // Supabase's per-person wait between codes: one person asking again too soon, expected, so only a warning
  it('answers a person asking again within the minute with rate_limited, and only logs a warning', async () => {
    const error = { status: 429, code: 'over_email_send_rate_limit', message: 'For security purposes, you can only request this after 47 seconds.' }
    auth.signInWithOtp.mockResolvedValue({ data: {}, error })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await sendCode('a@gmail.com', 'ar')).toStrictEqual({ ok: false, reason: 'rate_limited' })
    expect(reportError).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith('[sign-in] rate limited', error)
  })

  // any other 429, such as the project's hourly email cap, stops everyone from signing in: an alert
  it('answers any other 429 with rate_limited, reported as an error with the sign-in alert', async () => {
    const error = { status: 429, code: 'over_email_send_rate_limit', message: 'email rate limit exceeded' }
    auth.signInWithOtp.mockResolvedValue({ data: {}, error })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await sendCode('a@gmail.com', 'ar')).toStrictEqual({ ok: false, reason: 'rate_limited' })
    expect(reportError).toHaveBeenCalledWith(error, { level: 'error', tags: { alert: 'sign-in' } })
    expect(warn).not.toHaveBeenCalled()
  })

  it('treats a crash on the server as send_failed, with a fatal sign-in alert', async () => {
    const thrown = new Error('Invalid server environment: CRON_SECRET')
    auth.signInWithOtp.mockRejectedValue(thrown)
    expect(await sendCode('a@gmail.com', 'ar')).toStrictEqual({ ok: false, reason: 'send_failed' })
    expect(reportError).toHaveBeenCalledWith(thrown, { level: 'fatal', tags: { alert: 'sign-in' } })
  })

  it('reports any other failure as send_failed, with a fatal sign-in alert', async () => {
    const error = { status: 500, message: 'smtp down' }
    auth.signInWithOtp.mockResolvedValue({ data: {}, error })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(await sendCode('a@gmail.com', 'ar')).toStrictEqual({ ok: false, reason: 'send_failed' })
    expect(reportError).toHaveBeenCalledWith(error, { level: 'fatal', tags: { alert: 'sign-in' } })
    expect(warn).not.toHaveBeenCalled()
  })

  // A server action's arguments come from the browser: only a known locale goes into the account.
  it('stores Arabic for a locale that is not ours', async () => {
    await sendCode('a@gmail.com', 'fr' as Locale)
    expect(auth.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ options: { shouldCreateUser: true, data: { locale: 'ar' } } }))
  })
})

describe('verifyCode', () => {
  it('checks the code against the normalized address', async () => {
    await verifyCode(' A@Gmail.com ', '123456', '/events/3')
    expect(auth.verifyOtp).toHaveBeenCalledWith({ email: 'a@gmail.com', token: '123456', type: 'email' })
  })

  it('reads an expired code as expired', async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: { message: 'Token has expired or is invalid' } })
    expect(await verifyCode('a@gmail.com', '123456')).toStrictEqual({ ok: false, reason: 'expired' })
    expect(redirect).not.toHaveBeenCalled()
  })

  it('reads any other error as a wrong code', async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: { message: 'Invalid token' } })
    expect(await verifyCode('a@gmail.com', '123456')).toStrictEqual({ ok: false, reason: 'wrong' })
  })

  // Supabase answers a wrong code like this too (checked against local Supabase), hence the copy
  it('reads Supabase\'s answer to a wrong or expired code as expired', async () => {
    auth.verifyOtp.mockResolvedValue({ data: {}, error: { status: 403, code: 'otp_expired', message: 'Token has expired or is invalid' } })
    expect(await verifyCode('a@gmail.com', '123456')).toStrictEqual({ ok: false, reason: 'expired' })
  })

  it('accepts a code typed on an Arabic keypad', async () => {
    await verifyCode('a@gmail.com', '١٢٣٤٥٦', '/ar')
    expect(auth.verifyOtp).toHaveBeenCalledWith(expect.objectContaining({ token: '123456' }))
  })

  // an outage is not a wrong code: reported, and thrown so the form says the code could not be checked
  it.each([
    [0, 'fatal'],
    [503, 'fatal'],
  ])('throws and reports when Supabase cannot check the code (status %i)', async (status, level) => {
    const error = { status, message: 'unavailable' }
    auth.verifyOtp.mockResolvedValue({ data: {}, error })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(verifyCode('a@gmail.com', '123456')).rejects.toThrow('sign-in code could not be checked')
    expect(reportError).toHaveBeenCalledWith(error, { level, tags: { alert: 'sign-in' } })
    expect(warn).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })

  // rate limited: still not a wrong code, so it throws; a per-person wait only logs a warning
  it('throws without reporting when the check meets a per-person wait (429 "after N seconds")', async () => {
    const error = { status: 429, message: 'For security purposes, you can only request this after 12 seconds.' }
    auth.verifyOtp.mockResolvedValue({ data: {}, error })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(verifyCode('a@gmail.com', '123456')).rejects.toThrow('sign-in code could not be checked')
    expect(reportError).not.toHaveBeenCalled()
    expect(warn).toHaveBeenCalledWith('[sign-in] rate limited', error)
    expect(redirect).not.toHaveBeenCalled()
  })

  // any other 429 can stop everyone signing in: reported as an error with the sign-in alert
  it('throws and reports any other 429 as an error', async () => {
    const error = { status: 429, code: 'over_request_rate_limit', message: 'Request rate limit reached' }
    auth.verifyOtp.mockResolvedValue({ data: {}, error })
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(verifyCode('a@gmail.com', '123456')).rejects.toThrow('sign-in code could not be checked')
    expect(reportError).toHaveBeenCalledWith(error, { level: 'error', tags: { alert: 'sign-in' } })
    expect(warn).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })

  it('reports and rethrows a crash while checking', async () => {
    const thrown = new Error('An error occurred on token verification.')
    auth.verifyOtp.mockRejectedValue(thrown)
    await expect(verifyCode('a@gmail.com', '123456')).rejects.toBe(thrown)
    expect(reportError).toHaveBeenCalledWith(thrown, { level: 'fatal', tags: { alert: 'sign-in' } })
  })

  /* the site's own limit, per visitor (lib/auth/code-attempts.ts; the counting is tested in tests/db/sign-in-limit.test.ts) */
  it('too many wrong codes: says so without asking Supabase', async () => {
    attempts.startCodeAttempt.mockResolvedValue(null)
    expect(await verifyCode('a@gmail.com', '123456')).toStrictEqual({ ok: false, reason: 'too_many' })
    expect(auth.verifyOtp).not.toHaveBeenCalled()
    expect(redirect).not.toHaveBeenCalled()
  })

  it('counts the attempt before asking Supabase, for the normalized address, and a wrong code stays counted', async () => {
    auth.verifyOtp.mockImplementation(async () => {
      expect(attempts.startCodeAttempt).toHaveBeenCalledWith('a@gmail.com')
      return { data: {}, error: { status: 403, message: 'Token has expired or is invalid' } }
    })
    expect(await verifyCode(' A@Gmail.com ', '123456')).toStrictEqual({ ok: false, reason: 'expired' })
    expect(attempts.wrong).toHaveBeenCalledTimes(1)
    expect(attempts.undo).not.toHaveBeenCalled()
  })

  it('a right code, or one Supabase could not check, is not counted', async () => {
    await verifyCode('a@gmail.com', '123456')
    expect(attempts.undo).toHaveBeenCalledTimes(1)
    expect(redirect).toHaveBeenCalledTimes(1)
    auth.verifyOtp.mockResolvedValue({ data: {}, error: { status: 503, message: 'unavailable' } })
    await expect(verifyCode('a@gmail.com', '123456')).rejects.toThrow('sign-in code could not be checked')
    expect(attempts.undo).toHaveBeenCalledTimes(2)
    expect(attempts.wrong).not.toHaveBeenCalled()
  })

  // P-1: no limit, no sign-in
  it('when attempts cannot be counted, no code is checked: reported and thrown', async () => {
    const thrown = new Error('database down')
    attempts.startCodeAttempt.mockRejectedValue(thrown)
    await expect(verifyCode('a@gmail.com', '123456')).rejects.toBe(thrown)
    expect(auth.verifyOtp).not.toHaveBeenCalled()
    expect(reportError).toHaveBeenCalledWith(thrown, { level: 'fatal', tags: { alert: 'sign-in' } })
  })

  it('returns to the page the person came from, same-site only', async () => {
    for (const [returnTo, target] of [['//evil.com', '/'], ['/events/3', '/events/3'], ['/en/events/3', '/en/events/3']]) {
      vi.mocked(redirect).mockClear()
      await verifyCode('a@gmail.com', '123456', returnTo)
      expect(redirect, returnTo).toHaveBeenCalledWith(target)
    }
  })
})
