// A-27 (spec §10.7): the cron queues and sends "your talent form is open", and tries a temporary failure again. The
// route, the templates and the database are real; sending is watched, and the flag is a switch.
import { render } from '@react-email/render'
import type pg from 'pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRegistration, createEvent, createUser, pgAdmin } from './helpers'

const flag = vi.hoisted(() => ({ open: true }))
vi.mock('@/lib/config/flags', () => ({
  get TALENT_FORM_OPEN() {
    return flag.open
  },
}))
const send = vi.hoisted(() => ({ sendEmail: vi.fn() }))
vi.mock('@/lib/email/send', async (original) => ({ ...(await original<typeof import('@/lib/email/send')>()), sendEmail: send.sendEmail }))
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
import { supabaseProdService } from '@/lib/db/prod'
import { SendError, type OutgoingEmail } from '@/lib/email/send'
import { t } from '@/lib/i18n/t'
import { reportError } from '@/lib/monitoring/report'

const SITE_URL = process.env.SITE_URL!
let db: pg.Client
const users: string[] = []
const events: number[] = []

type Person = { id: string; email: string; eventId: number; registrationId: number }

/** a new person who attended an event that has ended */
async function attendee(locale: 'ar' | 'en' = 'ar'): Promise<Person> {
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
/** the person's one talent row */
async function row(email: string) {
  const { rows } = await db.query<{ status: string; attempts: number; error: string | null; provider_message_id: string | null }>(
    "select status, attempts, error, provider_message_id from email_deliveries where email = $1 and kind = 'talent_open'",
    [email],
  )
  expect(rows).toHaveLength(1)
  return rows[0]
}
/** the calls that tried to send to this address */
const tries = (address: string) => send.sendEmail.mock.calls.filter(([m]) => (m as OutgoingEmail).to === address) as [OutgoingEmail, string][]
const sentTo = (address: string) => tries(address).map(([m]) => m)
const cron = () => GET(new Request('http://localhost:3000/api/cron/flush-email', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }))
/** the cron `after` this long since these people's rows were queued: the rows are moved back in time instead of waiting */
async function runAt(after: string, ...people: Person[]) {
  await db.query(
    `update email_deliveries set created_at = now() - $2::interval, attempted_at = attempted_at + (now() - $2::interval - created_at)
      where kind = 'talent_open' and email = any($1)`,
    [people.map((person) => person.email), after],
  )
  expect((await cron()).status).toBe(200)
}
/** when the attempts are due, after queueing */
const FIRST = '10 minutes'
const SECOND = '2 hours'
const THIRD = '12 hours'
/** from now on, sending to this person throws each of these in turn, then works */
function failFor(person: Person, ...errors: Error[]) {
  send.sendEmail.mockImplementation(async (m: OutgoingEmail) => {
    const error = m.to === person.email ? errors.shift() : undefined
    if (error) throw error
    return { id: 'msg' }
  })
}
const outage = () => new SendError('Resend: try again later', 'internal_server_error')

