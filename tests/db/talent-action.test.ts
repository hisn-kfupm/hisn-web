// A-11: the talent actions against local Supabase, where the talent schema is in the same database (npm run db:reset).
// The session and the site's client are the person under test; the talent client and storage are the real ones, watched.
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { randomUUID } from 'node:crypto'
import type pg from 'pg'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Locale } from '@/lib/i18n/locale'
import { FIELDS_VERSION } from '@/lib/talent/fields'
import { addRegistration, anonClient, clientAs, createEvent, createUser, pgAdmin } from '@/tests/db/helpers'
import { graduateAnswers, graduateOnly, studentAnswers } from '@/tests/fixtures/talent-answers'

type User = { id: string; email: string }

const as = vi.hoisted(() => ({ user: null as User | null, client: null as unknown as SupabaseClient }))
const flag = vi.hoisted(() => ({ open: true }))
const watch = vi.hoisted(() => ({ calls: [] as string[] }))

vi.mock('@/lib/config/flags', () => ({
  get TALENT_FORM_OPEN() {
    return flag.open
  },
}))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => (as.user ? { userId: as.user.id, email: as.user.email } : null) }))
vi.mock('@/lib/db/prod', async (original) => {
  const prod = await original<typeof import('@/lib/db/prod')>()
  return {
    supabaseProdServer: async () => as.client,
    supabaseProdService: vi.fn(() => {
      watch.calls.push('log')
      return prod.supabaseProdService()
    }),
  }
})
vi.mock('@/lib/db/talent', async (original) => {
  const talent = await original<typeof import('@/lib/db/talent')>()
  return {
    insertTalentEntry: vi.fn(async (row: Parameters<typeof talent.insertTalentEntry>[0]) => {
      watch.calls.push('insert')
      return talent.insertTalentEntry(row)
    }),
    createCvUpload: vi.fn(talent.createCvUpload),
    readOwnTalentEntry: vi.fn(talent.readOwnTalentEntry),
  }
})
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

const { createCvUpload, insertTalentEntry, readOwnTalentEntry } = await import('@/lib/db/talent')
const { supabaseProdService } = await import('@/lib/db/prod')
const { reportError } = await import('@/lib/monitoring/report')
const { revalidatePath } = await import('next/cache')
const { loadOwnTalent, startCvUpload, submitTalent, withdrawTalent } = await import('@/app/talent/actions')

const PATHS = ['/ar/account', '/en/account', '/ar/talent', '/en/talent']
const PDF = { size: 1000, type: 'application/pdf' }
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

let db: pg.Client
const people: string[] = []

beforeAll(async () => {
  db = await pgAdmin()
})
afterAll(async () => {
  await db.query('delete from public.talent_entries where user_id = any($1::uuid[])', [people])
  await db.query('delete from auth.users where id = any($1::uuid[])', [people])
  await db.end()
})
beforeEach(() => {
  flag.open = true
  watch.calls = []
  vi.clearAllMocks()
})

function signIn(user: User | null) {
  as.user = user
  as.client = user ? clientAs(user) : anonClient()
}

/** signs in a new person; attended unless told otherwise */
async function person({ attended = true, ...opts }: { attended?: boolean; withProfile?: boolean; email?: string } = {}): Promise<User> {
  const user = await createUser(opts)
  people.push(user.id)
  if (attended && opts.withProfile !== false) {
    const id = await addRegistration(user.id, await createEvent())
    await db.query("update registrations set attended_at = now(), attended_via = 'manual' where id = $1", [id])
  }
  signIn(user)
  return user
}

const cvFor = (user: User) => `${user.id}/${randomUUID()}.pdf`
const rows = async (user: User) => (await db.query('select * from public.talent_entries where user_id = $1 order by id', [user.id])).rows
const log = async (user: User) => (await db.query('select submitted_at, withdrawn_at from public.talent_submission_log where user_id = $1', [user.id])).rows[0]
const submit = (cv: string | null, answers: unknown = studentAnswers, locale: Locale = 'ar') => submitTalent(answers, cv, true, locale)
const reported = () => vi.mocked(reportError).mock.calls.map(([err]) => `${String(err)} ${(err as Error).stack} ${JSON.stringify(err, Object.getOwnPropertyNames(err as object))}`).join('\n')

