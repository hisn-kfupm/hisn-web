import { createHmac } from 'node:crypto'
import { pgAdmin } from '../../db/helpers'

/* What the attendance journeys share (A-26, A-29): the private link of an online event's screen, and what the database recorded. */

/** the private link, as the admin's copy button makes it (lib/tokens is server-only, so it is signed here) */
export function screenPath(eventId: number, locale = 'ar'): string {
  const body = Buffer.from(JSON.stringify({ kind: 'event_qr', sub: String(eventId) })).toString('base64url')
  const signature = createHmac('sha256', process.env.TOKEN_SECRET!).update(body).digest('base64url')
  return `/${locale}/attend/screen?t=${body}.${signature}`
}

/** how the person's attendance at the event was recorded, or null when it wasn't */
export async function attendedVia(eventId: number, email: string): Promise<string | null> {
  const db = await pgAdmin()
  try {
    const { rows } = await db.query('select r.attended_via from registrations r join auth.users u on u.id = r.user_id where r.event_id = $1 and u.email = $2', [eventId, email])
    return rows[0].attended_via
  } finally {
    await db.end()
  }
}
