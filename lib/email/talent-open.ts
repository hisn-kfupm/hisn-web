import 'server-only'
import { createHash } from 'node:crypto'
import { supabaseProdService } from '@/lib/db/prod'
import { normalizeEmail } from '@/lib/email/normalize'
import { errorText, type DeliveryRow } from '@/lib/email/outbox'
import { renderDelivery } from '@/lib/email/render'
import { SendError, sendEmail } from '@/lib/email/send'
import { reportError } from '@/lib/monitoring/report'

/*
  "Your talent form is open" (A-27, spec §10.7): once per person, ever. The cron calls sendTalentOpen while the form is
  open. These rows are not among the outbox's transactional kinds, so nothing else sends them: they never go out while
  the form is closed, and never ahead of an email someone is waiting for.

  Three attempts at most, at about 10 minutes, 2 hours and 12 hours after queueing (ATTEMPT_AFTER_MINUTES): a temporary
  failure leaves the row queued for the next one, so an outage of some hours costs nobody their email. An attempt whose answer
  was lost may have gone out, so never sending twice rests on two things. Each attempt is counted before it sends, and
  only one run can count it. And every attempt has the same idempotency key, which Resend honours for 24 hours: it
  answers a repeat without sending. So a row already tried is given up rather than tried after that.

  Just before each attempt the person must still have a valid attendance. If not, a row that can't have gone out is
  deleted, so another mark queues them afresh; one that may have (it has a batch_key) is held, untried, since only its
  own key can safely try again.
*/

type TalentRow = DeliveryRow & { attempts: number; error: string | null }

/** the most rows one run sends; the next takes the rest */
const LIMIT = 100
/**
 * How long after it was queued a row's first, second and third attempt may go; the next run after that makes it. The
 * first is well under 10 minutes, so that the run after the one that queued the row makes it, even when it comes early.
 */
const ATTEMPT_AFTER_MINUTES = [5, 2 * 60, 12 * 60]
const MAX_ATTEMPTS = ATTEMPT_AFTER_MINUTES.length
/** a row tried less than this long ago may still be sending; the cron comes every 10 */
const CLAIM_MINUTES = 5
/** how long after it was queued a row may be tried again: within the 24 hours Resend keeps a key */
const RETRY_HOURS = 23

/** Resend's error names for a refusal that can pass: too many requests, a used-up quota, or trouble on its side or on the way */
const TEMPORARY = new Set([
  'rate_limit_exceeded',
  'daily_quota_exceeded',
  'monthly_quota_exceeded',
  'internal_server_error',
  'application_error',
  'concurrent_idempotent_requests',
])
/** of those, the ones that say Resend did not take the email; after the others it may have */
const REFUSED = new Set(['rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded'])
/** the database's codes for the same: no answer (''), and Postgres's and PostgREST's connection, resource and shutdown errors */
const DATABASE_BUSY = /^$|^(08|53|57)|^PGRST00\d$/

function isTemporary(thrown: unknown): boolean {
  if (thrown instanceof SendError) return thrown.code !== undefined && TEMPORARY.has(thrown.code)
  const code = (thrown as { code?: unknown } | null)?.code
  return typeof code === 'string' && DATABASE_BUSY.test(code)
}

/** the same for every attempt; with the address, so another database's row of the same number never shares it */
const keyFor = (row: TalentRow) => `talent_open-${row.id}-${createHash('sha256').update(normalizeEmail(row.email)).digest('hex').slice(0, 16)}`

/** the person a row is for, and their attended registrations whose event is published and has ended, first ended first; null once the registration is gone */
async function attendance(row: TalentRow): Promise<{ userId: string; valid: { id: number; event_id: number }[] } | null> {
  if (row.registration_id === null) return null
  const db = supabaseProdService()
  const { data: registration, error } = await db.from('registrations').select('user_id').eq('id', row.registration_id).maybeSingle()
  if (error) throw error
  if (!registration) return null
  const { data: valid, error: validError } = await db
    .from('registrations')
    .select('id, event_id, events!inner(ends_at)')
    .eq('user_id', registration.user_id)
    .not('attended_at', 'is', null)
    .eq('events.status', 'published')
    .lte('events.ends_at', new Date().toISOString())
    .order('events(ends_at)')
    .order('id')
  if (validError) throw validError
  return { userId: registration.user_id, valid }
}

/** whether the person has submitted or withdrawn since the row was queued, or the address bounced or complained */
async function noLongerWanted(row: TalentRow, userId: string): Promise<boolean> {
  const db = supabaseProdService()
  const { data: log, error: logError } = await db.from('talent_submission_log').select('user_id').eq('user_id', userId).maybeSingle()
  if (logError) throw logError
  if (log) return true
  const { data: suppressed, error: suppressedError } = await db
    .from('email_unsubscribes')
    .select('email')
    .eq('email', normalizeEmail(row.email))
    .in('source', ['bounce', 'complaint'])
    .maybeSingle()
  if (suppressedError) throw suppressedError
  return suppressed !== null
}

