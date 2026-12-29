import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRegistration, createEvent, createUser, pgAdmin } from './helpers'

vi.mock('server-only', () => ({}))
const send = vi.hoisted(() => ({ sendEmail: vi.fn(), sendBatch: vi.fn() }))
vi.mock('@/lib/email/send', async (original) => ({ ...(await original<typeof import('@/lib/email/send')>()), ...send })) // the real SendError stays
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))

import { failedEmails, flushOutboxFor, flushQueuedForEvent, flushStale, resendFailed } from '@/lib/email/outbox'
import { SendError, type OutgoingEmail } from '@/lib/email/send'
import { reportError } from '@/lib/monitoring/report'

async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pgAdmin()
  try {
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

const users: string[] = []
const events: number[] = []

async function newEvent(): Promise<number> {
  const id = await createEvent()
  events.push(id)
  return id
}

/**
 * A queued email_deliveries row about a new registration (a new user with a profile), created `age` ago and,
 * with `claimedAgo`, already claimed by another sender that long ago.
 */
async function queued(opts: { kind?: string; age?: string; eventId?: number; claimedAgo?: string } = {}) {
  const user = await createUser()
  users.push(user.id)
  const eventId = opts.eventId ?? (await newEvent())
  const kind = opts.kind ?? 'confirmation'
  const registrationId = await addRegistration(user.id, eventId, kind === 'waitlist_joined' ? 'waitlisted' : 'registered')
  const [row] = await query<{ id: string }>(
    `insert into email_deliveries (event_id, registration_id, kind, email, locale, created_at, attempted_at)
     values ($1, $2, $3, $4, 'ar', now() - $5::interval, now() - $6::interval) returning id`,
    [eventId, kind === 'announcement' ? null : registrationId, kind, user.email, opts.age ?? '3 minutes', opts.claimedAgo ?? null],
  )
  return { id: Number(row.id), email: user.email, eventId, registrationId }
}

type Status = { status: string; error: string | null; provider_message_id: string | null }
const stored = async (id: number) => (await query<Status>('select status, error, provider_message_id from email_deliveries where id = $1', [id]))[0]
/** how many emails went to this address (other suites' leftover rows may be sent too) */
const sentTo = (address: string) => send.sendEmail.mock.calls.filter(([m]) => (m as OutgoingEmail).to === address).length

beforeAll(async () => {
  // Rows other suites left queued long ago would otherwise be sent by the runs below, before these tests' rows:
  // a call sends at most 100, oldest first.
  send.sendEmail.mockResolvedValue({ id: 'drain' })
  for (let call = 0; call < 50; call++) {
    const { sent, failed } = await flushStale()
    if (sent + failed === 0) break
  }
})

beforeEach(() => {
  vi.clearAllMocks()
  let n = 0
  send.sendEmail.mockImplementation(async () => ({ id: `msg-${++n}` }))
})

afterAll(async () => {
  await query('delete from email_deliveries where event_id = any($1)', [events])
  await query('delete from events where id = any($1)', [events])
  await query('delete from auth.users where id = any($1)', [users])
})

/* dev-2 D2-8, spec §10.3 */
describe('flushStale', () => {
  it('sends a queued confirmation older than 2 minutes, once, and marks it sent', async () => {
    const row = await queued({ age: '3 minutes' })
    await flushStale()
    expect(sentTo(row.email)).toBe(1)
    expect(await stored(row.id)).toMatchObject({ status: 'sent', error: null })
    expect((await stored(row.id)).provider_message_id).toMatch(/^msg-/)
  })

  it('leaves a row queued 1 minute ago', async () => {
    const row = await queued({ age: '1 minute' })
    await flushStale()
    expect(sentTo(row.email)).toBe(0)
    expect((await stored(row.id)).status).toBe('queued')
  })

  it('marks a row failed, with the error, when sending throws, and reports it', async () => {
    const row = await queued({ age: '3 minutes' })
    send.sendEmail.mockImplementation(async (m: OutgoingEmail) => {
      if (m.to === row.email) throw new Error('boom')
      return { id: 'other' }
    })
    await flushStale()
    const after = await stored(row.id)
    expect(after.status).toBe('failed')
    expect(after.error).toContain('boom')
    expect(reportError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }), { level: 'error', tags: { kind: 'confirmation' } })
  })

  it('sends one stale row exactly once when two runs race', async () => {
    const row = await queued({ age: '3 minutes' })
    await Promise.all([flushStale(), flushStale()])
    expect(sentTo(row.email)).toBe(1)
    expect((await stored(row.id)).status).toBe('sent')
  })

  it('never sends an announcement (D2-14 sends those)', async () => {
    const row = await queued({ kind: 'announcement', age: '3 minutes' })
    await flushStale()
    expect(sentTo(row.email)).toBe(0)
    expect((await stored(row.id)).status).toBe('queued')
  })

  /* The rest of D2-8's rules */
  it('marks a row skipped when the allowlist holds it back', async () => {
    const row = await queued({ age: '3 minutes' })
    send.sendEmail.mockResolvedValue({ skipped: true })
    await flushStale()
    expect((await stored(row.id)).status).toBe('skipped')
  })

  it('keeps the first 500 characters of a long error', async () => {
    const row = await queued({ age: '3 minutes' })
    send.sendEmail.mockRejectedValue(new Error('x'.repeat(600)))
    await flushStale()
    expect((await stored(row.id)).error).toHaveLength(500)
  })

  // review of D2-8: a cut inside an emoji, or text Postgres can't store, made the status update fail, so the row
  // stayed queued and was sent again every 5 minutes
  it('records any error: cut at 500 characters, never inside one, and without text Postgres cannot store', async () => {
    const emoji = await queued({ age: '3 minutes' })
    const broken = await queued({ age: '3 minutes' })
    send.sendEmail.mockImplementation(async (m: OutgoingEmail) => {
      throw new Error(m.to === emoji.email ? 'a' + '😀'.repeat(600) : 'x\ud83d\u0000y')
    })
    await flushStale()
    const first = await stored(emoji.id)
    expect(first.status).toBe('failed')
    // 500 characters: the 'a' and 499 whole emoji (a cut at 500 UTF-16 units would have split the 250th)
    expect(first.error).toBe('a' + '😀'.repeat(499))
    expect(await stored(broken.id)).toMatchObject({ status: 'failed', error: 'x�y' })
  })

  it('leaves a row another sender claimed under 5 minutes ago, and takes over one claimed longer ago', async () => {
    const recent = await queued({ age: '10 minutes', claimedAgo: '1 minute' })
    const stuck = await queued({ age: '10 minutes', claimedAgo: '6 minutes' })
    await flushStale()
    expect(sentTo(recent.email)).toBe(0)
    expect((await stored(recent.id)).status).toBe('queued')
    expect(sentTo(stuck.email)).toBe(1)
    expect((await stored(stuck.id)).status).toBe('sent')
  })

  it('returns how many it sent and how many failed', async () => {
    const good = await queued({ age: '3 minutes' })
    const bad = await queued({ age: '3 minutes' })
    send.sendEmail.mockImplementation(async (m: OutgoingEmail) => {
      if (m.to === bad.email) throw new Error('boom')
      return { id: `msg-${good.id}` }
    })
    expect(await flushStale()).toStrictEqual({ sent: 1, failed: 1 })
  })
})

