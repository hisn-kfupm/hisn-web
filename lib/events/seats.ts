import { supabaseProdPublic } from '@/lib/db/prod-public'

/*
  Seats per event, for the seat meters (redesign §5.4) and the register button (dev-1 D1-10,
  D1-8). A visitor can't read registrations, so both come from rpc('seats_left') (D2-9), which
  counts them for an event that has a capacity (null otherwise, and for drafts). The homepage
  caches for an hour, so its meters can be up to an hour old; the calendar and the event page read
  live. Without a database (CI's `next build`) there are no counts.
*/

/** what rpc('seats_left') resolves to: { data, error } */
export type SeatsLeftRpcResult = { data: number | null; error: { code?: string; message?: string } | null }

/**
 * Reads the result of rpc('seats_left'): error 42883 means the function does not exist (a
 * database without D2-9's migration), so the count is unknown (null); any other error throws.
 */
export function readSeatsLeft({ data, error }: SeatsLeftRpcResult): number | null {
  if (error) {
    if (error.code === '42883') return null
    throw new Error(`seats_left failed: ${error.code ?? ''} ${error.message ?? ''}`.trim())
  }
  return data ?? null
}

/** Seats left for one event, or null when unknown (no capacity, a draft, no database). */
export async function getSeatsLeft(eventId: number): Promise<number | null> {
  const db = supabaseProdPublic()
  if (!db) return null
  return readSeatsLeft((await db.rpc('seats_left', { p_event_id: eventId })) as SeatsLeftRpcResult)
}

/** seats taken for each id that has a capacity and a count: capacity minus seats left */
export async function seatsTaken(ids: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  const db = supabaseProdPublic()
  if (!db || ids.length === 0) return out
  const { data, error } = await db.from('events').select('id,capacity').in('id', ids)
  if (error) throw new Error(`seatsTaken failed: ${error.code ?? ''} ${error.message}`.trim())
  const withCapacity = ((data as { id: number; capacity: number | null }[] | null) ?? []).filter((r) => r.capacity !== null)
  await Promise.all(
    withCapacity.map(async (r) => {
      const left = readSeatsLeft((await db.rpc('seats_left', { p_event_id: r.id })) as SeatsLeftRpcResult)
      if (left !== null) out.set(Number(r.id), Math.max(0, (r.capacity as number) - left))
    }),
  )
  return new Map([...out.entries()].sort(([a], [b]) => a - b))
}
