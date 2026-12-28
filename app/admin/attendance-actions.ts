'use server'

import { requireAdmin } from '@/lib/admin/require-admin'
import { supabaseProdServer } from '@/lib/db/prod'
import { reportError } from '@/lib/monitoring/report'
import { verifyToken } from '@/lib/tokens/sign'

/*
  Attendance by hand (A-23) and at the door (A-24; spec §7.12). Each action calls requireAdmin() first, then the database
  function (A-22) with the caller's own session: it checks is_admin() again, locks the event and
  decides. The list reads itself again after each answer (RegistrationsTable).
*/

export async function markAttended(
  registrationId: number,
): Promise<{ result: 'marked' | 'already' | 'not_registered' | 'not_open' | 'not_found' }> {
  await requireAdmin()
  return { result: await call('mark_attended', registrationId) }
}

export async function unmarkAttended(registrationId: number): Promise<{ result: 'unmarked' | 'not_marked' | 'not_found' }> {
  await requireAdmin()
  return { result: await call('unmark_attended', registrationId) }
}

async function call<T extends string>(name: 'mark_attended' | 'unmark_attended', registrationId: number): Promise<T | 'not_found'> {
  // an action can be called with anything; only a positive integer can be a registration
  if (!Number.isSafeInteger(registrationId) || registrationId < 1) return 'not_found'
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc(name, { p_registration_id: registrationId })
  if (error) throw new Error(`${name}: failed (${error.message})`)
  return data as T
}

/**
 * The door scanner: `scanned` is whatever the camera read. Only a code this site signed for a check-in reaches the
 * database; anything else is 'invalid'. The name and the time of the mark come only with 'checked_in' and 'already'.
 */
export async function checkIn(
  eventId: number,
  scanned: string,
): Promise<{
  result: 'checked_in' | 'already' | 'wrong_event' | 'not_registered' | 'not_open' | 'not_found' | 'invalid'
  name?: string
  at?: string
}> {
  await requireAdmin()
  const token = typeof scanned === 'string' ? verifyToken(scanned, 'checkin') : null
  if (!token) return { result: 'invalid' }
  if (!Number.isSafeInteger(eventId) || eventId < 1) return { result: 'not_found' }
  const registrationId = Number(token.sub)
  const db = await supabaseProdServer()
  const { data: result, error } = await db.rpc('check_in', {
    p_registration_id: registrationId,
    p_version: token.ver,
    p_event_id: eventId,
  })
  if (error) throw new Error(`check_in: failed (${error.message})`)
  if (result !== 'checked_in' && result !== 'already') return { result }

  const { data: row, error: unread } = await db
    .from('registrations')
    .select('attended_at, profiles(full_name_ar)')
    .eq('id', registrationId)
    .maybeSingle()
    .overrideTypes<{ attended_at: string | null; profiles: { full_name_ar: string } }, { merge: false }>()
  // the mark is saved: the door gets its answer, without the name
  if (unread) reportError(new Error(`check_in: could not read the name (${unread.message})`), { level: 'error' })
  if (!row) return { result }
  return { result, name: row.profiles.full_name_ar, at: row.attended_at ?? undefined }
}
