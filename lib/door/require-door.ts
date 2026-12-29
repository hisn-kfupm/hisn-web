import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { getSession } from '@/lib/auth/session'
import { supabaseProdServer } from '@/lib/db/prod'

export const DOOR_SIGN_IN = '/ar/sign-in?returnTo=/door'

/**
 * The door team's guard (spec §7.13), as requireAdmin() is the admin's: call it first in the layout, each page and each
 * server action under app/door/. The database answers for the caller's own session (works_door: a volunteer in the team
 * now, or an admin), and every function behind these pages asks it again.
 *
 * - no session → /ar/sign-in, coming back to /door
 * - not in the team → /ar
 * - no answer → throws, so nobody gets in on an error (P-1)
 */
export async function requireDoor(): Promise<void> {
  await connection()
  const session = await getSession()
  if (!session) redirect(DOOR_SIGN_IN)
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc('works_door')
  if (error) throw new Error(`requireDoor: could not check the door team (${error.message})`)
  if (data !== true) redirect('/ar')
}
