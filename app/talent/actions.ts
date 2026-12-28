'use server'
import { randomUUID } from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/auth/session'
import { TALENT_FORM_OPEN } from '@/lib/config/flags'
import { supabaseProdServer, supabaseProdService } from '@/lib/db/prod'
import { createCvUpload, insertTalentEntry, readOwnTalentEntry } from '@/lib/db/talent'
import type { FieldErrors } from '@/lib/forms/types'
import { isLocale, type Locale } from '@/lib/i18n/locale'
import { reportError } from '@/lib/monitoring/report'
import { profileErrors } from '@/lib/profile/schema'
import { CONSENT_VERSION } from '@/lib/talent/consent'
import { CV_REQUIRED, cvProblem } from '@/lib/talent/cv'
import { answersForEditing, FIELDS_VERSION, talentAnswersSchema } from '@/lib/talent/fields'

/*
  The talent form's server side (A-11, spec §8.6), and the only file that may import lib/db/talent (HR-1). The browser
  supplies the answers, the CV's path, the consent and the page's language. Who the person is and everything the profile
  holds come from the verified session and the database. Answers, links and paths are never logged: see report().
*/

type Refused = 'closed' | 'needs_profile' | 'not_attended' | 'invalid' | 'failed'

type Profile = {
  email: string
  full_name_ar: string
  major_code: string
  major_other: string | null
  academic_level_code: string
  gender: 'male' | 'female'
}

/** the signed-in person's own last answers, for editing them; no arguments, so nobody can ask for someone else's */
export async function loadOwnTalent(): Promise<
  { ok: true; entry: { answers: Record<string, unknown>; hasCv: boolean } | null } | { ok: false; reason: Refused }
> {
  const person = await allowedPerson()
  if ('reason' in person) return { ok: false, reason: person.reason }
  try {
    const entry = await readOwnTalentEntry(person.userId)
    return { ok: true, entry: entry && { answers: answersForEditing(entry.answers), hasCv: entry.cv_path !== null } }
  } catch (thrown) {
    report('own answers', thrown)
    return { ok: false, reason: 'failed' }
  }
}

/** a one-time link the browser uploads the CV to; the file's path goes to submitTalent afterwards */
export async function startCvUpload(file: { size: number; type: string }): Promise<
  { ok: true; path: string; url: string } | { ok: false; reason: Refused; errors?: FieldErrors }
> {
  const person = await allowedPerson()
  if ('reason' in person) return { ok: false, reason: person.reason }
  const problem = cvProblem({ size: Number(file?.size), type: String(file?.type) })
  if (problem) return { ok: false, reason: 'invalid', errors: { cv: problem } }
  const path = `${person.userId}/${randomUUID()}.pdf`
  try {
    const { url } = await createCvUpload(path)
    return { ok: true, path, url }
  } catch (thrown) {
    report('CV link', thrown)
    return { ok: false, reason: 'failed' }
  }
}

/**
 * Saves the answers: the talent database first, then the log. If only the log fails, the person sends again, and the
 * export takes the latest row. Whether the CV's file arrived can't be checked here (HR-1); the export flags a missing one.
 */
export async function submitTalent(answers: unknown, cvPath: string | null, consent: boolean, locale: Locale): Promise<
  { ok: true } | { ok: false; reason: Refused; errors?: FieldErrors }
> {
  const person = await allowedPerson()
  if ('reason' in person) return { ok: false, reason: person.reason }
  const { userId, profile } = person

  const invalid = (errors?: FieldErrors) => ({ ok: false as const, reason: 'invalid' as const, errors })
  if (!isLocale(locale)) return invalid()
  if (consent !== true) return invalid({ consent: 'talent.error.consent' })
  const parsed = talentAnswersSchema.safeParse(answers)
  if (!parsed.success) return invalid(profileErrors(parsed.error))
  if (cvPath !== null && !isOwnCv(cvPath, userId)) return invalid({ cv: 'talent.error.cv.required' })

  try {
    const cv = cvPath ?? (await readOwnTalentEntry(userId))?.cv_path ?? null
    if (CV_REQUIRED && cv === null) return invalid({ cv: 'talent.error.cv.required' })
    await insertTalentEntry({
      user_id: userId,
      kind: 'submission',
      ...profile,
      answers: parsed.data,
      cv_path: cv,
      fields_version: FIELDS_VERSION,
      consent: true,
      consent_version: CONSENT_VERSION,
      consent_locale: locale,
    })
    await writeLog({ user_id: userId, submitted_at: new Date().toISOString(), withdrawn_at: null })
  } catch (thrown) {
    report('submission', thrown)
    return { ok: false, reason: 'failed' }
  }
  revalidateTalent()
  return { ok: true }
}

/** Leaves the database. Allowed even when the form is closed or an attendance mark was undone. */
export async function withdrawTalent(): Promise<{ ok: boolean }> {
  const session = await getSession()
  if (!session) throw new Error('unauthenticated')
  try {
    await insertTalentEntry({ user_id: session.userId, kind: 'withdrawal' })
    await writeLog({ user_id: session.userId, withdrawn_at: new Date().toISOString() })
  } catch (thrown) {
    report('withdrawal', thrown)
    return { ok: false }
  }
  revalidateTalent()
  return { ok: true }
}

/**
 * The checks every action but withdrawing starts with, in this order: the form is open (HR-8), someone is signed in,
 * they have a profile, and they attended an event (HR-9). A check that fails to run never lets anyone in.
 */
async function allowedPerson(): Promise<{ userId: string; profile: Profile } | { reason: Refused }> {
  if (!TALENT_FORM_OPEN) return { reason: 'closed' }
  const session = await getSession()
  if (!session) throw new Error('unauthenticated')
  try {
    const db = await supabaseProdServer()
    const { data: profile, error } = await db
      .from('profiles')
      .select('email,full_name_ar,major_code,major_other,academic_level_code,gender')
      .eq('id', session.userId)
      .maybeSingle<Profile>()
    if (error) throw error
    if (!profile) return { reason: 'needs_profile' }
    const attended = await db.rpc('has_attended')
    if (attended.error) throw attended.error
    if (attended.data !== true) return { reason: 'not_attended' }
    return { userId: session.userId, profile }
  } catch (thrown) {
    report('access check', thrown)
    return { reason: 'failed' }
  }
}

/** `<the person's id>/<uuid>.pdf`, as startCvUpload makes it and the database requires it */
function isOwnCv(path: unknown, userId: string): boolean {
  if (typeof path !== 'string' || !path.startsWith(`${userId}/`)) return false
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.pdf$/.test(path.slice(userId.length + 1))
}

/** when the person submitted and withdrew, in the site's own database; never an answer */
async function writeLog(row: { user_id: string; submitted_at?: string; withdrawn_at: string | null }): Promise<void> {
  const { error } = await supabaseProdService().from('talent_submission_log').upsert(row)
  if (error) throw error
}

function revalidateTalent(): void {
  for (const path of ['/ar/account', '/en/account', '/ar/talent', '/en/talent']) revalidatePath(path)
}

/** Reports what failed and its code only: a database or storage error's own text can hold answers, a path or a link (HR-1). */
function report(what: string, thrown: unknown): void {
  const { code, statusCode, status, name } = Object(thrown) as Record<string, unknown>
  const cause = [code, statusCode, status, name].find((value) => typeof value === 'number' || (typeof value === 'string' && /^\w{1,40}$/.test(value)))
  reportError(new Error(`talent ${what} failed: ${cause ?? 'unknown'}`), { level: 'error', tags: { area: 'talent' } })
}
