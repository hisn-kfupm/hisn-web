// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

// The signed-in person, their profile, and the database functions, with no database: the real withProfile runs on them.
const fake = vi.hoisted(() => {
  const state = { session: null as { userId: string; email: string } | null, profile: true }
  const rpc = vi.fn()
  const profiles = {
    select: () => profiles,
    eq: () => profiles,
    maybeSingle: async () => ({ data: state.profile ? { id: 'u1' } : null, error: null }),
  }
  return { state, rpc, client: { rpc, from: () => profiles } }
})
vi.mock('@/lib/auth/session', () => ({ getSession: async () => fake.state.session }))
vi.mock('@/lib/db/prod', () => ({ supabaseProdServer: async () => fake.client }))
const outbox = vi.hoisted(() => ({ flushQueuedForEvent: vi.fn() }))
vi.mock('@/lib/email/outbox', () => outbox)
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { revalidatePath } from 'next/cache'
import { cancelAction, joinWaitlistAction, registerAction } from '@/app/events/[id]/actions'
import { reportError } from '@/lib/monitoring/report'

beforeEach(() => {
  vi.clearAllMocks()
  fake.state.session = { userId: 'u1', email: 'a@x.com' }
  fake.state.profile = true
  fake.rpc.mockImplementation(async (fn: string) => ({
    data: fn === 'join_waitlist' ? [{ result: 'waitlisted', position: 2 }] : fn === 'register_for_event' ? 'registered' : 'cancelled',
    error: null,
  }))
  outbox.flushQueuedForEvent.mockResolvedValue(undefined)
})

/* dev-2 D2-11, spec §7.5 */
describe('registerAction', () => {
  it('with no profile: needsProfile, and the database function is not called', async () => {
    fake.state.profile = false
    expect(await registerAction(7)).toStrictEqual({ needsProfile: true })
    expect(fake.rpc).not.toHaveBeenCalled()
  })

  it('with a profile: register_for_event, then the emails it queued, in that order', async () => {
    expect(await registerAction(7)).toBe('registered')
    expect(fake.rpc).toHaveBeenCalledWith('register_for_event', { p_event_id: 7 })
    expect(outbox.flushQueuedForEvent).toHaveBeenCalledWith(7)
    expect(fake.rpc.mock.invocationCallOrder[0]).toBeLessThan(outbox.flushQueuedForEvent.mock.invocationCallOrder[0])
  })

  it('a failed send is reported and never changes the answer', async () => {
    const failure = new Error('smtp down')
    outbox.flushQueuedForEvent.mockRejectedValue(failure)
    expect(await registerAction(7)).toBe('registered')
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(reportError).toHaveBeenCalledWith(failure, { level: 'error' })
  })

  it('refreshes the event and account pages in both languages', async () => {
    await registerAction(7)
    for (const path of ['/ar/events/7', '/en/events/7', '/ar/account', '/en/account']) expect(revalidatePath).toHaveBeenCalledWith(path)
  })
})

describe('joinWaitlistAction', () => {
  it("maps join_waitlist's row to { result, position }", async () => {
    expect(await joinWaitlistAction(7)).toStrictEqual({ result: 'waitlisted', position: 2 })
    expect(fake.rpc).toHaveBeenCalledWith('join_waitlist', { p_event_id: 7 })
  })

  /* The rest of D2-11's rules */
  it('a null position becomes undefined', async () => {
    fake.rpc.mockResolvedValue({ data: [{ result: 'not_full', position: null }], error: null })
    expect(await joinWaitlistAction(7)).toStrictEqual({ result: 'not_full', position: undefined })
  })

  it('with no profile: needsProfile, and the database function is not called', async () => {
    fake.state.profile = false
    expect(await joinWaitlistAction(7)).toStrictEqual({ needsProfile: true })
    expect(fake.rpc).not.toHaveBeenCalled()
  })

  it('sends the queued emails, refreshes, and a failed send never changes the answer', async () => {
    outbox.flushQueuedForEvent.mockRejectedValue(new Error('smtp down'))
    expect(await joinWaitlistAction(7)).toStrictEqual({ result: 'waitlisted', position: 2 })
    expect(outbox.flushQueuedForEvent).toHaveBeenCalledWith(7)
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(revalidatePath).toHaveBeenCalledWith('/en/events/7')
  })

  it('throws, reported, when join_waitlist answers no row', async () => {
    fake.rpc.mockResolvedValue({ data: [], error: null })
    await expect(joinWaitlistAction(7)).rejects.toThrow()
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(outbox.flushQueuedForEvent).not.toHaveBeenCalled()
  })
})

describe('cancelAction', () => {
  it('needs no profile check: cancel_my_registration, the emails, the refresh, the answer', async () => {
    fake.state.profile = false
    expect(await cancelAction(7)).toBe('cancelled')
    expect(fake.rpc).toHaveBeenCalledWith('cancel_my_registration', { p_event_id: 7 })
    expect(outbox.flushQueuedForEvent).toHaveBeenCalledWith(7)
    expect(fake.rpc.mock.invocationCallOrder[0]).toBeLessThan(outbox.flushQueuedForEvent.mock.invocationCallOrder[0])
    for (const path of ['/ar/events/7', '/en/events/7', '/ar/account', '/en/account']) expect(revalidatePath).toHaveBeenCalledWith(path)
  })

  it('a failed send is reported and never changes the answer', async () => {
    outbox.flushQueuedForEvent.mockRejectedValue(new Error('smtp down'))
    expect(await cancelAction(7)).toBe('cancelled')
    expect(reportError).toHaveBeenCalledTimes(1)
  })
})

describe('all three actions', () => {
  // a server action's argument comes from the browser
  it.each([0, -1, 1.5, Number.NaN, '7', null])('answer not_found for the event id %j without asking the database', async (id) => {
    expect(await registerAction(id as number)).toBe('not_found')
    expect(await joinWaitlistAction(id as number)).toStrictEqual({ result: 'not_found', position: undefined })
    expect(await cancelAction(id as number)).toBe('not_found')
    expect(fake.rpc).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('need a session: they throw unauthenticated, unreported, and ask the database nothing', async () => {
    fake.state.session = null
    for (const action of [registerAction, joinWaitlistAction, cancelAction]) await expect(action(7)).rejects.toThrow('unauthenticated')
    expect(fake.rpc).not.toHaveBeenCalled()
    expect(reportError).not.toHaveBeenCalled()
  })

  it('throw, reported, when the database function fails, and send and refresh nothing', async () => {
    const failure = { message: 'connection refused', code: '08006' }
    fake.rpc.mockResolvedValue({ data: null, error: failure })
    for (const action of [registerAction, joinWaitlistAction, cancelAction]) await expect(action(7)).rejects.toThrow()
    expect(reportError).toHaveBeenCalledTimes(3)
    expect(reportError).toHaveBeenCalledWith(failure, { level: 'error' })
    expect(outbox.flushQueuedForEvent).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
