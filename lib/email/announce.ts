import 'server-only'
import { supabaseProdService } from '@/lib/db/prod'
import { announcementAudience } from '@/lib/email/audience'
import { errorText, type DeliveryRow } from '@/lib/email/outbox'
import { wasRefused } from '@/lib/email/refused'
import { renderDelivery } from '@/lib/email/render'
import { SendError, sendBatch, type OutgoingEmail, type Rejected } from '@/lib/email/send'
import { serverEnv } from '@/lib/env'
import { reportError } from '@/lib/monitoring/report'

/*
  Sending the announcement and the cancelled and changed notices in batches (dev-2 D2-14, spec §7.11, §10.3).
  startAnnouncement queues one row per recipient, continueAnnouncement sends the queued rows (the admin panel calls
  it again while rows remain, D2-15), announcementProgress counts them. Starting, claiming, re-queueing and
  finishing are database functions (supabase/migrations/…_notices.sql) that take the event's lock: a start is all
  or nothing, two calls at once never send the same rows, and a batch key always names the same set of rows.

  Never sending twice rests on the provider's idempotency keys: a batch that may have gone out (its call stopped,
  or its answer was lost) is only ever sent again under its own key, and a row is marked failed only when the
  provider refused it. When the provider says it already took the key, a retaken batch (one that may have gone)
  counts as sent; a fresh one is failed, since its key was used by someone else.

  A failed change or cancellation notice is tried again by the cron (retryNotices): up to three attempts in all, 5
  minutes and then an hour apart. An attempt is one claim of the row, with the quick tries deliver() makes under its key.
  One the provider clearly refused goes under a new key; one whose answer was lost may have gone, so it keeps its key,
  and past the time Resend keeps that (24 hours) it is left failed (supabase/migrations/…_email_retries.sql). Once the
  event is over the cron sends neither, and a change notice is dropped. The announcement is tried again only by the admin.
*/

export type NoticeKind = 'announcement' | 'event_cancelled' | 'event_changed'

/** the most emails in a batch: the provider's batch endpoint takes up to 100 */
export const BATCH_SIZE = 100
/**
 * A change notice carries its .ics, which the batch endpoint can't take, so its emails go one by one (each under
 * its own key); a claim of them is kept small enough to send well within a call (10 × about 1 s through Resend).
 */
const SINGLES_PER_CLAIM = 10
const claimSize = (kind: NoticeKind) => (kind === 'event_changed' ? SINGLES_PER_CLAIM : BATCH_SIZE)
/** the most batches one call sends */
const BATCHES_PER_CALL = 20
/**
 * No new batch is claimed after this long. With the batch under way, a call stays well within a server action's
 * time limit (D2-15; 60 s on Vercel's Hobby plan).
 */
const CALL_BUDGET_MS = 30_000
/** tries per batch, all under the batch's key */
const ATTEMPTS = 3
/** the wait before the second and the third try (the provider's rate limit is per second) */
const BACKOFF_MS = [1000, 2000]
/**
 * The gap between two single sends through Resend: its default limit is 2 requests a second for the whole team, so
 * this leaves the other half to the registration emails the outbox sends meanwhile.
 */
const SINGLE_GAP_MS = 1000
/** emails rendered at once; each reads the database */
const RENDER_AT_ONCE = 10

/**
 * A batch's idempotency key, stored in batch_key (spec §10.3). claim_notice_batch and requeue_failed_notice build
 * the same keys in the database, where the batch number is taken under the event's lock.
 */
export function batchKey(kind: NoticeKind, eventId: number, run: number, batch: number): string {
  return `${kind}-event-${eventId}-run-${run}-batch-${batch}`
}

/** the database's refusals, thrown under their own names so the admin panel can tell them apart (D2-15) */
const REFUSALS = new Set(['already_started', 'in_progress', 'not_published', 'not_cancelled', 'not_found'])

function failure(where: string, error: { message: string }): Error {
  return new Error(REFUSALS.has(error.message) ? error.message : `${where}: ${error.message}`)
}

/**
 * Queues the notice's emails, one row per recipient in their email language, and answers how many. Nothing is
 * written when a start is refused.
 * - announcement: once per event ('already_started'), for a published event ('not_published'), to the
 *   announcement audience (D2-13).
 * - event_cancelled: to the registered and the waitlisted of a cancelled event ('not_cancelled') who have not yet
 *   been told of a cancellation for their registration as it is now (cancellationRecipientCount). An event
 *   published again and cancelled a second time is told again, to everyone registered since the first; a
 *   person whose earlier email failed is in it too, and that failed email is superseded. Not while a cancellation
 *   is still queued ('in_progress'); 'already_started' when a cancellation was sent and nobody is left to tell.
 * - event_changed: to the registered of a published event ('not_published'); not while one is still being sent
 *   ('in_progress'). It supersedes the failed emails of the earlier change notices.
 */
