import { getSession } from '@/lib/auth/session'
import { supabaseProdServer } from '@/lib/db/prod'

/*
  The visitor's own place in an event (dev-1 D1-11).

  Through the visitor's own session (D2-4) and client (A-2). Row-level security shows an admin every
  registration (registrations_select_own_or_admin), so the query asks for the visitor's own row by
  user id; rpc('waitlist_position') (D2-10) answers for the caller. Signed out, both are null
  without a query.
*/

type PgError = { code?: string; message?: string } | null

/** what .from('registrations').select('status').eq('event_id', id).eq('user_id', userId).maybeSingle() resolves to */
export type MyStatusQueryResult = { data: { status: string } | null; error: PgError }
/** what rpc('waitlist_position') resolves to */
export type WaitlistPositionRpcResult = { data: number | null; error: PgError }

/** own registration row → 'registered' | 'waitlisted' | null ('cancelled' or no row → null); errors throw */
export function readMyStatus({ data, error }: MyStatusQueryResult): 'registered' | 'waitlisted' | null {
  if (error) throw new Error(`my status failed: ${error.code ?? ''} ${error.message ?? ''}`.trim())
  const status = data?.status
  return status === 'registered' || status === 'waitlisted' ? status : null
}

/**
 * rpc('waitlist_position') → the position, or null. Error 42883 means the function does not exist
 * yet (until D2-9/D2-11 merge), so the position is unknown (null); any other error throws.
 */
export function readWaitlistPosition({ data, error }: WaitlistPositionRpcResult): number | null {
  if (error) {
    if (error.code === '42883') return null
    throw new Error(`waitlist_position failed: ${error.code ?? ''} ${error.message ?? ''}`.trim())
  }
  return data ?? null
}

/** the visitor's registration status for an event: 'registered', 'waitlisted', or null */
export async function myStatus(eventId: number): Promise<'registered' | 'waitlisted' | null> {
  if (!Number.isInteger(eventId)) return null
  const session = await getSession()
  if (!session) return null
  const db = await supabaseProdServer()
  // by user id: an admin's session sees everyone's rows, which are not the admin's status
  const query = db.from('registrations').select('status').eq('event_id', eventId).eq('user_id', session.userId)
  return readMyStatus((await query.maybeSingle()) as MyStatusQueryResult)
}

/** the visitor's place on an event's waitlist, or null */
export async function myWaitlistPosition(eventId: number): Promise<number | null> {
  if (!Number.isInteger(eventId) || !(await getSession())) return null
  const db = await supabaseProdServer()
  return readWaitlistPosition((await db.rpc('waitlist_position', { p_event_id: eventId })) as WaitlistPositionRpcResult)
}
