// dev-1 D1-11 and D1-13: the visitor's own status on an event page, against local Supabase (`supabase start`,
// then `npm run db:reset`). Row-level security shows an admin every registration
// (registrations_select_own_or_admin), so the query must ask for the visitor's own row. Here
// supabaseProdServer() is a client signed in as the user under test, and getSession() returns that user.
import { describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addRegistration, clientAs, createEvent, createUser } from '@/tests/db/helpers'

type User = { id: string; email: string }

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

const { myStatus } = await import('@/lib/events/mine')

function signInAs(user: User) {
  session.user = user
  session.client = clientAs(user)
}

describe('myStatus against the database', () => {
  it('an admin gets their own status, not the registrations their session can read', async () => {
    const admin = await createUser({ isAdmin: true })
    const [first, second] = await Promise.all([createUser(), createUser()])
    const event = await createEvent({ capacity: 10 })
    await addRegistration(first.id, event, 'registered')
    await addRegistration(second.id, event, 'registered')
    signInAs(admin)

    // the premise: the admin's own session reads both rows
    const { data, error } = await session.client!.from('registrations').select('user_id').eq('event_id', event)
    expect(error).toBeNull()
    expect(data).toHaveLength(2)

    expect(await myStatus(event)).toBeNull()
    await addRegistration(admin.id, event, 'waitlisted')
    expect(await myStatus(event)).toBe('waitlisted')
  })

  it('a member gets their own status', async () => {
    const [member, other] = await Promise.all([createUser(), createUser()])
    const event = await createEvent({ capacity: 10 })
    await addRegistration(other.id, event, 'registered')
    signInAs(member)
    expect(await myStatus(event)).toBeNull()
    await addRegistration(member.id, event, 'registered')
    expect(await myStatus(event)).toBe('registered')
  })
})