export async function startAnnouncement(eventId: number, kind: NoticeKind): Promise<{ total: number }> {
  const db = supabaseProdService()
  let recipients: { email: string; locale: string }[] | undefined
  if (kind === 'announcement') {
    // an announced event is refused before the whole audience is read; the database checks again under its lock
    const { data, error } = await db.from('events').select('announcement_started_at').eq('id', eventId).maybeSingle()
    if (error) throw failure('startAnnouncement', error)
    if (data?.announcement_started_at) throw new Error('already_started')
    recipients = await announcementAudience()
  }
  const { data, error } = await db.rpc('start_notice', { p_event_id: eventId, p_kind: kind, ...(recipients ? { p_recipients: recipients } : {}) })
  if (error) throw failure('start_notice', error)
  return { total: data as number }
}

/**
 * How many a cancellation notice would reach if it started now: the event's registered and waitlisted not yet
 * told of a cancellation for their registration as it is now (a sent or queued cancellation email newer than
 * their last confirmation or waitlist email). The admin panel shows it and offers a second cancellation only
 * while it is above 0 (D2-15).
 */
export async function cancellationRecipientCount(eventId: number): Promise<number> {
  const { data, error } = await supabaseProdService().rpc('cancellation_recipient_count', { p_event_id: eventId })
  if (error) throw failure('cancellation_recipient_count', error)
  return data as number
}

/** fn over the items, at most `limit` at a time, results in the items' order */
async function mapAtMost<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return results
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * What sending under one key came to:
 * - sent: the provider's ids ('' for an email the allowlist held back), and the emails it refused on their own
 *   (rejected, by place): those fail alone and the rest of the batch counts as sent (review fix, 1 Dec);
 * - reused: the provider already holds this key for other content (409 invalid_idempotent_request);
 * - unknown: a request with this key is still in flight elsewhere (409 concurrent_idempotent_requests); its rows
 *   are left claimed, to be sent again under the same key later;
 * - failed: no try worked; maybeSent unless each was clearly refused.
 */
type Delivery = { sent: string[]; rejected: Rejected[] } | { reused: SendError } | { unknown: true } | { failed: unknown; maybeSent: boolean }

/**
 * sendBatch, tried up to 3 times under the same key. A batch the provider answered is never tried again, even
 * when it refused some of its emails: the others went, and only the refused ones fail.
 */
async function deliver(emails: OutgoingEmail[], key: string): Promise<Delivery> {
  let maybeSent = false
  for (let attempt = 1; ; attempt++) {
    try {
      const { ids, rejected } = await sendBatch(emails, key)
      return { sent: ids, rejected: rejected ?? [] }
    } catch (thrown) {
      const code = thrown instanceof SendError ? thrown.code : undefined
      if (code === 'invalid_idempotent_request') return { reused: thrown as SendError }
      if (code === 'concurrent_idempotent_requests') return { unknown: true }
      maybeSent ||= !wasRefused(thrown)
      if (attempt >= ATTEMPTS) return { failed: thrown, maybeSent }
      await pause(BACKOFF_MS[attempt - 1])
    }
  }
}

type Result = { id: number; status: 'sent'; provider_message_id: string | null; error?: string } | { id: number; status: 'skipped' } | { id: number; status: 'failed'; error: string; maybe_sent: boolean }

/** a claimed row: retaken when an earlier attempt may have gone out (its call stopped, or its answer was lost) */
type Claimed = DeliveryRow & { retaken: boolean }

