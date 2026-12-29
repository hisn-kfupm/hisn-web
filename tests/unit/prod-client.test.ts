// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

/* The session client's requests to Supabase Auth carry the visitor's address; its reads of the database never carry the secret key */
vi.mock('server-only', () => ({}))
vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
  headers: async () => new Headers({ 'x-vercel-forwarded-for': '203.0.113.9' }),
}))
vi.mock('@/lib/env', () => ({
  serverEnv: () => ({ NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon-key', SUPABASE_SERVICE_ROLE_KEY: 'service-key' }),
}))

import { supabaseProdServer } from '@/lib/db/prod'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('supabaseProdServer', () => {
  it('forwards the visitor to Supabase Auth, and reads the database with the public key', async () => {
    vi.stubEnv('SUPABASE_SECRET_KEY', 'sb_secret_for-tests')
    const sent: { path: string; headers: Headers }[] = []
    vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
      sent.push({ path: new URL(input instanceof Request ? input.url : input).pathname, headers: new Headers(init?.headers) })
      return Response.json({})
    })
    const db = await supabaseProdServer()
    await db.auth.signInWithOtp({ email: 'a@test.local' })
    await db.auth.verifyOtp({ email: 'a@test.local', token: '123456', type: 'email' })
    await db.from('events').select('id')
    expect(sent.map(({ path, headers }) => [path, headers.get('sb-forwarded-for'), headers.get('apikey')])).toStrictEqual([
      ['/auth/v1/otp', '203.0.113.9', 'sb_secret_for-tests'],
      ['/auth/v1/verify', '203.0.113.9', 'sb_secret_for-tests'],
      ['/rest/v1/events', null, 'anon-key'],
    ])
  })
})