beforeAll(async () => {
  db = await pgAdmin()
})
beforeEach(() => {
  vi.clearAllMocks()
  flag.open = true
  stale.registrations = []
  send.sendEmail.mockReset().mockResolvedValue({ id: 'msg' })
})
afterEach(() => {
  vi.unstubAllEnvs()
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

  it.each(['ar', 'en'] as const)("the form open: queued, then sent by the next run, in the person's language (%s), and once", async (locale) => {
    const person = await attendee(locale)
    await cron()
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 0 })
    expect(sentTo(person.email)).toEqual([])
    await runAt(FIRST, person)
    expect(await row(person.email)).toEqual({ status: 'sent', attempts: 1, error: null, provider_message_id: 'msg' })

    const [email, ...more] = sentTo(person.email)
    expect(more).toEqual([])
    const html = await render(email.react)
    expect(html).toContain(`href="${SITE_URL}/${locale}/talent"`)
    expect(html).toContain(`lang="${locale}"`)
    expect(email.subject).toBe(t(locale, 'email.talent_open.subject', { title: 'فعالية تجريبية' }))
    // not an announcement: no unsubscribe header; no calendar file or QR of an event that is over
    expect(email.headers).toBeUndefined()
    expect(email.attachments).toBeUndefined()

    await runAt(SECOND, person)
    expect(sentTo(person.email)).toHaveLength(1)
    expect(reportError).not.toHaveBeenCalled()
  })

  it('while SITE_LOCALES hides English: Arabic, with the Arabic link, for someone whose language is English', async () => {
    vi.stubEnv('SITE_LOCALES', 'ar')
    const person = await attendee('en')
    await cron()
    await runAt(FIRST, person)
    const [email] = sentTo(person.email)
    const html = await render(email.react)
    expect(email.subject).toBe(t('ar', 'email.talent_open.subject', { title: 'فعالية تجريبية' }))
    expect(html).toContain('dir="rtl"')
    expect(html).not.toContain('dir="ltr"')
    expect(html).toContain(t('ar', 'email.talent_open.next'))
    expect(html).toContain(`href="${SITE_URL}/ar/talent"`)
    expect(html).not.toContain('/en/')
  })

  it('a failure in the talent part is reported and leaves the other emails sent', async () => {
    const other = await attendee()
    await db.query("insert into email_deliveries (event_id, registration_id, kind, email, locale) values ($1, $2, 'confirmation', $3, 'ar')", [other.eventId, other.registrationId, other.email])
    stale.registrations = [other.registrationId]
    // only the talent part: the other emails' functions are asked too
    const prototype = Object.getPrototypeOf(supabaseProdService())
    const real = prototype.rpc
    const rpc = vi.spyOn(prototype, 'rpc').mockImplementation(function (this: unknown, ...args: unknown[]) {
      return args[0] === 'queue_talent_open' ? Promise.resolve({ data: null, error: new Error('talent part down') }) : real.apply(this, args)
    })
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
    expect(await queue()).toEqual(expect.arrayContaining([person.registrationId, other.registrationId]))
    await db.query('insert into talent_submission_log (user_id, submitted_at, withdrawn_at) values ($1, now(), $2)', [person.id, withdrawnAt])
    await runAt(FIRST, person, other)
    expect(sentTo(person.email)).toEqual([])
    expect(await row(person.email)).toMatchObject({ status: 'skipped' })
    expect(await row(other.email)).toMatchObject({ status: 'sent' })
  })
})

