// The door team (spec §7.13) against local Supabase: the site's own pages and actions, with the volunteer's own session,
// so the guards and the database's rules both run for real. supabase/tests/door_team.test.sql covers the functions alone.
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { addRegistration, anonClient, clientAs, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'
import { SEED } from '@/tests/fixtures/seed'
import { t } from '@/lib/i18n/t'
import { signToken } from '@/lib/tokens/sign'

type User = { id: string; email: string }
const as = vi.hoisted(() => ({ user: null as User | null, client: null as unknown as SupabaseClient }))
vi.mock('@/lib/db/prod', async (original) => ({ ...(await original<typeof import('@/lib/db/prod')>()), supabaseProdServer: async () => as.client }))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => (as.user ? { userId: as.user.id, email: as.user.email } : null) }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  useRouter: () => ({ refresh: () => {} }),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  },
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))

const door = await import('@/app/door/actions')
const admin = await import('@/app/admin/attendance-actions')
const team = await import('@/app/admin/door-team/actions')
const { default: DoorPage } = await import('@/app/door/page')
const { default: DoorEventPage } = await import('@/app/door/events/[id]/page')
const { default: DoorCheckInPage } = await import('@/app/door/events/[id]/check-in/page')
const { default: TeamPage } = await import('@/app/admin/door-team/page')
const { default: AdminPage } = await import('@/app/admin/page')
const { default: RegistrationsPage } = await import('@/app/admin/events/[id]/registrations/page')
const { GET: exportCsv } = await import('@/app/admin/export/[kind]/route')

function signIn(user: User | null) {
  as.user = user
  as.client = user ? clientAs(user) : anonClient()
}
const params = (id: number | string) => ({ params: Promise.resolve({ id: String(id) }) })
const html = async (page: Promise<React.ReactElement> | React.ReactElement) => renderToStaticMarkup(await page)

const NAME = 'سارة أحمد العتيبي'
let db: pg.Client
let volunteer: User
let attendee: User
/** today's event, one in three days, and the attendee's registration at each */
let today: { event: number; registration: number }
let later: { event: number; registration: number }
const events: number[] = []

const mark = async (id: number) => (await db.query('select attended_at, attended_via from registrations where id = $1', [id])).rows[0].attended_via as string | null
const codeOf = (id: number) => signToken({ kind: 'checkin', sub: String(id), ver: 1 })

async function eventWith(user: User, startsIn: string) {
  const event = await createEvent({ startsIn })
  events.push(event)
  return { event, registration: await addRegistration(user.id, event) }
}

beforeAll(async () => {
  db = await pgAdmin()
  volunteer = await createUser()
  attendee = await createUser()
  await db.query('update profiles set full_name_ar = $1 where id = $2', [NAME, attendee.id])
  signIn(SEED.admin)
  expect(await team.addVolunteer(volunteer.email)).toEqual({ result: 'added' })
})
beforeEach(async () => {
  today = await eventWith(attendee, '-10 minutes')
  later = await eventWith(attendee, '3 days')
  signIn(volunteer)
})
afterAll(async () => {
  await db.query('delete from events where id = any($1)', [events])
  await db.query('delete from auth.users where id = any($1)', [[volunteer.id, attendee.id]])
  await db.end()
})

