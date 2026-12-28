// A-23: markAttended, unmarkAttended and the registrations page against local Supabase (`supabase start`, then
// `npm run db:reset`). The database client and the session are the user under test, so requireAdmin runs for real.
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { addRegistration, anonClient, clientAs, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'
import { SEED } from '@/tests/fixtures/seed'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

type User = { id: string; email: string }

const as = vi.hoisted(() => ({ user: null as User | null, client: null as unknown as SupabaseClient }))

vi.mock('@/lib/db/prod', () => ({ supabaseProdServer: async () => as.client }))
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

const { markAttended, unmarkAttended } = await import('@/app/admin/attendance-actions')
const { default: RegistrationsPage } = await import('@/app/admin/events/[id]/registrations/page')

function signIn(user: User | null) {
  as.user = user
  as.client = user ? clientAs(user) : anonClient()
}

let db: pg.Client
beforeAll(async () => {
  db = await pgAdmin()
})
afterAll(async () => {
  await db.end()
})

const page = async (id: number | string) =>
  renderToStaticMarkup(await RegistrationsPage({ params: Promise.resolve({ id: String(id) }) }))

const attendedLine = (n: number, total: number) =>
  t('ar', 'admin.registrations.attended', { n: fmtNum(n, 'ar'), total: fmtNum(total, 'ar') })

async function mark(id: number): Promise<{ attended_at: Date | null; attended_via: string | null }> {
  const { rows } = await db.query('select attended_at, attended_via from registrations where id = $1', [id])
  return rows[0]
}

/** a registration at an event that starts in an hour, so marking is open */
async function registration(status: 'registered' | 'waitlisted' | 'cancelled' = 'registered', startsIn = '1 hour') {
  const eventId = await createEvent({ startsIn })
  const user = await createUser()
  return { eventId, user, id: await addRegistration(user.id, eventId, status) }
}

describe('who may use them', () => {
  it.each([
    ['a non-admin', () => createUser(), 'NEXT_REDIRECT /ar'],
    ['a signed-out visitor', async () => null, 'NEXT_REDIRECT /ar/sign-in'],
  ])('%s is turned away from the page and both actions', async (_who, who, redirect) => {
    const { id, eventId } = await registration()
    signIn(await who())
    await expect(page(eventId)).rejects.toThrow(redirect)
    await expect(markAttended(id)).rejects.toThrow(redirect)
    expect((await mark(id)).attended_at).toBeNull()

    signIn(SEED.admin)
    await markAttended(id)
    signIn(await who())
    await expect(unmarkAttended(id)).rejects.toThrow(redirect)
    expect((await mark(id)).attended_via).toBe('manual')
  })
})

describe('as the admin', () => {
  beforeEach(() => signIn(SEED.admin))

  it('mark → the page shows «يدوي» and counts it; undo → back', async () => {
    const { id, eventId } = await registration()
    expect(await page(eventId)).toContain(attendedLine(0, 1))

    expect(await markAttended(id)).toEqual({ result: 'marked' })
    expect((await mark(id)).attended_via).toBe('manual')
    const marked = await page(eventId)
    expect(marked).toContain('يدوي')
    expect(marked).toContain(attendedLine(1, 1))

    expect(await unmarkAttended(id)).toEqual({ result: 'unmarked' })
    expect(await mark(id)).toEqual({ attended_at: null, attended_via: null })
    const undone = await page(eventId)
    expect(undone).not.toContain('يدوي')
    expect(undone).toContain(attendedLine(0, 1))
  })

  it('two quick clicks → one mark', async () => {
    const { id } = await registration()
    const results = await Promise.all([markAttended(id), markAttended(id)])
    expect(results.map((r) => r.result).sort()).toEqual(['already', 'marked'])
  })

  it('answers not_registered, not_open, not_found and not_marked', async () => {
    expect(await markAttended((await registration('waitlisted')).id)).toEqual({ result: 'not_registered' })
    expect(await markAttended((await registration('cancelled')).id)).toEqual({ result: 'not_registered' })
    const early = await registration('registered', '4 hours')
    expect(await markAttended(early.id)).toEqual({ result: 'not_open' })
    expect(await unmarkAttended(early.id)).toEqual({ result: 'not_marked' })
    for (const id of [999_999_999, 0, 1.5, Number.NaN]) {
      expect(await markAttended(id)).toEqual({ result: 'not_found' })
      expect(await unmarkAttended(id)).toEqual({ result: 'not_found' })
    }
  })

  it('lists people in the CSV order: registered, the waitlist by position, cancelled', async () => {
    const eventId = await createEvent({ startsIn: '1 hour' })
    const [cancelled, waiting, registered] = await Promise.all([createUser(), createUser(), createUser()])
    await addRegistration(cancelled.id, eventId, 'cancelled')
    await addRegistration(waiting.id, eventId, 'waitlisted')
    await addRegistration(registered.id, eventId, 'registered')
    const html = await page(eventId)
    const at = [registered, waiting, cancelled].map((u) => html.indexOf(u.email))
    expect(at.every((i) => i >= 0)).toBe(true)
    expect(at).toEqual([...at].sort((a, b) => a - b))
  })

  it('an unknown event, or an id that is not one, is not found', async () => {
    for (const id of [999_999_999, 'abc', '0', 'new']) await expect(page(id)).rejects.toThrow('NEXT_NOT_FOUND')
  })

  describe('with more registrations than one API page (max_rows = 1000)', () => {
    const PREFIX = 'a23-bulk-'
    const BULK = 1005
    let eventId: number
    beforeAll(async () => {
      eventId = await createEvent({ startsIn: '1 hour' })
      await db.query(
        `insert into registrations (event_id, user_id, status)
         select $1, tests.create_user($2 || n || '@test.local'), 'registered' from generate_series(1, $3::int) as n`,
        [eventId, PREFIX, BULK],
      )
    })
    afterAll(async () => {
      await db.query('delete from auth.users where email like $1', [`${PREFIX}%`])
    })

    it('lists every one', async () => {
      const html = await page(eventId)
      const listed = new Set(html.match(new RegExp(`${PREFIX}\\d+@test\\.local`, 'g')))
      expect(listed.size).toBe(BULK)
      expect(html).toContain(attendedLine(0, BULK))
    })
  })
})