/** the rows' results for what one key came to; unknown leaves them out (they stay claimed) */
function resultsFor(rows: Claimed[], delivery: Delivery, kind: NoticeKind, key: string): Result[] {
  if ('sent' in delivery) {
    const refused = new Map(delivery.rejected.map((r) => [r.index, r.message]))
    if (refused.size > 0) {
      // the count only: a provider's message may hold the address (the row keeps the message)
      reportError(new Error(`notice emails refused by the provider: ${refused.size}`), { level: 'error', tags: { kind, key } })
    }
    return rows.map((row, i): Result => {
      const message = refused.get(i)
      // never sent, whatever became of an earlier attempt: that had the same key, and the provider's answer is for the key
      if (message !== undefined) return { id: row.id, status: 'failed', error: errorText(new Error(message)), maybe_sent: false }
      // '' is an email the allowlist held back, or one the provider took whose id it didn't answer: never sent again
      return delivery.sent[i] ? { id: row.id, status: 'sent', provider_message_id: delivery.sent[i] } : { id: row.id, status: 'skipped' }
    })
  }
  if ('unknown' in delivery) return []
  // A retaken batch whose key the provider holds for other content went out the first time (an address
  // unsubscribed since, say, changed it). A fresh batch never sent anything under its key: someone else used it.
  if ('reused' in delivery && rows[0].retaken) {
    return rows.map((row) => ({ id: row.id, status: 'sent', provider_message_id: null, error: `the provider already took ${key}` }))
  }
  const thrown = 'reused' in delivery ? delivery.reused : delivery.failed
  // the code only: a provider's message may hold addresses (the row keeps the message)
  const code = thrown instanceof SendError ? (thrown.code ?? 'refused') : 'error'
  reportError(new Error(`notice batch not sent: ${code}`), { level: 'error', tags: { kind, key } })
  const error = errorText(thrown)
  const maybeSent = 'failed' in delivery && delivery.maybeSent
  return rows.map((row) => ({ id: row.id, status: 'failed', error, maybe_sent: row.retaken || maybeSent }))
}

type Rendered = { row: Claimed; email: OutgoingEmail } | { row: Claimed; error: string }

/** records results for a claimed batch; only rows still held by this claim change */
async function finish(key: string, claimedAt: string, results: Result[]): Promise<void> {
  if (results.length === 0) return
  const { error } = await supabaseProdService().rpc('finish_notice_batch', { p_key: key, p_claimed_at: claimedAt, p_results: results })
  if (error) throw failure('finish_notice_batch', error)
}

/**
 * Sends one claimed batch and records each row's result. Emails without attachments go in one batch call under
 * the batch's key; an email with one (a change notice's .ics) goes on its own under `${key}-${row id}`, with its
 * own result. A row that cannot be rendered fails on its own, recorded before anything is sent (so a batch taken
 * again never holds a row that was left out of what went), and the rest still go.
 */
async function sendClaimed(kind: NoticeKind, rows: Claimed[]): Promise<{ sent: number; failed: number }> {
  const key = rows[0].batch_key as string // a claim's rows share one key and one claim time
  const claimedAt = rows[0].attempted_at as string
  const rendered = await mapAtMost<Claimed, Rendered>(rows, RENDER_AT_ONCE, async (row) => {
    try {
      return { row, email: await renderDelivery(row) }
    } catch (thrown) {
      reportError(new Error(`notice email not rendered: ${thrown instanceof Error ? thrown.message : String(thrown)}`), { level: 'error', tags: { kind, key } })
      return { row, error: errorText(thrown) }
    }
  })

  const unrendered: Result[] = []
  const batched: { row: Claimed; email: OutgoingEmail }[] = []
  const singles: { row: Claimed; email: OutgoingEmail }[] = []
  for (const r of rendered) {
    if ('error' in r) unrendered.push({ id: r.row.id, status: 'failed', error: r.error, maybe_sent: r.row.retaken })
    else (r.email.attachments?.length ? singles : batched).push(r)
  }
  await finish(key, claimedAt, unrendered)

  const results: Result[] = []
  if (batched.length > 0) {
    const delivery = await deliver(
      batched.map((r) => r.email),
      key,
    )
    results.push(...resultsFor(batched.map((r) => r.row), delivery, kind, key))
  }
  const paced = serverEnv().EMAIL_TRANSPORT === 'resend'
  for (const [i, r] of singles.entries()) {
    if (paced && i > 0) await pause(SINGLE_GAP_MS)
    const single = `${key}-${r.row.id}`
    results.push(...resultsFor([r.row], await deliver([r.email], single), kind, single))
  }

  // If this write fails, the rows stay claimed: after 5 minutes a later call sends the batch again under the same
  // key, and the provider drops what it already took.
  await finish(key, claimedAt, results)
  const all = [...unrendered, ...results]
  return { sent: all.filter((r) => r.status === 'sent').length, failed: all.filter((r) => r.status === 'failed').length }
}

/**
 * Sends the notice's queued rows, oldest first: up to 20 batches of up to 100 (10 for change notices), and no new
 * batch after 30 seconds. A batch may mix Arabic and English emails, each rendered in its row's language. For an
 * announcement, an address unsubscribed since the start is skipped. An announcement or a change notice waits while
 * its event is unpublished, and stops once it is cancelled (its queued rows are skipped). failedOnly: the failed
 * rows go back in the queue first, under the next run's keys ("resend to failed only").
 *
 * remaining: rows still queued after this call. sent + failed = 0 with remaining > 0 means the remaining rows are
 * held by another call (or by one that stopped; they go again 5 minutes after it claimed them), or the event is
 * unpublished: call again after a pause rather than at once.
 */