/** all three gated actions, for the checks they share */
const gated: [string, () => Promise<unknown>][] = [
  ['loadOwnTalent', () => loadOwnTalent()],
  ['startCvUpload', () => startCvUpload(PDF)],
  ['submitTalent', () => submit(`${as.user?.id}/${randomUUID()}.pdf`)],
]

describe.each(gated)('%s: who may use it', (_name, action) => {
  const untouched = () => {
    expect(insertTalentEntry).not.toHaveBeenCalled()
    expect(createCvUpload).not.toHaveBeenCalled()
    expect(readOwnTalentEntry).not.toHaveBeenCalled()
  }

  it('the form closed → closed, before anything else', async () => {
    flag.open = false
    signIn(null)
    expect(await action()).toEqual({ ok: false, reason: 'closed' })
    await person()
    expect(await action()).toEqual({ ok: false, reason: 'closed' })
    untouched()
  })

  it('signed out → throws', async () => {
    signIn(null)
    await expect(action()).rejects.toThrow('unauthenticated')
    untouched()
  })

  it('no profile → needs_profile', async () => {
    await person({ withProfile: false })
    expect(await action()).toEqual({ ok: false, reason: 'needs_profile' })
    untouched()
  })

  it('registered but not attended → not_attended', async () => {
    const user = await person({ attended: false })
    await addRegistration(user.id, await createEvent())
    expect(await action()).toEqual({ ok: false, reason: 'not_attended' })
    untouched()
  })

  it.each(['profiles', 'has_attended'])('a failed %s check → failed and reported, never let in', async (what) => {
    await person()
    const real = as.client
    const failure = { data: null, error: { code: 'XX000', message: 'down' } }
    as.client = {
      from: (table: string) => (what === 'profiles' ? { select: () => ({ eq: () => ({ maybeSingle: async () => failure }) }) } : real.from(table)),
      rpc: async () => failure,
    } as unknown as SupabaseClient
    expect(await action()).toEqual({ ok: false, reason: 'failed' })
    expect(reportError).toHaveBeenCalledTimes(1)
    untouched()
  })
})

describe('startCvUpload', () => {
  it("gives a one-time link for a new file in the person's own folder, which takes a PDF", async () => {
    const user = await person()
    const started = await startCvUpload(PDF)
    if (!started.ok) throw new Error(started.reason)
    expect(started.path).toMatch(new RegExp(`^${user.id}/${UUID}\\.pdf$`))

    const put = () => fetch(started.url, { method: 'PUT', headers: { 'content-type': 'application/pdf' }, body: '%PDF-1.4\n%%EOF\n' })
    const owner = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).storage.from('talent-cvs')
    try {
      expect((await put()).ok).toBe(true)
      expect(await (await owner.download(started.path)).data?.text()).toContain('%PDF-')
      expect((await put()).ok).toBe(false)
    } finally {
      await owner.remove([started.path])
    }
    const again = await startCvUpload(PDF)
    expect(again.ok && again.path).not.toBe(started.path)
  })

  it('refuses a file that is too big, not a PDF, or nonsense, and makes no link', async () => {
    await person()
    expect(await startCvUpload({ ...PDF, size: 5_242_881 })).toEqual({ ok: false, reason: 'invalid', errors: { cv: 'talent.error.cv.size' } })
    expect(await startCvUpload({ ...PDF, type: 'image/png' })).toEqual({ ok: false, reason: 'invalid', errors: { cv: 'talent.error.cv.type' } })
    for (const file of [null, undefined, {}, 'x']) expect(await startCvUpload(file as never)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(createCvUpload).not.toHaveBeenCalled()
  })

  it('a failure → failed, reported without the link', async () => {
    await person()
    vi.mocked(createCvUpload).mockRejectedValueOnce(Object.assign(new Error('PUT https://x.test/upload?token=SECRET'), { status: 500 }))
    expect(await startCvUpload(PDF)).toEqual({ ok: false, reason: 'failed' })
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(reported()).toContain('500')
    expect(reported()).not.toMatch(/SECRET|x\.test/)
  })
})

