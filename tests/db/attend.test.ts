// A-26: scanning and confirming an online event's code against local Supabase (`supabase start`, then
// `npm run db:reset`). The session is the user under test; check_in_online, the events and the service client are real.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { addRegistration, clientAs, createEvent, createUser, pgAdmin } from './helpers'

type User = { id: string; email: string }

const as = vi.hoisted(() => ({ user: null as { id: string; email: string } | null, cookies: new Map<string, string>() }))
vi.mock('@/lib/db/prod', async (original) => ({
  ...(await original<typeof import('@/lib/db/prod')>()),
  supabaseProdServer: async () => clientAs(as.user!),
}))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => as.user && { userId: as.user.id, email: as.user.email } }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => (as.cookies.has(name) ? { name, value: as.cookies.get(name) } : undefined),
    delete: (name: string) => as.cookies.delete(name),
  }),
}))

import { GET as scan } from '@/app/api/attend/route'
import { confirmAttendance } from '@/app/events/[id]/attend-actions'
import { attendanceCode } from '@/lib/attendance/code'
import { attendPass, PASS_COOKIE } from '@/lib/attendance/online'
import { myAttendance } from '@/lib/events/mine'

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

/** an event under way (started an hour ago, two hours long) unless told otherwise */
async function newEvent(opts: Parameters<typeof createEvent>[0] = {}) {
  const id = await createEvent({ format: 'online', startsIn: '-1 hour', ...opts })
  events.push(id)
  return id
}

async function newPerson(eventId: number, status: 'registered' | 'waitlisted' | 'cancelled' | null = 'registered'): Promise<User> {
  const user = await createUser()
  users.push(user.id)
  if (status) await addRegistration(user.id, eventId, status)
  return user
}

/** the whole registration row, to show that nothing at all changed */
const row = async (eventId: number, user: User) =>
  (await query<Record<string, unknown>>('select * from registrations where event_id = $1 and user_id = $2', [eventId, user.id]))[0]

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000)
const wrongCode = (eventId: number) => {
  const good = [0, 1].map((n) => attendanceCode(eventId, minutesAgo(n)))
  return ['00000000', '00000001', '00000002'].find((code) => !good.includes(code))!
}

/** scans like a phone does: keeps the cookie the answer sets */
async function scanCode(eventId: number, code = attendanceCode(eventId, new Date())) {
  const res = await scan(new Request(`http://localhost:3000/api/attend?e=${eventId}&c=${code}&l=ar`))
  const set = new RegExp(`${PASS_COOKIE}=([^;]+)`).exec(res.headers.get('set-cookie') ?? '')
  if (set) as.cookies.set(PASS_COOKIE, decodeURIComponent(set[1]))
  return res
}

beforeEach(() => {
  as.user = null
  as.cookies.clear()
})

afterAll(async () => {
  await query('delete from events where id = any($1)', [events])
  await query('delete from auth.users where id = any($1)', [users])
})

describe('scanning', () => {
  it('sets the cookie and changes nothing in the database', async () => {
    const event = await newEvent()
    as.user = await newPerson(event)
    const before = await row(event, as.user)
    await scanCode(event)
    expect(as.cookies.has(PASS_COOKIE)).toBe(true)
    expect(await row(event, as.user)).toEqual(before)
  })

  it('an old code, or an event that is not running, sets no cookie', async () => {
    const event = await newEvent()
    await scanCode(event, attendanceCode(event, minutesAgo(3)))
    await scanCode(await newEvent({ startsIn: '1 hour' }))
    await scanCode(await newEvent({ startsIn: '-3 hours' }))
    await scanCode(await newEvent({ format: 'in_person' }))
    await scanCode(await newEvent({ status: 'cancelled' }))
    expect(as.cookies.size).toBe(0)
  })
})

describe('confirming', () => {
  it('a scan, then the button: marked as attended online, once', async () => {
    const event = await newEvent()
    as.user = await newPerson(event)
    await scanCode(event)
    expect(await confirmAttendance(event, null)).toEqual({ result: 'checked_in' })
    const first = await row(event, as.user)
    expect(first).toMatchObject({ attended_via: 'online', attended_at: expect.any(Date) })
    expect(as.cookies.size).toBe(0)
    expect(await confirmAttendance(event, attendanceCode(event, new Date()))).toEqual({ result: 'already' })
    expect(await row(event, as.user)).toEqual(first)
  })

  it("the previous minute's typed code works", async () => {
    const event = await newEvent()
    as.user = await newPerson(event)
    // read within a few seconds of a minute's turn, it would be two minutes old by the time it is checked
    if (Date.now() % 60_000 > 55_000) await new Promise((resolve) => setTimeout(resolve, 60_000 - (Date.now() % 60_000)))
    expect(await confirmAttendance(event, attendanceCode(event, minutesAgo(1)))).toEqual({ result: 'checked_in' })
  })

  it("a wrong code, and another event's pass: wrong_code, and the row is unchanged", async () => {
    const [event, other] = [await newEvent(), await newEvent()]
    as.user = await newPerson(event)
    const before = await row(event, as.user)
    expect(await confirmAttendance(event, wrongCode(event))).toEqual({ result: 'wrong_code' })
    await scanCode(other)
    expect(await confirmAttendance(event, null)).toEqual({ result: 'wrong_code' })
    expect(await row(event, as.user)).toEqual(before)
  })

  it('signed out, not registered, waitlisted, cancelled and ended each give their answer', async () => {
    const event = await newEvent()
    const code = () => attendanceCode(event, new Date())
    expect(await confirmAttendance(event, code())).toEqual({ result: 'signed_out' })
    for (const status of [null, 'waitlisted', 'cancelled'] as const) {
      as.user = await newPerson(event, status)
      expect(await confirmAttendance(event, code()), String(status)).toEqual({ result: 'not_registered' })
    }
    const ended = await newEvent({ startsIn: '-3 hours' })
    as.user = await newPerson(ended)
    expect(await confirmAttendance(ended, attendanceCode(ended, new Date()))).toEqual({ result: 'not_open' })
  })
})

describe('just after the end, while the database still accepts a scan', () => {
  it('a typed code no longer counts; a scan made during the event does', async () => {
    const event = await newEvent({ startsIn: '-2 hours -5 minutes' })
    as.user = await newPerson(event)
    expect(await confirmAttendance(event, attendanceCode(event, new Date()))).toEqual({ result: 'not_open' })
    expect(await row(event, as.user)).toMatchObject({ attended_at: null })
    as.cookies.set(PASS_COOKIE, attendPass(event, minutesAgo(6)))
    expect(await confirmAttendance(event, null)).toEqual({ result: 'checked_in' })
  })
})

describe('myAttendance', () => {
  it("reads the person's own row: registered, then attended; a waitlist place is neither", async () => {
    const event = await newEvent()
    as.user = await newPerson(event)
    expect(await myAttendance(event)).toEqual({ registered: true, attended: false })
    await confirmAttendance(event, attendanceCode(event, new Date()))
    expect(await myAttendance(event)).toEqual({ registered: true, attended: true })
    as.user = await newPerson(event, 'waitlisted')
    expect(await myAttendance(event)).toEqual({ registered: false, attended: false })
    as.user = null
    expect(await myAttendance(event)).toEqual({ registered: false, attended: false })
  })

  it("an admin sees their own, not everyone's", async () => {
    const event = await newEvent()
    await newPerson(event)
    const admin = await createUser({ isAdmin: true })
    users.push(admin.id)
    as.user = admin
    expect(await myAttendance(event)).toEqual({ registered: false, attended: false })
  })
})