describe('a failed send', () => {
  const temporary: [string, Error][] = [
    ...['rate_limit_exceeded', 'daily_quota_exceeded', 'monthly_quota_exceeded', 'internal_server_error', 'application_error', 'concurrent_idempotent_requests'].map(
      (code): [string, Error] => [`Resend answers ${code}`, new SendError(`Resend: ${code}`, code)],
    ),
    ['the database does not answer', Object.assign(new Error('TypeError: fetch failed'), { code: '' })],
    ['the database has no connection left', Object.assign(new Error('too many clients'), { code: '53300' })],
  ]
  it.each(temporary)('temporary (%s): sent by the second attempt, under the same key', async (_what, error) => {
    const person = await attendee()
    failFor(person, error)
    await queue()
    await runAt(FIRST, person)
    expect(await row(person.email)).toEqual({ status: 'queued', attempts: 1, error: error.message, provider_message_id: null })
    await runAt(SECOND, person)
    expect(await row(person.email)).toEqual({ status: 'sent', attempts: 2, error: null, provider_message_id: 'msg' })
    const keys = tries(person.email).map(([, key]) => key)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toMatch(/^talent_open-\d+-/)
    expect(keys[1]).toBe(keys[0])

    await runAt(THIRD, person)
    expect(tries(person.email)).toHaveLength(2)
  })

  // a person's later rows never share it, and nor does the same row number in another database
  it('the key is the same at every attempt, and different for each person', async () => {
    const [one, two] = [await attendee(), await attendee()]
    send.sendEmail.mockRejectedValue(outage())
    await queue()
    await runAt(FIRST, one, two)
    await runAt(SECOND, one, two)
    const [a, b] = [one, two].map((person) => tries(person.email).map(([, key]) => key))
    expect(a).toEqual([a[0], a[0]])
    expect(b).toEqual([b[0], b[0]])
    expect(a[0]).not.toBe(b[0])
  })

  it('three attempts at most, then failed for good, and reported', async () => {
    const person = await attendee()
    failFor(person, outage(), outage(), outage())
    await queue()
    await runAt(FIRST, person)
    await runAt(SECOND, person)
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 2 })
    await runAt(THIRD, person)
    expect(await row(person.email)).toMatchObject({ status: 'failed', attempts: 3, error: 'Resend: try again later' })
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'talent email not sent: internal_server_error' }), { level: 'error', tags: { kind: 'talent_open' } })
    await runAt('13 hours', person)
    expect(tries(person.email)).toHaveLength(3)
  })

  it('the attempts come at about 10 minutes, 2 hours and 12 hours after queueing, and at no other run', async () => {
    const person = await attendee()
    send.sendEmail.mockRejectedValue(outage())
    await cron()
    const at: number[] = []
    // the cron every 10 minutes, for 13 hours
    for (let minutes = 10; minutes <= 13 * 60; minutes += 10) {
      const before = tries(person.email).length
      await runAt(`${minutes} minutes`, person)
      if (tries(person.email).length > before) at.push(minutes)
    }
    expect(at).toEqual([10, 120, 720])
  }, 30_000)

  it('a run that comes a little early still makes the first attempt', async () => {
    const person = await attendee()
    await queue()
    await runAt('9 minutes', person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 1 })
  })

  // a run takes 100 rows at most: rows waiting for their next attempt must not use them up
  it('a hundred people waiting for a retry do not hold up someone new, or someone whose retry is due', async () => {
    const waiting = await attendee()
    const retry = await attendee()
    failFor(retry, outage())
    await queue()
    await runAt(FIRST, retry)
    // their third attempt is due in an hour; the second was longer ago than any of the retry's
    const { rows } = await db.query<{ id: string }>(
      `insert into email_deliveries (event_id, registration_id, kind, email, locale, attempts, created_at, attempted_at)
       select $1, $2, 'talent_open', 'waiting-' || n || '@talentopen.local', 'ar', 2, now() - interval '11 hours', now() - interval '9 hours'
         from generate_series(1, 120) n returning id`,
      [waiting.eventId, waiting.registrationId],
    )
    try {
      const person = await attendee()
      await queue()
      await runAt(FIRST, person)
      expect(await row(person.email)).toMatchObject({ status: 'sent' })
      await runAt(SECOND, retry)
      expect(await row(retry.email)).toMatchObject({ status: 'sent', attempts: 2 })
    } finally {
      await db.query('delete from email_deliveries where id = any($1)', [rows.map((r) => r.id)])
    }
  })

  it.each([
    ['a refused address', new SendError('Resend: Invalid `to` field.', 'validation_error')],
    ['a refused key', new SendError('Resend: API key is invalid', 'invalid_api_key')],
    ['a refusal without a name', new SendError('Resend: no email id')],
    ['any other error', new Error('boom')],
  ])('permanent (%s): failed at once, never again', async (_what, error) => {
    const person = await attendee()
    failFor(person, error)
    await queue()
    await runAt(FIRST, person)
    expect(await row(person.email)).toMatchObject({ status: 'failed', attempts: 1, error: error.message })
    await runAt(SECOND, person)
    expect(tries(person.email)).toHaveLength(1)
  })

  it.each(['bounce', 'complaint'])('an address that got a %s since the first attempt: skipped, never sent to', async (source) => {
    const person = await attendee()
    failFor(person, outage())
    await queue()
    await runAt(FIRST, person)
    // the row may hold another spelling than the normalized one in email_unsubscribes
    const spelled = person.email.toUpperCase()
    await db.query('update email_deliveries set email = $2 where email = $1', [person.email, spelled])
    await db.query('select suppress_email($1, $2)', [person.email, source])
    await runAt(SECOND, { ...person, email: spelled })
    expect(await row(spelled)).toMatchObject({ status: 'skipped' })
    expect(tries(person.email)).toHaveLength(1)
    expect(tries(spelled)).toHaveLength(0)
    await db.query('delete from email_unsubscribes where email = $1', [person.email])
  })

  it('an address that only left the announcements is still tried again', async () => {
    const person = await attendee()
    failFor(person, outage())
    await queue()
    await runAt(FIRST, person)
    await db.query("insert into email_unsubscribes (email, source) values ($1, 'link')", [person.email])
    await runAt(SECOND, person)
    expect(await row(person.email)).toMatchObject({ status: 'sent' })
    await db.query('delete from email_unsubscribes where email = $1', [person.email])
  })

  it('submitted since the first attempt: skipped', async () => {
    const person = await attendee()
    failFor(person, outage())
    await queue()
    await runAt(FIRST, person)
    await db.query('insert into talent_submission_log (user_id, submitted_at) values ($1, now())', [person.id])
    await runAt(SECOND, person)
    expect(await row(person.email)).toMatchObject({ status: 'skipped' })
    expect(tries(person.email)).toHaveLength(1)
  })

  it('the form closed since: waits until it opens again', async () => {
    const person = await attendee()
    failFor(person, outage())
    await queue()
    await runAt(FIRST, person)
    flag.open = false
    await runAt(SECOND, person)
    expect(tries(person.email)).toHaveLength(1)
    flag.open = true
    await runAt('3 hours', person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 2 })
  })
})

