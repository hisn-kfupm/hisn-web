import { randomUUID } from 'node:crypto'
import { render } from '@react-email/render'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRegistration, createEvent, createUser, pgAdmin } from './helpers'

vi.mock('server-only', () => ({}))
vi.setConfig({ testTimeout: 60_000 })

// The sender is mocked (the real SendError stays); the outbox rows, the rendering and the unsubscribe check are real.
const send = vi.hoisted(() => ({ sendBatch: vi.fn(), sendEmail: vi.fn() }))
vi.mock('@/lib/email/send', async (original) => ({ ...(await original<typeof import('@/lib/email/send')>()), sendBatch: send.sendBatch, sendEmail: send.sendEmail }))
// The audience is D2-13's and has its own tests; here each test sets who is in it.
const audience = vi.hoisted(() => ({ list: [] as { email: string; locale: 'ar' | 'en' }[] }))
vi.mock('@/lib/email/audience', () => ({ announcementAudience: async () => audience.list }))
const report = vi.hoisted(() => ({ reportError: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => report)
// the transport as announce.ts sees it (single sends are paced only through Resend); null: .env.local's
const env = vi.hoisted(() => ({ transport: null as null | 'resend' }))
vi.mock('@/lib/env', async (original) => {
  const real = await original<typeof import('@/lib/env')>()
  return { ...real, serverEnv: () => (env.transport ? { ...real.serverEnv(), EMAIL_TRANSPORT: env.transport } : real.serverEnv()) }
})
// a light stand-in for the real rendering, for the test that sends 2,050 emails
const rendering = vi.hoisted(() => ({ light: false }))
vi.mock('@/lib/email/render', async (original) => {
  const real = await original<typeof import('@/lib/email/render')>()
  return {
    ...real,
    renderDelivery: (row: Parameters<typeof real.renderDelivery>[0]) =>
      rendering.light ? Promise.resolve({ to: row.email, subject: 's', react: null as never }) : real.renderDelivery(row),
  }
})

import { announcementProgress, BATCH_SIZE, batchKey, cancellationRecipientCount, continueAnnouncement, noticeProgress, retryNotices, startAnnouncement } from '@/lib/email/announce'
import { SendError, type OutgoingEmail } from '@/lib/email/send'

async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pgAdmin()
  try {
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

const events: number[] = []
const users: string[] = []
const unsubscribed: string[] = []

async function newEvent(opts: Parameters<typeof createEvent>[0] = {}) {
  const id = await createEvent(opts)
  events.push(id)
  return id
}

/** n audience entries with new addresses, all in one language unless given */
const people = (n: number, locale: 'ar' | 'en' = 'ar') => {
  const run = randomUUID().slice(0, 8)
  return Array.from({ length: n }, (_, i) => ({ email: `aud-${run}-${String(i + 1).padStart(4, '0')}@test.local`, locale }))
}

async function unsubscribe(email: string) {
  unsubscribed.push(email)
  await query("insert into email_unsubscribes (email, source) values ($1, 'link')", [email])
}

type Call = { emails: OutgoingEmail[]; key: string; at: number }
let log: Call[] = []
const calls = () => log
const sentTo = () => log.flatMap((c) => c.emails.map((m) => m.to))
const rowsOf = (event: number, kind = 'announcement') =>
  query<{ id: string; email: string; locale: string; status: string; batch_key: string | null; provider_message_id: string | null; registration_id: string | null; error: string | null }>(
    'select id, email, locale, status, batch_key, provider_message_id, registration_id, error from email_deliveries where event_id = $1 and kind = $2 order by id',
    [event, kind],
  )

/** a person with a profile (email language as given) and a registration in this state */
async function registrant(event: number, status: 'registered' | 'waitlisted' | 'cancelled', locale: 'ar' | 'en' = 'ar') {
  const user = await createUser()
  users.push(user.id)
  await query('update profiles set locale = $2 where id = $1', [user.id, locale])
  await addRegistration(user.id, event, status)
  return user
}

let sentIds = 0
/** the sender's answer: ids for every email */
const accept = async (ms: OutgoingEmail[]) => ({ ids: ms.map(() => `msg-${++sentIds}`) })

/**
 * A stand-in for the provider's idempotency (Resend): a key it took answers its first ids again for the same
 * emails, and refuses other emails under it (409 invalid_idempotent_request). Records what was really delivered.
 */
function provider() {
  const taken = new Map<string, { to: string; ids: string[] }>()
  const delivered: string[] = []
  const sendBatch = async (ms: OutgoingEmail[], key: string) => {
    const to = ms.map((m) => m.to).join(',')
    const before = taken.get(key)
    if (before) {
      if (before.to !== to) throw new SendError('Resend: key already used with another payload', 'invalid_idempotent_request')
      return { ids: before.ids }
    }
    const ids = ms.map(() => `msg-${++sentIds}`)
    taken.set(key, { to, ids })
    delivered.push(...ms.map((m) => m.to))
    return { ids }
  }
  return { sendBatch, delivered }
}

/** what the mocked sender answers in this test (null: accept) */
let current: ((ms: OutgoingEmail[], key: string) => Promise<{ ids: string[]; rejected?: { index: number; message: string }[] }>) | null = null
const answerWith = (fn: typeof current) => (current = fn)

beforeEach(() => {
  vi.clearAllMocks()
  rendering.light = false
  env.transport = null
  log = []
  current = null
  // every call is logged, whatever the test's answer
  send.sendBatch.mockImplementation(async (ms: OutgoingEmail[], key: string) => {
    log.push({ emails: ms, key, at: Date.now() })
    return (current ?? accept)(ms, key)
  })
})

afterAll(async () => {
  await query('delete from email_deliveries where event_id = any($1)', [events])
  await query('delete from events where id = any($1)', [events])
  await query('delete from auth.users where id = any($1)', [users])
  await query('delete from email_unsubscribes where email = any($1)', [unsubscribed])
})

/* dev-2 D2-14: the tests the task lists */
describe('announcements', () => {
  it('250 people: total 250, then three batches of 100, 100 and 50 under the run-1 keys', async () => {
    const event = await newEvent()
    audience.list = people(250)
    expect(await startAnnouncement(event, 'announcement')).toStrictEqual({ total: 250 })
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 250, failed: 0, remaining: 0 })
    expect(calls().map((c) => [c.key, c.emails.length])).toStrictEqual([
      [`announcement-event-${event}-run-1-batch-1`, 100],
      [`announcement-event-${event}-run-1-batch-2`, 100],
      [`announcement-event-${event}-run-1-batch-3`, 50],
    ])
    // every address once, in queue order
    expect(sentTo()).toStrictEqual(audience.list.map((p) => p.email))
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 250, sent: 250, failed: 0, queued: 0 })
  })

  it('every announcement carries its one-click unsubscribe headers', async () => {
    const event = await newEvent()
    audience.list = [...people(2, 'ar'), ...people(1, 'en')]
    await startAnnouncement(event, 'announcement')
    await continueAnnouncement(event, 'announcement', { failedOnly: false })
    const emails = calls().flatMap((c) => c.emails)
    expect(emails).toHaveLength(3)
    for (const m of emails) {
      expect(m.headers?.['List-Unsubscribe']).toMatch(/^<.+\/api\/unsubscribe\?t=.+>$/)
      expect(m.headers?.['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click')
    }
  })

  it('a batch that fails once is sent again under the same key, after a pause', async () => {
    const event = await newEvent()
    audience.list = people(3)
    let first = true
    answerWith(async (ms) => {
      if (first) {
        first = false
        throw new Error('timeout')
      }
      return accept(ms)
    })
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 3, failed: 0, remaining: 0 })
    expect(calls().map((c) => c.key)).toStrictEqual([`announcement-event-${event}-run-1-batch-1`, `announcement-event-${event}-run-1-batch-1`])
    expect(calls()[1].at - calls()[0].at).toBeGreaterThanOrEqual(900)
  })

  it('a batch that fails three times is failed, with the error; "resend to failed only" sends just those, under run-2 keys', async () => {
    const event = await newEvent()
    audience.list = people(250)
    let call = 0
    answerWith(async (ms) => {
      call++
      if (call >= 2 && call <= 4) throw new Error('provider down') // batch 2, all three tries
      return accept(ms)
    })
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 150, failed: 100, remaining: 0 })
    const failed = (await rowsOf(event)).filter((r) => r.status === 'failed')
    expect(failed).toHaveLength(100)
    expect(new Set(failed.map((r) => r.batch_key))).toStrictEqual(new Set([`announcement-event-${event}-run-1-batch-2`]))
    expect(failed[0].error).toContain('provider down')
    // monitoring gets the code only, never the provider's message (it may hold addresses)
    expect(report.reportError.mock.calls.map(([e]) => (e as Error).message)).toStrictEqual(['notice batch not sent: error'])

    log = []
    answerWith(null)
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: true })).toStrictEqual({ sent: 100, failed: 0, remaining: 0 })
    expect(calls().map((c) => c.key)).toStrictEqual([`announcement-event-${event}-run-2-batch-1`])
    expect(sentTo().sort()).toStrictEqual(failed.map((r) => r.email).sort())
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 250, sent: 250, failed: 0, queued: 0 })
  })

  it('an event is announced once: a second start is already_started, by that name', async () => {
    const event = await newEvent()
    audience.list = people(2)
    await startAnnouncement(event, 'announcement')
    await expect(startAnnouncement(event, 'announcement')).rejects.toThrow(/^already_started$/)
    expect(await rowsOf(event)).toHaveLength(2)
  })

  it('someone who unsubscribes after the start is skipped and never sent', async () => {
    const event = await newEvent()
    audience.list = people(3)
    const leaving = audience.list[1].email
    await startAnnouncement(event, 'announcement')
    await unsubscribe(leaving)
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 2, failed: 0, remaining: 0 })
    expect(sentTo()).not.toContain(leaving)
    expect((await rowsOf(event)).find((r) => r.email === leaving)?.status).toBe('skipped')
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 3, sent: 2, failed: 0, queued: 0 })
  })

  it('an Arabic and an English person: each row in its language, both in one batch, each email in its own', async () => {
    const event = await newEvent()
    const [ar] = people(1, 'ar')
    const [en] = people(1, 'en')
    audience.list = [en, ar]
    await startAnnouncement(event, 'announcement')
    expect((await rowsOf(event)).map((r) => [r.email, r.locale])).toStrictEqual([
      [en.email, 'en'],
      [ar.email, 'ar'],
    ])
    await continueAnnouncement(event, 'announcement', { failedOnly: false })
    expect(calls()).toHaveLength(1)
    expect(calls()[0].key).toBe(`announcement-event-${event}-run-1-batch-1`)
    const html = async (to: string) => render(calls()[0].emails.find((m) => m.to === to)!.react)
    const english = await html(en.email)
    expect(english).toContain('dir="ltr"')
    expect(english).toContain('/en/unsubscribe?t=')
    const arabic = await html(ar.email)
    expect(arabic).toContain('dir="rtl"')
    expect(arabic).toContain('/ar/unsubscribe?t=')
  })
})

