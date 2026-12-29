import 'server-only'
import { supabaseProdService } from '@/lib/db/prod'
import { wasRefused } from '@/lib/email/refused'
import { renderDelivery } from '@/lib/email/render'
import { sendEmail } from '@/lib/email/send'
import type { DeliveryKind } from '@/lib/email/types'
import type { Locale } from '@/lib/i18n/locale'
import { reportError } from '@/lib/monitoring/report'

/*
  The outbox (dev-2 D2-8, spec §10.3): every email is first a queued email_deliveries row, written in the same
  transaction as the action. The action sends its rows right after (flushOutboxFor, flushQueuedForEvent), and
  the cron sends what was left behind (flushStale). Only the four transactional kinds are sent here; the
  announcement and the cancelled and changed notices go in batches (D2-14).

  A failed one is tried again, up to three attempts in all: 5 minutes after the first and an hour after the second.
  After that the admin can resend (resendFailed). claim_delivery (supabase/migrations/…_email_retries.sql) hands out the
  rows one at a time and holds the rules. Never sending twice rests on it and on two things here: every attempt of a row
  has the same idempotency key, which Resend honours for 24 hours, and a failure is kept as "may have gone out" unless
  the provider clearly refused it. SMTP has no such keys, so there an email whose answer was lost could go twice; only
  local development and CI use it.
*/

export type DeliveryRow = {
  id: number
  event_id: number | null
  registration_id: number | null
  kind: DeliveryKind
  email: string
  locale: Locale
  status: 'queued' | 'sent' | 'failed' | 'skipped'
  batch_key: string | null
  created_at: string
  attempted_at: string | null
}

const TRANSACTIONAL: DeliveryKind[] = ['confirmation', 'promoted', 'waitlist_joined', 'cancel_confirmation']
/** the most rows one call sends; the cron picks up the rest */
const LIMIT = 100
/** resendFailed starts no new email after this long, to stay well within a server action's time limit; the cron sends the rest */
const RESEND_BUDGET_MS = 30_000
/** an email that may have gone out is not tried again after this long: Resend keeps a key for 24 hours (key_expired in the database) */
const KEY_HOURS = 23

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

type Filter = { p_registration_ids: number[] } | { p_event_id: number } | { p_created_before: string }

/** a row to send now, already counted; maybe_sent: an earlier attempt may have gone out */
type Claimed = DeliveryRow & { attempts: number; maybe_sent: boolean }

/** the next row to send, or null; two callers never get the same one */
async function claim(filter: Filter): Promise<Claimed | null> {
  const { data, error } = await supabaseProdService().rpc('claim_delivery', filter)
  if (error) throw error
  return (data as Claimed[])[0] ?? null
}

/**
 * The error, as text the row can store: the first 500 characters (never half of one), with lone surrogates and NUL
 * removed. Postgres refuses those, and a refused update would leave the row queued, to be sent again.
 */
export const errorText = (thrown: unknown) =>
  Array.from((thrown instanceof Error ? thrown.message : String(thrown)).toWellFormed().replace(/\u0000/g, ''))
    .slice(0, 500)
    .join('')

type Result =
  | { status: 'sent'; provider_message_id: string | null; error: null }
  | { status: 'skipped' }
  /** maybe_sent_at: null when no attempt can have gone out; otherwise the claim's mark stays */
  | { status: 'failed'; error: string; maybe_sent_at?: null }

/** one attempt, already counted. A failure is reported. */
async function tryToSend(row: Claimed): Promise<Result> {
  let asked = false
  try {
    const email = await renderDelivery(row)
    asked = true
    const outcome = await sendEmail(email, row.batch_key ?? undefined)
    return 'id' in outcome ? { status: 'sent', provider_message_id: outcome.id, error: null } : { status: 'skipped' }
  } catch (thrown) {
    // Resend holds the key for other content: an earlier attempt went out, and the event or a name has changed since
    if (row.maybe_sent && thrown instanceof Error && (thrown as { code?: unknown }).code === 'invalid_idempotent_request') {
      return { status: 'sent', provider_message_id: null, error: null }
    }
    reportError(thrown, { level: 'error', tags: { kind: row.kind } })
    const cannotHaveGone = !row.maybe_sent && (!asked || wasRefused(thrown))
    return { status: 'failed', error: errorText(thrown), ...(cannotHaveGone ? { maybe_sent_at: null } : {}) }
  }
}

