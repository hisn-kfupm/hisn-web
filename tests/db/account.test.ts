// dev-1 D1-16: loading the account page against local Supabase (`supabase start`, then `npm run db:reset`).
// The loader reads with the person's own session, so the policies (A-4, A-5) decide what it sees: here
// supabaseProdServer() is a client signed in as the user under test, and getSession() returns that user.
// An admin's session can read every profile and registration, so the loader must ask for the person's own.
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addRegistration, clientAs, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'

type User = { id: string; email: string }

vi.mock('server-only', () => ({}))

const session = vi.hoisted(() => ({ client: null as SupabaseClient | null, user: null as User | null }))

vi.mock('@/lib/db/prod', () => ({
  supabaseProdServer: async () => {
    if (!session.client) throw new Error('test: no client set')
    return session.client
  },
}))

vi.mock('@/lib/auth/session', () => ({
  getSession: async () => (session.user ? { userId: session.user.id, email: session.user.email } : null),
}))

const { loadAccount } = await import('@/lib/account/queries')

function signInAs(user: User) {
  session.user = user
  session.client = clientAs(user)
}

async function logTalent(userId: string, submittedAt: string, withdrawnAt: string | null = null) {
  const pg = await pgAdmin()
  try {
    await pg.query('insert into public.talent_submission_log (user_id, submitted_at, withdrawn_at) values ($1, $2, $3)', [userId, submittedAt, withdrawnAt])
  } finally {
    await pg.end()
  }
}

describe('loadAccount against the database', () => {
  it('a member: their profile, their live registrations with each event, and their talent log row', async () => {
    const [member, other] = await Promise.all([createUser(), createUser()])
    const [open, full, draft, left] = await Promise.all([
      createEvent({ capacity: 10 }),
      createEvent({ capacity: 1 }),
      createEvent({ status: 'draft' }),
      createEvent({ capacity: 10 }),
    ])
    await addRegistration(member.id, open, 'registered')
    await addRegistration(other.id, open, 'registered')
    await addRegistration(other.id, full, 'registered')
    await addRegistration(member.id, full, 'waitlisted')
    // a draft's row stays hidden by the events policy; a cancelled registration is not listed
    await addRegistration(member.id, draft, 'registered')
    await addRegistration(member.id, left, 'cancelled')
    await logTalent(member.id, '2026-11-20T10:00:00Z')
    signInAs(member)

    const account = await loadAccount(member.id)

    expect(account.profile).toMatchObject({ email: member.email, locale: 'ar' })
    const rows = account.registrations.map((r) => [r.event.id, r.status]).sort(([a], [b]) => Number(a) - Number(b))
    expect(rows).toEqual([
      [open, 'registered'],
      [full, 'waitlisted'],
    ].sort(([a], [b]) => Number(a) - Number(b)))
    for (const { event } of account.registrations) expect(event.status).toBe('published')
    expect(Date.parse(account.talent!.submitted_at!)).toBe(Date.parse('2026-11-20T10:00:00Z'))
    expect(account.talent!.withdrawn_at).toBeNull()
  })

  it('an admin gets only their own profile and registrations, though their session can read everyone’s', async () => {
    const [admin, other] = await Promise.all([createUser({ isAdmin: true }), createUser()])
    const event = await createEvent({ capacity: 10 })
    await addRegistration(other.id, event, 'registered')
    signInAs(admin)

    // the premise: the admin's session reads the other person's profile and registration
    const profiles = await session.client!.from('profiles').select('id').in('id', [admin.id, other.id])
    expect(profiles.data).toHaveLength(2)
    const registrations = await session.client!.from('registrations').select('user_id').eq('event_id', event)
    expect(registrations.data).toHaveLength(1)

    const account = await loadAccount(admin.id)
    expect(account.profile?.email).toBe(admin.email)
    expect(account.registrations).toEqual([])
    expect(account.talent).toBeNull()
  })

  it('a withdrawal shows in the log row', async () => {
    const member = await createUser()
    await logTalent(member.id, '2026-11-20T10:00:00Z', '2026-11-21T10:00:00Z')
    signInAs(member)
    const { talent } = await loadAccount(member.id)
    expect(Date.parse(talent!.withdrawn_at!)).toBe(Date.parse('2026-11-21T10:00:00Z'))
  })

  it('signed in with no profile yet: no profile, no registrations, no talent row', async () => {
    const user = await createUser({ withProfile: false })
    signInAs(user)
    expect(await loadAccount(user.id)).toEqual({ profile: null, registrations: [], talent: null })
  })
})
