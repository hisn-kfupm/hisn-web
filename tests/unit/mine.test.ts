import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
  dev-1 D1-11's own-status queries on the real session (D2-4) and client (A-2), both mocked: the
  visitor's registration row (RLS shows only their own) and rpc('waitlist_position') (D2-10).
*/
const state = vi.hoisted(() => ({
  session: null as null | { userId: string; email: string },
  row: null as null | { status: string },
  position: null as number | null,
  queries: 0,
}))
vi.mock('@/lib/auth/session', () => ({ getSession: vi.fn(async () => state.session) }))
vi.mock('@/lib/db/prod', () => ({
  supabaseProdServer: async () => ({
    from: () => {
      state.queries++
      return { select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }) }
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
  state.row = null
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
    state.row = { status: 'registered' }
    expect(await myStatus(101)).toBe('registered')
    state.row = { status: 'cancelled' }
    expect(await myStatus(101)).toBeNull()
    state.row = null
    expect(await myStatus(101)).toBeNull()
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