describe('a volunteer', () => {
  it("sees today's events and no other", async () => {
    const page = await html(DoorPage())
    expect(page).toContain(`href="/door/events/${today.event}"`)
    expect(page).toContain(`href="/door/events/${today.event}/check-in"`)
    expect(page).not.toContain(`/door/events/${later.event}`)
    expect(await html(DoorEventPage(params(today.event)))).toContain(t('ar', 'admin.door.search.label'))
    expect(await html(DoorCheckInPage(params(today.event)))).toContain(`href="/door/events/${today.event}"`)
    for (const id of [later.event, 999_999_999, 'abc', '0']) {
      await expect(DoorEventPage(params(id)), String(id)).rejects.toThrow('NEXT_NOT_FOUND')
      await expect(DoorCheckInPage(params(id)), String(id)).rejects.toThrow('NEXT_NOT_FOUND')
    }
  })

  it('an online event today: the search, but no scanner', async () => {
    const online = await createEvent({ startsIn: '-10 minutes', format: 'online' })
    events.push(online)
    const page = await html(DoorPage())
    expect(page).toContain(`href="/door/events/${online}"`)
    expect(page).not.toContain(`/door/events/${online}/check-in`)
    await expect(DoorCheckInPage(params(online))).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('finds people by name, and gets the name alone', async () => {
    const found = [{ id: today.registration, name: NAME, attended: false }]
    expect(await door.searchPeople(today.event, 'العتيبي سارة')).toEqual(found)
    expect(await door.searchPeople(today.event, 'ساره احمد')).toEqual(found)
    for (const none of ['س', '', '%%', attendee.email]) expect(await door.searchPeople(today.event, none), none).toEqual([])
    expect(await door.searchPeople(later.event, NAME)).toEqual([])
    // an action can be called with anything
    for (const id of [0, 1.5, Number.NaN, '7' as unknown as number]) expect(await door.searchPeople(id, NAME)).toEqual([])
    expect(await door.searchPeople(today.event, { a: 1 } as unknown as string)).toEqual([])
  })

  it('marks and undoes at today’s event', async () => {
    expect(await door.markAttended(today.registration)).toEqual({ result: 'marked' })
    expect(await mark(today.registration)).toBe('manual')
    expect(await door.searchPeople(today.event, NAME)).toEqual([{ id: today.registration, name: NAME, attended: true }])
    expect(await door.unmarkAttended(today.registration)).toEqual({ result: 'unmarked' })
    expect(await mark(today.registration)).toBeNull()
  })

  it('scans a code, and sees the name', async () => {
    expect(await door.checkIn(today.event, codeOf(today.registration))).toEqual({ result: 'checked_in', name: NAME, at: expect.any(String) })
    expect(await mark(today.registration)).toBe('door')
    expect((await door.checkIn(today.event, codeOf(today.registration))).result).toBe('already')
    expect(await door.checkIn(today.event, 'nonsense')).toEqual({ result: 'invalid' })
  })

  it('changes nothing at another event, whatever is sent', async () => {
    expect(await door.markAttended(later.registration)).toEqual({ result: 'not_open' })
    expect(await door.checkIn(later.event, codeOf(later.registration))).toEqual({ result: 'not_open' })
    await db.query(`update registrations set attended_at = now(), attended_via = 'manual' where id = $1`, [later.registration])
    expect(await door.unmarkAttended(later.registration)).toEqual({ result: 'not_open' })
    expect(await mark(later.registration)).toBe('manual')
  })

  it('hears the same about any code at an event that isn’t today’s, so nothing about who is registered there', async () => {
    for (const registration of [later.registration, today.registration, 999_999_999]) {
      expect(await door.checkIn(later.event, codeOf(registration)), String(registration)).toEqual({ result: 'not_open' })
    }
  })

  it('can’t mark or undo their own registration, by hand or by scanning', async () => {
    const own = await addRegistration(volunteer.id, today.event)
    expect(await door.markAttended(own)).toEqual({ result: 'own' })
    expect(await door.checkIn(today.event, codeOf(own))).toEqual({ result: 'own' })
    expect(await mark(own)).toBeNull()
    signIn(SEED.admin)
    expect(await admin.markAttended(own)).toEqual({ result: 'marked' })
    signIn(volunteer)
    expect(await door.unmarkAttended(own)).toEqual({ result: 'own' })
    expect(await mark(own)).toBe('manual')
    await db.query('delete from registrations where id = $1', [own])
  })

  it('gets no admin page, action or export', async () => {
    await expect(AdminPage()).rejects.toThrow('NEXT_REDIRECT /ar')
    await expect(TeamPage()).rejects.toThrow('NEXT_REDIRECT /ar')
    await expect(RegistrationsPage(params(today.event))).rejects.toThrow('NEXT_REDIRECT /ar')
    await expect(admin.markAttended(today.registration)).rejects.toThrow('NEXT_REDIRECT /ar')
    await expect(team.addVolunteer(attendee.email)).rejects.toThrow('NEXT_REDIRECT /ar')
    await expect(team.removeVolunteer(volunteer.id)).rejects.toThrow('NEXT_REDIRECT /ar')
    for (const [kind, query] of [['all-accounts', ''], ['event-registrations', `?event=${today.event}`]]) {
      const res = await exportCsv(new Request(`http://localhost/admin/export/${kind}${query}`), { params: Promise.resolve({ kind }) })
      expect(res.status, kind).toBe(403)
    }
  })

  it('reads nobody else’s data straight from the database’s API', async () => {
    const own = clientAs(volunteer)
    expect((await own.from('profiles').select('id')).data).toEqual([{ id: volunteer.id }])
    expect((await own.from('registrations').select('id')).data).toEqual([])
    expect((await own.from('door_team').select('user_id')).data).toEqual([])
    expect((await own.from('email_deliveries').select('id')).data ?? []).toEqual([])
    const { error } = await own.rpc('add_door_volunteer', { p_email: attendee.email })
    expect(error?.code).toBe('42501')
    const { data } = await own.rpc('door_search', { p_event_id: today.event, p_name: NAME })
    expect(Object.keys(data[0]).sort()).toEqual(['attended', 'full_name_ar', 'registration_id'])
    const { data: listed } = await own.rpc('door_events')
    expect(Object.keys(listed[0]).sort()).toEqual(['ends_at', 'format', 'id', 'location', 'starts_at', 'title'])
  })
})

describe('everyone else', () => {
  it.each([
    ['a person with an account', () => attendee, 'NEXT_REDIRECT /ar'],
    ['a signed-out visitor', () => null, 'NEXT_REDIRECT /ar/sign-in?returnTo=/door'],
  ])('%s gets nothing', async (_who, who, redirect) => {
    signIn(who())
    await expect(DoorPage()).rejects.toThrow(redirect)
    await expect(DoorEventPage(params(today.event))).rejects.toThrow(redirect)
    await expect(DoorCheckInPage(params(today.event))).rejects.toThrow(redirect)
    await expect(door.searchPeople(today.event, NAME)).rejects.toThrow(redirect)
    await expect(door.markAttended(today.registration)).rejects.toThrow(redirect)
    await expect(door.unmarkAttended(today.registration)).rejects.toThrow(redirect)
    await expect(door.checkIn(today.event, codeOf(today.registration))).rejects.toThrow(redirect)
    // and past the site's guard, the database refuses too
    for (const [name, args] of [
      ['door_events', {}], ['door_search', { p_event_id: today.event, p_name: NAME }],
      ['mark_attended', { p_registration_id: today.registration }],
    ] as const) expect((await as.client.rpc(name, args)).error?.code, name).toBe('42501')
    expect(await mark(today.registration)).toBeNull()
  })
})

describe('the admin', () => {
  beforeEach(() => signIn(SEED.admin))

  it('sees the team, adds and removes; a removed volunteer is out at once', async () => {
    const other = await createUser()
    try {
      expect(await team.addVolunteer(`  ${other.email.toUpperCase()} `)).toEqual({ result: 'added' })
      expect(await team.addVolunteer(other.email)).toEqual({ result: 'already' })
      const page = await html(TeamPage())
      expect(page).toContain(other.email)
      expect(page).toContain(volunteer.email)
      expect(page).toMatch(/https?:\/\/[^<"]+\/door</)

      signIn(other)
      expect(await html(DoorPage())).toContain(`/door/events/${today.event}`)
      signIn(SEED.admin)
      expect(await team.removeVolunteer(other.id)).toEqual({ result: 'removed' })
      expect(await team.removeVolunteer(other.id)).toEqual({ result: 'not_found' })
      signIn(other)
      await expect(DoorPage()).rejects.toThrow('NEXT_REDIRECT /ar')
      await expect(door.markAttended(today.registration)).rejects.toThrow('NEXT_REDIRECT /ar')
    } finally {
      await db.query('delete from auth.users where id = $1', [other.id])
    }
  })

  it('an address with no account, or that is not one, adds nobody', async () => {
    expect(await team.addVolunteer('nobody-here@test.local')).toEqual({ result: 'no_account' })
    for (const bad of ['', 'nobody', 5 as unknown as string]) expect(await team.addVolunteer(bad)).toEqual({ result: 'invalid' })
    expect(await team.removeVolunteer('not-an-id')).toEqual({ result: 'not_found' })
  })

  it('has a link to the team from the events list, and can open the door pages', async () => {
    expect(await html(AdminPage())).toContain('href="/admin/door-team"')
    expect(await html(DoorPage())).toContain(`/door/events/${today.event}`)
  })
})