type Result =
  | { status: 'sent'; provider_message_id: string | null; error: null }
  | { status: 'skipped' }
  | { status: 'failed'; error: string }
  /** batch_key: null while no attempt can have gone out */
  | { status: 'queued'; error: string; batch_key: string | null }

/** one attempt, already counted: `attempt` is 1, 2 or 3 */
async function tryToSend(row: TalentRow, userId: string, attempt: number): Promise<Result> {
  let asked = false
  try {
    if (await noLongerWanted(row, userId)) return { status: 'skipped' }
    const email = await renderDelivery(row)
    asked = true
    const outcome = await sendEmail(email, keyFor(row))
    return 'id' in outcome ? { status: 'sent', provider_message_id: outcome.id, error: null } : { status: 'skipped' }
  } catch (thrown) {
    // Resend holds the key for other content: an earlier attempt went out, and a name or the event has changed since
    if (attempt > 1 && thrown instanceof SendError && thrown.code === 'invalid_idempotent_request') {
      return { status: 'sent', provider_message_id: null, error: null }
    }
    if (attempt < MAX_ATTEMPTS && isTemporary(thrown)) {
      const mayHaveGone = asked && !(thrown instanceof SendError && REFUSED.has(thrown.code ?? ''))
      return { status: 'queued', error: errorText(thrown), batch_key: mayHaveGone ? keyFor(row) : row.batch_key }
    }
    report(thrown instanceof SendError ? (thrown.code ?? 'refused') : 'error')
    return { status: 'failed', error: errorText(thrown) }
  }
}

/** the code only: a provider's message may hold the address (the row keeps the message) */
function report(why: string) {
  reportError(new Error(`talent email not sent: ${why}`), { level: 'error', tags: { kind: 'talent_open' } })
}

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString()

/** Queues the email for up to 100 people, then sends the rows whose next attempt is due: new ones first, then those looked at longest ago. */
export async function sendTalentOpen(): Promise<void> {
  const db = supabaseProdService()
  const { error: queueError } = await db.rpc('queue_talent_open', { p_limit: LIMIT })
  if (queueError) throw queueError

  const free = () => `attempted_at.is.null,attempted_at.lt."${minutesAgo(CLAIM_MINUTES)}"`
  // Chosen in the query, so rows still waiting never use up the limit. One with no attempt left is due to be given up.
  const due = [...ATTEMPT_AFTER_MINUTES.map((after, attempts) => `and(attempts.eq.${attempts},created_at.lte."${minutesAgo(after)}")`), `attempts.gte.${MAX_ATTEMPTS}`].join()
  const { data, error } = await db.from('email_deliveries').select('*').eq('kind', 'talent_open').eq('status', 'queued').or(free()).or(due).order('attempted_at', { nullsFirst: true }).order('id').limit(LIMIT)
  if (error) throw error

  for (const row of data as TalentRow[]) {
    /** changes the row only while it is as this run last saw it */
    const change = (attempts: number, values: object) => db.from('email_deliveries').update(values).eq('id', row.id).eq('status', 'queued').eq('attempts', attempts)

    const person = await attendance(row)
    const invalid = !person || person.valid.length === 0
    if (invalid && row.batch_key === null) {
      // nothing can have gone out: only while no other run has counted an attempt since
      const { error: deleteError } = await db.from('email_deliveries').delete().eq('id', row.id).eq('status', 'queued').eq('attempts', row.attempts).is('batch_key', null).or(free())
      if (deleteError) throw deleteError
      continue
    }

    // Stopped or failing too often, or too long ago. An earlier attempt may have gone out, so it is not tried again.
    const expired = Date.now() - Date.parse(row.created_at) > RETRY_HOURS * 3_600_000
    if (row.attempts >= MAX_ATTEMPTS || (row.attempts > 0 && expired)) {
      const { error: giveUpError } = await change(row.attempts, { status: 'failed', error: row.error ?? 'stopped while sending' }).or(free())
      if (giveUpError) throw giveUpError
      report('gave up')
      continue
    }

    if (invalid) {
      // held: to the back of the line, so held rows never keep others from their turn
      const { error: holdError } = await change(row.attempts, { attempted_at: new Date().toISOString() }).or(free())
      if (holdError) throw holdError
      continue
    }

    // about the event it was queued for, or another they attended if that one no longer counts
    const about = person.valid.find((r) => r.id === row.registration_id) ?? person.valid[0]

    // Count the attempt first. Two runs that read the same row both ask for the same number, and one gets it.
    const attempt = row.attempts + 1
    const { data: counted, error: countError } = await change(row.attempts, {
      attempts: attempt,
      attempted_at: new Date().toISOString(),
      // until the answer says otherwise, it may have gone out
      batch_key: keyFor(row),
      registration_id: about.id,
      event_id: about.event_id,
    })
      .or(free())
      .select('id')
    if (countError) throw countError
    if (counted.length === 0) continue

    // If this write fails the row stays queued: the next run repeats the key, and Resend doesn't send it again.
    const { error: resultError } = await change(attempt, await tryToSend({ ...row, registration_id: about.id, event_id: about.event_id }, person.userId, attempt))
    if (resultError) reportError(resultError, { level: 'error', tags: { kind: 'talent_open' } })
  }
}
