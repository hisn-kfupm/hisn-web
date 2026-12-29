// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/* Whose attempt it is (spec §7.1). The counting itself: tests/db/sign-in-limit.test.ts and supabase/tests/sign_in_attempts.test.sql */
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ TOKEN_SECRET: 'unit-test-secret-0123456789abcdef' }) }))
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))
const browser = vi.hoisted(() => ({ jar: new Map<string, string>(), options: {} as Record<string, unknown> }))
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-vercel-forwarded-for': '203.0.113.9' }),
  cookies: async () => ({
    get: (name: string) => (browser.jar.has(name) ? { name, value: browser.jar.get(name) } : undefined),
    set: (name: string, value: string, options: Record<string, unknown>) => {
      browser.jar.set(name, value)
      browser.options = options
    },
  }),
}))
const rpc = vi.hoisted(() => vi.fn())
vi.mock('@/lib/db/prod', () => ({ supabaseProdService: () => ({ rpc }) }))

import { rememberBrowser, startCodeAttempt } from '@/lib/auth/code-attempts'

const MINUTE = 60_000
/** what the attempt is counted under */
async function countedUnder(email: string): Promise<{ p_visitor: string | null; p_address: string }> {
  rpc.mockClear()
  await startCodeAttempt(email)
  return rpc.mock.calls[0][1]
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2027-01-10T09:00:00Z') })
  browser.jar = new Map()
  rpc.mockResolvedValue({ data: 1, error: null })
})
afterEach(() => vi.useRealTimers())

describe('startCodeAttempt', () => {
  it('the browser a code was sent for is counted by itself, not with its network', async () => {
    const stranger = await countedUnder('a@test.local')
    expect(stranger.p_visitor).toMatch(/^[0-9a-f]{64}$/)
    await rememberBrowser('a@test.local')
    const owner = await countedUnder('a@test.local')
    expect(owner.p_visitor).toBeNull()
    expect(owner.p_address).not.toBe(stranger.p_address)
    // for that email only
    expect((await countedUnder('b@test.local')).p_visitor).toBe(stranger.p_visitor)
  })

  it('another code for the same email gives no new tries', async () => {
    await rememberBrowser('a@test.local')
    const first = await countedUnder('a@test.local')
    vi.advanceTimersByTime(9 * MINUTE)
    await rememberBrowser('a@test.local')
    vi.advanceTimersByTime(9 * MINUTE)
    expect(await countedUnder('a@test.local')).toStrictEqual(first)
  })

  // else someone could keep one from every code they ever asked for, and have five tries with each
  it('lasts as long as the code, ten minutes, whatever the browser keeps', async () => {
    await rememberBrowser('a@test.local')
    vi.advanceTimersByTime(10 * MINUTE)
    expect((await countedUnder('a@test.local')).p_visitor).not.toBeNull()
  })

  it('can’t be made up or changed', async () => {
    await rememberBrowser('a@test.local')
    const [[name, value]] = browser.jar
    const [until, id, mac] = value.split('.')
    for (const forged of ['', 'x', '..', `${Number(until) + 1}.${id}.${mac}`, `${until}.${id}x.${mac}`, `${until}.${id}.${mac.slice(0, -1)}`, `${until}.${id}.`, `${value}.x`]) {
      browser.jar.set(name, forged)
      expect((await countedUnder('a@test.local')).p_visitor, forged).not.toBeNull()
    }
  })

  it('the cookie is the server’s only, and says nothing about the email', async () => {
    await rememberBrowser('a@test.local')
    expect(browser.options).toMatchObject({ httpOnly: true, secure: true, sameSite: 'lax', path: '/' })
    expect([...browser.jar.values()].join()).not.toContain('test.local')
  })
})
