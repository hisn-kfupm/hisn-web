// A-27 (spec §10.7): the cron queues and sends "your talent form is open". The route, the outbox, the templates and the
// database are real; sending is watched, and the flag is a switch.
import { render } from '@react-email/render'
import type pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRegistration, createEvent, createUser, pgAdmin } from './helpers'

const flag = vi.hoisted(() => ({ open: true }))
vi.mock('@/lib/config/flags', () => ({
  get TALENT_FORM_OPEN() {
    return flag.open
  },
}))
const send = vi.hoisted(() => ({ sendEmail: vi.fn(), sendBatch: vi.fn() }))
vi.mock('@/lib/email/send', () => send)
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))
// The cron's first part sends every stale row in the shared database, other test files' included, and they run at the
// same time. Here it sends one test's own row, through the real outbox; tests/db/outbox.test.ts covers the real one.
const stale = vi.hoisted(() => ({ registrations: [] as number[] }))
vi.mock('@/lib/email/outbox', async (original) => {
  const outbox = await original<typeof import('@/lib/email/outbox')>()
  return {
    ...outbox,
    flushStale: vi.fn(async () => {
      await outbox.flushOutboxFor(stale.registrations)
      return { sent: stale.registrations.length, failed: 0 }
    }),
  }
})

import { GET } from '@/app/api/cron/flush-email/route'
import { flushOutboxFor } from '@/lib/email/outbox'
import type { OutgoingEmail } from '@/lib/email/send'
import { t } from '@/lib/i18n/t'
import { reportError } from '@/lib/monitoring/report'

const SITE_URL = process.env.SITE_URL!
let db: pg.Client
const users: string[] = []
const events: number[] = []

/** a new person who attended an event that has ended */
async function attendee(locale: 'ar' | 'en' = 'ar') {
  const user = await createUser()
  users.push(user.id)
  await db.query('update profiles set locale = $2 where id = $1', [user.id, locale])
  const eventId = await createEvent({ startsIn: '-1 day' })
  events.push(eventId)
  const registrationId = await addRegistration(user.id, eventId)
  await db.query("update registrations set attended_at = now(), attended_via = 'manual' where id = $1", [registrationId])
  return { ...user, eventId, registrationId }
}

const queue = (client: pg.Client = db) => client.query<{ id: string }>('select queue_talent_open(100000) as id').then(({ rows }) => rows.map((row) => Number(row.id)))
const rowsOf = async (email: string) =>
  (await db.query<{ kind: string; status: string; error: string | null }>('select kind, status, error from email_deliveries where email = $1 order by id', [email])).rows
const sentTo = (address: string) => send.sendEmail.mock.calls.map(([m]) => m as OutgoingEmail).filter((m) => m.to === address)
const cron = () => GET(new Request('http://localhost:3000/api/cron/flush-email', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }))

beforeAll(async () => {
  db = await pgAdmin()
})
beforeEach(() => {
  vi.clearAllMocks()
  flag.open = true
  stale.registrations = []
  send.sendEmail.mockResolvedValue({ id: 'msg' })
})
afterAll(async () => {
  // only this file queues this kind, for its own people and for any attendee another file left behind
  await db.query("delete from email_deliveries where kind = 'talent_open' or event_id = any($1)", [events])
  await db.query('delete from events where id = any($1)', [events])
  await db.query('delete from auth.users where id = any($1)', [users])
  await db.end()
})

