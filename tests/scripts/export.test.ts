// A-12 · The owner's export (spec §7.7, §8.9): the CSV and the CV folder, from local Supabase with talent/seed.sql.
import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseCsv } from '@/scripts/copy-sheet'
import { exportTalent } from '@/scripts/export-talent'
import { connectProd, connectTalent, talentFiles } from '@/scripts/lib/connect'
import { addRegistration, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'
import { SEED } from '@/tests/fixtures/seed'
import { graduateAnswers, studentAnswers } from '@/tests/fixtures/talent-answers'

// The whole header row, written out: a renamed, moved or missing column fails here
const HEADERS = [
  'Email', 'Name (Arabic)', 'Major', 'Academic level', 'Gender',
  'Full name (English)', 'Nationality', 'Mobile', 'City of residence', 'City name (if other or abroad)', 'How they heard about the database', 'Current status',
  'Training completed', 'Training start',
  'Current or last job title', 'Current or last employer', 'Employer sector', 'Career level',
  'University', 'University name (if other or abroad)', 'Exact major name', 'Graduation year', 'GPA scale', 'GPA',
  'Years of experience', 'Defense or military experience', 'Strongest skills', 'Software and tools', 'Professional certifications',
  'English level', 'English test', 'English test score', 'Other languages', 'Main experience', 'Main project',
  'Opportunities sought', 'Sector interests', 'Preferred employers', 'Can start work', 'Cities they accept', 'Career goal',
  'LinkedIn', 'Portfolio',
  'CV file', 'Attended events', 'Can be contacted', 'Consent version', 'Consent language', 'Consented at (Riyadh)',
]
const STUDENT_COLUMNS = ['Training completed', 'Training start']
const GRADUATE_COLUMNS = ['Current or last job title', 'Current or last employer', 'Employer sector', 'Career level']

const PDF = '%PDF-1.4\nnewest\n%%EOF\n'
const OLD_PDF = '%PDF-1.4\nolder\n%%EOF\n'
const [u1, u3] = [SEED.user(1), SEED.user(3)]
const seedCv = (user: { id: string }, name: string) => `${user.id}/00000000-0000-4000-8000-00000000${name}.pdf`

const API_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!
const client = (key: string, fetcher?: typeof fetch): SupabaseClient =>
  createClient(API_URL, key, { auth: { persistSession: false }, ...(fetcher && { global: { fetch: fetcher } }) })

let db: pg.Client
let files: SupabaseClient
let work: string
const uploaded: string[] = []
const people: string[] = []
const events: number[] = []

async function upload(path: string, content: string) {
  const { error } = await files.storage.from('talent-cvs').upload(path, new Blob([content], { type: 'application/pdf' }), { upsert: true })
  expect(error).toBeNull()
  uploaded.push(path)
}

type Row = Record<string, string>

/** talent.csv as Excel would read it: the header row, and each person's row by column name */
function read(dir: string) {
  const raw = readFileSync(join(dir, 'talent.csv'))
  const [headers, ...cells] = parseCsv(raw.toString('utf8'))
  for (const row of cells) expect(row).toHaveLength(headers.length)
  const rows: Row[] = cells.map((row) => Object.fromEntries(headers.map((h, i) => [h, row[i]])))
  const by = (email: string) => rows.find((row) => row.Email === email)!
  return { raw, headers, rows, by }
}

/** everything the script printed */
let printed: string[]
beforeEach(() => {
  printed = []
  for (const method of ['log', 'warn', 'error', 'info'] as const) vi.spyOn(console, method).mockImplementation((...args) => void printed.push(args.join(' ')))
})
afterEach(() => void vi.restoreAllMocks())

beforeAll(async () => {
  db = await pgAdmin()
  files = client(SERVICE_KEY)
  work = mkdtempSync(join(tmpdir(), 'export-test-'))
  await upload(seedCv(u1, 'c101'), OLD_PDF)
  await upload(seedCv(u1, 'c102'), PDF) // user(3)'s file is never uploaded
  // user(1) is registered in all of these. By date: 109, 101, 103, which is not the order
  // of their ids either way. 105 is cancelled; 102 and 108 stay unmarked
  await db.query(`update public.registrations set attended_at = now(), attended_via = 'door' where user_id = $1 and event_id = any($2)`, [u1.id, [101, 103, 105, 109]])
})

afterAll(async () => {
  await db.query('update public.registrations set attended_at = null, attended_via = null where user_id = $1', [u1.id])
  await db.query('delete from public.talent_entries where user_id = any($1::uuid[])', [people])
  await db.query('delete from public.events where id = any($1)', [events])
  await db.query('delete from auth.users where id = any($1::uuid[])', [people])
  await files.storage.from('talent-cvs').remove(uploaded)
  await db.end()
  rmSync(work, { recursive: true, force: true })
})

describe('the seed: one student with a CV, one graduate whose file is missing, one withdrawn', () => {
  let out: string
  let result: Awaited<ReturnType<typeof exportTalent>>
  let book: ReturnType<typeof read>
  let output: string

  beforeAll(async () => {
    out = join(work, 'seed')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    result = await exportTalent(db, db, files, out)
    output = log.mock.calls.flat().join('\n')
    book = read(out)
  })

  it('has the expected header row', () => {
    expect(book.headers).toEqual(HEADERS)
    // and the written-out list is the owner's own table (A-11)
    const doc = readFileSync('docs/tasks/abdulaziz.md', 'utf8')
    const table = doc.slice(doc.indexOf('| No. | Section |')).split('\n')
    const asked = table.slice(2, table.findIndex((line) => !line.startsWith('|'))).map((line) => line.split('|').at(-2)!.trim())
    expect(asked).toHaveLength(38)
    expect(HEADERS.slice(5, -6)).toEqual(asked)
  })

  it('is UTF-8 with a byte order mark, which Excel needs to show Arabic', () => {
    expect([...book.raw.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    expect(book.raw.subarray(3).includes(Buffer.from([0xef, 0xbb, 0xbf]))).toBe(false)
    expect(book.raw.includes(Buffer.from('مستخدم 01', 'utf8'))).toBe(true)
  })

  it('has one row per person: the latest answers, nobody who withdrew', () => {
    expect(result).toEqual({ rows: 2, cvs: 1, problems: 1 })
    expect(book.rows.map((row) => row.Email).sort()).toEqual([u1.email, u3.email])
    expect(book.by(u1.email)['City of residence']).toBe('Dhahran') // Dammam in the older answers
  })

  it('shows labels, not codes', () => {
    expect(book.by(u1.email)).toMatchObject({
      'Name (Arabic)': 'مستخدم 01', Major: 'Electrical and Electronics Engineering', 'Academic level': "Bachelor's", Gender: 'Male',
      'Full name (English)': 'Test Student', Mobile: '0550000001', 'Current status': "Diploma or bachelor's student", GPA: '3.45',
      'Strongest skills': 'Circuit design and electronics, Embedded systems', 'Cities they accept': 'Dhahran, Riyadh',
      'Consent version': 'v1', 'Consent language': 'Arabic',
    })
    expect(book.by(u3.email)['Consent language']).toBe('English')
  })

  it("leaves the other branch's columns empty", () => {
    const [student, graduate] = [book.by(u1.email), book.by(u3.email)]
    for (const column of GRADUATE_COLUMNS) {
      expect(student[column], column).toBe('')
      expect(graduate[column], column).toBeTruthy()
    }
    for (const column of STUDENT_COLUMNS) {
      expect(student[column], column).toBeTruthy()
      expect(graduate[column], column).toBe('')
    }
  })

  it('lists the marked, published events by date, marked after the submission too', async () => {
    const { rows } = await db.query<{ id: string; day: string }>(`select id, to_char(starts_at + interval '3 hours', 'YYYY-MM-DD') as day from public.events where id in (101, 103, 109)`)
    const day = Object.fromEntries(rows.map((row) => [row.id, row.day]))
    expect(book.by(u1.email)['Attended events']).toBe(`فعالية تجريبية 109 (${day[109]}); Test event 101 (${day[101]}); فعالية تجريبية 103 (${day[103]})`)
    expect(book.by(u3.email)['Attended events']).toBe('')
  })

  it('says who can be contacted', () => {
    expect(book.by(u1.email)['Can be contacted']).toBe('Yes')
    expect(book.by(u3.email)['Can be contacted']).toBe('No') // opted in, but unsubscribed
  })

  it("saves the latest submission's CV and flags the missing one", () => {
    expect(book.by(u1.email)['CV file']).toBe(`${u1.id}.pdf`)
    expect(readFileSync(join(out, 'cvs', `${u1.id}.pdf`), 'utf8')).toBe(PDF)
    expect(book.by(u3.email)['CV file']).toBe('missing')
    expect(readdirSync(join(out, 'cvs'))).toEqual([`${u1.id}.pdf`])
  })

  it('prints the problem by its row in the sheet, with nothing about the person', () => {
    const row = book.rows.findIndex((r) => r.Email === u3.email) + 2
    expect(output).toBe(`row ${row}: CV missing`)
  })

  it('only the owner of the computer account can open the files', () => {
    const mode = (path: string) => statSync(path).mode & 0o777
    expect(mode(out)).toBe(0o700)
    expect(mode(join(out, 'talent.csv'))).toBe(0o600)
    expect(mode(join(out, 'cvs', `${u1.id}.pdf`))).toBe(0o600)
  })
})

describe('other people', () => {
  let book: ReturnType<typeof read>
  let out: string
  let result: Awaited<ReturnType<typeof exportTalent>>
  let output: string
  const who: Record<string, { id: string; email: string }> = {}

  /** a person with one submission */
  async function person(name: string, answers: Record<string, unknown>, row: { cv?: string; major?: string; major_other?: string; at?: string } = {}) {
    const user = await createUser()
    people.push(user.id)
    who[name] = user
    const cv = row.cv === undefined ? null : `${user.id}/${randomUUID()}.pdf`
    if (cv) await upload(cv, row.cv!)
    await db.query(
      `insert into public.talent_entries (user_id, kind, email, full_name_ar, major_code, major_other, academic_level_code, gender, answers, cv_path,
                                          fields_version, consent, consent_version, consent_locale, consented_at)
       values ($1, 'submission', $2, 'نورة العتيبي', $3, $4, 'MASTER', 'female', $5, $6, 'final-1', true, 'v1', 'ar', $7)`,
      [user.id, user.email, row.major ?? 'EE', row.major_other ?? null, answers, cv, row.at ?? '2026-12-01T10:00:00Z'],
    )
    return user
  }
  const optIn = (user: { id: string }) => db.query('update public.profiles set announcements_opt_in = true where id = $1', [user.id])

  beforeAll(async () => {
    const texts = await person('texts', {
      ...studentAnswers, full_name_en: 'Noura Al-Otaibi', tools: '=1+1', certifications: '+1', other_languages: '-1', career_goal: '@x', phone: '+966551234567',
      experience_summary: 'سطر أول، "مقتبس"\nsecond line, with a comma', heard_from: 'OTHER', heard_from_other: 'A poster', opportunity_types: ['FULL_TIME', 'OTHER'], opportunity_types_other: 'Mentoring',
      job_title: 'left over from the other branch',
    }, { major: 'OTHER', major_other: 'Nuclear Physics', cv: 'plain text, declared as a PDF', at: '2026-12-31T21:30:00Z' })

    // an event at 22:30 UTC is on the next day in Riyadh
    const event = await createEvent()
    events.push(event)
    await db.query(`update public.events set title_en = '  ', starts_at = '2026-11-30T22:30:00Z', ends_at = '2026-11-30T23:30:00Z' where id = $1`, [event])
    const registration = await addRegistration(texts.id, event)
    await db.query(`update public.registrations set attended_at = now(), attended_via = 'manual' where id = $1`, [registration])

    await person('graduate', { ...graduateAnswers, training_done: 'DONE', university_other: 'left over from another choice', city: 'A_CODE_FROM_LATER' }, { cv: '' })
    // opted in under a new address, but the address in the export had unsubscribed
    const moved = await person(
      'moved',
      { ...graduateAnswers, city: 'ABROAD', city_other: 'Muscat', university: 'OTHER', university_other: 'Sultan Qaboos University' },
      { major: 'ENG_OTHER', major_other: 'Aerospace Engineering' },
    )
    await optIn(moved)
    await db.query(`update public.profiles set email = 'new-' || email where id = $1`, [moved.id])
    await db.query(`insert into public.email_unsubscribes (email, source) values ($1, 'link')`, [moved.email])
    await optIn(await person('agreed', graduateAnswers, { major: 'ENG_OTHER' }))
    const gone = await person('gone', graduateAnswers)
    await optIn(gone)
    await db.query('delete from auth.users where id = $1', [gone.id])

    out = join(work, 'others')
    const log = vi.spyOn(console, 'log').mockImplementation(() => {})
    result = await exportTalent(db, db, files, out)
    output = log.mock.calls.flat().join('\n')
    book = read(out)
  })
  afterAll(async () => {
    await db.query('delete from public.email_unsubscribes where email = $1', [who.moved.email])
  })

  it('can be contacted: only with the box ticked, no unsubscribe on either address, and an account', () => {
    const contact = Object.fromEntries(Object.entries(who).map(([name, { email }]) => [name, book.by(email)['Can be contacted']]))
    expect(contact).toEqual({ texts: 'No', graduate: 'No', moved: 'No', agreed: 'Yes', gone: 'No' })
  })

  it('flags a file that is not a PDF, or empty, and does not save it; none is not a problem', () => {
    const cv = Object.fromEntries(Object.entries(who).map(([name, { email }]) => [name, book.by(email)['CV file']]))
    expect(cv).toEqual({ texts: 'not a PDF', graduate: 'not a PDF', moved: 'none', agreed: 'none', gone: 'none' })
    expect(readdirSync(join(out, 'cvs'))).toEqual([`${u1.id}.pdf`])
    expect(result).toEqual({ rows: 7, cvs: 1, problems: 3 })
    expect(output.split('\n')).toHaveLength(3)
    for (const line of output.split('\n')) expect(line).toMatch(/^row \d+: CV (missing|not a PDF)$/)
  })

  it('names read back unchanged, and OTHER shows the text the person wrote', () => {
    expect(book.by(who.texts.email)).toMatchObject({
      'Name (Arabic)': 'نورة العتيبي', 'Full name (English)': 'Noura Al-Otaibi', Major: 'Nuclear Physics', Gender: 'Female',
      'How they heard about the database': 'A poster', 'Opportunities sought': 'Full time, Mentoring',
    })
  })

  it("what looks like a formula gets a ' in front, so Excel reads it as text", () => {
    expect(book.by(who.texts.email)).toMatchObject({
      'Software and tools': "'=1+1", 'Professional certifications': "'+1", 'Other languages': "'-1", 'Career goal': "'@x", Mobile: "'+966551234567",
    })
  })

  it('commas, quotes and line breaks stay inside their cell', () => {
    expect(book.by(who.texts.email)['Main experience']).toBe('سطر أول، "مقتبس"\nsecond line, with a comma')
    expect(book.headers).toEqual(HEADERS)
  })

  it('leaves out answers left over from the other branch', () => {
    for (const column of GRADUATE_COLUMNS) expect(book.by(who.texts.email)[column], column).toBe('')
    for (const column of STUDENT_COLUMNS) expect(book.by(who.graduate.email)[column], column).toBe('')
  })

  it('the own major of «هندسة أخرى», and the names of a city and a university not in the lists; nothing left over from another choice', () => {
    expect(book.by(who.moved.email)).toMatchObject({
      Major: 'Aerospace Engineering', 'City of residence': 'Outside Saudi Arabia', 'City name (if other or abroad)': 'Muscat',
      University: 'Other', 'University name (if other or abroad)': 'Sultan Qaboos University',
    })
    // saved before the question existed
    expect(book.by(who.agreed.email).Major).toBe('Other Engineering')
    expect(book.by(who.graduate.email)['University name (if other or abroad)']).toBe('')
  })

  it('shows a code it does not know instead of failing', () => {
    expect(book.by(who.graduate.email)['City of residence']).toBe('A_CODE_FROM_LATER')
  })

  it('uses Riyadh time, and the Arabic title when the English one is blank', () => {
    const row = book.by(who.texts.email)
    expect(row['Consented at (Riyadh)']).toBe('2027-01-01 00:30')
    expect(row['Attended events']).toBe('فعالية تجريبية (2026-12-01)')
  })
})

describe('when something is wrong, it stops and leaves nothing behind', () => {
  it('a key that cannot read the bucket is an error, not a list of missing CVs', async () => {
    const out = join(work, 'wrong-key')
    await expect(exportTalent(db, db, client(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!), out)).rejects.toThrow(/^cannot open talent-cvs/)
    expect(existsSync(out)).toBe(false)
  })

  it.each([
    ['answers 500', () => Promise.resolve(new Response('{"message":"down"}', { status: 500 }))],
    ['cannot be reached', () => Promise.reject(new TypeError('fetch failed'))],
  ])('a download that %s is an error, not a missing CV', async (_name, fail) => {
    const out = join(work, 'outage')
    const broken = client(SERVICE_KEY, (input, init) => (String(input).includes('/object/') ? fail() : fetch(input, init)))
    await expect(exportTalent(db, db, broken, out)).rejects.toThrow(/^cannot download a CV \(row \d+\)/)
    expect(existsSync(out)).toBe(false)
  })

  it('never writes into an existing folder: it may hold the CV of someone who has withdrawn since', async () => {
    const out = join(work, 'existing')
    mkdirSync(out)
    writeFileSync(join(out, 'mine.txt'), 'keep')
    await expect(exportTalent(db, db, files, out)).rejects.toThrow(/already exists/)
    expect(readdirSync(out)).toEqual(['mine.txt'])
  })
})

describe('the connections', () => {
  const NAMES = ['TALENT_DB_URL', 'PROD_DB_URL', 'TALENT_SUPABASE_URL', 'TALENT_SERVICE_ROLE_KEY']
  beforeEach(() => NAMES.forEach((name) => vi.stubEnv(name, '')))
  afterEach(() => void vi.unstubAllEnvs())

  it.each([
    ['no TLS', 'postgresql://postgres:hunter2@db.example.com:5432/postgres'],
    ['TLS that does not check the server', 'postgresql://postgres:hunter2@db.example.com:5432/postgres?sslmode=require'],
    ['no certificate to check it with', 'postgresql://postgres:hunter2@db.example.com:5432/postgres?sslmode=verify-full'],
    ['something that is not a URL', 'hunter2'],
  ])('refuse a remote database with %s, without repeating the value', async (_name, url) => {
    for (const [name, connect] of [['TALENT_DB_URL', connectTalent], ['PROD_DB_URL', connectProd]] as const) {
      vi.stubEnv(name, url)
      const error = await connect().then(() => null, (e: Error) => e)
      expect(error?.message).toContain(name)
      expect(`${error?.message} ${error?.stack} ${JSON.stringify(error)}`).not.toContain('hunter2')
    }
  })

  it('refuse to send the service key without https', () => {
    vi.stubEnv('TALENT_SUPABASE_URL', 'http://talent.example.com')
    vi.stubEnv('TALENT_SERVICE_ROLE_KEY', 'hunter2')
    expect(() => talentFiles()).toThrow(/^TALENT_SUPABASE_URL must start with https/)
  })

  // the library's own error for such a key repeats the whole key
  it.each([['a line break', 'hunter2\nhunter2'], ['a space', 'hunter2 hunter2'], ['a curly quote', '“hunter2']])('refuse a service key with %s, without repeating it', (_name, key) => {
    vi.stubEnv('TALENT_SUPABASE_URL', 'https://talent.example.com')
    vi.stubEnv('TALENT_SERVICE_ROLE_KEY', key)
    expect(() => talentFiles()).toThrow(/^TALENT_SERVICE_ROLE_KEY (?!.*hunter2)/)
  })
})

describe('the command', () => {
  const root = process.cwd()
  const local = () => ({ TALENT_DB_URL: process.env.SUPABASE_DB_URL!, PROD_DB_URL: process.env.SUPABASE_DB_URL!, TALENT_SUPABASE_URL: API_URL, TALENT_SERVICE_ROLE_KEY: SERVICE_KEY })

  /** runs the script in its own empty folder, so the owner's real .env.owner.local is never read */
  const run = (cwd: string, args: string[], env: Record<string, string>) =>
    new Promise<{ code: number; output: string }>((done) => {
      execFile(resolve(root, 'node_modules/.bin/tsx'), ['--tsconfig', resolve(root, 'tsconfig.json'), resolve(root, 'scripts/export-talent.ts'), ...args],
        { cwd, env: { PATH: process.env.PATH!, HOME: cwd, NODE_ENV: 'test', ...env } },
        (error, stdout, stderr) => done({ code: error ? Number(error.code) : 0, output: stdout + stderr }))
    })
  const folder = (name: string) => {
    const dir = join(work, name)
    mkdirSync(dir)
    return dir
  }

  it("without .env.owner.local: exit 1, 'missing .env.owner.local', no folder", async () => {
    const cwd = folder('cli-missing')
    expect(await run(cwd, [], {})).toEqual({ code: 1, output: 'missing .env.owner.local\n' })
    expect(readdirSync(cwd)).toEqual([])
  })

  it('reads the first setting of a file that Windows saved with a byte order mark and CRLF', async () => {
    const cwd = folder('cli-windows')
    writeFileSync(join(cwd, '.env.owner.local'), '\uFEFF' + Object.entries(local()).map(([name, value]) => `${name}="${value}"`).join('\r\n'))
    expect((await run(cwd, [], {})).code).toBe(0)
  })

  it('names a setting the file lacks, and none of its values', async () => {
    const cwd = folder('cli-partial')
    writeFileSync(join(cwd, '.env.owner.local'), `TALENT_SUPABASE_URL=${API_URL}\nTALENT_SERVICE_ROLE_KEY=\n`)
    expect(await run(cwd, [], {})).toEqual({ code: 1, output: 'TALENT_SERVICE_ROLE_KEY is not in .env.owner.local\n' })
  })

  it('reads .env.owner.local and writes today\'s folder', async () => {
    const cwd = folder('cli-file')
    writeFileSync(join(cwd, '.env.owner.local'), Object.entries(local()).map(([name, value]) => `${name}="${value}"`).join('\n'))
    const { code, output } = await run(cwd, [], {})
    expect(output).toMatch(/\d+ people, 1 CVs saved, \d+ CV problems → talent-export-\d{4}-\d\d-\d\d\n$/)
    expect(code).toBe(0)
    for (const secret of [SERVICE_KEY, local().TALENT_DB_URL, u1.email]) expect(output).not.toContain(secret)
    const [out] = readdirSync(cwd).filter((name) => name.startsWith('talent-export-'))
    expect(readdirSync(join(cwd, out)).sort()).toEqual(['cvs', 'talent.csv'])
  })

  it('--out must be a name git ignores', async () => {
    const cwd = folder('cli-out')
    const { code, output } = await run(cwd, ['--out', 'people'], local())
    expect({ code, output }).toEqual({ code: 1, output: 'the folder name must start with talent-export-\n' })
    expect((await run(cwd, ['--out', 'talent-export-test'], local())).code).toBe(0)
    expect(readdirSync(cwd)).toEqual(['talent-export-test'])
  })

  it('git ignores the owner\'s settings and every export', () => {
    const ignored = readFileSync('.gitignore', 'utf8').split('\n')
    expect(ignored).toEqual(expect.arrayContaining(['.env.owner.local', 'talent-export-*/']))
  })
})
