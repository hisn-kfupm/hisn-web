import { standInRows, standInSeatsTaken } from '@/tests/fixtures/stand-in'

/*
  lib/events/seats.ts for unit tests, which have no database: seat counts from the stand-in rows.
    vi.mock('@/lib/events/seats', () => import('@/tests/fixtures/event-seats'))
*/

export async function seatsTaken(ids: number[]): Promise<Map<number, number>> {
  const out = new Map<number, number>()
  for (const id of ids) {
    const n = standInSeatsTaken(id)
    if (n !== null) out.set(id, n)
  }
  return out
}

export async function getSeatsLeft(eventId: number): Promise<number | null> {
  const row = standInRows().find((r) => r.id === eventId)
  const taken = standInSeatsTaken(eventId)
  if (!row || row.capacity === null || taken === null) return null
  return Math.max(0, row.capacity - taken)
}
