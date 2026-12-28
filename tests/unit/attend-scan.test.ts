// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PublicEvent } from '@/lib/events/types'
import { AFTER, BEFORE, DURING, ONLINE } from '@/tests/fixtures/online-event'

/* A-26: GET /api/attend, what the screen's QR opens. It remembers a good scan in a cookie and records nothing (HR-5). */
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ TOKEN_SECRET: 'unit-test-secret-0123456789abcdef', SITE_URL: 'https://hisn.example' }) }))
const db = vi.hoisted(() => ({ event: null as unknown, reads: 0, service: vi.fn(), server: vi.fn() }))
vi.mock('@/lib/events/queries', () => ({
  getPublicEvent: async (id: number) => {
    db.reads += 1
    return (db.event as PublicEvent | null)?.id === id ? db.event : null
  },
}))
vi.mock('@/lib/db/prod', () => ({ supabaseProdService: db.service, supabaseProdServer: db.server }))

import { GET } from '@/app/api/attend/route'
import { attendanceCode } from '@/lib/attendance/code'
import { PASS_COOKIE } from '@/lib/attendance/online'
import { verifyToken } from '@/lib/tokens/sign'

const scan = (query: Record<string, string>) => GET(new Request(`https://hisn.example/api/attend?${new URLSearchParams(query)}`))
const current = (over: Record<string, string> = {}) => scan({ e: String(ONLINE.id), c: attendanceCode(ONLINE.id, new Date()), l: 'ar', ...over })
const cookie = (res: Response) => res.headers.get('set-cookie')
const attendPage = (locale = 'ar') => `/${locale}/events/${ONLINE.id}/attend`

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(DURING)
  vi.clearAllMocks()
  db.event = ONLINE
  db.reads = 0
})
afterEach(() => {
  vi.useRealTimers()
})

describe('GET /api/attend', () => {
  it('a current code: a 15-minute pass for this event in a protected cookie, then the attendance page', async () => {
    const res = await current()
    expect(res.status).toBe(307)
    expect(res.headers.get('location')).toBe(attendPage())
    expect(res.headers.get('cache-control')).toContain('no-store')
    const set = cookie(res)!
    expect(set).toMatch(/;\s*httponly/i)
    expect(set).toMatch(/;\s*secure/i)
    expect(set).toMatch(/;\s*samesite=lax/i)
    expect(set).toMatch(/;\s*max-age=900/i)
    const pass = decodeURIComponent(new RegExp(`^${PASS_COOKIE}=([^;]+)`).exec(set)![1])
    expect(verifyToken(pass, 'attend_pass')).toEqual({ sub: String(ONLINE.id) })
    vi.setSystemTime(DURING.getTime() + 15 * 60_000 + 1000)
    expect(verifyToken(pass, 'attend_pass')).toBeNull()
  })

  it('writes nothing: no database client is even made', async () => {
    await current()
    expect(db.service).not.toHaveBeenCalled()
    expect(db.server).not.toHaveBeenCalled()
  })

  it.each([
    ['an old code', () => attendanceCode(ONLINE.id, new Date(DURING.getTime() - 2 * 60_000))],
    ["another event's code", () => attendanceCode(ONLINE.id + 1, DURING)],
    ['no code', () => ''],
  ])('%s: no cookie and no read, but still the attendance page', async (_what, code) => {
    const res = await current({ c: code() })
    expect(cookie(res)).toBeNull()
    expect(res.headers.get('location')).toBe(attendPage())
    expect(db.reads).toBe(0)
  })

  it.each<[string, Date, PublicEvent | null]>([
    ['before the event', BEFORE, ONLINE],
    ['after it', AFTER, ONLINE],
    ['an in-person event', DURING, { ...ONLINE, format: 'in_person' }],
    ['a cancelled event', DURING, { ...ONLINE, status: 'cancelled' }],
    ['no such event', DURING, null],
  ])('%s: no cookie, even with the right code', async (_what, at, event) => {
    vi.setSystemTime(at)
    db.event = event
    const res = await current()
    expect(cookie(res)).toBeNull()
    expect(res.headers.get('location')).toBe(attendPage())
  })

  it('an unknown language goes to Arabic; English stays English', async () => {
    expect((await current({ l: 'fr' })).headers.get('location')).toBe(attendPage('ar'))
    expect((await current({ l: 'en' })).headers.get('location')).toBe(attendPage('en'))
  })

  it('never leaves the site, whatever the address says', async () => {
    for (const [e, l] of [['//evil.example', 'ar'], ['41/../../evil', 'ar'], ['https://evil.example', '//evil.example'], ['-1', 'en'], ['0', 'ar'], ['1e3', 'ar'], ['', '/evil.example']]) {
      const location = (await current({ e, l })).headers.get('location')!
      expect(location, `${e} ${l}`).toMatch(/^\/(ar|en)\/events$/)
    }
  })

  it('a missing query is the events page', async () => {
    expect((await scan({})).headers.get('location')).toBe('/ar/events')
  })
})