export async function continueAnnouncement(
  eventId: number,
  kind: NoticeKind,
  opts: { failedOnly: boolean },
): Promise<{ sent: number; failed: number; remaining: number }> {
  const db = supabaseProdService()
  const started = Date.now()
  const size = claimSize(kind)
  let run: number | null = null // null: the latest run, or 1
  if (opts.failedOnly) {
    const { data, error } = await db.rpc('requeue_failed_notice', { p_event_id: eventId, p_kind: kind, p_size: size })
    if (error) throw failure('requeue_failed_notice', error)
    run = data as number
  }

  let sent = 0
  let failed = 0
  for (let batch = 0; batch < BATCHES_PER_CALL && Date.now() - started < CALL_BUDGET_MS; batch++) {
    const { data, error } = await db.rpc('claim_notice_batch', { p_event_id: eventId, p_kind: kind, p_run: run, p_size: size })
    if (error) throw failure('claim_notice_batch', error)
    const rows = (data ?? []) as Claimed[]
    if (rows.length === 0) break
    const result = await sendClaimed(kind, rows)
    sent += result.sent
    failed += result.failed
  }
  return { sent, failed, remaining: (await announcementProgress(eventId, kind)).queued }
}

/** retryNotices starts no new notice after this long; the next run takes the rest */
const RETRY_BUDGET_MS = 60_000

/**
 * The cron's job: tries the failed change and cancellation notices again when their next attempt is due, and finishes
 * those left in the queue (the page that was sending them was closed). One event's failure is reported and never holds
 * up the others.
 */
export async function retryNotices(): Promise<void> {
  const db = supabaseProdService()
  const started = Date.now()
  const { data, error } = await db.rpc('notices_due')
  if (error) throw failure('notices_due', error)
  for (const { event_id: eventId, kind } of data as { event_id: number; kind: 'event_changed' | 'event_cancelled' }[]) {
    if (Date.now() - started >= RETRY_BUDGET_MS) return
    try {
      const { error: requeueError } = await db.rpc('retry_failed_notice', { p_event_id: eventId, p_kind: kind, p_size: claimSize(kind) })
      if (requeueError) throw failure('retry_failed_notice', requeueError)
      await continueAnnouncement(eventId, kind, { failedOnly: false })
    } catch (thrown) {
      reportError(thrown, { level: 'error', tags: { kind } })
    }
  }
}

/**
 * The latest notice of this kind, by status; total counts every row, the skipped included. The rows of one start
 * share created_at, so an earlier change notice is not counted with the latest one. A start that queued nobody
 * (total 0) leaves no rows, so the counts are still the earlier notice's.
 */
export async function announcementProgress(eventId: number, kind: NoticeKind): Promise<{ total: number; sent: number; failed: number; queued: number }> {
  const db = supabaseProdService()
  const { data: latest, error } = await db
    .from('email_deliveries')
    .select('created_at')
    .eq('event_id', eventId)
    .eq('kind', kind)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) throw failure('announcementProgress', error)
  if (!latest) return { total: 0, sent: 0, failed: 0, queued: 0 }

  const count = async (status?: 'sent' | 'failed' | 'queued') => {
    let rows = db.from('email_deliveries').select('id', { count: 'exact', head: true }).eq('event_id', eventId).eq('kind', kind).eq('created_at', latest.created_at)
    if (status) rows = rows.eq('status', status)
    const { count: n, error: countError } = await rows
    if (countError) throw failure('announcementProgress', countError)
    return n ?? 0
  }
  const [total, sent, failedRows, queued] = await Promise.all([count(), count('sent'), count('failed'), count('queued')])
  return { total, sent, failed: failedRows, queued }
}

/**
 * announcementProgress, and how many of the failed can't be resent (`failed` counts them too), for the admin's panel:
 * - unsure: may have arrived, too long ago to try again without risking a second one;
 * - outdated: no longer holds. The event is over or no longer published (a cancellation: published again), or the
 *   person is no longer registered (an announcement: unsubscribed).
 */
export async function noticeProgress(
  eventId: number,
  kind: NoticeKind,
): Promise<{ total: number; sent: number; failed: number; queued: number; unsure: number; outdated: number }> {
  const [progress, { data, error }] = await Promise.all([
    announcementProgress(eventId, kind),
    supabaseProdService().rpc('notice_failures', { p_event_id: eventId, p_kind: kind }).single<{ unsure: number; outdated: number }>(),
  ])
  if (error) throw failure('notice_failures', error)
  return { ...progress, unsure: data.unsure, outdated: data.outdated }
}
