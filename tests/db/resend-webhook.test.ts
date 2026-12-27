import { randomBytes, randomUUID } from 'node:crypto'
import { Webhook } from 'svix'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUser, pgAdmin } from './helpers'

// serverEnv() is read once, so the secret is set before anything reads it. Made for this run; never a real one.
const secret = `whsec_${randomBytes(24).toString('base64')}`
vi.stubEnv('RESEND_WEBHOOK_SECRET', secret)

import { POST } from '@/app/api/webhooks/resend/route'
import { announcementAudience } from '@/lib/email/audience'
import type { ResendEvent } from '@/lib/email/webhook'

async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pgAdmin()
  try {
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

// x@test.local is the task's example address; every other address is new for its test
const EXAMPLE = 'x@test.local'
const made: string[] = [EXAMPLE]
const fresh = (what: string) => {
  const email = `${what}-${randomUUID()}@test.local`
  made.push(email)
  return email
}
async function clean(emails: string[]) {
  await query('delete from email_unsubscribes where email = any($1)', [emails])
  await query('delete from auth.users where lower(trim(email)) = any($1)', [emails])
}

const rowsFor = (email: string) => query<{ email: string; source: string }>('select email, source from email_unsubscribes where email = $1', [email])
const optInOf = async (id: string) => (await query<{ announcements_opt_in: boolean }>('select announcements_opt_in from profiles where id = $1', [id]))[0].announcements_opt_in
async function optedIn(email: string) {
  const user = await createUser({ email })
  await query('update profiles set announcements_opt_in = true where id = $1', [user.id])
  return user
}

const bounce = (email: string): ResendEvent => ({ type: 'email.bounced', data: { to: [email], bounce: { type: 'Permanent' } } })
const complaint = (email: string): ResendEvent => ({ type: 'email.complained', data: { to: [email] } })

/** a delivery signed the way Resend signs it (Svix); `sent` is the body actually sent, when it differs */
function deliver(event: ResendEvent, { id = `msg_${randomUUID()}`, sent }: { id?: string; sent?: ResendEvent } = {}) {
  const at = new Date()
  const body = JSON.stringify(event)
  return POST(
    new Request('http://localhost/api/webhooks/resend', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'svix-id': id,
        'svix-timestamp': String(Math.floor(at.getTime() / 1000)),
        'svix-signature': new Webhook(secret).sign(id, at, body),
      },
      body: sent ? JSON.stringify(sent) : body,
    }),
  )
}

beforeEach(() => clean([EXAMPLE]))
afterAll(() => clean(made))

/* A-18, spec §10.2 */
describe('POST /api/webhooks/resend', () => {
  it('a bad signature is 400 and writes nothing', async () => {
    expect((await deliver(bounce(fresh('signed')), { sent: bounce(EXAMPLE) })).status).toBe(400)
    expect(await rowsFor(EXAMPLE)).toStrictEqual([])
  })

  it('a permanent bounce is recorded, and the address leaves the audience', async () => {
    await optedIn(EXAMPLE)
    expect((await announcementAudience()).map((r) => r.email)).toContain(EXAMPLE)
    expect((await deliver(bounce(EXAMPLE))).status).toBe(200)
    expect(await rowsFor(EXAMPLE)).toStrictEqual([{ email: EXAMPLE, source: 'bounce' }])
    expect((await announcementAudience()).map((r) => r.email)).not.toContain(EXAMPLE)
  })

  it('the same event delivered twice: 200 both times, one row', async () => {
    const email = fresh('twice')
    const id = `msg_${randomUUID()}`
    expect((await deliver(bounce(email), { id })).status).toBe(200)
    expect((await deliver(bounce(email), { id })).status).toBe(200)
    expect(await rowsFor(email)).toStrictEqual([{ email, source: 'bounce' }])
  })

  it('a bounce replaces an earlier unsubscribe’s source, so the talent email skips the address', async () => {
    const email = fresh('link')
    await query("insert into email_unsubscribes (email, source) values ($1, 'link')", [email])
    expect((await deliver(bounce(email))).status).toBe(200)
    expect(await rowsFor(email)).toStrictEqual([{ email, source: 'bounce' }])
  })

  it('a complaint turns off the profile’s announcements', async () => {
    const email = fresh('complaint')
    const user = await optedIn(email)
    expect((await deliver(complaint(email))).status).toBe(200)
    expect(await rowsFor(email)).toStrictEqual([{ email, source: 'complaint' }])
    expect(await optInOf(user.id)).toBe(false)
  })
})
