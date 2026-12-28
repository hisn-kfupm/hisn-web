// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AFTER, DURING, ONLINE } from '@/tests/fixtures/online-event'

/* A-26: confirmAttendance's checks, before any database call. The answers themselves: tests/db/attend.test.ts */
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ TOKEN_SECRET: 'unit-test-secret-0123456789abcdef', SITE_URL: 'https://hisn.example' }) }))
const mocks = vi.hoisted(() => ({
  session: null as { userId: string; email: string } | null,
  cookies: new Map<string, string>(),
  rpc: vi.fn(),
  event: null as unknown,
  reads: vi.fn(),
  report: vi.fn(),
}))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => mocks.session }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (mocks.cookies.has(name) ? { name, value: mocks.cookies.get(name) } : undefined),
    delete: (name: string) => mocks.cookies.delete(name),
  }),
}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('@/lib/db/prod', () => ({ supabaseProdService: () => ({ rpc: mocks.rpc }) }))
vi.mock('@/lib/events/queries', () => ({
  getPublicEvent: async (id: number) => {
    mocks.reads(id)
    return mocks.event
  },
}))
vi.mock('@/lib/monitoring/report', () => ({ reportError: mocks.report }))

import { confirmAttendance } from '@/app/events/[id]/attend-actions'
import { attendanceCode } from '@/lib/attendance/code'
import { PASS_COOKIE } from '@/lib/attendance/online'
import { signToken } from '@/lib/tokens/sign'

const ME = { userId: '00000000-0000-4000-8000-000000000001', email: 'me@test.local' }
const pass = (eventId: number, minutes = 15) => signToken({ kind: 'attend_pass', sub: String(eventId), exp: Math.floor(Date.now() / 1000) + minutes * 60 })
const code = () => attendanceCode(ONLINE.id, new Date())

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(DURING)
  vi.clearAllMocks()
  mocks.session = ME
  mocks.cookies.clear()
  mocks.event = ONLINE
  mocks.rpc.mockResolvedValue({ data: 'checked_in', error: null })
})
afterEach(() => {
  vi.useRealTimers()
})

const nothingAsked = () => {
  expect(mocks.rpc).not.toHaveBeenCalled()
  expect(mocks.reads).not.toHaveBeenCalled()
}

describe('confirmAttendance', () => {
  it('signed out comes first, even with a good code and pass', async () => {
    mocks.session = null
    mocks.cookies.set(PASS_COOKIE, pass(ONLINE.id))
    expect(await confirmAttendance(ONLINE.id, code())).toEqual({ result: 'signed_out' })
    nothingAsked()
    expect(mocks.cookies.has(PASS_COOKIE)).toBe(true)
  })

  it("a current code marks the session's own person, and says so", async () => {
    expect(await confirmAttendance(ONLINE.id, code())).toEqual({ result: 'checked_in' })
    expect(mocks.rpc.mock.calls).toEqual([['check_in_online', { p_event_id: ONLINE.id, p_user_id: ME.userId }]])
  })

  it('a wrong, missing or malformed code: no database call at all', async () => {
    const wrong = code() === '00000000' ? '00000001' : '00000000'
    for (const input of [wrong, null, '', '1234', 12345678, { toString: () => code() }, undefined]) {
      expect(await confirmAttendance(ONLINE.id, input as string | null)).toEqual({ result: 'wrong_code' })
    }
    nothingAsked()
  })

  it('an id that is no event id: wrong_code, no database call', async () => {
    for (const id of [0, -1, 1.5, Number.NaN, '41', null]) {
      expect(await confirmAttendance(id as number, code())).toEqual({ result: 'wrong_code' })
    }
    nothingAsked()
  })

  it('a pass works after the code has changed, and is cleared on success', async () => {
    mocks.cookies.set(PASS_COOKIE, pass(ONLINE.id))
    vi.setSystemTime(DURING.getTime() + 10 * 60_000)
    expect(await confirmAttendance(ONLINE.id, null)).toEqual({ result: 'checked_in' })
    expect(mocks.cookies.has(PASS_COOKIE)).toBe(false)
  })

  it("another event's pass, an expired one, a tampered one and another kind of token → wrong_code", async () => {
    const values = [pass(ONLINE.id + 1), pass(ONLINE.id, -1), `${pass(ONLINE.id)}x`, signToken({ kind: 'event_qr', sub: String(ONLINE.id) })]
    for (const value of values) {
      mocks.cookies.set(PASS_COOKIE, value)
      expect(await confirmAttendance(ONLINE.id, null)).toEqual({ result: 'wrong_code' })
    }
    nothingAsked()
  })

  it('a typed code counts only while the event runs; a pass until it expires', async () => {
    vi.setSystemTime(AFTER)
    expect(await confirmAttendance(ONLINE.id, code())).toEqual({ result: 'not_open' })
    expect(mocks.rpc).not.toHaveBeenCalled()
    mocks.cookies.set(PASS_COOKIE, pass(ONLINE.id))
    expect(await confirmAttendance(ONLINE.id, null)).toEqual({ result: 'checked_in' })
  })

  it('keeps the pass when nothing was confirmed', async () => {
    mocks.cookies.set(PASS_COOKIE, pass(ONLINE.id))
    mocks.rpc.mockResolvedValue({ data: 'not_registered', error: null })
    expect(await confirmAttendance(ONLINE.id, null)).toEqual({ result: 'not_registered' })
    expect(mocks.cookies.has(PASS_COOKIE)).toBe(true)
  })

  it('a database failure, or an answer it does not know, is reported and thrown', async () => {
    mocks.rpc.mockResolvedValue({ data: null, error: { message: 'down' } })
    await expect(confirmAttendance(ONLINE.id, code())).rejects.toThrow('check_in_online')
    mocks.rpc.mockResolvedValue({ data: 'surprise', error: null })
    await expect(confirmAttendance(ONLINE.id, code())).rejects.toThrow('check_in_online')
    expect(mocks.report).toHaveBeenCalledTimes(2)
  })
})
