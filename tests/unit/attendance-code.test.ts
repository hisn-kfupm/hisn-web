// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

// serverEnv() checks the whole server environment, so the tests set a valid one, not only TOKEN_SECRET.
const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  EMAIL_TRANSPORT: 'smtp',
  SITE_URL: 'http://localhost:3000',
  CRON_SECRET: 'local-cron',
}

/** A fresh lib/attendance/code.ts that uses `secret` (serverEnv() caches what it reads first). */
async function load(secret = 'local-test-secret-0123456789abcdef0123') {
  vi.resetModules()
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value)
  vi.stubEnv('TOKEN_SECRET', secret)
  return import('@/lib/attendance/code')
}

let code: Awaited<ReturnType<typeof load>>
beforeEach(async () => {
  code = await load()
})
afterEach(() => vi.unstubAllEnvs())

const at = (time: string) => new Date(`2026-12-28T${time}Z`)
const eastern = (digits: string) => digits.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)])

/* Spec §7.12: one code per event and minute, valid for its own minute and the next. */
describe('attendanceCode', () => {
  it('is 8 digits, leading zeros kept', () => {
    // about one code in ten starts with 0, so 300 minutes include some
    const codes = Array.from({ length: 300 }, (_, i) => code.attendanceCode(7, new Date(at('15:00:00').getTime() + i * 60_000)))
    for (const each of codes) expect(each).toMatch(/^[0-9]{8}$/)
    expect(codes.some((each) => each.startsWith('0'))).toBe(true)
  })

  it('stays the same within a minute and changes with the next', () => {
    const first = code.attendanceCode(7, at('15:04:00.000'))
    expect(code.attendanceCode(7, at('15:04:59.999'))).toBe(first)
    expect(code.attendanceCode(7, at('15:05:00.000'))).not.toBe(first)
  })

  it('differs between events and between secrets', async () => {
    const mine = code.attendanceCode(7, at('15:04:00'))
    expect(code.attendanceCode(8, at('15:04:00'))).not.toBe(mine)
    expect((await load('y'.repeat(32))).attendanceCode(7, at('15:04:00'))).not.toBe(mine)
  })
})

describe('isCurrentCode', () => {
  it('accepts a code through its own minute and the next one, and not after or before', () => {
    const shown = code.attendanceCode(7, at('15:04:30'))
    expect(code.isCurrentCode(7, shown, at('15:03:59.999'))).toBe(false)
    expect(code.isCurrentCode(7, shown, at('15:04:00.000'))).toBe(true)
    expect(code.isCurrentCode(7, shown, at('15:05:59.999'))).toBe(true)
    expect(code.isCurrentCode(7, shown, at('15:06:00.000'))).toBe(false)
  })

  it("rejects another event's code", () => {
    expect(code.isCurrentCode(8, code.attendanceCode(7, at('15:04:30')), at('15:04:30'))).toBe(false)
  })

  it('accepts spaces and Eastern Arabic digits, as in «١٢٣٤ ٥٦٧٨»', () => {
    const shown = code.attendanceCode(7, at('15:04:30'))
    const spaced = `${shown.slice(0, 4)} ${shown.slice(4)}`
    for (const typed of [spaced, ` ${shown} `, spaced.replace(' ', '\u00a0'), eastern(shown), eastern(spaced)]) {
      expect(code.isCurrentCode(7, typed, at('15:04:30'))).toBe(true)
    }
  })

  it('rejects 7 digits, 9 digits, letters and nothing', () => {
    const shown = code.attendanceCode(7, at('15:04:30'))
    for (const typed of [shown.slice(1), shown.slice(0, 7), `${shown}0`, `${shown.slice(0, 7)}a`, 'abcdefgh', '', '   ', `${shown.slice(0, 7)}é`]) {
      expect(code.isCurrentCode(7, typed, at('15:04:30'))).toBe(false)
    }
  })
})
