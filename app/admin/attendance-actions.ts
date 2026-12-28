'use server'

import { requireAdmin } from '@/lib/admin/require-admin'
import { supabaseProdServer } from '@/lib/db/prod'

/*
  Attendance by hand (A-23; spec §7.12). Each action calls requireAdmin() first, then the database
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