/** Sends the rows whose turn it is, one by one, oldest first, and records each result. */
async function send(filter: Filter, budgetMs = Infinity): Promise<{ sent: number; failed: number }> {
  const db = supabaseProdService()
  const started = Date.now()
  let sent = 0
  let failed = 0
  for (let n = 0; n < LIMIT && Date.now() - started < budgetMs; n++) {
    const row = await claim(filter)
    if (!row) break
    const result = await tryToSend(row)
    if (result.status === 'sent') sent++
    if (result.status === 'failed') failed++
    // Only while the row is still this attempt's. If this write fails the row stays claimed: a later run repeats the
    // key, and Resend doesn't send it again.
    const { error } = await db.from('email_deliveries').update(result).eq('id', row.id).eq('status', 'queued').eq('attempts', row.attempts)
    if (error) reportError(error, { level: 'error', tags: { kind: row.kind } })
  }
  return { sent, failed }
}

/** sends the queued rows of these registrations (an action's own emails) */
export async function flushOutboxFor(registrationIds: number[]): Promise<void> {
  if (registrationIds.length === 0) return
  await send({ p_registration_ids: registrationIds })
}

/** sends the queued rows of one event, however new: an action calls it right after its database function */
export async function flushQueuedForEvent(eventId: number): Promise<void> {
  await send({ p_event_id: eventId })
}

/** the cron's job: sends the rows queued more than `olderThanMinutes` ago that no action sent, and the failed ones whose next attempt is due */
export async function flushStale(olderThanMinutes = 2): Promise<{ sent: number; failed: number }> {
  return send({ p_created_before: minutesAgo(olderThanMinutes) })
}

/** the event's failed rows: those that can be sent again, or those that may have gone out too long ago to risk it */
const failedRows = {
  resendable: () => `maybe_sent_at.is.null,maybe_sent_at.gt."${minutesAgo(KEY_HOURS * 60)}"`,
  unsure: () => `maybe_sent_at.lte."${minutesAgo(KEY_HOURS * 60)}"`,
}

/**
 * How many of the event's emails about registrations failed: `failed` can be sent again (resendFailed); `unsure` may
 * have arrived, and too long ago to try again without risking a second one.
 */
export async function failedEmails(eventId: number): Promise<{ failed: number; unsure: number }> {
  const count = async (which: string) => {
    const { count: n, error } = await supabaseProdService()
      .from('email_deliveries')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .in('kind', TRANSACTIONAL)
      .eq('status', 'failed')
      .or(which)
    if (error) throw error
    return n ?? 0
  }
  const [failed, unsure] = await Promise.all([count(failedRows.resendable()), count(failedRows.unsure())])
  return { failed, unsure }
}

/**
 * The admin's "resend to failed" (spec §11): one more attempt now for each of the event's failed emails about
 * registrations, under its own key. One that no longer holds (the person cancelled since, the event is over) is
 * dropped. What doesn't fit in the time stays queued for the cron.
 */
export async function resendFailed(eventId: number): Promise<{ sent: number; failed: number }> {
  const { error } = await supabaseProdService()
    .from('email_deliveries')
    .update({ status: 'queued', attempted_at: null })
    .eq('event_id', eventId)
    .in('kind', TRANSACTIONAL)
    .eq('status', 'failed')
    .or(failedRows.resendable())
  if (error) throw error
  return send({ p_event_id: eventId }, RESEND_BUDGET_MS)
}
