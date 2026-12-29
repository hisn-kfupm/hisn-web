'use server'

import { requireAdmin } from '@/lib/admin/require-admin'
import { mark, scan, unmark, type CheckInAnswer, type MarkResult, type UnmarkResult } from '@/lib/attendance/mark'

/*
  Attendance by hand (A-23) and at the door (A-24; spec §7.12), for the admin. Each action calls requireAdmin() first;
  lib/attendance/mark.ts does the rest. The list reads itself again after each answer (RegistrationsTable).
*/

export async function markAttended(registrationId: number): Promise<{ result: MarkResult }> {
  await requireAdmin()
  return mark(registrationId)
}

export async function unmarkAttended(registrationId: number): Promise<{ result: UnmarkResult }> {
  await requireAdmin()
  return unmark(registrationId)
}

/** the door scanner */
export async function checkIn(eventId: number, scanned: string): Promise<CheckInAnswer> {
  await requireAdmin()
  return scan(eventId, scanned)
}