describe('submitTalent', () => {
  it('stores the answers with the profile copied by the server, then the log', async () => {
    const user = await person({ email: `${randomUUID()}@gmail.com` }) // no email-domain check
    const cv = cvFor(user)
    const answers = { ...studentAnswers, ...graduateOnly, email: 'attacker@x.com', user_id: randomUUID() }
    expect(await submit(cv, answers)).toEqual({ ok: true })

    const profile = (await db.query('select email, full_name_ar, major_code, major_other, academic_level_code, gender from profiles where id = $1', [user.id])).rows[0]
    const stored = await rows(user)
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({
      ...profile, kind: 'submission', email: user.email, answers: studentAnswers, cv_path: cv, fields_version: FIELDS_VERSION,
      consent: true, consent_version: 'v1', consent_locale: 'ar',
    })
    expect(stored[0].answers).not.toHaveProperty('email')
    expect(await log(user)).toEqual({ submitted_at: expect.any(Date), withdrawn_at: null })
    expect(watch.calls).toEqual(['insert', 'log'])
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path).sort()).toEqual([...PATHS].sort())
  })

  it("stores the page's language as consent_locale; an unknown one is invalid", async () => {
    const user = await person()
    expect(await submit(cvFor(user), graduateAnswers, 'en')).toEqual({ ok: true })
    expect((await rows(user))[0]).toMatchObject({ consent_locale: 'en', answers: graduateAnswers })
    for (const locale of ['fr', null, ['ar']]) expect(await submit(cvFor(user), graduateAnswers, locale as never)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(await rows(user)).toHaveLength(1)
  })

  it('refuses without consent, and bad answers with an error on each field', async () => {
    const user = await person()
    for (const consent of [false, 'true', 1, undefined]) {
      expect(await submitTalent(studentAnswers, cvFor(user), consent as boolean, 'ar')).toEqual({ ok: false, reason: 'invalid', errors: { consent: 'talent.error.consent' } })
    }
    expect(await submit(cvFor(user), { ...studentAnswers, city: 'PARIS', phone: '' })).toEqual({
      ok: false, reason: 'invalid', errors: { city: 'talent.error.option', phone: 'talent.error.required' },
    })
    expect(await submit(cvFor(user), null)).toMatchObject({ ok: false, reason: 'invalid' })
    expect(insertTalentEntry).not.toHaveBeenCalled()
  })

  it("refuses a CV path that isn't a file in the person's own folder", async () => {
    const user = await person()
    const other = randomUUID()
    const file = `${randomUUID()}.pdf`
    for (const path of [`${other}/${file}`, `${user.id}/../${other}/${file}`, `${user.id}/cv.pdf`, `${user.id}/${file}\n`, `x${user.id}/${file}`, '', {}, [cvFor(user)]]) {
      expect(await submit(path as string)).toMatchObject({ ok: false, reason: 'invalid', errors: { cv: expect.any(String) } })
    }
    expect(insertTalentEntry).not.toHaveBeenCalled()
  })

  it('without a new CV: keeps the earlier one; with none, or after a withdrawal, refuses', async () => {
    const user = await person()
    const missing = { ok: false, reason: 'invalid', errors: { cv: 'talent.error.cv.required' } }
    expect(await submit(null)).toEqual(missing)
    const cv = cvFor(user)
    expect(await submit(cv)).toEqual({ ok: true })
    expect(await submit(null, { ...studentAnswers, city: 'RIYADH' })).toEqual({ ok: true })
    const stored = await rows(user)
    expect(stored.map((row) => [row.cv_path, row.answers.city])).toEqual([[cv, 'DHAHRAN'], [cv, 'RIYADH']])

    expect(await withdrawTalent()).toEqual({ ok: true })
    expect(await submit(null)).toEqual(missing)
  })

  it('a new CV replaces the earlier one', async () => {
    const user = await person()
    const [first, second] = [cvFor(user), cvFor(user)]
    await submit(first)
    expect(await submit(second)).toEqual({ ok: true })
    expect((await rows(user)).map((row) => row.cv_path)).toEqual([first, second])
  })

  it('joining again after a withdrawal clears it from the log', async () => {
    const user = await person()
    await submit(cvFor(user))
    await withdrawTalent()
    expect((await log(user)).withdrawn_at).not.toBeNull()
    expect(await submit(cvFor(user))).toEqual({ ok: true })
    expect((await log(user)).withdrawn_at).toBeNull()
  })

  it('the read of the earlier CV fails → failed, nothing inserted, no answers in the report', async () => {
    await person()
    vi.mocked(readOwnTalentEntry).mockRejectedValueOnce(Object.assign(new Error('row: Test Person'), { code: 'PGRST001', details: 'Test Person' }))
    expect(await submit(null)).toEqual({ ok: false, reason: 'failed' })
    expect(insertTalentEntry).not.toHaveBeenCalled()
    expect(reported()).toContain('PGRST001')
    expect(reported()).not.toContain('Test Person')
  })

  it('the insert fails → failed, no log row, no answers in the report', async () => {
    const user = await person()
    vi.mocked(insertTalentEntry).mockRejectedValueOnce({ code: '23514', message: 'bad', details: 'Failing row contains (Test Person)' })
    expect(await submit(cvFor(user))).toEqual({ ok: false, reason: 'failed' })
    expect(await log(user)).toBeUndefined()
    expect(supabaseProdService).not.toHaveBeenCalled()
    expect(vi.mocked(reportError).mock.calls).toEqual([[expect.any(Error), { level: 'error', tags: { area: 'talent' } }]])
    expect(reported()).toContain('23514')
    expect(reported()).not.toContain('Test Person')
  })

  it('the log fails → failed and reported; submitting again puts it right', async () => {
    const user = await person()
    const upsert = async () => ({ error: { code: 'XX000', message: 'down' } })
    vi.mocked(supabaseProdService).mockReturnValueOnce({ from: () => ({ upsert }) } as unknown as SupabaseClient)
    expect(await submit(cvFor(user))).toEqual({ ok: false, reason: 'failed' })
    expect(reportError).toHaveBeenCalledTimes(1)
    expect(await submit(null)).toEqual({ ok: true })
    expect(await log(user)).toMatchObject({ withdrawn_at: null })
  })

  it('the longest answers the form accepts fit the database', async () => {
    const user = await person()
    const long = { job_title: 200, employer: 200, major_exact: 200, city_other: 200, university_other: 200, tools: 200, certifications: 200, other_languages: 200, experience_summary: 1500, top_project: 1500, career_goal: 1500 }
    const answers = { ...graduateAnswers, city: 'ABROAD', university: 'OTHER', ...Object.fromEntries(Object.entries(long).map(([key, n]) => [key, 'ع'.repeat(n)])), top_project: '😀'.repeat(1500), career_goal: '😀'.repeat(1100) }
    expect(await submit(cvFor(user), answers)).toEqual({ ok: true })
    // a little more is refused with a message, before the database would refuse it without one
    const tooBig = { ...answers, experience_summary: '😀'.repeat(1500), career_goal: '😀'.repeat(1500) }
    expect(await submit(cvFor(user), tooBig)).toEqual({ ok: false, reason: 'invalid', errors: { experience_summary: 'talent.error.tooLong' } })
  })
})

