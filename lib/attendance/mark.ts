import 'server-only'
import { supabaseProdServer } from '@/lib/db/prod'
import { reportError } from '@/lib/monitoring/report'
import { verifyToken } from '@/lib/tokens/sign'

/*
  Marking attendance by hand and by scanning (spec §7.12), shared by the admin's actions (app/admin/attendance-actions.ts)
  and the door team's (app/door/actions.ts). Each of those checks who is asking first; then the database function runs
  with the caller's own session, checks again (works_door: an admin anywhere, a volunteer at today's events), locks the
  event and decides.
*/

/** own: a volunteer's own registration, which someone else has to mark (spec §7.13) */
export type MarkResult = 'marked' | 'already' | 'not_registered' | 'not_open' | 'not_found' | 'own'
/** not_open: a volunteer, once the event is no longer today's */
export type UnmarkResult = 'unmarked' | 'not_marked' | 'not_open' | 'not_found' | 'own'
/** the name and the time of the mark come only with 'checked_in' and 'already' */
export type CheckInAnswer = {
  result: 'checked_in' | 'already' | 'wrong_event' | 'not_registered' | 'not_open' | 'not_found' | 'own' | 'invalid'
  name?: string
  at?: string
}

/** an action can be called with anything; only a positive integer can be an id */
export const isId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0

export const mark = (registrationId: number) => change<MarkResult>('mark_attended', registrationId)
export const unmark = (registrationId: number) => change<UnmarkResult>('unmark_attended', registrationId)

async function change<T extends string>(name: 'mark_attended' | 'unmark_attended', registrationId: number): Promise<{ result: T | 'not_found' }> {
  if (!isId(registrationId)) return { result: 'not_found' }
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc(name, { p_registration_id: registrationId })
  if (error) throw new Error(`${name}: failed (${error.message})`)
  return { result: data as T }
}

/** `scanned` is whatever the camera read. Only a code this site signed for a check-in reaches the database; anything else is 'invalid'. */
export async function scan(eventId: number, scanned: string): Promise<CheckInAnswer> {
  const token = typeof scanned === 'string' ? verifyToken(scanned, 'checkin') : null
  if (!token) return { result: 'invalid' }
  if (!isId(eventId)) return { result: 'not_found' }
  const registrationId = Number(token.sub)
  const db = await supabaseProdServer()
  const { data: result, error } = await db.rpc('check_in', {
    p_registration_id: registrationId,
    p_version: token.ver,
    p_event_id: eventId,
  })
  if (error) throw new Error(`check_in: failed (${error.message})`)
  if (result !== 'checked_in' && result !== 'already') return { result }

  // through a function: a volunteer can't read registrations or profiles
  const { data: row, error: unread } = await db
    .rpc('door_checked_in', { p_registration_id: registrationId })
    .maybeSingle<{ full_name_ar: string; attended_at: string }>()
  // the mark is saved: the door gets its answer, without the name
  if (unread) reportError(new Error(`check_in: could not read the name (${unread.message})`), { level: 'error' })
  if (!row) return { result }
  return { result, name: row.full_name_ar, at: row.attended_at }
}