describe('cancellation and change notices', () => {
  it('a cancellation goes to the registered and the waitlisted, not the cancelled: total 3', async () => {
    const event = await newEvent({ capacity: 2, status: 'cancelled' })
    await registrant(event, 'registered')
    await registrant(event, 'registered')
    await registrant(event, 'waitlisted')
    await registrant(event, 'cancelled')
    expect(await startAnnouncement(event, 'event_cancelled')).toStrictEqual({ total: 3 })
    const rows = await rowsOf(event, 'event_cancelled')
    expect(rows.every((r) => r.registration_id !== null && r.status === 'queued')).toBe(true)
  })

  it('a change notice goes in each registrant’s own email language', async () => {
    const event = await newEvent()
    const english = await registrant(event, 'registered', 'en')
    await registrant(event, 'waitlisted', 'en') // a change notice goes to the registered only
    expect(await startAnnouncement(event, 'event_changed')).toStrictEqual({ total: 1 })
    expect((await rowsOf(event, 'event_changed')).map((r) => [r.email, r.locale])).toStrictEqual([[english.email, 'en']])
  })
})

/* The rest of the rules (spec §7.11, §10.3) and the independent test's findings */
describe('starting, more', () => {
  it('a cancellation is told once: a second start is already_started', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    await expect(startAnnouncement(event, 'event_cancelled')).rejects.toThrow(/^already_started$/)
  })

  it('a change notice still being sent is in_progress; a later one supersedes the earlier one’s failures and is counted alone', async () => {
    const event = await newEvent()
    await registrant(event, 'registered')
    await startAnnouncement(event, 'event_changed')
    await expect(startAnnouncement(event, 'event_changed')).rejects.toThrow(/^in_progress$/)
    answerWith(async () => {
      throw new SendError('Resend: refused', 'validation_error')
    })
    expect(await continueAnnouncement(event, 'event_changed', { failedOnly: false })).toStrictEqual({ sent: 0, failed: 1, remaining: 0 })

    answerWith(null)
    expect(await startAnnouncement(event, 'event_changed')).toStrictEqual({ total: 1 })
    expect(await announcementProgress(event, 'event_changed')).toStrictEqual({ total: 1, sent: 0, failed: 0, queued: 1 })
    // the earlier failure is superseded, so "resend to failed only" never sends out-of-date details
    expect((await rowsOf(event, 'event_changed')).map((r) => r.status)).toStrictEqual(['skipped', 'queued'])
    log = []
    expect(await continueAnnouncement(event, 'event_changed', { failedOnly: true })).toStrictEqual({ sent: 1, failed: 0, remaining: 0 })
    expect(calls()).toHaveLength(1)
    // its key is new: the first notice's batch 1 of run 1 was never given out again
    expect((await rowsOf(event, 'event_changed')).map((r) => r.batch_key)).toStrictEqual([batchKey('event_changed', event, 1, 1), batchKey('event_changed', event, 2, 1)])
  })

  it('only a published event is announced or told of a change, and only a cancelled one is told it is cancelled', async () => {
    audience.list = people(1)
    await expect(startAnnouncement(await newEvent({ status: 'draft' }), 'announcement')).rejects.toThrow(/^not_published$/)
    await expect(startAnnouncement(await newEvent({ status: 'cancelled' }), 'announcement')).rejects.toThrow(/^not_published$/)
    await expect(startAnnouncement(await newEvent({ status: 'cancelled' }), 'event_changed')).rejects.toThrow(/^not_published$/)
    await expect(startAnnouncement(await newEvent(), 'event_cancelled')).rejects.toThrow(/^not_cancelled$/)
    await expect(startAnnouncement(999_999_999, 'event_changed')).rejects.toThrow(/^not_found$/)
  })

  it('a refused start writes nothing and does not mark the event announced', async () => {
    const event = await newEvent({ status: 'draft' })
    audience.list = people(2)
    await expect(startAnnouncement(event, 'announcement')).rejects.toThrow()
    expect(await rowsOf(event)).toStrictEqual([])
    expect((await query<{ at: Date | null }>('select announcement_started_at as at from events where id = $1', [event]))[0].at).toBeNull()
  })

  it('two starts at once: one queues everyone, the other is refused', async () => {
    const event = await newEvent({ status: 'cancelled' })
    for (let i = 0; i < 3; i++) await registrant(event, 'registered')
    const outcomes = await Promise.allSettled([startAnnouncement(event, 'event_cancelled'), startAnnouncement(event, 'event_cancelled')])
    expect(outcomes.map((o) => o.status).sort()).toStrictEqual(['fulfilled', 'rejected'])
    expect(await rowsOf(event, 'event_cancelled')).toHaveLength(3)
  })

  it('an announcement to nobody still starts, with total 0', async () => {
    const event = await newEvent()
    audience.list = []
    expect(await startAnnouncement(event, 'announcement')).toStrictEqual({ total: 0 })
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 0, failed: 0, remaining: 0 })
    expect(send.sendBatch).not.toHaveBeenCalled()
  })
})

