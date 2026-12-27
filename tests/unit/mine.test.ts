import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryClient } from '@/tests/fixtures/memory-client'

/*
  dev-1 D1-11's own-status queries on the real session (D2-4) and client (A-2), both mocked: the
  visitor's registration row and rpc('waitlist_position') (D2-10). The fake client answers like the
  database does for an admin: row-level security shows an admin every registration
  (registrations_select_own_or_admin), so the query itself must ask for the visitor's own row.
*/
const state = vi.hoisted(() => ({
  session: null as null | { userId: string; email: string },
  rows: [] as Record<string, unknown>[],
  position: null as number | null,
  queries: 0,
}))
vi.mock('@/lib/auth/session', () => ({ getSession: vi.fn(async () => state.session) }))
vi.mock('@/lib/db/prod', () => ({
  supabaseProdServer: async () => ({
    from: (table: string) => {
      state.queries++
      return memoryClient({ registrations: state.rows }).from(table)
    },
    rpc: async (_name: string, args: { p_event_id: number }) => {
      state.queries++
      return { data: args.p_event_id ? state.position : null, error: null }
    },
  }),
}))

import { myStatus, myWaitlistPosition } from '@/lib/events/mine'

beforeEach(() => {
  state.session = null
  state.rows = []
  state.position = null
  state.queries = 0
})

describe('myStatus and myWaitlistPosition', () => {
  it('signed out: null, without a query', async () => {
    expect(await myStatus(101)).toBeNull()
    expect(await myWaitlistPosition(101)).toBeNull()
    expect(state.queries).toBe(0)
  })

  it('signed in: the visitor’s own registration status', async () => {
    state.session = { userId: 'u1', email: 'a@b.com' }
    state.rows = [{ event_id: 101, user_id: 'u1', status: 'registered' }]
    expect(await myStatus(101)).toBe('registered')
    state.rows = [{ event_id: 101, user_id: 'u1', status: 'cancelled' }]
    expect(await myStatus(101)).toBeNull()
    state.rows = []
    expect(await myStatus(101)).toBeNull()
  })

  it('reads only the visitor’s own row when their session can see everyone’s (an admin)', async () => {
    state.session = { userId: 'admin', email: 'admin@b.com' }
    state.rows = [
      { event_id: 101, user_id: 'u1', status: 'registered' },
      { event_id: 101, user_id: 'u2', status: 'waitlisted' },
      { event_id: 102, user_id: 'admin', status: 'registered' },
    ]
    // someone else's row is not the admin's status, and two of them are not an error
    expect(await myStatus(101)).toBeNull()
    state.rows.push({ event_id: 101, user_id: 'admin', status: 'waitlisted' })
    expect(await myStatus(101)).toBe('waitlisted')
  })

  it('signed in: the waitlist position from rpc waitlist_position', async () => {
    state.session = { userId: 'u1', email: 'a@b.com' }
    state.position = 3
    expect(await myWaitlistPosition(101)).toBe(3)
  })

  it('an id that is not a whole number: null, without a query', async () => {
    state.session = { userId: 'u1', email: 'a@b.com' }
    expect(await myStatus(1.5)).toBeNull()
    expect(state.queries).toBe(0)
  })
})
