// @vitest-environment node
import { randomBytes } from 'node:crypto'
import { Webhook } from 'svix'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { suppressionFor } from '@/lib/email/webhook'

vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/db/prod', () => ({ supabaseProdService: () => db }))
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))

/* A-18, spec §10.2 */
describe('suppressionFor', () => {
  it('a permanent bounce suppresses the normalized address', () => {
    expect(suppressionFor({ type: 'email.bounced', data: { to: ['A@x.com'], bounce: { type: 'Permanent' } } })).toStrictEqual({ emails: ['a@x.com'], source: 'bounce' })
  })

  it('a transient bounce does nothing', () => {
    expect(suppressionFor({ type: 'email.bounced', data: { to: ['A@x.com'], bounce: { type: 'Transient' } } })).toBeNull()
  })

  it('a complaint suppresses the address', () => {
    expect(suppressionFor({ type: 'email.complained', data: { to: ['b@x.com'] } })).toStrictEqual({ emails: ['b@x.com'], source: 'complaint' })
  })

  it('any other event does nothing', () => {
    expect(suppressionFor({ type: 'email.delivered', data: { to: ['c@x.com'] } })).toBeNull()
  })

  /* Beyond the task's cases */
  it('a bounce of an unknown kind does nothing: permanent bounces only', () => {
    expect(suppressionFor({ type: 'email.bounced', data: { to: ['a@x.com'] } })).toBeNull()
    expect(suppressionFor({ type: 'email.bounced', data: { to: ['a@x.com'], bounce: { type: 'Undetermined' } } })).toBeNull()
  })
})

describe('POST /api/webhooks/resend', () => {
  // made for this run; never a real one
  const secret = `whsec_${randomBytes(24).toString('base64')}`
  const ENV = {
    NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54321',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
    TOKEN_SECRET: 'local-test-secret-0123456789abcdef0123',
    EMAIL_TRANSPORT: 'smtp',
    SITE_URL: 'http://localhost:3000',
    CRON_SECRET: 'local-cron',
    RESEND_WEBHOOK_SECRET: secret,
  }

  async function load(env: Record<string, string> = ENV) {
    vi.resetModules()
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value)
    const { reportError } = await import('@/lib/monitoring/report')
    return { POST: (await import('@/app/api/webhooks/resend/route')).POST, reportError }
  }

  const signed = (event: unknown, at = new Date()) => {
    const body = JSON.stringify(event)
    return new Request('http://localhost:3000/api/webhooks/resend', {
      method: 'POST',
      headers: { 'svix-id': 'msg_1', 'svix-timestamp': String(Math.floor(at.getTime() / 1000)), 'svix-signature': new Webhook(secret).sign('msg_1', at, body) },
      body,
    })
  }
  const complaint = { type: 'email.complained', data: { to: ['b@x.com'] } }

  beforeEach(() => {
    vi.clearAllMocks()
    db.rpc.mockResolvedValue({ error: null })
  })
  afterEach(() => vi.unstubAllEnvs())

  it('no signature headers, or an old signed request replayed, is 400 and writes nothing', async () => {
    const { POST } = await load()
    expect((await POST(new Request('http://localhost:3000/api/webhooks/resend', { method: 'POST', body: JSON.stringify(complaint) }))).status).toBe(400)
    expect((await POST(signed(complaint, new Date(Date.now() - 60 * 60 * 1000)))).status).toBe(400)
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('an event with nothing to suppress is 200 and writes nothing, so Resend does not send it again', async () => {
    const { POST } = await load()
    expect((await POST(signed({ type: 'email.delivered', data: { to: ['c@x.com'] } }))).status).toBe(200)
    expect((await POST(signed({ type: 'contact.created', data: { email: 'c@x.com' } }))).status).toBe(200)
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('a database error is reported without the address and answers 500, so Resend tries again', async () => {
    const { POST, reportError } = await load()
    db.rpc.mockResolvedValue({ error: { message: 'database down' } })
    expect((await POST(signed(complaint))).status).toBe(500)
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(String(vi.mocked(reportError).mock.calls[0][0])).not.toContain('b@x.com')
  })

  it('without the secret nothing can be verified: reported, 500, nothing written', async () => {
    const { POST, reportError } = await load({ ...ENV, RESEND_WEBHOOK_SECRET: '' })
    expect((await POST(signed(complaint))).status).toBe(500)
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(db.rpc).not.toHaveBeenCalled()
  })
})
