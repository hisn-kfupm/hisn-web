import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRegistration, createEvent, createUser, pgAdmin } from './helpers'

vi.mock('server-only', () => ({}))

const as = vi.hoisted(() => ({ user: null as { id: string; email: string } | null }))
// The actions run as this test's user (their own client, so row-level security applies) and with their session. The
// outbox is real; only the send itself is mocked.
vi.mock('@/lib/db/prod', async (original) => {
  const { clientAs } = await import('./helpers')
  const real = await original<typeof import('@/lib/db/prod')>()
  return { ...real, supabaseProdServer: async () => clientAs(as.user!) }
})
vi.mock('@/lib/auth/session', () => ({ getSession: async () => as.user && { userId: as.user.id, email: as.user.email } }))
const send = vi.hoisted(() => ({ sendEmail: vi.fn(), sendBatch: vi.fn() }))
vi.mock('@/lib/email/send', () => send)
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { cancelAction, joinWaitlistAction, registerAction } from '@/app/events/[id]/actions'
import type { OutgoingEmail } from '@/lib/email/send'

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

async function newUser(withProfile = true) {
  const user = await createUser({ withProfile })
  users.push(user.id)
  return user
}

async function newEvent(capacity: number | null = null) {
  const id = await createEvent({ capacity })
  events.push(id)
  return id
}

/** the kinds and statuses of an event's emails, oldest first */
const emails = (eventId: number) =>
  query<{ kind: string; email: string; status: string }>('select kind, email, status from email_deliveries where event_id = $1 order by id', [eventId])
/** the addresses sendEmail was given */
const sentTo = () => send.sendEmail.mock.calls.map(([m]) => (m as OutgoingEmail).to)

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

/* dev-2 D2-11 */
describe('registerAction', () => {
  it('registers once: registered, then already_registered, with one row', async () => {
    as.user = await newUser()
    const event = await newEvent()
    expect(await registerAction(event)).toBe('registered')
    expect(await registerAction(event)).toBe('already_registered')
    expect((await query('select 1 from registrations where event_id = $1 and user_id = $2', [event, as.user.id])).length).toBe(1)
  })

  /* The rest of D2-11's rules, against the real functions and outbox */
  it('sends the confirmation straight away', async () => {
    as.user = await newUser()
    const event = await newEvent()
    await registerAction(event)
    expect(sentTo()).toStrictEqual([as.user.email])
    expect(await emails(event)).toStrictEqual([{ kind: 'confirmation', email: as.user.email, status: 'sent' }])
  })

  it('asks for the profile first, and writes nothing', async () => {
    as.user = await newUser(false)
    const event = await newEvent()
    expect(await registerAction(event)).toStrictEqual({ needsProfile: true })
    expect(await query('select 1 from registrations where event_id = $1', [event])).toHaveLength(0)
    expect(send.sendEmail).not.toHaveBeenCalled()
  })
})

describe('joinWaitlistAction', () => {
  it('joins a full event at its place, and sends the waitlist email straight away', async () => {
    const event = await newEvent(1)
    await addRegistration((await newUser()).id, event)
    as.user = await newUser()
    expect(await joinWaitlistAction(event)).toStrictEqual({ result: 'waitlisted', position: 1 })
    expect(await emails(event)).toStrictEqual([{ kind: 'waitlist_joined', email: as.user.email, status: 'sent' }])
  })
})

describe('cancelAction', () => {
  it('cancels a seat, promotes the first person waiting, and sends both emails straight away', async () => {
    const event = await newEvent(1)
    const seated = await newUser()
    as.user = seated
    expect(await registerAction(event)).toBe('registered')
    const waiting = await newUser()
    as.user = waiting
    expect(await joinWaitlistAction(event)).toStrictEqual({ result: 'waitlisted', position: 1 })
    vi.clearAllMocks()
    as.user = seated
    expect(await cancelAction(event)).toBe('cancelled')
    expect(sentTo().sort()).toStrictEqual([seated.email, waiting.email].sort())
    expect(await emails(event)).toStrictEqual([
      { kind: 'confirmation', email: seated.email, status: 'sent' },
      { kind: 'waitlist_joined', email: waiting.email, status: 'sent' },
      { kind: 'cancel_confirmation', email: seated.email, status: 'sent' },
      { kind: 'promoted', email: waiting.email, status: 'sent' },
    ])
  })
})