/* skipped just before the attempt, without giving up on the person: another mark brings the email back */
describe('no valid attendance any more', () => {
  const unmark = (person: Person) => db.query('update registrations set attended_at = null, attended_via = null where id = $1', [person.registrationId])
  const mark = (person: Person) => db.query("update registrations set attended_at = now(), attended_via = 'manual' where id = $1", [person.registrationId])
  const setEvent = (status: string) => (person: Person) => db.query('update events set status = $2 where id = $1', [person.eventId, status])
  const endsIn = (when: string) => (person: Person) => db.query('update events set ends_at = now() + $2::interval where id = $1', [person.eventId, when])
  const setRegistration = (status: string) => async (person: Person) => {
    await db.query('update registrations set status = $2 where id = $1', [person.registrationId, status])
    if (status === 'registered') await mark(person)
  }
  /** another event this person attended, which has ended */
  async function attendAnother(person: Person, title: string): Promise<number> {
    const eventId = await createEvent({ startsIn: '-5 hours' })
    events.push(eventId)
    await db.query('update events set title = $2 where id = $1', [eventId, title])
    const registrationId = await addRegistration(person.id, eventId)
    await mark({ ...person, registrationId })
    return registrationId
  }
  const limited = () => new SendError('Resend: too many requests', 'rate_limit_exceeded')
  const lost = () => new SendError('Resend: Unable to fetch data.', 'application_error')
  const keysOf = (person: Person) => tries(person.email).map(([, key]) => key)

  it.each([
    ['the mark is undone', unmark, mark],
    ['the event is cancelled', setEvent('cancelled'), setEvent('published')],
    ['the event is moved to later', endsIn('1 day'), endsIn('-1 hour')],
    ['the registration is cancelled', setRegistration('cancelled'), setRegistration('registered')],
  ])('%s before the first attempt: nothing is sent; once valid again, they get it, once', async (_what, undo, redo) => {
    const person = await attendee()
    await queue()
    await undo(person)
    await runAt(FIRST, person)
    await cron()
    expect(tries(person.email)).toHaveLength(0)
    expect(await rowsOf(person.email)).toEqual([])

    await redo(person)
    await cron()
    await runAt(FIRST, person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 1 })
    await runAt(SECOND, person)
    expect(tries(person.email)).toHaveLength(1)
    expect(reportError).not.toHaveBeenCalled()
  })

  it.each([
    ['Resend refused the first attempt (rate limit)', limited],
    ['Resend refused the first attempt (quota)', () => new SendError('Resend: quota', 'daily_quota_exceeded')],
  ])('%s, then the mark is undone: skipped, and marked again days later they get it, with three new attempts', async (_what, error) => {
    const person = await attendee()
    failFor(person, error(), error(), error())
    await queue()
    await runAt(FIRST, person)
    await unmark(person)
    await runAt(SECOND, person)
    expect(tries(person.email)).toHaveLength(1)
    expect(await rowsOf(person.email)).toEqual([])

    await mark(person)
    await cron()
    await runAt(FIRST, person)
    await runAt(SECOND, person)
    await runAt(THIRD, person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 3 })
  })

  it('the database failed before anything was sent, then the mark is undone: they can still get it later', async () => {
    const person = await attendee()
    await queue()
    // the check before sending fails: the bounces can't be read
    const original = Object.getPrototypeOf(supabaseProdService())
    const plain = original.from
    const broken = vi.spyOn(original, 'from').mockImplementation(function (this: unknown, ...args: unknown[]) {
      if (args[0] === 'email_unsubscribes') throw Object.assign(new Error('TypeError: fetch failed'), { code: '' })
      return plain.apply(this, args)
    })
    try {
      await runAt(FIRST, person)
    } finally {
      broken.mockRestore()
    }
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 1 })
    await unmark(person)
    await runAt(SECOND, person)
    expect(await rowsOf(person.email)).toEqual([])
  })

  // the first attempt may have gone out, so only its own key can try again
  it('the first answer was lost, then the mark is undone: held; marked again in time, tried under the same key', async () => {
    const person = await attendee()
    failFor(person, lost())
    await queue()
    await runAt(FIRST, person)
    await unmark(person)
    await runAt(SECOND, person)
    expect(tries(person.email)).toHaveLength(1)
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 1 })

    await mark(person)
    await runAt('3 hours', person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 2 })
    expect(keysOf(person)[1]).toBe(keysOf(person)[0])
  })

  it('a lost answer, then a plain refusal, then the mark is undone: still held, as the first may have gone out', async () => {
    const person = await attendee()
    failFor(person, lost(), limited())
    await queue()
    await runAt(FIRST, person)
    await runAt(SECOND, person)
    await unmark(person)
    await runAt(THIRD, person)
    expect(tries(person.email)).toHaveLength(2)
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 2 })
  })

  it('a lost answer, and marked again after Resend may have forgotten the key: never tried again', async () => {
    const person = await attendee()
    failFor(person, lost())
    await queue()
    await runAt(FIRST, person)
    await unmark(person)
    await runAt('23 hours 1 minute', person)
    expect(await row(person.email)).toMatchObject({ status: 'failed', attempts: 1 })
    await mark(person)
    await cron()
    await runAt('2 days', person)
    expect(tries(person.email)).toHaveLength(1)
  })

  it('a run that stopped while sending, then the mark is undone: held, not forgotten', async () => {
    const person = await attendee()
    let started = () => {}
    const sending = new Promise<void>((resolve) => (started = resolve))
    send.sendEmail.mockImplementation((m: OutgoingEmail) => {
      if (m.to !== person.email) return Promise.resolve({ id: 'msg' })
      started()
      return new Promise(() => {})
    })
    await queue()
    void runAt(FIRST, person)
    await sending
    await unmark(person)
    await runAt(SECOND, person)
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 1 })
  })

  it.each([
    ['before the first attempt', null],
    ['after a lost answer', lost],
  ])('undone %s, but they attended another event: the email goes out about that one', async (_when, error) => {
    const person = await attendee()
    if (error) failFor(person, error())
    await queue()
    if (error) await runAt(FIRST, person)
    await attendAnother(person, 'فعالية أخرى')
    await unmark(person)
    await runAt(error ? SECOND : FIRST, person)
    expect(await row(person.email)).toMatchObject({ status: 'sent' })
    expect(sentTo(person.email).at(-1)!.subject).toBe(t('ar', 'email.talent_open.subject', { title: 'فعالية أخرى' }))
    expect(new Set(keysOf(person)).size).toBe(1)
  })

  it('still valid, with an earlier event marked since: the email stays about the event it was queued for', async () => {
    const person = await attendee()
    await queue()
    const other = await attendAnother(person, 'فعالية أخرى')
    await db.query("update events set starts_at = now() - interval '9 days', ends_at = now() - interval '8 days' where id = (select event_id from registrations where id = $1)", [other])
    await runAt(FIRST, person)
    expect(sentTo(person.email)[0].subject).toBe(t('ar', 'email.talent_open.subject', { title: 'فعالية تجريبية' }))
  })

  it('many held rows do not hold up someone new, or someone whose retry is due', async () => {
    const held = await attendee()
    await unmark(held)
    const retry = await attendee()
    failFor(retry, lost())
    await queue()
    await runAt(FIRST, retry)
    const { rows } = await db.query<{ id: string }>(
      `insert into email_deliveries (event_id, registration_id, kind, email, locale, attempts, batch_key, created_at, attempted_at)
       select $1, $2, 'talent_open', 'held-' || n || '@talentopen.local', 'ar', 1, 'held-' || n, now() - interval '3 hours', now() - interval '3 hours'
         from generate_series(1, 120) n returning id`,
      [held.eventId, held.registrationId],
    )
    try {
      const person = await attendee()
      await queue()
      await runAt(FIRST, person)
      expect(await row(person.email)).toMatchObject({ status: 'sent' })
      await runAt(SECOND, retry)
      await cron()
      expect(await row(retry.email)).toMatchObject({ status: 'sent', attempts: 2 })
    } finally {
      await db.query('delete from email_deliveries where id = any($1)', [rows.map((r) => r.id)])
    }
  })
})

