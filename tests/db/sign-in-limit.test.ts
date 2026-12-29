// The site's own limit on sign-in code attempts, per visitor (spec §7.1), against local Supabase: the action, the
// counting and Supabase Auth are real; only the request's address is set by the test.
import { randomInt, randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { pgAdmin } from './helpers'

const request = vi.hoisted(() => ({ ip: null as string | null }))
vi.mock('next/headers', () => ({
  cookies: async () => ({ getAll: () => [], set: () => {} }),
  headers: async () => new Headers(request.ip ? { 'x-vercel-forwarded-for': request.ip } : {}),
}))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))

import { redirect } from 'next/navigation'
import { verifyCode } from '@/app/sign-in/actions'
import { supabaseProdService } from '@/lib/db/prod'

const users: string[] = []
async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pgAdmin()
  try {
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

/** someone with a code to enter, straight from Supabase Auth: no email is sent */
async function waitingForCode() {
  const email = `limit-${randomUUID()}@test.local`
  const { admin } = supabaseProdService().auth
  const created = await admin.createUser({ email, email_confirm: true })
  if (created.error) throw created.error
  users.push(created.data.user.id)
  const link = await admin.generateLink({ type: 'magiclink', email })
  if (link.error) throw link.error
  const code = link.data.properties.email_otp
  return { email, code, wrong: code === '000000' ? '000001' : '000000' }
}
const newIp = () => `10.${randomInt(256)}.${randomInt(256)}.${randomInt(1, 255)}`
const WRONG = { ok: false, reason: 'expired' } // Supabase's one answer to a wrong or an expired code
const BLOCKED = { ok: false, reason: 'too_many' }

beforeEach(() => {
  vi.clearAllMocks()
  request.ip = newIp()
})
afterAll(async () => {
  await query('delete from auth.users where id = any($1)', [users])
})

describe('code attempts', () => {
  it('five wrong codes for an address, then even the right one has to wait; after ten minutes it signs in', async () => {
    const { email, code, wrong } = await waitingForCode()
    for (let n = 1; n <= 5; n++) expect(await verifyCode(email, wrong), String(n)).toStrictEqual(WRONG)
    expect(await verifyCode(email, code)).toStrictEqual(BLOCKED)
    expect(await verifyCode(` ${email.toUpperCase()} `, code)).toStrictEqual(BLOCKED)
    expect(redirect).not.toHaveBeenCalled()
    await query("update sign_in_attempts set created_at = created_at - interval '10 minutes'")
    await verifyCode(email, code)
    expect(redirect).toHaveBeenCalledTimes(1)
  })

  it('one visitor’s wrong codes never lock the address’s owner out', async () => {
    const { email, code, wrong } = await waitingForCode()
    for (let n = 1; n <= 6; n++) await verifyCode(email, wrong)
    request.ip = newIp()
    await verifyCode(email, code)
    expect(redirect).toHaveBeenCalledTimes(1)
  })

  it('attempts sent at the same moment are all counted', async () => {
    const { email, wrong } = await waitingForCode()
    const answers = await Promise.all(Array.from({ length: 12 }, () => verifyCode(email, wrong)))
    expect(answers.filter((a) => a.reason === 'too_many')).toHaveLength(7)
  })

  it('thirty wrong codes from one visitor, whatever the addresses; the next visitor is free', async () => {
    const guess = () => verifyCode(`nobody-${randomUUID()}@test.local`, '000000')
    for (let n = 0; n < 30; n++) expect(await guess()).toStrictEqual(WRONG)
    expect(await guess()).toStrictEqual(BLOCKED)
    request.ip = newIp()
    expect(await guess()).toStrictEqual(WRONG)
  })

  // a lecture hall signs in from one address
  it('a right code uses up nothing', async () => {
    const count = async () => (await query<{ n: number }>('select count(*)::int as n from sign_in_attempts'))[0].n
    const before = await count()
    for (let n = 0; n < 3; n++) {
      const { email, code } = await waitingForCode()
      await verifyCode(email, code)
    }
    expect(redirect).toHaveBeenCalledTimes(3)
    expect(await count()).toBeLessThanOrEqual(before)
  })

  it('without an address to go by, attempts are still counted for each email', async () => {
    request.ip = null
    const { email, code, wrong } = await waitingForCode()
    for (let n = 1; n <= 5; n++) expect(await verifyCode(email, wrong)).toStrictEqual(WRONG)
    expect(await verifyCode(email, code)).toStrictEqual(BLOCKED)
  })

  it('keeps no address and no email, only keyed hashes', async () => {
    const email = `private-${randomUUID()}@test.local`
    await verifyCode(email, '000000')
    const rows = await query<Record<string, unknown>>('select * from sign_in_attempts')
    expect(rows.length).toBeGreaterThan(0)
    expect(JSON.stringify(rows)).not.toContain(email)
    expect(JSON.stringify(rows)).not.toContain(request.ip)
    for (const row of rows) for (const value of [row.visitor, row.address]) if (value !== null) expect(value).toMatch(/^[0-9a-f]{64}$/)
  })
})
