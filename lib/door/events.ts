import 'server-only'
import { supabaseProdServer } from '@/lib/db/prod'

/** what a volunteer sees of an event */
export type DoorEvent = { id: number; title: string; starts_at: string; ends_at: string; format: 'in_person' | 'online'; location: string | null }

/** today's events, soonest first (door_events, spec §7.13). Call requireDoor() first. */
export async function doorEvents(): Promise<DoorEvent[]> {
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc('door_events')
  if (error) throw new Error(`door_events: failed (${error.message})`)
  return data as DoorEvent[]
}

/** one of today's events by the id in the address, or null */
export async function doorEvent(id: string): Promise<DoorEvent | null> {
  return (await doorEvents()).find((event) => String(event.id) === id) ?? null
}
