// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

import { visitorIp, visitorFetch, visitorNetwork } from '@/lib/auth/visitor'

const URL_ = 'https://project.supabase.co'
const ANON = 'anon-key'
const SECRET = 'sb_secret_for-tests'
const from = (headers: Record<string, string>) => new Headers(headers)
const vercel = (ip: string) => from({ 'x-vercel-forwarded-for': ip })

let sent: { url: string; headers: Headers; init?: RequestInit }[]
beforeEach(() => {
  sent = []
  vi.stubEnv('SUPABASE_SECRET_KEY', SECRET)
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: input instanceof Request ? input.url : String(input), headers: new Headers(init?.headers), init })
    return new Response('{}')
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('visitorIp', () => {
  it('reads the address Vercel saw', () => {
    expect(visitorIp(vercel('203.0.113.9'))).toBe('203.0.113.9')
    expect(visitorIp(vercel('2001:db8::1'))).toBe('2001:db8::1')
    expect(visitorIp(from({ 'x-real-ip': '203.0.113.9' }))).toBe('203.0.113.9')
  })

  it('never takes the visitor’s word for it: X-Forwarded-For and Sb-Forwarded-For are ignored', () => {
    expect(visitorIp(from({ 'x-forwarded-for': '198.51.100.7', 'sb-forwarded-for': '198.51.100.7' }))).toBeNull()
    expect(visitorIp(from({ 'x-forwarded-for': '198.51.100.7', 'x-vercel-forwarded-for': '203.0.113.9' }))).toBe('203.0.113.9')
  })

  it('answers null for anything that is not an address', () => {
    for (const bad of ['', 'unknown', '203.0.113', '203.0.113.9\u00a0x']) expect(visitorIp(vercel(bad)), bad).toBeNull()
  })
})

describe('visitorNetwork', () => {
  it('is the address itself for IPv4, and the first half for IPv6 (one home or phone has the rest to itself)', () => {
    expect(visitorNetwork('203.0.113.9')).toBe('203.0.113.9')
    expect(visitorNetwork('::ffff:203.0.113.9')).toBe('203.0.113.9')
    expect(visitorNetwork('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2')
    expect(visitorNetwork('2001:0DB8:1:2::1')).toBe('2001:db8:1:2')
    expect(visitorNetwork('2001:db8::1')).toBe('2001:db8:0:0')
  })
})

/* Supabase Auth's limits are per IP address. Without this every visitor shares the site's own. */
describe('visitorFetch', () => {
  const call = (path: string, authorization = `Bearer ${ANON}`, headers = vercel('203.0.113.9')) =>
    visitorFetch(URL_, ANON, headers)(`${URL_}${path}`, { method: 'POST', body: '{}', headers: { apikey: ANON, Authorization: authorization, 'X-Client-Info': 'x' } })

  it('gives Supabase Auth the visitor’s address, with the secret key it asks for', async () => {
    for (const path of ['/auth/v1/otp', '/auth/v1/verify', '/auth/v1/token?grant_type=refresh_token']) await call(path)
    expect(sent).toHaveLength(3)
    for (const { headers, init } of sent) {
      expect(headers.get('sb-forwarded-for')).toBe('203.0.113.9')
      expect(headers.get('apikey')).toBe(SECRET)
      expect(headers.get('authorization')).toBe(`Bearer ${SECRET}`)
      expect(headers.get('x-client-info')).toBe('x')
      expect(init).toMatchObject({ method: 'POST', body: '{}' })
    }
  })

  it('keeps a signed-in person’s own token', async () => {
    await call('/auth/v1/user', 'Bearer their-token')
    expect(sent[0].headers.get('authorization')).toBe('Bearer their-token')
    expect(sent[0].headers.get('apikey')).toBe(SECRET)
  })

  // the secret key goes past row-level security
  it('never sends the secret key anywhere but Supabase Auth', async () => {
    const paths = ['/rest/v1/profiles', '/storage/v1/object/x', '/rest/v1/auth/v1/verify', '/auth/v1/../../rest/v1/profiles']
    for (const path of paths) await call(path)
    const elsewhere = visitorFetch(URL_, ANON, vercel('203.0.113.9'))
    await elsewhere('https://project.supabase.co.evil.example/auth/v1/verify', { headers: { apikey: ANON } })
    expect(sent).toHaveLength(paths.length + 1)
    for (const { url, headers } of sent) {
      expect(headers.get('apikey'), url).toBe(ANON)
      expect([...headers.values()].join(), url).not.toContain(SECRET)
      expect(headers.has('sb-forwarded-for'), url).toBe(false)
    }
  })

  it.each([
    ['without the secret key', '', vercel('203.0.113.9')],
    ['with an old-style key, which Supabase does not accept here', 'eyJhbGciOi.service.role', vercel('203.0.113.9')],
    ['without an address', SECRET, from({})],
  ])('%s: signs in as before', async (_, key, headers) => {
    vi.stubEnv('SUPABASE_SECRET_KEY', key)
    await call('/auth/v1/verify', undefined, headers)
    expect(sent[0].headers.get('apikey')).toBe(ANON)
    expect(sent[0].headers.get('authorization')).toBe(`Bearer ${ANON}`)
    expect(sent[0].headers.has('sb-forwarded-for')).toBe(false)
  })
})
