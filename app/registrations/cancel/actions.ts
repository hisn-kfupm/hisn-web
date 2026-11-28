'use server'
import { revalidatePath } from 'next/cache'
import { redirect, RedirectType } from 'next/navigation'
import { supabaseProdService } from '@/lib/db/prod'
import { flushQueuedForEvent } from '@/lib/email/outbox'
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/locale'
import { reportError } from '@/lib/monitoring/report'
import { verifyTokenDetailed } from '@/lib/tokens/sign'

/*
  The cancel link in the confirmation, promotion and waitlist emails (dev-2 D2-12, spec §7.5, §7.9, HR-5). Only
  these actions change anything, and only on the page's POST; the page itself (app/[locale]/registrations/cancel)
  never writes. They take no locale for the email: the cancel confirmation goes out in its row's language (D2-9).
  Outside app/[locale]: only pages move there.
*/

export type CancelByTokenResult = 'cancelled' | 'already' | 'started' | 'invalid'

/** cancel_registration_by_id's answers; not_found also covers a link older than the registration (registration_version) */
const ANSWER: Record<string, CancelByTokenResult> = { cancelled: 'cancelled', not_found: 'already', started: 'started' }

/** the longest token copied back into the result's address (a real one is about 130 characters) */
const MAX_TOKEN = 1024

/** a cancel token's sub is a registration id: a positive whole number, or null */
function registrationIdOf(sub: string): number | null {
  if (!/^[1-9]\d*$/.test(sub)) return null
  const id = Number(sub)
  return Number.isSafeInteger(id) ? id : null
}

/** Sends what the cancellation queued and refreshes the pages that show it. A failure is reported and never changes the answer: the cron sends it later. */
async function afterCancel(registrationId: number): Promise<void> {
  const { data, error } = await supabaseProdService().from('registrations').select('event_id').eq('id', registrationId).single()
  if (error) {
    reportError(error, { level: 'error' })
    return
  }
  const eventId = Number(data.event_id)
  try {
    await flushQueuedForEvent(eventId)
  } catch (thrown) {
    reportError(thrown, { level: 'error' })
  }
  for (const locale of ['ar', 'en']) {
    revalidatePath(`/${locale}/events/${eventId}`)
    revalidatePath(`/${locale}/account`)
  }
}

/**
 * Cancels the registration or waitlist place a cancel link names, at the version the link was sent with. The
 * argument comes from the browser, so anything but a valid token answers 'invalid'. A database error is reported
 * and thrown.
 */
export async function confirmCancelByToken(token: string): Promise<CancelByTokenResult> {
  if (typeof token !== 'string') return 'invalid'
  const verified = verifyTokenDetailed(token, 'cancel')
  if (!verified.ok) return verified.reason === 'expired' ? 'started' : 'invalid'
  const registrationId = registrationIdOf(verified.sub)
  if (registrationId === null || verified.ver === undefined) return 'invalid'

  const { data, error } = await supabaseProdService().rpc('cancel_registration_by_id', { p_registration_id: registrationId, p_version: verified.ver })
  if (error) {
    reportError(error, { level: 'error' })
    throw new Error('cancel_registration_by_id failed')
  }
  const answer = typeof data === 'string' ? ANSWER[data] : undefined
  if (!answer) {
    const failure = new Error(`cancel_registration_by_id answered ${JSON.stringify(data)}`)
    reportError(failure, { level: 'error' })
    throw failure
  }
  if (answer === 'cancelled') await afterCancel(registrationId)
  return answer
}

/**
 * ConfirmPage's form action: cancels, then shows the result on the page in the language the form came from. The
 * token goes back into the address, so the page can check the result against the registration (an address alone
 * can't claim a cancellation that didn't happen) and a reload shows the same result.
 */
export async function confirmCancelForm(formData: FormData): Promise<void> {
  const token = formData.get('t')
  const locale = formData.get('locale')
  const result = typeof token === 'string' ? await confirmCancelByToken(token) : 'invalid'
  const back = new URLSearchParams()
  if (typeof token === 'string' && token.length <= MAX_TOKEN) back.set('t', token)
  back.set('result', result)
  redirect(`/${typeof locale === 'string' && isLocale(locale) ? locale : DEFAULT_LOCALE}/registrations/cancel?${back}`, RedirectType.replace)
}
