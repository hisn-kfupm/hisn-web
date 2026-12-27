import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getSeatsLeft, readSeatsLeft, seatsTaken } from '@/lib/events/seats'

/*
  dev-1 D1-10 and D1-8: seats come from rpc('seats_left') (D2-9) through the public client, which
  is mocked here: events' capacities from one query, then seats left per event.
*/
const db = vi.hoisted(() => ({
  client: null as null | { from: ReturnType<typeof vi.fn>; rpc: ReturnType<typeof vi.fn> },
}))
vi.mock('@/lib/db/prod-public', () => ({ supabaseProdPublic: () => db.client }))
describe('readSeatsLeft (rpc seats_left result)', () => {
  it('gives null while the function does not exist yet (42883)', () => {
    expect(readSeatsLeft({ data: null, error: { code: '42883' } })).toBeNull()
  })

  it('gives the number of seats left', () => {
    expect(readSeatsLeft({ data: 4, error: null })).toBe(4)
  })

  it('throws on any other error', () => {
    expect(() => readSeatsLeft({ data: null, error: { code: '500' } })).toThrow()
  })
})

describe('getSeatsLeft and seatsTaken (rpc seats_left)', () => {
  /** events 1 (capacity 20, 5 left), 2 (capacity 10, full), 3 (no capacity) */
  const left: Record<number, number | null> = { 1: 5, 2: 0, 3: null }
  beforeEach(() => {
    const capacities = [{ id: 1, capacity: 20 }, { id: 2, capacity: 10 }, { id: 3, capacity: null }]
    db.client = {
      from: vi.fn(() => ({ select: () => ({ in: async (_c: string, ids: number[]) => ({ data: capacities.filter((r) => ids.includes(r.id)), error: null }) }) })),
      rpc: vi.fn(async (_name: string, args: { p_event_id: number }) => ({ data: left[args.p_event_id] ?? null, error: null })),
    }
  })

  it('reads seats left from rpc seats_left', async () => {
    expect(await getSeatsLeft(1)).toBe(5)
    expect(db.client!.rpc).toHaveBeenCalledWith('seats_left', { p_event_id: 1 })
    expect(await getSeatsLeft(3)).toBeNull()
  })

  it('counts seats taken as capacity minus seats left, leaving out events without a capacity', async () => {
    const taken = await seatsTaken([1, 2, 3])
    expect([...taken.entries()]).toEqual([[1, 15], [2, 10]])
  })

  it('makes no request for no events', async () => {
    expect((await seatsTaken([])).size).toBe(0)
    expect(db.client!.from).not.toHaveBeenCalled()
  })

  it('answers nothing without a database (CI builds have none)', async () => {
    db.client = null
    expect(await getSeatsLeft(1)).toBeNull()
    expect((await seatsTaken([1, 2])).size).toBe(0)
  })
})
