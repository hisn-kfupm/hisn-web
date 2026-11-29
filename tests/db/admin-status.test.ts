// dev-1 D1-15: setStatus and deleteEvent against local Supabase (`supabase start`, then `npm run db:reset`).
// The database client and the session are the user under test, so requireAdmin runs for real: both its stand-in
// imports on main and D2-4/A-2's modules are mocked (a mock of a module that doesn't exist is ignored).
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { addRegistration, clientAs, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'
import { SEED } from '@/tests/fixtures/seed'

type User = { id: string; email: string }

const as = vi.hoisted(() => ({ user: null as User | null, client: null as unknown as SupabaseClient }))

vi.mock('@/lib/db/prod', () => ({ supabaseProdServer: async () => as.client }))
vi.mock('@/lib/db/prod-stub', () => ({ supabaseProdServer: async () => as.client }))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => (as.user ? { userId: as.user.id, email: as.user.email } : null) }))
vi.mock('@/lib/auth/session-stub', () => ({ getSession: async () => (as.user ? { userId: as.user.id, email: as.user.email } : null) }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  },
}))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/cache', () => ({ revalidatePath: () => {} }))

const { deleteEvent, setStatus } = await import('@/app/admin/actions')

function signIn(user: User) {
  as.user = user
  as.client = clientAs(user)
}

let db: pg.Client
beforeAll(async () => {
  db = await pgAdmin()
})
afterAll(async () => {
  await db.end()
})

async function statusOf(id: number): Promise<string | undefined> {
  const { rows } = await db.query('select status from events where id = $1', [id])
  return rows[0]?.status
}

describe('setStatus and deleteEvent, as the seed admin', () => {
  beforeEach(() => signIn(SEED.admin))

  it('a draft with someone registered cannot go back to draft', async () => {
    const id = await createEvent({ status: 'draft' })
    await addRegistration((await createUser()).id, id)
    expect(await setStatus(id, 'draft')).toEqual({ ok: false, reason: 'has_registrations' })
  })

  it('an event with only cancelled registrations can go back to draft', async () => {
    const id = await createEvent()
    await addRegistration((await createUser()).id, id, 'cancelled')
    expect(await setStatus(id, 'draft')).toEqual({ ok: true })
    expect(await statusOf(id)).toBe('draft')
  })

  it('an event with one cancelled registration is not deleted: records are kept', async () => {
    const id = await createEvent()
    await addRegistration((await createUser()).id, id, 'cancelled')
    expect(await deleteEvent(id)).toEqual({ ok: false, reason: 'has_registrations' })
    expect(await statusOf(id)).toBe('published')
  })

  it('an event with no registrations is deleted', async () => {
    const id = await createEvent({ status: 'draft' })
    expect(await deleteEvent(id)).toEqual({ ok: true })
    const { rows } = await db.query('select count(*)::int as n from events where id = $1', [id])
    expect(rows[0].n).toBe(0)
  })

  it('an online draft without its meeting link is not published', async () => {
    const id = await createEvent({ status: 'draft', format: 'online' })
    await db.query('delete from event_private where event_id = $1', [id])
    expect(await setStatus(id, 'published')).toEqual({ ok: false, reason: 'missing_meeting_url' })
    expect(await statusOf(id)).toBe('draft')
  })

  it('an online draft with its meeting link is published', async () => {
    const id = await createEvent({ status: 'draft', format: 'online' })
    expect(await setStatus(id, 'published')).toEqual({ ok: true })
    expect(await statusOf(id)).toBe('published')
  })

  it('cancelling is always allowed, sets only the status and keeps every registration', async () => {
    const id = await createEvent()
    const person = await createUser()
    await addRegistration(person.id, id)
    expect(await setStatus(id, 'cancelled')).toEqual({ ok: true })
    expect(await statusOf(id)).toBe('cancelled')
    const { rows } = await db.query('select status from registrations where event_id = $1', [id])
    expect(rows).toEqual([{ status: 'registered' }])
  })
})

describe('setStatus, as someone who is not an admin', () => {
  it('redirects, and the row is unchanged', async () => {
    const id = await createEvent({ status: 'published' })
    signIn(await createUser())
    await expect(setStatus(id, 'draft')).rejects.toThrow('NEXT_REDIRECT /ar')
    expect(await statusOf(id)).toBe('published')
  })
})