describe('sending, more', () => {
  it('at most 20 batches a call; the next call goes on with batch 21 of the same run', async () => {
    rendering.light = true
    const event = await newEvent()
    audience.list = people(20 * BATCH_SIZE + 50)
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 2000, failed: 0, remaining: 50 })
    expect(calls()).toHaveLength(20)
    log = []
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 50, failed: 0, remaining: 0 })
    expect(calls().map((c) => c.key)).toStrictEqual([`announcement-event-${event}-run-1-batch-21`])
  })

  it('no new batch after 40 seconds: the call ends and the next one goes on', async () => {
    const event = await newEvent()
    audience.list = people(250)
    const realNow = Date.now.bind(Date)
    let later = 0
    const clock = vi.spyOn(Date, 'now').mockImplementation(() => realNow() + later)
    answerWith(async (ms) => {
      later = 41_000 // the first batch took 41 seconds
      return accept(ms)
    })
    try {
      await startAnnouncement(event, 'announcement')
      expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 100, failed: 0, remaining: 150 })
    } finally {
      clock.mockRestore()
    }
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 150, failed: 0, remaining: 0 })
  })

  it('two calls at once send every email exactly once, each batch under its own key', async () => {
    const event = await newEvent()
    audience.list = people(450)
    await startAnnouncement(event, 'announcement')
    await Promise.all([
      continueAnnouncement(event, 'announcement', { failedOnly: false }),
      continueAnnouncement(event, 'announcement', { failedOnly: false }),
    ])
    expect(sentTo().sort()).toStrictEqual(audience.list.map((p) => p.email).sort())
    const keys = calls().map((c) => c.key)
    expect(new Set(keys).size).toBe(keys.length)
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 450, sent: 450, failed: 0, queued: 0 })
  })

  it('"resend to failed only" racing a normal call: every failed email goes once, and no key ever names two sets of emails', async () => {
    const event = await newEvent()
    audience.list = people(250)
    let call = 0
    answerWith(async (ms) => {
      call++
      if (call >= 2 && call <= 4) throw new Error('provider down')
      return accept(ms)
    })
    await startAnnouncement(event, 'announcement')
    await continueAnnouncement(event, 'announcement', { failedOnly: false })
    answerWith(null)
    const firstRound = log.length
    await Promise.all([
      continueAnnouncement(event, 'announcement', { failedOnly: true }),
      continueAnnouncement(event, 'announcement', { failedOnly: false }),
    ])
    const byKey = new Map<string, string>()
    for (const c of calls()) {
      const to = c.emails.map((m) => m.to).join(',')
      expect(byKey.get(c.key) ?? to, c.key).toBe(to)
      byKey.set(c.key, to)
    }
    const resent = calls().slice(firstRound).flatMap((c) => c.emails.map((m) => m.to))
    expect(resent).toHaveLength(100)
    expect(new Set(resent).size).toBe(100)
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 250, sent: 250, failed: 0, queued: 0 })
  })

  it('a batch whose call stopped after the provider took it: sent again under its key, the provider drops it, nobody gets two', async () => {
    const event = await newEvent()
    audience.list = people(3)
    const fake = provider()
    answerWith(fake.sendBatch)
    await startAnnouncement(event, 'announcement')
    // a call claims batch 1, the provider takes it, and the call stops before recording anything
    const key = batchKey('announcement', event, 1, 1)
    await query("update email_deliveries set batch_key = $2, attempted_at = now() - interval '10 minutes' where event_id = $1", [event, key])
    await fake.sendBatch(audience.list.map((p) => ({ to: p.email, subject: 's', react: null as never })), key)
    log = []
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 3, failed: 0, remaining: 0 })
    expect(calls().map((c) => c.key)).toStrictEqual([key])
    expect(fake.delivered.sort()).toStrictEqual(audience.list.map((p) => p.email).sort())
  })

  it('…and when someone unsubscribed meanwhile, the provider refuses the changed batch (409): it counts as sent, never failed, so nothing is resent', async () => {
    const event = await newEvent()
    audience.list = people(3)
    const fake = provider()
    answerWith(fake.sendBatch)
    await startAnnouncement(event, 'announcement')
    const key = batchKey('announcement', event, 1, 1)
    await query("update email_deliveries set batch_key = $2, attempted_at = now() - interval '10 minutes' where event_id = $1", [event, key])
    await fake.sendBatch(audience.list.map((p) => ({ to: p.email, subject: 's', react: null as never })), key)
    await unsubscribe(audience.list[0].email)
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 2, failed: 0, remaining: 0 })
    expect((await rowsOf(event)).map((r) => [r.status, r.error])).toStrictEqual([
      ['skipped', null],
      ['sent', `the provider already took ${key}`],
      ['sent', `the provider already took ${key}`],
    ])
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: true })).toStrictEqual({ sent: 0, failed: 0, remaining: 0 })
    expect(fake.delivered).toHaveLength(3)
  })

  it('a fresh batch whose key the provider holds for other emails (someone else used it) is failed, never counted sent', async () => {
    const event = await newEvent()
    audience.list = people(2)
    const fake = provider()
    answerWith(fake.sendBatch)
    await startAnnouncement(event, 'announcement')
    // another sender on the same account (a preview site, say) used this key for other emails
    await fake.sendBatch([{ to: 'someone-else@test.local', subject: 's', react: null as never }], batchKey('announcement', event, 1, 1))
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 0, failed: 2, remaining: 0 })
    expect((await rowsOf(event)).map((r) => r.status)).toStrictEqual(['failed', 'failed'])
    expect(report.reportError.mock.calls.map(([e]) => (e as Error).message)).toStrictEqual(['notice batch not sent: invalid_idempotent_request'])
  })

  it('a key still in flight elsewhere (409) leaves its rows claimed for later, never failed', async () => {
    const event = await newEvent()
    audience.list = people(2)
    answerWith(async () => {
      throw new SendError('Resend: in flight', 'concurrent_idempotent_requests')
    })
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 0, failed: 0, remaining: 2 })
    expect(calls()).toHaveLength(1)
    expect((await rowsOf(event)).map((r) => [r.status, r.batch_key])).toStrictEqual([
      ['queued', batchKey('announcement', event, 1, 1)],
      ['queued', batchKey('announcement', event, 1, 1)],
    ])
  })

  it('a batch another call claimed a moment ago is left to that call', async () => {
    const event = await newEvent()
    audience.list = people(2)
    await startAnnouncement(event, 'announcement')
    await query('update email_deliveries set batch_key = $2, attempted_at = now() where event_id = $1', [event, batchKey('announcement', event, 1, 1)])
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 0, failed: 0, remaining: 2 })
    expect(send.sendBatch).not.toHaveBeenCalled()
  })

  it('an announcement waits while its event is unpublished, and goes on once it is published again', async () => {
    const event = await newEvent()
    audience.list = people(150)
    answerWith(async (ms) => {
      await query("update events set status = 'draft' where id = $1", [event])
      return accept(ms)
    })
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 100, failed: 0, remaining: 50 })
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 0, failed: 0, remaining: 50 })
    await query("update events set status = 'published' where id = $1", [event])
    answerWith(null)
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 50, failed: 0, remaining: 0 })
  })

  it('an announcement stops when its event is cancelled mid-send: the rest is skipped', async () => {
    const event = await newEvent()
    audience.list = people(150)
    answerWith(async (ms) => {
      await query("update events set status = 'cancelled' where id = $1", [event])
      return accept(ms)
    })
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 100, failed: 0, remaining: 0 })
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 150, sent: 100, failed: 0, queued: 0 })
  })

  it('a change notice goes one email at a time, each under its own key with its own result', async () => {
    const event = await newEvent()
    const people3 = [await registrant(event, 'registered'), await registrant(event, 'registered'), await registrant(event, 'registered')]
    const refused = people3[1].email
    answerWith(async (ms) => {
      if (ms.some((m) => m.to === refused)) throw new SendError('Resend: refused', 'validation_error')
      return accept(ms)
    })
    await startAnnouncement(event, 'event_changed')
    expect(await continueAnnouncement(event, 'event_changed', { failedOnly: false })).toStrictEqual({ sent: 2, failed: 1, remaining: 0 })
    const rows = await rowsOf(event, 'event_changed')
    const key = batchKey('event_changed', event, 1, 1)
    expect(rows.map((r) => r.status)).toStrictEqual(['sent', 'failed', 'sent'])
    expect(calls().every((c) => c.emails.length === 1 && c.emails[0].attachments?.length === 1)).toBe(true)
    expect(new Set(calls().map((c) => c.key))).toStrictEqual(new Set(rows.map((r) => `${key}-${r.id}`)))
  })

  it('a change notice is claimed ten emails at a time', async () => {
    const event = await newEvent()
    for (let i = 0; i < 12; i++) await registrant(event, 'registered')
    await startAnnouncement(event, 'event_changed')
    expect(await continueAnnouncement(event, 'event_changed', { failedOnly: false })).toStrictEqual({ sent: 12, failed: 0, remaining: 0 })
    const keys = (await rowsOf(event, 'event_changed')).map((r) => r.batch_key)
    expect(keys.filter((k) => k === batchKey('event_changed', event, 1, 1))).toHaveLength(10)
    expect(keys.filter((k) => k === batchKey('event_changed', event, 1, 2))).toHaveLength(2)
  })

  it('through Resend, change-notice emails go a second apart (its rate limit)', async () => {
    env.transport = 'resend'
    const event = await newEvent()
    for (let i = 0; i < 3; i++) await registrant(event, 'registered')
    await startAnnouncement(event, 'event_changed')
    await continueAnnouncement(event, 'event_changed', { failedOnly: false })
    const at = calls().map((c) => c.at)
    expect(at).toHaveLength(3)
    expect(at.slice(1).map((t, i) => t - at[i]).every((gap) => gap >= 900)).toBe(true)
  })

  it('an unsubscribe from the announcements never holds back a notice about one’s own registration', async () => {
    const event = await newEvent({ status: 'cancelled' })
    const person = await registrant(event, 'registered')
    await unsubscribe(person.email)
    await startAnnouncement(event, 'event_cancelled')
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })).toStrictEqual({ sent: 1, failed: 0, remaining: 0 })
    expect(sentTo()).toStrictEqual([person.email])
  })

  it('records each email’s message id; an email the allowlist holds back is skipped', async () => {
    const event = await newEvent()
    audience.list = people(2)
    answerWith(async () => ({ ids: ['msg-kept', ''] }))
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 1, failed: 0, remaining: 0 })
    expect((await rowsOf(event)).map((r) => [r.status, r.provider_message_id])).toStrictEqual([
      ['sent', 'msg-kept'],
      ['skipped', null],
    ])
  })

  it('an email that cannot be rendered is failed on its own; the rest of its batch goes', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrant(event, 'registered')
    const gone = await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    // the registration is deleted after the start (its delivery keeps no registration)
    await query('delete from registrations where user_id = $1', [gone.id])
    let atSend: string[] = []
    answerWith(async (ms) => {
      atSend = (await rowsOf(event, 'event_cancelled')).map((r) => r.status)
      return accept(ms)
    })
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })).toStrictEqual({ sent: 1, failed: 1, remaining: 0 })
    // recorded before anything went: a batch taken again never holds a row that was left out of what was sent
    expect(atSend).toStrictEqual(['queued', 'failed'])
    expect(calls().flatMap((c) => c.emails)).toHaveLength(1)
    expect((await rowsOf(event, 'event_cancelled')).find((r) => r.status === 'failed')?.batch_key).toBe(batchKey('event_cancelled', event, 1, 1))
  })

  it('progress counts only the notice’s own kind', async () => {
    const event = await newEvent()
    audience.list = people(2)
    await startAnnouncement(event, 'announcement')
    await query("insert into email_deliveries (event_id, kind, email, locale) values ($1, 'confirmation', 'other-kind@test.local', 'ar')", [event])
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 2, sent: 0, failed: 0, queued: 2 })
  })
})