describe('loadOwnTalent', () => {
  it('nothing sent yet → no entry', async () => {
    await person()
    expect(await loadOwnTalent()).toEqual({ ok: true, entry: null })
  })

  it('returns the newest answers and that a CV is on file, never its path; after a withdrawal, nothing', async () => {
    const user = await person()
    await submit(cvFor(user))
    const newer = { ...studentAnswers, city: 'RIYADH' }
    await submit(cvFor(user), newer)
    const loaded = await loadOwnTalent()
    expect(loaded).toEqual({ ok: true, entry: { answers: newer, hasCv: true } })
    expect(JSON.stringify(loaded)).not.toContain('.pdf')

    await withdrawTalent()
    expect(await loadOwnTalent()).toEqual({ ok: true, entry: null })
  })

  it('old answers come back ready for the form: without unknown keys or options that no longer exist', async () => {
    const user = await person()
    await submit(cvFor(user))
    await db.query(`update public.talent_entries set answers = answers || '{"city": "ATLANTIS", "retired_question": "x"}' where user_id = $1`, [user.id])
    const kept: Record<string, unknown> = { ...studentAnswers }
    delete kept.city
    expect(await loadOwnTalent()).toEqual({ ok: true, entry: { answers: kept, hasCv: true } })
  })

  it("another person never gets them, whatever they pass", async () => {
    const first = await person()
    await submit(cvFor(first))
    await person()
    expect(await (loadOwnTalent as (id: string) => Promise<unknown>)(first.id)).toEqual({ ok: true, entry: null })
  })

  it('a failed read → failed, and no answers in the report', async () => {
    await person()
    vi.mocked(readOwnTalentEntry).mockRejectedValueOnce(Object.assign(new Error('Test Person'), { code: 'PGRST001' }))
    expect(await loadOwnTalent()).toEqual({ ok: false, reason: 'failed' })
    expect(reported()).toContain('PGRST001')
    expect(reported()).not.toContain('Test Person')
  })
})

