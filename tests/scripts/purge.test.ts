// A-13 · The owner's purge (spec §9.5): talent rows, CV files and log rows, in local Supabase with talent/seed.sql.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { purgeExpired, purgeOrphans, purgeUser } from '@/scripts/purge-talent'
import { addRegistration, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'
import { SEED } from '@/tests/fixtures/seed'

const BUCKET = 'talent-cvs'
const [u1, u2, u3] = [SEED.user(1), SEED.user(2), SEED.user(3)]
const seedCv = (user: { id: string }, name: string) => `${user.id}/00000000-0000-4000-8000-00000000${name}.pdf`
const newCv = (user: { id: string }) => `${user.id}/${randomUUID()}.pdf`
const SEED_FILES = [seedCv(u1, 'c101'), seedCv(u1, 'c102'), seedCv(u2, 'c201'), seedCv(u3, 'c301')]

const API_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!
const client = (key: string, fetcher?: typeof fetch): SupabaseClient =>
  createClient(API_URL, key, { auth: { persistSession: false }, ...(fetcher && { global: { fetch: fetcher } }) })
/** Storage whose deletions are answered by `answer`; everything else is real */
const brokenDelete = (answer: () => Promise<Response>) =>
  client(SERVICE_KEY, (input, init) => (init?.method === 'DELETE' ? answer() : fetch(input, init)))

let db: pg.Client // the test's own
let talent: pg.Client
let prod: pg.Client
let files: SupabaseClient
let uploaded: string[] = []
let addresses: string[] = []
let people: string[] = []
let events: number[] = []
let seedRows: { entries: unknown; log: unknown }

async function upload(path: string, age?: string) {
  const { error } = await files.storage.from(BUCKET).upload(path, new Blob(['%PDF-1.4\n%%EOF\n'], { type: 'application/pdf' }), { upsert: true })
  expect(error).toBeNull()
  uploaded.push(path)
  if (age) await db.query('update storage.objects set created_at = now() - $2::interval where bucket_id = $3 and name = $1', [path, age, BUCKET])
  return path
}

/** Whether the file itself can still be fetched; a deleted database row alone doesn't make it gone */
async function exists(path: string) {
  const { data, error } = await files.storage.from(BUCKET).download(path)
  if (error) expect(String((error as { statusCode?: string }).statusCode)).toBe('404')
  return data !== null
}
const existing = async (paths: string[]) => (await Promise.all(paths.map(exists))).map((there, i) => there && paths[i]).filter(Boolean)

const count = async (table: 'talent_entries' | 'talent_submission_log', user: { id: string }) =>
  (await db.query<{ n: number }>(`select count(*)::int as n from public.${table} where user_id = $1`, [user.id])).rows[0].n
const state = async (user: { id: string }) => ({ rows: await count('talent_entries', user), log: await count('talent_submission_log', user) })
const backdate = (user: { id: string }, age: string) =>
  db.query('update public.talent_entries set created_at = created_at - $2::interval where user_id = $1', [user.id, age])

async function person(opts: Parameters<typeof createUser>[0] = {}) {
  const user = await createUser(opts)
  people.push(user.id)
  addresses.push(user.email)
  return user
}
/** a copy of user(3)'s submission for someone else, under `email` */
async function submit(user: { id: string }, email: string, cv: string | null = null) {
  await db.query(
    `insert into public.talent_entries (user_id, kind, email, full_name_ar, major_code, academic_level_code, gender, answers, cv_path,
                                        fields_version, consent, consent_version, consent_locale)
     select $1, 'submission', $2, 'شخص', 'EE', 'MASTER', 'female', '{}', $3, 'final-1', true, 'v1', 'ar'`, [user.id, email, cv])
}

const SEED_IDS = [u1.id, u2.id, u3.id]

beforeAll(async () => {
  ;[db, talent, prod] = await Promise.all([pgAdmin(), pgAdmin(), pgAdmin()])
  files = client(SERVICE_KEY)
  const { rows } = await db.query(
    `select (select jsonb_agg(to_jsonb(e)) from public.talent_entries e where user_id = any($1)) as entries,
            (select jsonb_agg(to_jsonb(l)) from public.talent_submission_log l where user_id = any($1)) as log`, [SEED_IDS])
  seedRows = rows[0]
  expect(seedRows.entries).toHaveLength(5)
  expect(seedRows.log).toHaveLength(3)
})

beforeEach(async () => {
  for (const path of SEED_FILES) await upload(path)
})

// the seed goes back as it was: other tests read it
afterEach(async () => {
  await db.query(`delete from public.email_deliveries where kind = 'talent_open' and (email = any($1) or registration_id in (select id from public.registrations where user_id = any($2::uuid[])))`,
    [[u1.email, u2.email, u3.email, ...addresses], people])
  await db.query('delete from public.events where id = any($1)', [events])
  addresses = []
  events = []
  await db.query('delete from public.talent_entries where user_id = any($1::uuid[])', [[...SEED_IDS, ...people]])
  await db.query('delete from public.talent_submission_log where user_id = any($1::uuid[])', [SEED_IDS])
  await db.query('insert into public.talent_entries overriding system value select * from jsonb_populate_recordset(null::public.talent_entries, $1)', [JSON.stringify(seedRows.entries)])
  await db.query('insert into public.talent_submission_log select * from jsonb_populate_recordset(null::public.talent_submission_log, $1)', [JSON.stringify(seedRows.log)])
  await db.query('delete from auth.users where id = any($1::uuid[])', [people])
  if (uploaded.length) await files.storage.from(BUCKET).remove(uploaded)
  uploaded = []
  people = []
})

afterAll(() => Promise.all([db, talent, prod].map((c) => c.end())))

describe('purgeExpired', () => {
  it('a dry run counts, and changes nothing', async () => {
    await backdate(u3, '2 months')
    expect(await purgeExpired(talent, prod, files, { months: 1, apply: false })).toEqual({ people: 1, rows: 1, files: 1 })
    expect(await state(u3)).toEqual({ rows: 1, log: 1 })
    expect(await exists(seedCv(u3, 'c301'))).toBe(true)
  })

  it('deletes the rows, every file in the folder and the log row of expired people only', async () => {
    await backdate(u3, '2 months')
    const neverSubmitted = await upload(newCv(u3))
    expect(await purgeExpired(talent, prod, files, { months: 1, apply: true })).toEqual({ people: 1, rows: 1, files: 2 })
    expect(await state(u3)).toEqual({ rows: 0, log: 0 })
    expect(await existing([...SEED_FILES, neverSubmitted])).toEqual(SEED_FILES.slice(0, 3))
    expect([await state(u1), await state(u2)]).toEqual([{ rows: 2, log: 1 }, { rows: 2, log: 1 }])
  })

  it('goes by the latest row: an old submission with a recent edit stays; an old withdrawal goes', async () => {
    await db.query(`update public.talent_entries set created_at = now() - interval '2 months' where user_id = $1 and cv_path = $2`, [u1.id, seedCv(u1, 'c101')])
    await backdate(u2, '2 months')
    expect(await purgeExpired(talent, prod, files, { months: 1, apply: true })).toEqual({ people: 1, rows: 2, files: 1 })
    expect([await state(u1), await state(u2)]).toEqual([{ rows: 2, log: 1 }, { rows: 0, log: 0 }])
    expect(await existing(SEED_FILES)).toEqual([seedCv(u1, 'c101'), seedCv(u1, 'c102'), seedCv(u3, 'c301')])
  })

  it.each([0, -1, 1.5, NaN])('refuses a period of %s months: it would delete people who have not expired', async (months) => {
    await expect(purgeExpired(talent, prod, files, { months, apply: true })).rejects.toThrow(/months/)
    expect(await state(u1)).toEqual({ rows: 2, log: 1 })
  })
})

describe('purgeUser', () => {
  it('a dry run counts, and changes nothing', async () => {
    expect(await purgeUser(talent, prod, files, { email: u1.email, apply: false })).toEqual({ people: 1, rows: 2, files: 2 })
    expect(await state(u1)).toEqual({ rows: 2, log: 1 })
    expect(await existing(SEED_FILES)).toEqual(SEED_FILES)
  })

  it("deletes only that person's rows, files and log row, however the address is typed", async () => {
    const extra = await upload(newCv(u1))
    expect(await purgeUser(talent, prod, files, { email: ' U01@test.local ', apply: true })).toEqual({ people: 1, rows: 2, files: 3 })
    expect(await state(u1)).toEqual({ rows: 0, log: 0 })
    expect(await existing([...SEED_FILES, extra])).toEqual([seedCv(u2, 'c201'), seedCv(u3, 'c301')])
    expect([await state(u2), await state(u3)]).toEqual([{ rows: 2, log: 1 }, { rows: 1, log: 1 }])
  })

  it('deletes the withdrawal row too, which has no address', async () => {
    expect(await purgeUser(talent, prod, files, { email: u2.email, apply: true })).toEqual({ people: 1, rows: 2, files: 1 })
    expect(await state(u2)).toEqual({ rows: 0, log: 0 })
  })

  it('finds an account that uploaded and never submitted', async () => {
    const user = await person()
    const cv = await upload(newCv(user))
    expect(await purgeUser(talent, prod, files, { email: user.email, apply: true })).toEqual({ people: 1, rows: 0, files: 1 })
    expect(await exists(cv)).toBe(false)
  })

  it('finds someone by the address they submitted with, and by a new one that only the account has', async () => {
    const user = await person()
    await submit(user, 'Before@test.local')
    await db.query(`update auth.users set email = 'after@test.local' where id = $1`, [user.id])
    for (const email of ['before@test.local', 'after@test.local']) {
      expect(await purgeUser(talent, prod, files, { email, apply: false }), email).toEqual({ people: 1, rows: 1, files: 0 })
    }
  })

  it('an address nobody has deletes nothing; % and _ are not wildcards; something that is no address is refused', async () => {
    for (const email of ['nobody@test.local', 'u__@test.local', '%@test.local']) {
      expect(await purgeUser(talent, prod, files, { email, apply: true }), email).toEqual({ people: 0, rows: 0, files: 0 })
    }
    for (const email of ['', '  ', 'u01']) await expect(purgeUser(talent, prod, files, { email, apply: true })).rejects.toThrow(/email/)
    expect(await state(u1)).toEqual({ rows: 2, log: 1 })
  })

  it('deletes more files than fit in one request', async () => {
    const user = await person()
    const paths = Array.from({ length: 101 }, () => newCv(user))
    for (let i = 0; i < paths.length; i += 20) await Promise.all(paths.slice(i, i + 20).map((path) => upload(path)))
    expect(await purgeUser(talent, prod, files, { email: user.email, apply: true })).toEqual({ people: 1, rows: 0, files: 101 })
    expect(await existing(paths)).toEqual([])
  })
})

describe('the "your talent form is open" email (A-27) after a purge', () => {
  /** marks them as attended at an event that has ended, which is what makes the site send the email */
  async function attend(user: { id: string }) {
    const event = await createEvent({ startsIn: '-1 day' })
    events.push(event)
    const registration = await addRegistration(user.id, event)
    await db.query(`update public.registrations set attended_at = now(), attended_via = 'door' where id = $1`, [registration])
    return registration
  }
  /** the registrations the site would queue the email for now; queues nothing */
  async function wouldEmail(): Promise<number[]> {
    await db.query('begin')
    try {
      return (await db.query<{ id: string }>('select public.queue_talent_open(100000) as id')).rows.map((row) => Number(row.id))
    } finally {
      await db.query('rollback')
    }
  }
  const talentEmails = async (...emails: string[]) =>
    (await db.query<{ email: string; status: string }>(`select email, status from public.email_deliveries where kind = 'talent_open' and email = any($1) order by email`, [emails])).rows

  it('someone purged on request who attends later gets no email; others still do', async () => {
    const [purged, other] = [await person(), await person()]
    await submit(purged, purged.email)
    await purgeUser(talent, prod, files, { email: purged.email, apply: true })
    const [purgedRegistration, otherRegistration] = [await attend(purged), await attend(other)]
    const queued = await wouldEmail()
    expect(queued).toContain(otherRegistration)
    expect(queued).not.toContain(purgedRegistration)
    expect(await talentEmails(purged.email, other.email)).toEqual([{ email: purged.email, status: 'skipped' }])
    expect(await state(purged)).toEqual({ rows: 0, log: 0 })
  })

  it('nor someone who expired, attended before the purge, or only uploaded a CV', async () => {
    const [expired, uploader] = [await person(), await person()]
    await submit(expired, expired.email)
    await backdate(expired, '2 months')
    await upload(newCv(uploader))
    const registrations = [await attend(expired), await attend(uploader)]
    await purgeExpired(talent, prod, files, { months: 1, apply: true })
    await purgeUser(talent, prod, files, { email: uploader.email, apply: true })
    const queued = await wouldEmail()
    for (const registration of registrations) expect(queued).not.toContain(registration)
  })

  it('an email already waiting is stopped, under an earlier address too; one already sent stays as it was', async () => {
    const [waiting, moved, done] = [await person(), await person(), await person()]
    for (const [user, status] of [[waiting, 'queued'], [moved, 'queued'], [done, 'sent']] as const) {
      await submit(user, user.email)
      await db.query(`insert into public.email_deliveries (registration_id, kind, email, status) values ($1, 'talent_open', $2, $3)`, [await attend(user), user.email, status])
    }
    const now = `now-${moved.email}`
    addresses.push(now)
    await db.query('update public.talent_entries set email = $2 where user_id = $1', [moved.id, now])
    await db.query('update public.profiles set email = $2 where id = $1', [moved.id, now])
    await db.query('update auth.users set email = $2 where id = $1', [moved.id, now])
    for (const email of [waiting.email, now, done.email]) await purgeUser(talent, prod, files, { email, apply: true })
    const status = Object.fromEntries((await talentEmails(waiting.email, moved.email, done.email)).map((row) => [row.email, row.status]))
    expect(status).toEqual({ [waiting.email]: 'skipped', [moved.email]: 'skipped', [done.email]: 'sent' })
  })

  it('still no email after they change their address', async () => {
    const user = await person()
    await submit(user, user.email)
    const registration = await attend(user)
    await purgeUser(talent, prod, files, { email: user.email, apply: true })
    await db.query('update public.profiles set email = $2 where id = $1', [user.id, `new-${user.email}`])
    expect(await wouldEmail()).not.toContain(registration)
  })

  it('nor when their account was deleted before the purge and they come back with the same address', async () => {
    const before = await person()
    await submit(before, before.email.toUpperCase())
    await db.query('delete from auth.users where id = $1', [before.id])
    await purgeUser(talent, prod, files, { email: before.email, apply: true })
    const registration = await attend(await person({ email: before.email }))
    expect(await wouldEmail()).not.toContain(registration)
  })

  it('records nothing in a dry run, after a failure, or for someone who sent new answers meanwhile', async () => {
    await purgeUser(talent, prod, files, { email: u1.email, apply: false })
    const failing = Object.create(prod) as pg.Client
    failing.query = ((sql: string, values?: unknown[]) =>
      /delete from/.test(sql) ? Promise.reject(new Error('prod is down')) : prod.query(sql, values)) as typeof prod.query
    await expect(purgeUser(talent, failing, files, { email: u1.email, apply: true })).rejects.toThrow('prod is down')
    const during = client(SERVICE_KEY, async (input, init) => {
      if (init?.method === 'DELETE') await submit(u3, u3.email)
      return fetch(input, init)
    })
    await purgeUser(talent, prod, during, { email: u3.email, apply: true })
    expect(await talentEmails(u1.email, u3.email)).toEqual([])
  })
})

describe('purgeOrphans', () => {
  it('deletes uploads never submitted after 24 hours; newer ones and every submitted file stay', async () => {
    const old = await upload(newCv(u1), '2 days')
    const justOver = await upload(newCv(u3), '24 hours 5 minutes')
    const justUnder = await upload(newCv(u3), '23 hours 55 minutes')
    const recent = await upload(newCv(u1), '1 hour')
    // referred to only by an older submission, or by someone who withdrew: still referred to
    for (const path of SEED_FILES) await upload(path, '2 days')
    const all = [...SEED_FILES, old, justOver, justUnder, recent]

    const { files: n } = await purgeOrphans(talent, files, { apply: false })
    expect(n).toBeGreaterThanOrEqual(2) // a developer's own database can hold older leftovers
    expect(await existing(all)).toEqual(all)

    expect(await purgeOrphans(talent, files, { apply: true })).toEqual({ files: n })
    expect(await existing(all)).toEqual([...SEED_FILES, justUnder, recent])
    expect([await state(u1), await state(u3)]).toEqual([{ rows: 2, log: 1 }, { rows: 1, log: 1 }])
    expect(await purgeOrphans(talent, files, { apply: true })).toEqual({ files: 0 })
  })

  it("leaves other buckets' files alone", async () => {
    const bucket = `purge-test-${randomUUID()}`
    await files.storage.createBucket(bucket)
    await purgeOrphans(talent, files, { apply: true }) // a developer's own leftovers
    try {
      await files.storage.from(bucket).upload('a.txt', new Blob(['x']))
      await db.query(`update storage.objects set created_at = now() - interval '2 days' where bucket_id = $1`, [bucket])
      expect(await purgeOrphans(talent, files, { apply: true })).toEqual({ files: 0 })
      expect((await files.storage.from(bucket).download('a.txt')).error).toBeNull()
    } finally {
      await files.storage.emptyBucket(bucket)
      await files.storage.deleteBucket(bucket)
    }
  })
})

describe('when something is wrong, a second run can still find everything', () => {
  const purge = (f: SupabaseClient, p = prod) => purgeUser(talent, p, f, { email: u1.email, apply: true })

  it('deletes files through the storage API: removing their database rows would leave them behind', async () => {
    const deleted: string[] = []
    const watched = client(SERVICE_KEY, (input, init) => {
      if (init?.method === 'DELETE') deleted.push(...JSON.parse(String(init.body)).prefixes)
      return fetch(input, init)
    })
    await purge(watched)
    expect(deleted.sort()).toEqual([seedCv(u1, 'c101'), seedCv(u1, 'c102')])
  })

  it.each([
    ['fails', () => Promise.resolve(new Response('{"message":"down"}', { status: 500 }))],
    ['cannot be reached', () => Promise.reject(new TypeError('fetch failed'))],
    ['says yes but deletes nothing', () => Promise.resolve(Response.json([]))], // another project's storage does this
  ])('storage that %s: stops before the rows', async (_name, answer) => {
    await expect(purge(brokenDelete(answer))).rejects.toThrow(/CV files/)
    expect(await state(u1)).toEqual({ rows: 2, log: 1 })
    expect(await purge(files)).toEqual({ people: 1, rows: 2, files: 2 })
  })

  it('a failure in hisn-prod keeps the talent rows, so the person can still be found', async () => {
    const failing = Object.create(prod) as pg.Client
    failing.query = ((sql: string, values?: unknown[]) =>
      /delete from/.test(sql) ? Promise.reject(new Error('prod is down')) : prod.query(sql, values)) as typeof prod.query
    await expect(purge(files, failing)).rejects.toThrow('prod is down')
    expect(await state(u1)).toEqual({ rows: 2, log: 1 })
    expect(await purge(files)).toEqual({ people: 1, rows: 2, files: 0 })
    expect(await state(u1)).toEqual({ rows: 0, log: 0 })
  })

  it('someone who sends new answers while it runs keeps them, and their log row', async () => {
    await backdate(u3, '2 months')
    const during = client(SERVICE_KEY, async (input, init) => {
      if (init?.method === 'DELETE') await submit(u3, u3.email)
      return fetch(input, init)
    })
    expect(await purgeExpired(talent, prod, during, { months: 1, apply: true })).toEqual({ people: 1, rows: 1, files: 1 })
    expect(await state(u3)).toEqual({ rows: 1, log: 1 })
  })

  it('a key that cannot open the bucket is an error, in a dry run too', async () => {
    const anon = client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)
    await expect(purgeUser(talent, prod, anon, { email: u1.email, apply: false })).rejects.toThrow(/^cannot open talent-cvs/)
    await expect(purgeOrphans(talent, anon, { apply: true })).rejects.toThrow(/^cannot open talent-cvs/)
  })
})