describe('never twice', () => {
  // the first attempt went out but its answer was lost, and the event's text changed since
  it('Resend holds the key for another content: the earlier attempt went out, so it counts as sent', async () => {
    const person = await attendee()
    failFor(person, new SendError('Resend: Unable to fetch data.', 'application_error'), new SendError('Resend: key used', 'invalid_idempotent_request'))
    await queue()
    await runAt(FIRST, person)
    await runAt(SECOND, person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 2 })
    await runAt(THIRD, person)
    expect(tries(person.email)).toHaveLength(2)
  })

  it('the same answer to a first attempt is a failure: nothing of ours had gone', async () => {
    const person = await attendee()
    failFor(person, new SendError('Resend: key used', 'invalid_idempotent_request'))
    await queue()
    await runAt(FIRST, person)
    expect(await row(person.email)).toMatchObject({ status: 'failed', attempts: 1 })
  })

  // Resend forgets a key after 24 hours: a lost first attempt could then go out a second time
  it('a day later the key may be forgotten: failed without another attempt', async () => {
    const person = await attendee()
    failFor(person, outage())
    await queue()
    await runAt(FIRST, person)
    await runAt('23 hours 1 minute', person)
    expect(await row(person.email)).toMatchObject({ status: 'failed', attempts: 1 })
    expect(tries(person.email)).toHaveLength(1)
  })

  it('but one queued a day ago and never attempted is sent', async () => {
    const person = await attendee()
    await queue()
    await runAt('2 days', person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 1 })
  })

  it('a run that stopped while sending: its attempt counts, and the next run repeats its key', async () => {
    const person = await attendee()
    // stopped for good: the call never answers, as when the server is cut off
    let started = () => {}
    const sending = new Promise<void>((resolve) => (started = resolve))
    send.sendEmail.mockImplementation((m: OutgoingEmail) => {
      if (m.to !== person.email) return Promise.resolve({ id: 'msg' })
      started()
      return new Promise(() => {})
    })
    await queue()
    void runAt(FIRST, person)
    await sending
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 1 })
    send.sendEmail.mockResolvedValue({ id: 'msg' })
    await runAt(SECOND, person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 2 })
    const [first, second] = tries(person.email).map(([, key]) => key)
    expect(second).toBe(first)
  })

  // e.g. the form was closed for the first 3 hours: by then the second attempt is due as well
  it('a late first attempt: another run just after it waits, as the first may still be sending', async () => {
    const person = await attendee()
    failFor(person, outage())
    await queue()
    await runAt('3 hours', person)
    await cron()
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 1 })
    expect(tries(person.email)).toHaveLength(1)
    await runAt('3 hours 10 minutes', person)
    expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 2 })
  })

  it('stopped three times: failed without a fourth attempt', async () => {
    const person = await attendee()
    await queue()
    await db.query("update email_deliveries set attempts = 3, attempted_at = now() where email = $1", [person.email])
    await runAt(SECOND, person)
    expect(await row(person.email)).toMatchObject({ status: 'failed', attempts: 3 })
    expect(tries(person.email)).toHaveLength(0)
  })

  it('two runs sending at the same time: one attempt', async () => {
    const people = [await attendee(), await attendee(), await attendee()]
    await queue()
    await db.query("update email_deliveries set created_at = now() - interval '10 minutes' where email = any($1)", [people.map((person) => person.email)])
    await Promise.all([cron(), cron(), cron()])
    for (const person of people) {
      expect(tries(person.email)).toHaveLength(1)
      expect(await row(person.email)).toMatchObject({ status: 'sent', attempts: 1 })
    }
  })

  it('two runs queueing at the same time: one row, and neither fails', async () => {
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
    expect(await row(person.email)).toMatchObject({ status: 'queued', attempts: 0 })
  })
})