describe('withdrawTalent', () => {
  it('adds a withdrawal, then marks the log; works with the form closed and no attendance mark', async () => {
    const user = await person()
    await submit(cvFor(user))
    const { submitted_at } = await log(user)
    await db.query('update registrations set attended_at = null, attended_via = null where user_id = $1', [user.id])
    flag.open = false
    watch.calls = []
    vi.mocked(revalidatePath).mockClear()

    expect(await withdrawTalent()).toEqual({ ok: true })
    const last = (await rows(user)).at(-1)
    expect(last).toMatchObject({ kind: 'withdrawal', email: null, answers: null, cv_path: null, consent_locale: null })
    expect(await log(user)).toEqual({ submitted_at, withdrawn_at: expect.any(Date) })
    expect(watch.calls).toEqual(['insert', 'log'])
    expect(vi.mocked(revalidatePath).mock.calls.map(([path]) => path).sort()).toEqual([...PATHS].sort())
  })

  it('signed out → throws; a failed insert → not ok, and the log is unchanged', async () => {
    signIn(null)
    await expect(withdrawTalent()).rejects.toThrow('unauthenticated')
    const user = await person()
    await submit(cvFor(user))
    vi.mocked(insertTalentEntry).mockRejectedValueOnce({ code: '42501', message: 'denied' })
    expect(await withdrawTalent()).toEqual({ ok: false })
    expect(await log(user)).toMatchObject({ withdrawn_at: null })
    expect(reportError).toHaveBeenCalledTimes(1)
  })
})

// lib/db/talent.ts itself: supabase-js returns errors instead of throwing them, so each function has to pass them on
describe('the talent client reports what the database refuses', () => {
  it('an entry that breaks a check', async () => {
    const user_id = randomUUID()
    await expect(insertTalentEntry({ user_id, kind: 'submission' })).rejects.toMatchObject({ code: '23514' })
    expect(await rows({ id: user_id, email: '' })).toEqual([])
  })

  it('a read that fails', async () => {
    await expect(readOwnTalentEntry('not-a-uuid')).rejects.toMatchObject({ code: '22P02' })
  })

  it('an upload link outside <uuid>/<uuid>.pdf', async () => {
    await expect(createCvUpload('cv.pdf')).rejects.toThrow()
  })
})