describe('the command', () => {
  const root = process.cwd()
  const local = { TALENT_DB_URL: process.env.SUPABASE_DB_URL!, PROD_DB_URL: process.env.SUPABASE_DB_URL!, TALENT_SUPABASE_URL: API_URL, TALENT_SERVICE_ROLE_KEY: SERVICE_KEY }
  let cwd: string
  beforeAll(() => void (cwd = mkdtempSync(join(tmpdir(), 'purge-test-'))))
  afterAll(() => rmSync(cwd, { recursive: true, force: true }))

  /** runs the script in an empty folder, so the owner's real .env.owner.local is never read; through node, as Windows can't run .bin/tsx */
  const run = (args: string[], env: Record<string, string> = {}, tsconfig = resolve(root, 'tsconfig.json')) =>
    new Promise<{ code: number; stdout: string; stderr: string }>((done) => {
      execFile(process.execPath, [resolve(root, 'node_modules/tsx/dist/cli.mjs'), '--tsconfig', tsconfig, resolve(root, 'scripts/purge-talent.ts'), ...args],
        { cwd, env: { ...process.env, TALENT_DB_URL: '', PROD_DB_URL: '', TALENT_SUPABASE_URL: '', TALENT_SERVICE_ROLE_KEY: '', ...env } },
        (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, stdout, stderr }))
    })

  it('--expired deletes people two years after their last update, and nobody before', async () => {
    await db.query(`update public.talent_entries set created_at = now() - interval '24 months' + interval '1 day' where user_id = $1`, [u1.id])
    await db.query(`update public.talent_entries set created_at = now() - interval '24 months' - interval '1 day' where user_id = $1`, [u3.id])
    // first submitted long ago, updated since
    await db.query(`update public.talent_entries set created_at = now() - interval '3 years' where cv_path = $1`, [seedCv(u1, 'c101')])
    expect(await run(['--expired'], local)).toEqual({ code: 0, stdout: 'would delete 1 people, 1 rows, 1 files (dry run: add --apply to delete)\n', stderr: '' })
    expect(await run(['--expired', '--apply'], local)).toEqual({ code: 0, stdout: 'deleted 1 people, 1 rows, 1 files\n', stderr: '' })
    expect([await state(u1), await state(u2), await state(u3)]).toEqual([{ rows: 2, log: 1 }, { rows: 2, log: 1 }, { rows: 0, log: 0 }])
    expect(await existing(SEED_FILES)).toEqual(SEED_FILES.slice(0, 3))
  })

  it('--expired with the period set back to null: exit 2, before it needs any setting', async () => {
    writeFileSync(join(cwd, 'retention.ts'), 'export const TALENT_RETENTION_MONTHS: number | null = null\n')
    const tsconfig = join(cwd, 'tsconfig.json')
    writeFileSync(tsconfig, JSON.stringify({ compilerOptions: { paths: { '@/lib/config/retention': [join(cwd, 'retention.ts')], '@/*': [resolve(root, '*')] } } }))
    expect(await run(['--expired', '--apply'], {}, tsconfig)).toEqual({ code: 2, stdout: 'retention not set\n', stderr: '' })
  })

  it('needs exactly one of the three, so nothing is deleted by a slip', async () => {
    const wrong = [[], ['--apply'], ['--orphans', '--user', u1.email], ['--expired', '--orphans']]
    for (const result of await Promise.all(wrong.map((args) => run(args, local)))) {
      expect(result).toMatchObject({ code: 1, stdout: '' })
      expect(result.stderr).toMatch(/^usage: /)
    }
  })

  it('without .env.owner.local: exit 1, and says so', async () => {
    expect(await run(['--orphans'])).toEqual({ code: 1, stdout: '', stderr: 'missing .env.owner.local\n' })
  })

  it('is a dry run unless --apply, and prints counts only', async () => {
    expect(await run(['--user', u1.email], local)).toEqual({ code: 0, stdout: 'would delete 1 people, 2 rows, 2 files (dry run: add --apply to delete)\n', stderr: '' })
    expect(await state(u1)).toEqual({ rows: 2, log: 1 })
    expect(await run(['--user', u1.email, '--apply'], local)).toEqual({ code: 0, stdout: 'deleted 1 people, 2 rows, 2 files\n', stderr: '' })
    expect(await state(u1)).toEqual({ rows: 0, log: 0 })
    expect((await run(['--orphans'], local)).stdout).toMatch(/^would delete \d+ files \(dry run/)
  })

  it('the runbook gives every command as the script takes it', () => {
    const runbook = readFileSync('docs/runbooks/A-13-talent-purge.md', 'utf8')
    for (const args of ['--user <email>', '--orphans', '--expired']) {
      expect(runbook).toContain(`npx tsx scripts/purge-talent.ts ${args}\n`)
      expect(runbook).toContain(`npx tsx scripts/purge-talent.ts ${args} --apply\n`)
    }
  })
})