describe('flushQueuedForEvent', () => {
  it("sends event A's queued rows, however new, in order, and leaves event B's queued", async () => {
    const [a, b] = [await newEvent(), await newEvent()]
    const first = await queued({ eventId: a, age: '0 minutes' })
    const second = await queued({ eventId: a, kind: 'cancel_confirmation', age: '0 minutes' })
    const other = await queued({ eventId: b, age: '0 minutes' })
    await flushQueuedForEvent(a)
    expect(send.sendEmail.mock.calls.map(([m]) => (m as OutgoingEmail).to)).toStrictEqual([first.email, second.email])
    expect((await stored(first.id)).status).toBe('sent')
    expect((await stored(other.id)).status).toBe('queued')
  })

  it('sends confirmation, promoted, waitlist_joined and cancel_confirmation, and leaves the other kinds to D2-14', async () => {
    const event = await newEvent()
    const kinds = ['confirmation', 'promoted', 'waitlist_joined', 'cancel_confirmation', 'announcement', 'event_cancelled', 'event_changed']
    const rows = new Map<string, Awaited<ReturnType<typeof queued>>>()
    for (const kind of kinds) rows.set(kind, await queued({ eventId: event, kind, age: '0 minutes' }))
    await flushQueuedForEvent(event)
    for (const kind of kinds) {
      const sent = ['confirmation', 'promoted', 'waitlist_joined', 'cancel_confirmation'].includes(kind)
      expect(sentTo(rows.get(kind)!.email), kind).toBe(sent ? 1 : 0)
      expect((await stored(rows.get(kind)!.id)).status, kind).toBe(sent ? 'sent' : 'queued')
    }
  })
})