describe('the cron, for the talent email', () => {
  it('the form closed: nothing is queued or sent', async () => {
    flag.open = false
    const person = await attendee()
    expect((await cron()).status).toBe(200)
    expect(await rowsOf(person.email)).toEqual([])
    expect(sentTo(person.email)).toEqual([])
  })

  it.each(['ar', 'en'] as const)("the form open: queued and sent in the same run, in the person's language (%s), and once", async (locale) => {
    const person = await attendee(locale)
    expect((await cron()).status).toBe(200)
    expect(await rowsOf(person.email)).toEqual([{ kind: 'talent_open', status: 'sent', error: null }])

    const [email, ...more] = sentTo(person.email)
    expect(more).toEqual([])
    const html = await render(email.react)
    expect(html).toContain(`href="${SITE_URL}/${locale}/talent"`)
    expect(html).toContain(`lang="${locale}"`)
    expect(email.subject).toBe(t(locale, 'email.talent_open.subject', { title: 'فعالية تجريبية' }))
    // not an announcement: no unsubscribe header; no calendar file or QR of an event that is over
    expect(email.headers).toBeUndefined()
    expect(email.attachments).toBeUndefined()

    await cron()
    expect(sentTo(person.email)).toHaveLength(1)
    expect(reportError).not.toHaveBeenCalled()
  })

  it('a failure in the talent part is reported and leaves the other emails sent', async () => {
    const other = await attendee()
    await db.query("insert into email_deliveries (event_id, registration_id, kind, email, locale) values ($1, $2, 'confirmation', $3, 'ar')", [other.eventId, other.registrationId, other.email])
    stale.registrations = [other.registrationId]
    const { supabaseProdService } = await import('@/lib/db/prod')
    const client = supabaseProdService()
    const rpc = vi.spyOn(Object.getPrototypeOf(client), 'rpc').mockResolvedValue({ data: null, error: new Error('talent part down') })
    try {
      const response = await cron()
      expect(rpc).toHaveBeenCalledWith('queue_talent_open', { p_limit: 100 })
      expect(response.status).toBe(200)
      expect(await response.json()).toEqual({ sent: 1, failed: 0 })
    } finally {
      rpc.mockRestore()
    }
    expect(await rowsOf(other.email)).toEqual([{ kind: 'confirmation', status: 'sent', error: null }])
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'talent part down' }), { level: 'error', tags: { alert: 'cron' } })
  })
})

describe('between queueing and sending', () => {
  it.each([
    ['submitted', null],
    ['withdrawn', new Date()],
  ])('%s: the row is skipped and nothing is sent; someone else in the run still gets theirs', async (_what, withdrawnAt) => {
    const person = await attendee()
    const other = await attendee()
    const ids = await queue()
    expect(ids).toEqual(expect.arrayContaining([person.registrationId, other.registrationId]))
    await db.query('insert into talent_submission_log (user_id, submitted_at, withdrawn_at) values ($1, now(), $2)', [person.id, withdrawnAt])
    await flushOutboxFor([person.registrationId, other.registrationId])
    expect(sentTo(person.email)).toEqual([])
    expect(await rowsOf(person.email)).toEqual([{ kind: 'talent_open', status: 'skipped', error: null }])
    expect(await rowsOf(other.email)).toEqual([{ kind: 'talent_open', status: 'sent', error: null }])
  })

  it('a log row holds back only this email: a confirmation still goes out', async () => {
    const person = await attendee()
    await db.query('insert into talent_submission_log (user_id, submitted_at) values ($1, now())', [person.id])
    await db.query("insert into email_deliveries (event_id, registration_id, kind, email, locale) values ($1, $2, 'confirmation', $3, 'ar')", [person.eventId, person.registrationId, person.email])
    await flushOutboxFor([person.registrationId])
    expect(await rowsOf(person.email)).toEqual([{ kind: 'confirmation', status: 'sent', error: null }])
  })
})

it('two runs at the same time: one row, and neither fails', async () => {
  const person = await attendee()
  const [first, second] = [await pgAdmin(), await pgAdmin()]
  try {
    await first.query('begin')
    expect(await queue(first)).toContain(person.registrationId)
    // the second run starts before the first commits, so it can't see the first one's row
    const { pid } = (await second.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]
    const waiting = queue(second)
    await vi.waitFor(async () => {
      const { rows } = await db.query('select 1 from pg_stat_activity where pid = $1 and wait_event_type = $2', [pid, 'Lock'])
      expect(rows).toHaveLength(1)
    }, 10_000)
    await first.query('commit')
    expect(await waiting).not.toContain(person.registrationId)
  } finally {
    await first.end()
    await second.end()
  }
  expect(await rowsOf(person.email)).toEqual([{ kind: 'talent_open', status: 'queued', error: null }])
})