/** n registrants of the event at once (in SQL), registered unless given; their users are cleaned up after */
async function registrants(event: number, n: number, status: 'registered' | 'waitlisted' = 'registered') {
  const run = randomUUID().slice(0, 8)
  const rows = await query<{ id: string }>(
    `select tests.create_user('bulk-' || $1 || '-' || g || '@test.local') as id from generate_series(1, $2::int) as g`,
    [run, n],
  )
  for (const { id } of rows) {
    users.push(id)
    await query('select tests.add_registration($1::uuid, $2::bigint, $3::text)', [id, event, status])
  }
}

/** runs SQL signed in as the user (their own session, as the site's server actions do) */
async function asUser<T>(userId: string, sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pgAdmin()
  try {
    await db.query('begin')
    await db.query('select tests.login_as($1)', [userId])
    const rows = (await db.query(sql, params)).rows as T[]
    await db.query('commit')
    return rows
  } finally {
    await db.end()
  }
}

const setStatus = (event: number, status: 'published' | 'cancelled') => query('update events set status = $2 where id = $1', [event, status])

/* Review fixes (1 Dec): a refused address, and a cancelled event published again */
describe('an address the provider refuses', () => {
  it('fails on its own: the rest of its batch is sent, and the batch is not tried again', async () => {
    const event = await newEvent()
    audience.list = people(3)
    const bad = audience.list[1].email
    answerWith(async (ms) => ({
      ids: ms.map((m) => (m.to === bad ? '' : `msg-${++sentIds}`)),
      rejected: ms.flatMap((m, index) => (m.to === bad ? [{ index, message: 'Invalid `to` field.' }] : [])),
    }))
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 2, failed: 1, remaining: 0 })
    expect(calls()).toHaveLength(1)
    const rows = await rowsOf(event)
    expect(rows.map((r) => r.status)).toStrictEqual(['sent', 'failed', 'sent'])
    expect(rows[1].error).toContain('Invalid `to` field.')
    expect(rows[0].provider_message_id).toMatch(/^msg-/)
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 3, sent: 2, failed: 1, queued: 0 })
  })

  it('"resend to failed only" sends just the refused address, never the good ones it was batched with', async () => {
    const event = await newEvent()
    audience.list = people(150)
    const bad = audience.list[120].email
    answerWith(async (ms) => ({
      ids: ms.map((m) => (m.to === bad ? '' : `msg-${++sentIds}`)),
      rejected: ms.flatMap((m, index) => (m.to === bad ? [{ index, message: 'Invalid `to` field.' }] : [])),
    }))
    await startAnnouncement(event, 'announcement')
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: false })).toStrictEqual({ sent: 149, failed: 1, remaining: 0 })
    log = []
    answerWith(null)
    expect(await continueAnnouncement(event, 'announcement', { failedOnly: true })).toStrictEqual({ sent: 1, failed: 0, remaining: 0 })
    expect(calls().map((c) => [c.key, c.emails.map((m) => m.to)])).toStrictEqual([[batchKey('announcement', event, 2, 1), [bad]]])
    expect(await announcementProgress(event, 'announcement')).toStrictEqual({ total: 150, sent: 150, failed: 0, queued: 0 })
  })

  it('a refusal for a cancellation notice is the same: only that person fails', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrants(event, 3)
    await startAnnouncement(event, 'event_cancelled')
    const target = (await rowsOf(event, 'event_cancelled'))[2].email
    answerWith(async (ms) => ({
      ids: ms.map((m) => (m.to === target ? '' : `msg-${++sentIds}`)),
      rejected: ms.flatMap((m, index) => (m.to === target ? [{ index, message: 'Invalid `to` field.' }] : [])),
    }))
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })).toStrictEqual({ sent: 2, failed: 1, remaining: 0 })
  })
})

