// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const outbox = vi.hoisted(() => ({ flushStale: vi.fn() }))
const talent = vi.hoisted(() => ({ sendTalentOpen: vi.fn() }))
vi.mock('@/lib/email/talent-open', () => talent)
const announce = vi.hoisted(() => ({ retryNotices: vi.fn() }))
vi.mock('@/lib/email/announce', () => announce)
const flag = vi.hoisted(() => ({ open: false }))
vi.mock('@/lib/config/flags', () => ({
  get TALENT_FORM_OPEN() {
    return flag.open
  },
}))
vi.mock('@/lib/email/outbox', () => outbox)
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))

// serverEnv() checks the whole server environment, so the tests set a valid one.
const ENV = {
  NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
  NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  TOKEN_SECRET: 'local-test-secret-0123456789abcdef0123',
  EMAIL_TRANSPORT: 'smtp',
  SITE_URL: 'http://localhost:3000',
  CRON_SECRET: 'local-cron',
}

/** the route with a fresh serverEnv() that reads ENV */
async function load() {
  vi.resetModules()
  for (const [name, value] of Object.entries(ENV)) vi.stubEnv(name, value)
  const { reportError } = await import('@/lib/monitoring/report')
  return { GET: (await import('@/app/api/cron/flush-email/route')).GET, reportError }
}

const call = (GET: (r: Request) => Promise<Response>, authorization?: string) =>
  GET(new Request('http://localhost:3000/api/cron/flush-email', { headers: authorization ? { authorization } : {} }))

beforeEach(() => {
  vi.clearAllMocks()
  flag.open = false
  talent.sendTalentOpen.mockResolvedValue(undefined)
  outbox.flushStale.mockResolvedValue({ sent: 2, failed: 1 })
  announce.retryNotices.mockResolvedValue(undefined)
})

afterEach(() => {
  vi.unstubAllEnvs()
})

/* dev-2 D2-8, spec §10.3 */
describe('GET /api/cron/flush-email', () => {
  it('answers 401 without the Authorization header, and sends nothing', async () => {
    const { GET } = await load()
    expect((await call(GET)).status).toBe(401)
    expect(outbox.flushStale).not.toHaveBeenCalled()
  })

  it('sends the stale emails for Bearer <CRON_SECRET> and returns the counts', async () => {
    const { GET } = await load()
    const response = await call(GET, 'Bearer local-cron')
    expect(response.status).toBe(200)
    expect(await response.json()).toStrictEqual({ sent: 2, failed: 1 })
    expect(outbox.flushStale).toHaveBeenCalledTimes(1)
  })

  /* Beyond the task's cases */
  // (a header's surrounding whitespace is trimmed by the Headers API itself, as over HTTP)
  it.each(['Bearer wrong', 'local-cron', 'bearer local-cron', 'Bearer  local-cron', 'Bearer local-cronx'])('answers 401 to %j', async (header) => {
    const { GET } = await load()
    expect((await call(GET, header)).status).toBe(401)
    expect(outbox.flushStale).not.toHaveBeenCalled()
  })

  it('reports a failure and answers 500', async () => {
    const { GET, reportError } = await load()
    const failure = new Error('database down')
    outbox.flushStale.mockRejectedValue(failure)
    expect((await call(GET, 'Bearer local-cron')).status).toBe(500)
    expect(reportError).toHaveBeenCalledWith(failure, { level: 'error', tags: { alert: 'cron' } })
  })
})

describe('the notices, after the stale emails', () => {
  it('are tried again on every run, and only for the cron', async () => {
    const { GET } = await load()
    await call(GET)
    expect(announce.retryNotices).not.toHaveBeenCalled()
    await call(GET, 'Bearer local-cron')
    expect(announce.retryNotices).toHaveBeenCalledTimes(1)
    expect(outbox.flushStale.mock.invocationCallOrder[0]).toBeLessThan(announce.retryNotices.mock.invocationCallOrder[0])
  })

  it('a failure is reported; the answer stays, and the talent email still goes', async () => {
    flag.open = true
    const { GET, reportError } = await load()
    const failure = new Error('notices down')
    announce.retryNotices.mockRejectedValue(failure)
    const response = await call(GET, 'Bearer local-cron')
    expect(await response.json()).toStrictEqual({ sent: 2, failed: 1 })
    expect(reportError).toHaveBeenCalledWith(failure, { level: 'error', tags: { alert: 'cron' } })
    expect(talent.sendTalentOpen).toHaveBeenCalledTimes(1)
  })
})

/* A-27, spec §10.7 */
describe('the talent email, after the stale ones', () => {
  it('the form closed: not touched', async () => {
    const { GET } = await load()
    expect((await call(GET, 'Bearer local-cron')).status).toBe(200)
    expect(talent.sendTalentOpen).not.toHaveBeenCalled()
  })

  it('the form open: runs once the stale emails are done, and only for the cron', async () => {
    flag.open = true
    const { GET } = await load()
    expect((await call(GET)).status).toBe(401)
    expect(talent.sendTalentOpen).not.toHaveBeenCalled()

    let staleDone = false
    outbox.flushStale.mockImplementation(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
      staleDone = true
      return { sent: 2, failed: 1 }
    })
    talent.sendTalentOpen.mockImplementation(async () => expect(staleDone).toBe(true))
    const response = await call(GET, 'Bearer local-cron')
    expect(await response.json()).toStrictEqual({ sent: 2, failed: 1 })
    expect(talent.sendTalentOpen).toHaveBeenCalledTimes(1)
  })

  it('a failure is reported, and the answer is still the stale emails counts', async () => {
    flag.open = true
    const { GET, reportError } = await load()
    const failure = new Error('talent part down')
    talent.sendTalentOpen.mockRejectedValue(failure)
    const response = await call(GET, 'Bearer local-cron')
    expect(response.status).toBe(200)
    expect(await response.json()).toStrictEqual({ sent: 2, failed: 1 })
    expect(reportError).toHaveBeenCalledWith(failure, { level: 'error', tags: { alert: 'cron' } })
  })
})
