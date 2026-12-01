'use server'
import { redirect, RedirectType } from 'next/navigation'
import { unsubscribe } from '@/lib/email/audience'
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/locale'
import { reportError } from '@/lib/monitoring/report'
import { verifyTokenDetailed } from '@/lib/tokens/sign'

/*
  The unsubscribe link in announcement emails (dev-2 D2-13, spec §7.9, §10.2, HR-5). Only these actions write, and
  only on the page's POST; the page itself (app/[locale]/unsubscribe) never does. Outside app/[locale]: only pages
  move there.
*/

export type UnsubscribeResult = 'done' | 'invalid'

/** the longest token copied back into the result's address (a real one is at most about 420 characters) */
const MAX_TOKEN = 1024

/**
 * Unsubscribes the address an unsubscribe link names. The argument comes from the browser, so anything but a valid
 * unsubscribe token answers 'invalid'. Unsubscribing again answers 'done' again. A database error is reported and
 * thrown.
 */
export async function confirmUnsubscribe(token: string): Promise<UnsubscribeResult> {
  if (typeof token !== 'string') return 'invalid'
  const verified = verifyTokenDetailed(token, 'unsub')
  if (!verified.ok) return 'invalid'
  try {
    await unsubscribe(verified.sub, 'link')
  } catch (thrown) {
    reportError(thrown, { level: 'error' })
    throw thrown
  }
  return 'done'
}

/**
 * ConfirmPage's form action: unsubscribes, then shows the result on the page in the language the form came from.
 * The token goes back into the address, so the page can check the result against email_unsubscribes (an address
 * alone can't claim an unsubscribe that didn't happen) and a reload shows the same result.
 */
export async function confirmUnsubscribeForm(formData: FormData): Promise<void> {
  const token = formData.get('t')
  const locale = formData.get('locale')
  const result = typeof token === 'string' ? await confirmUnsubscribe(token) : 'invalid'
  const back = new URLSearchParams()
  if (typeof token === 'string' && token.length <= MAX_TOKEN) back.set('t', token)
  back.set('result', result)
  redirect(`/${typeof locale === 'string' && isLocale(locale) ? locale : DEFAULT_LOCALE}/unsubscribe?${back}`, RedirectType.replace)
}