describe('a cancelled event published again, and cancelled again', () => {
  it('publishing it again stops its queued cancellation emails: none is sent, all are skipped', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrants(event, 3)
    await startAnnouncement(event, 'event_cancelled')
    await setStatus(event, 'published')
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })).toStrictEqual({ sent: 0, failed: 0, remaining: 0 })
    expect(calls()).toHaveLength(0)
    expect((await rowsOf(event, 'event_cancelled')).map((r) => [r.status, r.error])).toStrictEqual(
      Array.from({ length: 3 }, () => ['skipped', 'the event was published again']),
    )
  })

  it('published again mid-send: the batch being sent finishes, the rest is never sent', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrants(event, 150)
    answerWith(async (ms) => {
      await setStatus(event, 'published')
      return accept(ms)
    })
    await startAnnouncement(event, 'event_cancelled')
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })).toStrictEqual({ sent: 100, failed: 0, remaining: 0 })
    expect(calls()).toHaveLength(1)
    expect(await announcementProgress(event, 'event_cancelled')).toStrictEqual({ total: 150, sent: 100, failed: 0, queued: 0 })
  })

  it('a second cancellation goes to everyone registered since the first (a new person, one who left and came back, one given a seat), and only them', async () => {
    const event = await newEvent({ status: 'cancelled' })
    const a = await registrant(event, 'registered')
    const b = await registrant(event, 'waitlisted')
    const stayed = await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    const firstKeys = calls().map((c) => c.key)
    expect(sentTo().sort()).toStrictEqual([a.email, b.email, stayed.email].sort())

    // seats are free, so b gets one as registration opens again
    await setStatus(event, 'published')
    const c = await registrant(event, 'registered')
    // a leaves and registers again with their own session: the same registration row, a new confirmation
    await asUser(a.id, 'select public.cancel_my_registration($1)', [event])
    expect((await asUser<{ r: string }>(a.id, 'select public.register_for_event($1) as r', [event]))[0].r).toBe('registered')
    await setStatus(event, 'cancelled')

    log = []
    expect(await startAnnouncement(event, 'event_cancelled')).toStrictEqual({ total: 3 })
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })).toStrictEqual({ sent: 3, failed: 0, remaining: 0 })
    expect(sentTo().sort()).toStrictEqual([a.email, b.email, c.email].sort())
    expect(calls().every((call) => !firstKeys.includes(call.key))).toBe(true)
    expect(await announcementProgress(event, 'event_cancelled')).toStrictEqual({ total: 3, sent: 3, failed: 0, queued: 0 })
  })

  it('nobody new to tell: a second start is already_started; one still being sent is in_progress', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    await expect(startAnnouncement(event, 'event_cancelled')).rejects.toThrow(/^in_progress$/)
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    await expect(startAnnouncement(event, 'event_cancelled')).rejects.toThrow(/^already_started$/)
  })

  it('someone whose first cancellation email failed is told by the second, and "resend to failed only" never sends them the old one too', async () => {
    const event = await newEvent({ status: 'cancelled' })
    const a = await registrant(event, 'registered')
    const b = await registrant(event, 'registered')
    answerWith(async (ms) => ({
      ids: ms.map((m) => (m.to === b.email ? '' : `msg-${++sentIds}`)),
      rejected: ms.flatMap((m, index) => (m.to === b.email ? [{ index, message: 'Mailbox unavailable.' }] : [])),
    }))
    await startAnnouncement(event, 'event_cancelled')
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })

    await setStatus(event, 'published')
    const c = await registrant(event, 'registered')
    await setStatus(event, 'cancelled')
    answerWith(null)
    log = []
    expect(await startAnnouncement(event, 'event_cancelled')).toStrictEqual({ total: 2 })
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    expect(sentTo().sort()).toStrictEqual([b.email, c.email].sort())
    log = []
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: true })).toStrictEqual({ sent: 0, failed: 0, remaining: 0 })
    expect(calls()).toHaveLength(0)
    expect(sentTo()).not.toContain(a.email)
  })

  // review of #85, finding 1
  it('someone told of the first cancellation, then given a seat from the waitlist, is told of the second', async () => {
    const event = await newEvent({ capacity: 1 })
    const a = await registrant(event, 'registered')
    const b = await registrant(event, 'waitlisted')
    await setStatus(event, 'cancelled')
    await startAnnouncement(event, 'event_cancelled')
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    await setStatus(event, 'published')
    await asUser(a.id, 'select public.cancel_my_registration($1)', [event])
    expect((await rowsOf(event, 'promoted')).map((r) => r.email)).toStrictEqual([b.email])
    await setStatus(event, 'cancelled')

    log = []
    expect(await cancellationRecipientCount(event)).toBe(1)
    expect(await startAnnouncement(event, 'event_cancelled')).toStrictEqual({ total: 1 })
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    expect(sentTo()).toStrictEqual([b.email])
  })

  it('an earlier cancellation email that may have gone out is not tried again beside the second notice', async () => {
    const event = await newEvent({ status: 'cancelled' })
    const a = await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    answerWith(async () => {
      throw new SendError('Resend: unable to fetch data', 'application_error')
    })
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    await setStatus(event, 'published')
    await asUser(a.id, 'select public.cancel_my_registration($1)', [event])
    await asUser(a.id, 'select public.register_for_event($1)', [event])
    await setStatus(event, 'cancelled')

    answerWith(null)
    log = []
    expect(await startAnnouncement(event, 'event_cancelled')).toStrictEqual({ total: 1 })
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: true })
    expect(sentTo()).toStrictEqual([a.email])
    expect((await rowsOf(event, 'event_cancelled')).map((r) => r.status)).toStrictEqual(['skipped', 'sent'])
  })

  it('cancellationRecipientCount: how many a cancellation would reach now', async () => {
    // full, so nobody is given a seat when it is published again
    const event = await newEvent({ status: 'cancelled', capacity: 2 })
    await registrants(event, 2)
    await registrants(event, 1, 'waitlisted')
    expect(await cancellationRecipientCount(event)).toBe(3)
    await startAnnouncement(event, 'event_cancelled')
    expect(await cancellationRecipientCount(event)).toBe(0)
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    expect(await cancellationRecipientCount(event)).toBe(0)
    await setStatus(event, 'published')
    await registrants(event, 1)
    expect(await cancellationRecipientCount(event)).toBe(1)
  })
})

