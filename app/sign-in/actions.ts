'use server'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { rememberBrowser, startCodeAttempt } from '@/lib/auth/code-attempts'
import { safeReturnTo } from '@/lib/auth/return-to'
import { supabaseProdServer } from '@/lib/db/prod'
import { normalizeEmail } from '@/lib/email/normalize'
import type { Locale } from '@/lib/i18n/locale'
import { latinDigits } from '@/lib/i18n/number'
import { siteLocale } from '@/lib/i18n/site-locales'
import { reportError } from '@/lib/monitoring/report'

/*
  Sign-in with an email code (dev-2 D2-5, spec §7.1). Outside app/[locale]: only pages move there.
  A server action's arguments come from the browser, so each one is checked like any input.
  Failures that can lock everyone out are reported (spec §11): sign-in is the one email that can't
  wait for the outbox. Of the 429s, only Supabase's per-person wait between codes ("…after N seconds")
  is expected, so it is only logged as a warning; any other, such as the project's hourly email cap,
  means nobody can sign in and is reported. A mistyped address is the person's to fix: told apart, never reported.
*/

const emailSchema = z.string().trim().email()
/** the longest address that can receive mail (RFC 5321), as in newsletter_signup */
const MAX_EMAIL_LENGTH = 254
const ALERT = { alert: 'sign-in' }

/** Supabase's per-person wait: "For security purposes, you can only request this after N seconds." */
const PER_PERSON_WAIT = /after \d+ seconds?/i

/** A 429: a per-person wait is only a warning in the logs; any other is reported as an error. */
function rateLimited(error: { message: string }): void {
  if (PER_PERSON_WAIT.test(error.message)) console.warn('[sign-in] rate limited', error)
  else reportError(error, { level: 'error', tags: ALERT })
}

/** Supabase refused the address itself, which our own check let through; null for any other failure */
function addressProblem(error: { code?: string; message: string }): 'invalid' | 'too_long' | null {
  if (error.code === 'email_address_invalid') return 'invalid'
  // also the code of requests that are malformed in other ways, hence the message
  if (error.code !== 'validation_failed') return null
  if (/email address is too long/i.test(error.message)) return 'too_long'
  return /unable to validate email address/i.test(error.message) ? 'invalid' : null
}

/** Step 1: emails a 6-digit code to the address, creating the account on a first sign-in. */
export async function sendCode(email: string, locale: Locale): Promise<{ ok: true } | { ok: false; reason: 'invalid' | 'too_long' | 'rate_limited' | 'send_failed' }> {
  if (typeof email === 'string' && email.trim().length > MAX_EMAIL_LENGTH) return { ok: false, reason: 'too_long' }
  const parsed = emailSchema.safeParse(email)
  if (!parsed.success) return { ok: false, reason: 'invalid' }
  try {
    const address = normalizeEmail(parsed.data)
    const db = await supabaseProdServer()
    const { error } = await db.auth.signInWithOtp({
      email: address,
      // the code email's language: A-19's template switches on user_metadata.locale
      options: { shouldCreateUser: true, data: { locale: siteLocale(locale) } },
    })
    if (!error) {
      await rememberBrowser(address)
      return { ok: true }
    }
    if (error.status === 429) {
      // either way the form asks the person to wait
      rateLimited(error)
      return { ok: false, reason: 'rate_limited' }
    }
    const problem = addressProblem(error)
    if (problem) return { ok: false, reason: problem }
    reportError(error, { level: 'fatal', tags: ALERT })
  } catch (thrown) {
    // the server's own setup or auth-js failed: nobody can sign in
    reportError(thrown, { level: 'fatal', tags: ALERT })
  }
  return { ok: false, reason: 'send_failed' }
}

/** Supabase could not check the code at all: no connection (0), rate limited (429) or a server error */
const unavailable = (status: number | undefined) => status === 0 || status === 429 || (status !== undefined && status >= 500)

/**
 * Step 2: checks the code; when it is right, signs in and goes back to returnTo (same-site only).
 * An outage is not the person's mistake, so it is thrown rather than answered 'wrong', and reported
 * (a per-person wait is only logged as a warning); the form then says the code could not be checked.
 * After too many wrong codes it answers 'too_many' and checks nothing (lib/auth/code-attempts.ts).
 */
export async function verifyCode(email: string, code: string, returnTo?: string): Promise<{ ok: false; reason: 'wrong' | 'expired' | 'too_many' } | never> {
  if (typeof email !== 'string' || typeof code !== 'string') return { ok: false, reason: 'wrong' }
  let error: { status?: number; message: string } | null
  try {
    const address = normalizeEmail(email)
    const attempt = await startCodeAttempt(address)
    if (!attempt) return { ok: false, reason: 'too_many' }
    const db = await supabaseProdServer()
    // a code typed on an Arabic keypad arrives as ٠–٩
    ;({ error } = await db.auth.verifyOtp({ email: address, token: latinDigits(code), type: 'email' }))
    if (!error || unavailable(error.status)) await attempt.undo()
    else await attempt.wrong()
  } catch (thrown) {
    reportError(thrown, { level: 'fatal', tags: ALERT })
    throw thrown
  }
  if (error && unavailable(error.status)) {
    if (error.status === 429) rateLimited(error)
    else reportError(error, { level: 'fatal', tags: ALERT })
    throw new Error('sign-in code could not be checked')
  }
  if (error) return { ok: false, reason: /expired/i.test(error.message) ? 'expired' : 'wrong' }
  redirect(safeReturnTo(returnTo))
}
