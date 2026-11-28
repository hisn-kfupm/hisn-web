import { randomUUID } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { anonClient, clientAs, createUser, pgAdmin } from './helpers'

vi.mock('server-only', () => ({}))
const report = vi.hoisted(() => ({ reportError: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => report)

import { announcementAudience } from '@/lib/email/audience'

async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pgAdmin()
  try {
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

// The task's example addresses (docs/tasks/dev-2.md, D2-13), cleared before each test and at the end; every other
// address is new for its test.
const EXAMPLES = ['ali@x.com', 'u@x.com', 'e@x.com', 'n@x.com', 'm@x.com']
const fresh = (what: string) => `${what}-${randomUUID()}@test.local`
const made: string[] = []

async function clean(emails: string[]) {
  await query('delete from signups where lower(trim(email)) = any($1)', [emails])
  await query('delete from email_unsubscribes where email = any($1)', [emails])
  await query('delete from auth.users where lower(trim(email)) = any($1)', [emails])
}

/** an account with a profile, its announcements box and email language as given */
async function account(email: string, optIn: boolean, locale: 'ar' | 'en' = 'ar') {
  made.push(email.trim().toLowerCase())
  const user = await createUser({ email })
  await query('update profiles set announcements_opt_in = $2, locale = $3 where id = $1', [user.id, optIn, locale])
  return user
}

/** the footer's newsletter form, as anyone may call it */
async function signup(email: string, locale?: 'ar' | 'en') {
  made.push(email.trim().toLowerCase())
  const { error } = await anonClient().rpc('newsletter_signup', locale ? { p_email: email, p_source: 'footer', p_locale: locale } : { p_email: email })
  expect(error).toBeNull()
}

async function unsubscribed(email: string, source = 'link') {
  made.push(email)
  await query('insert into email_unsubscribes (email, source) values ($1, $2)', [email, source])
}

const entriesFor = (audience: { email: string }[], email: string) => audience.filter((a) => a.email === email)
/** the database function's own rows for an address, before the code keeps one per address */
const sqlRowsFor = async (email: string) => (await query<{ n: number }>('select count(*)::int as n from public.announcement_audience() where email = $1', [email]))[0].n

beforeEach(async () => {
  vi.clearAllMocks()
  await clean(EXAMPLES)
})
afterAll(() => clean([...EXAMPLES, ...made]))

/* dev-2 D2-13: the tests the task lists */
describe('announcementAudience', () => {
  it('a profile Ali@x.com opted in and a signup ali@x.com: ali@x.com appears exactly once', async () => {
    await account('Ali@x.com', true)
    await signup('ali@x.com')
    expect(entriesFor(await announcementAudience(), 'ali@x.com')).toHaveLength(1)
    expect(await sqlRowsFor('ali@x.com')).toBe(1)
  })

  it('an email in email_unsubscribes that is also in signups is left out', async () => {
    const email = fresh('unsubscribed')
    await signup(email)
    await unsubscribed(email)
    expect(entriesFor(await announcementAudience(), email)).toHaveLength(0)
  })

  it('a profile opted out, with no signup, is left out', async () => {
    const email = fresh('opted-out')
    await account(email, false)
    expect(entriesFor(await announcementAudience(), email)).toHaveLength(0)
  })

  it('a profile opted out with a signup for the same email and no unsubscribe row is left out: the account decides', async () => {
    const email = fresh('account-decides')
    await signup(email)
    await account(email, false)
    expect(entriesFor(await announcementAudience(), email)).toHaveLength(0)
  })

  it('a signup with no account and no unsubscribe row is in', async () => {
    const email = fresh('newsletter')
    await signup(email)
    expect(entriesFor(await announcementAudience(), email)).toHaveLength(1)
  })

  it('an unsubscribe row for u@x.com, then newsletter_signup(U@x.com): the row stays and u@x.com is left out', async () => {
    await unsubscribed('u@x.com')
    await signup('U@x.com')
    expect(await query('select email from email_unsubscribes where email = $1', ['u@x.com'])).toHaveLength(1)
    expect(entriesFor(await announcementAudience(), 'u@x.com')).toHaveLength(0)
  })

  it('a profile opted in, with no signup and no unsubscribe row, is in', async () => {
    const email = fresh('opted-in')
    await account(email, true)
    expect(entriesFor(await announcementAudience(), email)).toHaveLength(1)
  })

  it('an account email gets the profile’s language, not the signup’s', async () => {
    await account('e@x.com', true, 'en')
    await signup('e@x.com', 'ar')
    expect(entriesFor(await announcementAudience(), 'e@x.com')).toStrictEqual([{ email: 'e@x.com', locale: 'en' }])
  })

  it('a newsletter-only email gets the language it signed up in (Arabic by default)', async () => {
    await signup('n@x.com', 'en')
    await signup('m@x.com')
    const audience = await announcementAudience()
    expect(entriesFor(audience, 'n@x.com')).toStrictEqual([{ email: 'n@x.com', locale: 'en' }])
    expect(entriesFor(audience, 'm@x.com')).toStrictEqual([{ email: 'm@x.com', locale: 'ar' }])
  })
})

/* The rest of the interface's promises */
describe('announcementAudience, more', () => {
  it('is sorted by email, one entry per email, each with ar or en', async () => {
    await account(fresh('b-sorted'), true)
    await signup(fresh('a-sorted'))
    const audience = await announcementAudience()
    const emails = audience.map((a) => a.email)
    expect(emails).toStrictEqual([...emails].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)))
    expect(new Set(emails).size).toBe(emails.length)
    expect(audience.every((a) => a.locale === 'ar' || a.locale === 'en')).toBe(true)
  })

  it('the account decides whatever the case: an unticked Ali@x.com account and a signup ali@x.com are left out', async () => {
    await account('Ali@x.com', false)
    await signup('ali@x.com')
    expect(entriesFor(await announcementAudience(), 'ali@x.com')).toHaveLength(0)
    expect(await sqlRowsFor('ali@x.com')).toBe(0)
  })

  it('an address its own unsubscribe link could not match (stored with an invisible U+FEFF) is left out and reported', async () => {
    const email = fresh('invisible')
    await signup(`\uFEFF${email}`)
    made.push(`\uFEFF${email}`) // stored as given: the database's trim keeps U+FEFF, so clean up that form
    expect(await sqlRowsFor(`\uFEFF${email}`)).toBe(1)
    const audience = await announcementAudience()
    expect(audience.filter((a) => a.email.endsWith(email))).toStrictEqual([])
    expect(report.reportError).toHaveBeenCalled()
  })

  it('an account’s address is compared in lower case: Ali@x.com unsubscribed as ali@x.com is left out', async () => {
    await account('Ali@x.com', true)
    await unsubscribed('ali@x.com')
    expect(entriesFor(await announcementAudience(), 'ali@x.com')).toHaveLength(0)
  })

  describe('with more people than one API page (max_rows = 1000)', () => {
    const PREFIX = `d213-bulk-${randomUUID().slice(0, 8)}-`
    const BULK = 1005

    afterAll(() => query('delete from signups where email like $1', [`${PREFIX}%`]))

    it('lists every one of them exactly once', async () => {
      await query(`insert into signups (email, source) select $1 || n || '@test.local', 'footer' from generate_series(1, $2::int) as n`, [PREFIX, BULK])
      const audience = await announcementAudience()
      const bulk = audience.filter((a) => a.email.startsWith(PREFIX))
      expect(bulk).toHaveLength(BULK)
      expect(new Set(bulk.map((a) => a.email)).size).toBe(BULK)
    })
  })

  it('only the service key may read it: not anon, not a signed-in person (permission denied)', async () => {
    expect((await anonClient().rpc('announcement_audience')).error?.code).toBe('42501')
    const user = await createUser()
    made.push(user.email)
    expect((await clientAs(user).rpc('announcement_audience')).error?.code).toBe('42501')
  })
})