describe('flushOutboxFor', () => {
  it('sends the queued rows of the given registrations only', async () => {
    const one = await queued({ age: '0 minutes' })
    const two = await queued({ age: '0 minutes' })
    await flushOutboxFor([one.registrationId])
    expect(sentTo(one.email)).toBe(1)
    expect(sentTo(two.email)).toBe(0)
    expect((await stored(two.id)).status).toBe('queued')
  })

  it('does nothing for no registrations', async () => {
    await flushOutboxFor([])
    expect(send.sendEmail).not.toHaveBeenCalled()
  })
})

/*
  Emails about a registration are tried up to three times: again after 5 minutes, then after an hour, and never sent
  twice. The rows are moved back in time instead of waiting.
*/
describe('a failed registration email', () => {
  const refusal = () => new SendError('Resend: too many requests', 'rate_limit_exceeded')
  const outage = () => new SendError('Resend: unable to fetch data', 'application_error')
  const invalid = () => new SendError('Resend: invalid `to` field', 'validation_error')

  const tries = (address: string) => send.sendEmail.mock.calls.filter(([m]) => (m as OutgoingEmail).to === address) as [OutgoingEmail, string][]
  const back = (id: number, by: string) =>
    query("update email_deliveries set attempted_at = attempted_at - $2::interval, maybe_sent_at = maybe_sent_at - $2::interval, created_at = created_at - $2::interval where id = $1", [id, by])
  const status = async (id: number) => (await stored(id)).status

  /** sending to this address throws each of these in turn, then works */
  function failFor(address: string, ...errors: Error[]) {
    send.sendEmail.mockImplementation(async (m: OutgoingEmail) => {
      const error = m.to === address ? errors.shift() : undefined
      if (error) throw error
      return { id: 'msg' }
    })
  }
  /** what really arrives, as Resend does it: a key it took is answered again without sending; `lose` answers get lost */
  function provider(address: string, lose: number) {
    const taken = new Map<string, string>()
    const delivered: string[] = []
    send.sendEmail.mockImplementation(async (m: OutgoingEmail, key?: string) => {
      if (m.to !== address) return { id: 'other' }
      if (key === undefined || !taken.has(key)) {
        delivered.push(m.subject)
        if (key !== undefined) taken.set(key, m.subject)
      } else if (taken.get(key) !== m.subject) throw new SendError('Resend: key used with another payload', 'invalid_idempotent_request')
      if (lose-- > 0) throw outage()
      return { id: 'msg' }
    })
    return delivered
  }

  it.each(['confirmation', 'promoted', 'waitlist_joined', 'cancel_confirmation'])('%s: tried again after 5 minutes, and sent once', async (kind) => {
    const row = await queued({ kind })
    failFor(row.email, refusal())
    await flushStale()
    expect(await stored(row.id)).toMatchObject({ status: 'failed', error: 'Resend: too many requests' })
    await flushStale()
    expect(tries(row.email), 'not at once').toHaveLength(1)
    await back(row.id, '5 minutes')
    await flushStale()
    expect(await stored(row.id)).toMatchObject({ status: 'sent', error: null, provider_message_id: 'msg' })
    await back(row.id, '3 hours')
    await flushStale()
    expect(tries(row.email)).toHaveLength(2)
  })

  it('three attempts at most: the third an hour after the second, then it stays failed', async () => {
    const row = await queued()
    failFor(row.email, outage(), refusal(), invalid(), outage())
    await flushStale()
    await back(row.id, '5 minutes')
    await flushStale()
    await back(row.id, '50 minutes')
    await flushStale()
    expect(tries(row.email), 'the third waits its hour').toHaveLength(2)
    await back(row.id, '10 minutes')
    await flushStale()
    expect(tries(row.email)).toHaveLength(3)
    await back(row.id, '5 hours')
    await flushStale()
    await flushQueuedForEvent(row.eventId)
    expect(tries(row.email)).toHaveLength(3)
    expect(await stored(row.id)).toMatchObject({ status: 'failed', error: 'Resend: invalid `to` field' })
  })

  it('another action on the event never tries it sooner', async () => {
    const row = await queued()
    failFor(row.email, refusal())
    await flushQueuedForEvent(row.eventId)
    await flushQueuedForEvent(row.eventId)
    await flushOutboxFor([row.registrationId])
    expect(tries(row.email)).toHaveLength(1)
  })

  it('every attempt has the same idempotency key, its own', async () => {
    const [a, b] = [await queued(), await queued()]
    failFor(a.email, outage())
    await flushStale()
    await back(a.id, '5 minutes')
    await flushStale()
    const keys = tries(a.email).map(([, key]) => key)
    expect(keys).toHaveLength(2)
    expect(keys[0]).toMatch(new RegExp(`^confirmation-${a.id}-[0-9a-f]{16}$`))
    expect(keys[1]).toBe(keys[0])
    expect(tries(b.email)[0][1]).not.toBe(keys[0])
  })

  it('sent but its answer lost: the attempts after it deliver nothing more, and it counts as sent', async () => {
    const row = await queued()
    const delivered = provider(row.email, 1)
    await flushStale()
    await back(row.id, '5 minutes')
    await flushStale()
    expect(delivered).toHaveLength(1)
    expect(await status(row.id)).toBe('sent')
  })

  it('…also when the event was renamed in between: the provider refuses the key, so the first one went', async () => {
    const row = await queued()
    const delivered = provider(row.email, 1)
    await flushStale()
    await query("update events set title = 'عنوان آخر' where id = $1", [row.eventId])
    await back(row.id, '5 minutes')
    await flushStale()
    expect(delivered).toHaveLength(1)
    expect(await status(row.id)).toBe('sent')
  })

  it('a key someone else used is not a sent email', async () => {
    const row = await queued()
    failFor(row.email, new SendError('Resend: key used', 'invalid_idempotent_request'))
    await flushStale()
    expect(await status(row.id)).toBe('failed')
  })

  it('one that may have gone is not tried once Resend may have forgotten its key (24 hours); one refused still is', async () => {
    const [unsure, refused] = [await queued(), await queued()]
    send.sendEmail.mockImplementation(async (m: OutgoingEmail) => {
      if (m.to === unsure.email) throw outage()
      if (m.to === refused.email) throw refusal()
      return { id: 'other' }
    })
    await flushStale()
    await back(unsure.id, '23 hours')
    await back(refused.id, '23 hours')
    send.sendEmail.mockResolvedValue({ id: 'msg' })
    await flushStale()
    expect(tries(unsure.email)).toHaveLength(1)
    expect(await status(unsure.id)).toBe('failed')
    expect(await status(refused.id)).toBe('sent')
  })

  it('a sender that stopped halfway counts as an attempt: the same key again, three times at most', async () => {
    const row = await queued()
    failFor(row.email, outage(), outage(), outage(), outage())
    for (let run = 1; run <= 4; run++) {
      await flushStale()
      // as it stands when the run dies before recording how it went
      if (run < 4) await query("update email_deliveries set status = 'queued', attempted_at = now() - interval '2 hours' where id = $1", [row.id])
    }
    expect(tries(row.email)).toHaveLength(3)
    expect(new Set(tries(row.email).map(([, key]) => key)).size).toBe(1)
    expect(await status(row.id)).toBe('failed')
  })

  it('two runs at once try it once', async () => {
    const row = await queued()
    failFor(row.email, refusal())
    await flushStale()
    await back(row.id, '5 minutes')
    await Promise.all([flushStale(), flushStale(), flushQueuedForEvent(row.eventId)])
    expect(tries(row.email)).toHaveLength(2)
  })

  it('a failure from before attempts were counted is left to the admin', async () => {
    const row = await queued({ claimedAgo: '3 hours' })
    await query("update email_deliveries set status = 'failed', error = 'old' where id = $1", [row.id])
    await flushStale()
    expect(tries(row.email)).toHaveLength(0)
  })

  it.each([
    ['the person cancelled since', 'confirmation', "insert into email_deliveries (event_id, registration_id, kind, email, status) select event_id, registration_id, 'cancel_confirmation', email, 'sent' from email_deliveries where id = $1"],
    ['the person got a seat since', 'waitlist_joined', "insert into email_deliveries (event_id, registration_id, kind, email, status) select event_id, registration_id, 'promoted', email, 'sent' from email_deliveries where id = $1"],
    ['the event was cancelled', 'promoted', "update events set status = 'cancelled' where id = (select event_id from email_deliveries where id = $1)"],
    ['the event is over', 'confirmation', "update events set starts_at = now() - interval '3 hours', ends_at = now() - interval '1 hour', registration_closes_at = now() - interval '3 hours' where id = (select event_id from email_deliveries where id = $1)"],
  ])('is dropped, not sent late, when %s', async (_, kind, sql) => {
    const row = await queued({ kind })
    failFor(row.email, refusal())
    await flushStale()
    await query(sql, [row.id])
    await back(row.id, '5 minutes')
    await flushStale()
    expect(tries(row.email)).toHaveLength(1)
    expect(await status(row.id)).toBe('skipped')
  })

  describe('"resend to failed" (resendFailed)', () => {
    /** a row of this event after its three attempts */
    async function givenUp(eventId: number, error: () => Error, kind = 'confirmation') {
      const row = await queued({ eventId, kind })
      failFor(row.email, error(), error(), error())
      await flushQueuedForEvent(eventId)
      for (const wait of ['5 minutes', '1 hour']) {
        await back(row.id, wait)
        await flushQueuedForEvent(eventId)
      }
      expect(await status(row.id)).toBe('failed')
      vi.clearAllMocks()
      return row
    }

    it('sends the event’s failed emails now, once each, and leaves the sent ones and other events alone', async () => {
      const event = await newEvent()
      const good = await queued({ eventId: event })
      await flushQueuedForEvent(event)
      const [a, b, other] = [await givenUp(event, refusal), await givenUp(event, invalid, 'promoted'), await givenUp(await newEvent(), refusal)]
      expect(await failedEmails(event)).toStrictEqual({ failed: 2, unsure: 0 })
      send.sendEmail.mockResolvedValue({ id: 'msg' })
      expect(await resendFailed(event)).toStrictEqual({ sent: 2, failed: 0 })
      expect([sentTo(a.email), sentTo(b.email), sentTo(good.email), sentTo(other.email)]).toStrictEqual([1, 1, 0, 0])
      expect(await failedEmails(event)).toStrictEqual({ failed: 0, unsure: 0 })
      expect(await resendFailed(event)).toStrictEqual({ sent: 0, failed: 0 })
      expect(sentTo(a.email)).toBe(1)
    })

    it('still failing: it says so, and can be pressed again', async () => {
      const event = await newEvent()
      const row = await givenUp(event, refusal)
      failFor(row.email, refusal())
      expect(await resendFailed(event)).toStrictEqual({ sent: 0, failed: 1 })
      expect(await failedEmails(event)).toStrictEqual({ failed: 1, unsure: 0 })
      expect(await resendFailed(event)).toStrictEqual({ sent: 1, failed: 0 })
    })

    it('one that may have gone keeps its key within the day, and is never sent again after it', async () => {
      const event = await newEvent()
      const row = await queued({ eventId: event })
      const delivered = provider(row.email, 1)
      await flushQueuedForEvent(event)
      expect(await resendFailed(event)).toStrictEqual({ sent: 1, failed: 0 })
      expect(delivered).toHaveLength(1)

      const lost = await givenUp(event, outage)
      await back(lost.id, '1 day')
      expect(await failedEmails(event)).toStrictEqual({ failed: 0, unsure: 1 })
      expect(await resendFailed(event)).toStrictEqual({ sent: 0, failed: 0 })
      expect(send.sendEmail).not.toHaveBeenCalled()
    })

    it('two admins at once: each email goes once', async () => {
      const event = await newEvent()
      const rows = [await givenUp(event, refusal), await givenUp(event, refusal), await givenUp(event, refusal)]
      send.sendEmail.mockResolvedValue({ id: 'msg' })
      await Promise.all([resendFailed(event), resendFailed(event), flushStale()])
      expect(rows.map((row) => sentTo(row.email))).toStrictEqual([1, 1, 1])
    })
  })
})
