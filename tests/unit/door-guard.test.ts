import { beforeEach, describe, expect, it, vi } from 'vitest'

/* The door team's guard (spec §7.13). The database answers works_door() for the caller's own session; mocked here. */
const state = vi.hoisted(() => ({
  session: null as { userId: string; email: string } | null,
  answer: { data: null, error: null } as { data: unknown; error: { message: string } | null },
  calls: [] as string[],
}))
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT ${to}`)
  }),
}))
vi.mock('next/server', () => ({ connection: vi.fn(async () => {}) }))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => state.session }))
vi.mock('@/lib/db/prod', () => ({
  supabaseProdServer: async () => ({ rpc: async (name: string) => (state.calls.push(name), state.answer) }),
}))

import { requireDoor } from '@/lib/door/require-door'

beforeEach(() => {
  state.session = { userId: 'u1', email: 'a@b.sa' }
  state.answer = { data: true, error: null }
  state.calls = []
})

describe('requireDoor', () => {
  it('sends a signed-out visitor to sign in, coming back to /door', async () => {
    state.session = null
    await expect(requireDoor()).rejects.toThrow('NEXT_REDIRECT /ar/sign-in?returnTo=/door')
    expect(state.calls).toEqual([])
  })

  it('lets in whoever the database says works the door', async () => {
    await expect(requireDoor()).resolves.toBeUndefined()
    expect(state.calls).toEqual(['works_door'])
  })

  it.each([false, null, 'true', 1])('sends anyone else to /ar (%s)', async (data) => {
    state.answer = { data, error: null }
    await expect(requireDoor()).rejects.toThrow('NEXT_REDIRECT /ar')
  })

  it('lets nobody in when the database cannot answer (P-1)', async () => {
    state.answer = { data: true, error: { message: 'down' } }
    await expect(requireDoor()).rejects.toThrow('requireDoor')
  })
})
