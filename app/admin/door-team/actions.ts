'use server'

import { z } from 'zod'
import { requireAdmin } from '@/lib/admin/require-admin'
import { supabaseProdServer } from '@/lib/db/prod'
import { normalizeEmail } from '@/lib/email/normalize'

/*
  The door team (spec §7.13): the admin adds and removes volunteers. Each action calls requireAdmin() first; the database
  functions check it again, and are the only way the team changes. Being in it makes nobody an admin (HR-4).
*/

const emailSchema = z.string().trim().email()

/** no_account: nobody with a completed profile has this address */
export async function addVolunteer(email: string): Promise<{ result: 'added' | 'already' | 'no_account' | 'invalid' }> {
  await requireAdmin()
  const checked = emailSchema.safeParse(email)
  if (!checked.success) return { result: 'invalid' }
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc('add_door_volunteer', { p_email: normalizeEmail(checked.data) })
  if (error) throw new Error(`add_door_volunteer: failed (${error.message})`)
  return { result: data }
}

export async function removeVolunteer(userId: string): Promise<{ result: 'removed' | 'not_found' }> {
  await requireAdmin()
  if (!z.string().uuid().safeParse(userId).success) return { result: 'not_found' }
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc('remove_door_volunteer', { p_user_id: userId })
  if (error) throw new Error(`remove_door_volunteer: failed (${error.message})`)
  return { result: data }
}
