import 'server-only'
import { supabaseProdService } from '@/lib/db/prod'
import { normalizeEmail } from '@/lib/email/normalize'
import { DEFAULT_LOCALE, isLocale, type Locale } from '@/lib/i18n/locale'
import { reportError } from '@/lib/monitoring/report'

/*
  Who an announcement goes to, and unsubscribing (dev-2 D2-13, spec §10.2, §10.4). Both go through server-only
  database functions (supabase/migrations/…_audience.sql) with the service key.
*/

/** rows asked for per request; the API returns at most its max_rows (1000 here, supabase/config.toml) */
const PAGE = 1000

export type Recipient = { email: string; locale: Locale }

/** code-unit order: the same in every environment, unlike a locale-aware compare */
const byEmail = (a: Recipient, b: Recipient) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0)

/**
 * The announcement audience (announcement_audience()): normalized addresses, each with its email language, sorted
 * by email ascending, one entry per email. Read a page at a time by email (keyset paging) until a page comes back
 * empty, so the whole audience is read whatever the API's row limit. Any database error throws: an announcement
 * never goes to part of its audience.
 *
 * An address that normalizeEmail would still change (the database trims only spaces; JavaScript also trims
 * characters like U+FEFF) is left out and reported: its email's unsubscribe link would carry the changed form and
 * never match it, so it could not be unsubscribed (P-1).
 */
export async function announcementAudience(): Promise<Recipient[]> {
  const db = supabaseProdService()
  const read: Recipient[] = []
  let unreachable = 0
  let after: string | null = null
  for (;;) {
    let page = db.rpc('announcement_audience').order('email', { ascending: true }).limit(PAGE)
    if (after !== null) page = page.gt('email', after)
    const { data, error } = (await page) as { data: { email: string; locale: string }[] | null; error: { message: string } | null }
    if (error) throw new Error(`announcement audience: could not read (${error.message})`)
    const rows = data ?? []
    if (rows.length === 0) break
    for (const row of rows) {
      if (normalizeEmail(row.email) !== row.email) {
        unreachable++
        continue
      }
      // locale is 'ar' or 'en' by the tables' checks; Arabic, the default language, otherwise
      read.push({ email: row.email, locale: isLocale(row.locale) ? row.locale : DEFAULT_LOCALE })
    }
    after = rows[rows.length - 1].email
  }
  // the count only: addresses are personal data
  if (unreachable > 0) reportError(new Error(`announcement audience: ${unreachable} address(es) left out; normalizeEmail changes them, so they could not unsubscribe`), { level: 'error' })
  // the database's halves never share an address; two accounts that differ only in case would, so the first stays
  const seen = new Set<string>()
  return read.sort(byEmail).filter((r) => !seen.has(r.email) && seen.add(r.email))
}

/**
 * Unsubscribes an address from announcements (spec §10.2: "unsubscribe link or header"): records it in
 * email_unsubscribes, keeping an earlier unsubscribe as it was, and unticks a profile with that address. One
 * database function does both together. Throws on a database error.
 */
export async function unsubscribe(email: string, source: 'link' | 'header'): Promise<void> {
  const { error } = await supabaseProdService().rpc('unsubscribe_email', { p_email: normalizeEmail(email), p_source: source })
  if (error) throw new Error(`unsubscribe: could not write (${error.message})`)
}
