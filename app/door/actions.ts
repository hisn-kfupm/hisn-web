'use server'

import { isId, mark, scan, unmark, type CheckInAnswer, type MarkResult, type UnmarkResult } from '@/lib/attendance/mark'
import { supabaseProdServer } from '@/lib/db/prod'
import { requireDoor } from '@/lib/door/require-door'

/*
  What a volunteer can do (spec §7.13): find a person by name at one of today's events, and mark or undo their attendance
  by hand or by scanning. Each action calls requireDoor() first; the database functions check the caller and the day again.
*/

/** all the site tells a volunteer about a person */
export type DoorPerson = { id: number; name: string; attended: boolean }

/** the registered people whose name has every word of `name`, 20 at most (door_search) */
export async function searchPeople(eventId: number, name: string): Promise<DoorPerson[]> {
  await requireDoor()
  if (!isId(eventId) || typeof name !== 'string') return []
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc('door_search', { p_event_id: eventId, p_name: name.slice(0, 100) })
  if (error) throw new Error(`door_search: failed (${error.message})`)
  return (data as { registration_id: number; full_name_ar: string; attended: boolean }[]).map((person) => ({ id: person.registration_id, name: person.full_name_ar, attended: person.attended }))
}

export async function markAttended(registrationId: number): Promise<{ result: MarkResult }> {
  await requireDoor()
  return mark(registrationId)
}

export async function unmarkAttended(registrationId: number): Promise<{ result: UnmarkResult }> {
  await requireDoor()
  return unmark(registrationId)
}

/** the door scanner */
export async function checkIn(eventId: number, scanned: string): Promise<CheckInAnswer> {
  await requireDoor()
  return scan(eventId, scanned)
}