describe('batchKey', () => {
  it('is the spec’s format', () => {
    expect(batchKey('event_changed', 7, 2, 3)).toBe('event_changed-event-7-run-2-batch-3')
  })
})

/*
  The cron tries the change and cancellation notices again: up to three attempts, 5 minutes and then an hour apart, and
  nobody gets two. The rows are moved back in time instead of waiting.
*/
describe('retryNotices', () => {
  const refusal = () => new SendError('Resend: too many requests', 'rate_limit_exceeded')
  const outage = () => new SendError('Resend: unable to fetch data', 'application_error')
  const back = (event: number, by: string) =>
    query('update email_deliveries set attempted_at = attempted_at - $2::interval, maybe_sent_at = maybe_sent_at - $2::interval, created_at = created_at - $2::interval where event_id = $1', [event, by])
  /** the emails of this event's notices that were asked for, by key (other tests' leftovers may go too) */
  const asked = (event: number) => log.filter((c) => c.key.includes(`-event-${event}-`))
  const statuses = async (event: number, kind: string) => (await rowsOf(event, kind)).map((r) => r.status)
  const down = (error: () => Error) =>
    answerWith(async () => {
      throw error()
    })

  it.each([
    ['event_cancelled', 'cancelled'],
    ['event_changed', 'published'],
  ] as const)('%s: a refused notice goes again after 5 minutes, once', async (kind, status) => {
    const event = await newEvent({ status })
    const people2 = [await registrant(event, 'registered'), await registrant(event, 'registered')]
    await startAnnouncement(event, kind)
    down(refusal)
    await continueAnnouncement(event, kind, { failedOnly: false })
    expect(await statuses(event, kind)).toStrictEqual(['failed', 'failed'])
    answerWith(null)
    log = []
    await retryNotices()
    expect(asked(event), 'not at once').toHaveLength(0)
    await back(event, '5 minutes')
    await retryNotices()
    expect(asked(event).flatMap((c) => c.emails.map((m) => m.to)).sort()).toStrictEqual(people2.map((p) => p.email).sort())
    expect(await statuses(event, kind)).toStrictEqual(['sent', 'sent'])
    await back(event, '3 hours')
    log = []
    await retryNotices()
    expect(asked(event)).toHaveLength(0)
  })

  it('three attempts at most, the third an hour after the second', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    down(refusal)
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    await back(event, '5 minutes')
    await retryNotices()
    const keys = () => new Set(asked(event).map((c) => c.key)).size // an attempt asks up to three times, seconds apart, under one key
    expect(keys()).toBe(2)
    await back(event, '50 minutes')
    await retryNotices()
    expect(keys()).toBe(2)
    await back(event, '10 minutes')
    await retryNotices()
    expect(keys()).toBe(3)
    await back(event, '5 hours')
    await retryNotices()
    expect(keys()).toBe(3)
    expect(await statuses(event, 'event_cancelled')).toStrictEqual(['failed'])
  })

  it.each([
    ['event_cancelled', 'cancelled'],
    ['event_changed', 'published'],
  ] as const)('%s: sent but every answer lost: nobody gets a second one, whoever tries again', async (kind, status) => {
    const event = await newEvent({ status })
    const people2 = [await registrant(event, 'registered'), await registrant(event, 'registered')]
    await startAnnouncement(event, kind)
    const resend = provider()
    answerWith(async (ms, key) => {
      await resend.sendBatch(ms, key)
      throw outage()
    })
    await continueAnnouncement(event, kind, { failedOnly: false })
    expect(await statuses(event, kind)).toStrictEqual(['failed', 'failed'])
    answerWith(resend.sendBatch)
    if (kind === 'event_cancelled') {
      await back(event, '5 minutes')
      await retryNotices()
    } else {
      // the admin, before the cron
      await continueAnnouncement(event, kind, { failedOnly: true })
    }
    expect(resend.delivered.sort()).toStrictEqual(people2.map((p) => p.email).sort())
    expect(await statuses(event, kind)).toStrictEqual(['sent', 'sent'])
  })

  it('one that may have gone is not sent again once Resend may have forgotten its key, by the cron or the button', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    down(outage)
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    // it may have been told, so a second cancellation doesn't count it either
    expect(await cancellationRecipientCount(event)).toBe(0)
    await back(event, '1 day')
    answerWith(null)
    log = []
    await retryNotices()
    expect(await continueAnnouncement(event, 'event_cancelled', { failedOnly: true })).toStrictEqual({ sent: 0, failed: 0, remaining: 0 })
    expect(asked(event)).toHaveLength(0)
    expect(await statuses(event, 'event_cancelled')).toStrictEqual(['failed'])
  })

  it('finishes a notice whose page was closed halfway', async () => {
    const event = await newEvent({ status: 'cancelled' })
    const person = await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    await retryNotices()
    expect(asked(event), 'the page may still be sending it').toHaveLength(0)
    await back(event, '3 minutes')
    await retryNotices()
    expect(asked(event).flatMap((c) => c.emails.map((m) => m.to))).toStrictEqual([person.email])
  })

  it('someone who left since the change notice failed is not told of it', async () => {
    const event = await newEvent()
    const [stays, left] = [await registrant(event, 'registered'), await registrant(event, 'registered')]
    await startAnnouncement(event, 'event_changed')
    down(refusal)
    await continueAnnouncement(event, 'event_changed', { failedOnly: false })
    await query("update registrations set status = 'cancelled', cancelled_at = now() where event_id = $1 and user_id = (select id from profiles where email = $2)", [event, left.email])
    await back(event, '5 minutes')
    answerWith(null)
    log = []
    await retryNotices()
    expect(asked(event).flatMap((c) => c.emails.map((m) => m.to))).toStrictEqual([stays.email])
    expect((await statuses(event, 'event_changed')).sort()).toStrictEqual(['sent', 'skipped'])
  })

  // review of #85, finding 3
  const end = (event: number) =>
    query("update events set registration_closes_at = now() - interval '3 hours', starts_at = now() - interval '2 hours', ends_at = now() - interval '1 second' where id = $1", [event])

  it('a failed change notice is dropped once the event is over, by the cron and by the button', async () => {
    for (const again of [() => retryNotices(), (event: number) => continueAnnouncement(event, 'event_changed', { failedOnly: true })]) {
      const event = await newEvent()
      await registrant(event, 'registered')
      await startAnnouncement(event, 'event_changed')
      down(refusal)
      await continueAnnouncement(event, 'event_changed', { failedOnly: false })
      await back(event, '5 minutes')
      await end(event)
      answerWith(null)
      log = []
      await again(event)
      expect(asked(event)).toHaveLength(0)
      expect(await statuses(event, 'event_changed')).toStrictEqual(['skipped'])
    }
  })

  it('a change notice left in the queue is dropped once the event is over', async () => {
    const event = await newEvent()
    await registrant(event, 'registered')
    await startAnnouncement(event, 'event_changed')
    await back(event, '1 hour')
    await end(event)
    await retryNotices()
    expect(asked(event)).toHaveLength(0)
    expect(await statuses(event, 'event_changed')).toStrictEqual(['skipped'])
  })

  it('a change notice the admin starts after the event still goes, once', async () => {
    const event = await newEvent()
    const person = await registrant(event, 'registered')
    await end(event)
    await startAnnouncement(event, 'event_changed')
    expect(await continueAnnouncement(event, 'event_changed', { failedOnly: false })).toStrictEqual({ sent: 1, failed: 0, remaining: 0 })
    expect(sentTo()).toStrictEqual([person.email])
  })

  it('the cron sends no cancellation left from an event that is over; only the admin can', async () => {
    const event = await newEvent({ status: 'cancelled' })
    const person = await registrant(event, 'registered')
    await startAnnouncement(event, 'event_cancelled')
    await back(event, '1 hour')
    await end(event)
    await retryNotices()
    expect(asked(event)).toHaveLength(0)
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    expect(sentTo()).toStrictEqual([person.email])
  })

  // review of #85, finding 5
  it('an address the provider refused in a batch asked for again was not told: it goes under a new key, however late', async () => {
    const event = await newEvent({ status: 'cancelled' })
    const [good, bad] = [await registrant(event, 'registered'), await registrant(event, 'registered')]
    await startAnnouncement(event, 'event_cancelled')
    down(outage)
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: false })
    await back(event, '5 minutes')
    answerWith(async (ms) => ({
      ids: ms.map((m) => (m.to === bad.email ? '' : `msg-${++sentIds}`)),
      rejected: ms.flatMap((m, index) => (m.to === bad.email ? [{ index, message: 'Mailbox unavailable.' }] : [])),
    }))
    await retryNotices()
    expect(await query('select email, status, maybe_sent_at is null as refused from email_deliveries where event_id = $1 order by id', [event])).toStrictEqual([
      { email: good.email, status: 'sent', refused: false },
      { email: bad.email, status: 'failed', refused: true },
    ])
    await back(event, '1 day')
    answerWith(null)
    const before = new Set(asked(event).map((c) => c.key))
    log = []
    await continueAnnouncement(event, 'event_cancelled', { failedOnly: true })
    expect(sentTo()).toStrictEqual([bad.email])
    expect(before.has(calls()[0].key)).toBe(false)
  })

  // review of #85, finding 4: which failures the panel may offer to resend
  describe('noticeProgress', () => {
    async function failedNotice(kind: 'event_cancelled' | 'event_changed', status: 'cancelled' | 'published', error: () => Error) {
      const event = await newEvent({ status })
      const people2 = [await registrant(event, 'registered'), await registrant(event, 'registered')]
      await startAnnouncement(event, kind)
      down(error)
      await continueAnnouncement(event, kind, { failedOnly: false })
      return { event, people2 }
    }

    it('a failure that can go again is neither unsure nor outdated', async () => {
      for (const error of [refusal, outage]) {
        const { event } = await failedNotice('event_cancelled', 'cancelled', error)
        expect(await noticeProgress(event, 'event_cancelled')).toStrictEqual({ total: 2, sent: 0, failed: 2, queued: 0, unsure: 0, outdated: 0 })
      }
    })

    it('unsure: may have arrived, too long ago to go again', async () => {
      const { event } = await failedNotice('event_cancelled', 'cancelled', outage)
      await back(event, '1 day')
      expect(await noticeProgress(event, 'event_cancelled')).toMatchObject({ failed: 2, unsure: 2, outdated: 0 })
    })

    it('outdated: a change someone no longer registered would get, or whose event is over or cancelled; a cancellation of an event published again', async () => {
      const change = await failedNotice('event_changed', 'published', refusal)
      await query("update registrations set status = 'cancelled', cancelled_at = now() where event_id = $1 and user_id = $2", [change.event, change.people2[0].id])
      expect(await noticeProgress(change.event, 'event_changed')).toMatchObject({ failed: 2, unsure: 0, outdated: 1 })
      await end(change.event)
      expect(await noticeProgress(change.event, 'event_changed')).toMatchObject({ failed: 2, unsure: 0, outdated: 2 })
      const stopped = await failedNotice('event_changed', 'published', refusal)
      await setStatus(stopped.event, 'cancelled')
      expect(await noticeProgress(stopped.event, 'event_changed')).toMatchObject({ failed: 2, outdated: 2 })
      const { event } = await failedNotice('event_cancelled', 'cancelled', refusal)
      await setStatus(event, 'published')
      expect(await noticeProgress(event, 'event_cancelled')).toMatchObject({ failed: 2, outdated: 2 })
    })
  })

  it('never touches an announcement', async () => {
    const event = await newEvent()
    audience.list = people(1)
    await startAnnouncement(event, 'announcement')
    down(refusal)
    await continueAnnouncement(event, 'announcement', { failedOnly: false })
    await back(event, '3 hours')
    log = []
    await retryNotices()
    expect(asked(event)).toHaveLength(0)
  })
})
