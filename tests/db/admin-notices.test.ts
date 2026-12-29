// dev-2 D2-15: the admin's notice actions against local Supabase. The session and the admin's own database client
// are the user under test, so requireAdmin runs for real (its stand-in imports and D2-4/A-2's modules are both
// mocked, as in admin-status.test.ts); the service key stays real. The sender is mocked.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addRegistration, clientAs, createEvent, createUser, pgAdmin } from './helpers'
import { SEED } from '../fixtures/seed'

type User = { id: string; email: string }

const as = vi.hoisted(() => ({ user: null as User | null, client: null as unknown as SupabaseClient }))
const nav = vi.hoisted(() => ({ redirect: vi.fn() }))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/db/prod', async (original) => ({ ...(await original<typeof import('@/lib/db/prod')>()), supabaseProdServer: async () => as.client }))
vi.mock('@/lib/db/prod-stub', () => ({ supabaseProdServer: async () => as.client }))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => (as.user ? { userId: as.user.id, email: as.user.email } : null) }))
vi.mock('@/lib/auth/session-stub', () => ({ getSession: async () => (as.user ? { userId: as.user.id, email: as.user.email } : null) }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), redirect: nav.redirect }))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))
const send = vi.hoisted(() => ({ sendBatch: vi.fn(), sendEmail: vi.fn() }))
vi.mock('@/lib/email/send', async (original) => ({ ...(await original<typeof import('@/lib/email/send')>()), sendBatch: send.sendBatch, sendEmail: send.sendEmail }))
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))

const { cancelAndNotifyAction, continueAction, notifyChangeAction, previewNotice, resendRegistrationEmails, sendAnnouncementAction } = await import('@/app/admin/actions')
const { announcementAudience } = await import('@/lib/email/audience')
const { SendError } = await import('@/lib/email/send')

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

async function newEvent(opts: Parameters<typeof createEvent>[0] = {}) {
  const id = await createEvent(opts)
  events.push(id)
  return id
}
async function newUser() {
  const user = await createUser()
  users.push(user.id)
  return user
}
async function registrant(event: number, status: 'registered' | 'waitlisted' | 'cancelled') {
  const user = await newUser()
  await addRegistration(user.id, event, status)
  return user
}

function signIn(user: User | null) {
  as.user = user
  as.client = user ? clientAs(user) : (null as unknown as SupabaseClient)
}

const deliveries = (event: number) => query<{ kind: string; status: string }>('select kind, status from email_deliveries where event_id = $1 order by id', [event])
const statusOf = async (event: number) => (await query<{ status: string }>('select status from events where id = $1', [event]))[0].status

beforeEach(() => {
  vi.clearAllMocks()
  // redirect() ends the action by throwing, as Next's does
  nav.redirect.mockImplementation((url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  })
  send.sendBatch.mockImplementation(async (ms: unknown[]) => ({ ids: ms.map((_, i) => `msg-${i}`) }))
  signIn(SEED.admin)
})

afterAll(async () => {
  await query('delete from email_deliveries where event_id = any($1)', [events])
  await query('delete from events where id = any($1)', [events])
  await query('delete from auth.users where id = any($1)', [users])
})

/* the tests the task lists */
describe('notice actions', () => {
  it('as a non-admin, sendAnnouncementAction redirects and writes nothing', async () => {
    const event = await newEvent()
    signIn(await newUser())
    await expect(sendAnnouncementAction(event)).rejects.toThrow('NEXT_REDIRECT /ar')
    expect(nav.redirect).toHaveBeenCalledWith('/ar')
    expect(await deliveries(event)).toStrictEqual([])
    expect((await query<{ at: Date | null }>('select announcement_started_at as at from events where id = $1', [event]))[0].at).toBeNull()
  })

  it('as admin, a second sendAnnouncementAction is already_started', async () => {
    const event = await newEvent()
    expect(await sendAnnouncementAction(event)).toStrictEqual({ total: expect.any(Number) })
    expect(await sendAnnouncementAction(event)).toStrictEqual({ error: 'already_started' })
  })

  it('as admin, cancel & notify with 2 registered and 1 waitlisted: total 3, and the event is cancelled', async () => {
    const event = await newEvent({ capacity: 2 })
    await registrant(event, 'registered')
    await registrant(event, 'registered')
    await registrant(event, 'waitlisted')
    expect(await cancelAndNotifyAction(event)).toStrictEqual({ ok: true, total: 3 })
    expect(await statusOf(event)).toBe('cancelled')
  })

  it("an announcement's recipients are the announcement audience", async () => {
    // read just before and just after: another test file may change the audience in between
    const event = await newEvent()
    const before = (await announcementAudience()).length
    const preview = await previewNotice(event, 'announcement')
    const after = (await announcementAudience()).length
    expect([before, after]).toContain(preview.recipients)
  })

  it('the preview has both languages: Arabic right to left, English left to right with the English title', async () => {
    const preview = await previewNotice(SEED.events.open, 'announcement')
    const [{ title_en }] = await query<{ title_en: string }>('select title_en from events where id = $1', [SEED.events.open])
    expect(preview.previews.ar.html).toContain('dir="rtl"')
    expect(preview.previews.en.html).toContain('dir="ltr"')
    expect(preview.previews.en.subject).toContain(title_en)
  })
})

/* The rest of the rules (spec §7.11, §10.3) */
describe('notice actions, more', () => {
  it('every notice action sends a signed-out visitor to sign in and a signed-in non-admin home, writing nothing', async () => {
    const event = await newEvent({ status: 'cancelled' })
    await registrant(event, 'registered')
    const calls = [
      () => previewNotice(event, 'event_cancelled'),
      () => sendAnnouncementAction(event),
      () => continueAction(event, 'event_cancelled', false),
      () => cancelAndNotifyAction(event),
      () => notifyChangeAction(event),
    ]
    for (const user of [null, await newUser()]) {
      signIn(user)
      for (const call of calls) await expect(call()).rejects.toThrow('NEXT_REDIRECT')
    }
    expect(await deliveries(event)).toStrictEqual([])
  })

  it('the notices preview with their own recipients: a cancellation the registered and the waitlisted, a change the registered', async () => {
    const event = await newEvent({ capacity: 1 })
    await registrant(event, 'registered')
    await registrant(event, 'waitlisted')
    await registrant(event, 'cancelled')
    expect((await previewNotice(event, 'event_cancelled')).recipients).toBe(2)
    expect((await previewNotice(event, 'event_changed')).recipients).toBe(1)
  })

  it("a preview's links carry no token, so following one changes nothing", async () => {
    const event = await newEvent()
    const announcement = await previewNotice(event, 'announcement')
    expect(announcement.previews.ar.html).toContain('/ar/unsubscribe"')
    const change = await previewNotice(event, 'event_changed')
    expect(change.previews.en.html).toContain('/en/registrations/cancel"')
    for (const html of [announcement.previews.ar.html, announcement.previews.en.html, change.previews.ar.html, change.previews.en.html]) expect(html).not.toContain('?t=')
  })

  it('continueAction sends what was queued, and answers where the notice stands on the server', async () => {
    const event = await newEvent({ capacity: 2 })
    await registrant(event, 'registered')
    await registrant(event, 'waitlisted')
    expect(await cancelAndNotifyAction(event)).toStrictEqual({ ok: true, total: 2 })
    expect(await continueAction(event, 'event_cancelled', false)).toStrictEqual({ sent: 2, failed: 0, remaining: 0, progress: { total: 2, sent: 2, failed: 0, queued: 0, unsure: 0, outdated: 0 } })
    expect(await deliveries(event)).toStrictEqual([
      { kind: 'event_cancelled', status: 'sent' },
      { kind: 'event_cancelled', status: 'sent' },
    ])
  })

  it('a change notice: total, then in_progress while it is still queued', async () => {
    const event = await newEvent()
    await registrant(event, 'registered')
    expect(await notifyChangeAction(event)).toStrictEqual({ total: 1 })
    expect(await notifyChangeAction(event)).toStrictEqual({ error: 'in_progress' })
  })

  it('refusals come back as answers: announcing a draft is not_published; a second cancellation is in_progress while the first is queued, already_started once it went to everyone', async () => {
    expect(await sendAnnouncementAction(await newEvent({ status: 'draft' }))).toStrictEqual({ error: 'not_published' })
    const event = await newEvent()
    await registrant(event, 'registered')
    expect(await cancelAndNotifyAction(event)).toStrictEqual({ ok: true, total: 1 })
    expect(await cancelAndNotifyAction(event)).toStrictEqual({ ok: false, reason: 'in_progress' })
    await continueAction(event, 'event_cancelled', false)
    expect(await cancelAndNotifyAction(event)).toStrictEqual({ ok: false, reason: 'already_started' })
  })

  // review fix (1 Dec): a cancelled event published again, and cancelled a second time
  it('published again after its cancellation was sent, then cancelled again: the preview counts only those registered since, and cancel & notify tells them', async () => {
    const event = await newEvent({ capacity: 1 }) // full: nobody is given a seat when it is published again
    await registrant(event, 'registered')
    await registrant(event, 'waitlisted')
    expect(await cancelAndNotifyAction(event)).toStrictEqual({ ok: true, total: 2 })
    await continueAction(event, 'event_cancelled', false)
    await query("update events set status = 'published' where id = $1", [event])
    const since = await registrant(event, 'registered')
    expect((await previewNotice(event, 'event_cancelled')).recipients).toBe(1)
    send.sendBatch.mockClear()
    expect(await cancelAndNotifyAction(event)).toStrictEqual({ ok: true, total: 1 })
    const run = await continueAction(event, 'event_cancelled', false)
    expect(run).toMatchObject({ sent: 1, failed: 0, remaining: 0 })
    expect(send.sendBatch.mock.calls.flatMap(([ms]) => (ms as { to: string }[]).map((m) => m.to))).toStrictEqual([since.email])
  })

  /** a confirmation that failed three times */
  async function failedConfirmation(event: number) {
    const user = await registrant(event, 'registered')
    await query(
      `insert into email_deliveries (event_id, registration_id, kind, email, status, attempts, attempted_at)
       select event_id, id, 'confirmation', $2, 'failed', 3, now() from registrations where event_id = $1 and user_id = $3`,
      [event, user.email, user.id],
    )
    return user
  }

  it('resendRegistrationEmails sends the event’s failed registration emails once, and answers what is still failed', async () => {
    const event = await newEvent()
    const [a, b] = [await failedConfirmation(event), await failedConfirmation(event)]
    send.sendEmail.mockImplementation(async (m: { to: string }) => {
      if (m.to === b.email) throw new SendError('Resend: refused', 'validation_error')
      return { id: 'msg' }
    })
    expect(await resendRegistrationEmails(event)).toStrictEqual({ failed: 1, unsure: 0 })
    send.sendEmail.mockResolvedValue({ id: 'msg' })
    expect(await resendRegistrationEmails(event)).toStrictEqual({ failed: 0, unsure: 0 })
    expect(send.sendEmail.mock.calls.map(([m]) => (m as { to: string }).to)).toStrictEqual([a.email, b.email, b.email])
  })

  it('resendRegistrationEmails is the admin’s only, and takes only an event id', async () => {
    const event = await newEvent()
    await failedConfirmation(event)
    signIn(null)
    await expect(resendRegistrationEmails(event)).rejects.toThrow('NEXT_REDIRECT /ar/sign-in')
    signIn(await newUser())
    await expect(resendRegistrationEmails(event)).rejects.toThrow('NEXT_REDIRECT /ar')
    signIn(SEED.admin)
    await expect(resendRegistrationEmails('7' as never)).rejects.toThrow('invalid')
    expect(send.sendEmail).not.toHaveBeenCalled()
    expect(await deliveries(event)).toStrictEqual([{ kind: 'confirmation', status: 'failed' }])
  })

  it('an input that is not an event id or a notice kind is refused before anything is read', async () => {
    await expect(previewNotice(0, 'announcement')).rejects.toThrow('invalid')
    await expect(previewNotice(1.5, 'announcement')).rejects.toThrow('invalid')
    await expect(continueAction(SEED.events.open, 'confirmation' as never, false)).rejects.toThrow('invalid')
    await expect(continueAction(SEED.events.open, 'announcement', 'yes' as never)).rejects.toThrow('invalid')
  })
})
