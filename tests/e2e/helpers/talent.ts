import { createClient } from '@supabase/supabase-js'
import { expect, type Page } from '@playwright/test'
import type { Locale } from '@/lib/i18n/locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { isAsked, sectionsFor, type Branch, type TalentField, type TalentSection } from '@/lib/talent/fields'
import { pgAdmin } from '../../db/helpers'

/* What the talent journeys share (A-28, A-29): filling the form, and what the talent database and storage hold afterwards. */

const BUCKET = 'talent-cvs'
const people: string[] = []

export type Entry = { kind: 'submission' | 'withdrawal'; cv_path: string | null; answers: Record<string, unknown> | null; consent_locale: string | null; email: string | null }

/** the owner's key: the site's own can't read or delete a CV (HR-1) */
const cvs = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } }).storage.from(BUCKET)

/** the id of the account with this address; what it sends is deleted again by cleanUpTalent() */
export async function talentPerson(email: string): Promise<string> {
  const db = await pgAdmin()
  try {
    const { rows } = await db.query<{ id: string }>('select id from auth.users where email = $1', [email])
    people.push(rows[0].id)
    return rows[0].id
  } finally {
    await db.end()
  }
}

/** deletes the talent rows and CVs of this spec file's people */
export async function cleanUpTalent(): Promise<void> {
  const db = await pgAdmin()
  try {
    const { rows } = await db.query<{ name: string }>('select name from storage.objects where bucket_id = $1 and split_part(name, $2, 1) = any($3)', [BUCKET, '/', people])
    if (rows.length > 0) await cvs().remove(rows.map((row) => row.name))
    await db.query('delete from public.talent_entries where user_id = any($1)', [people])
  } finally {
    await db.end()
  }
  people.length = 0
}

/** what the talent database holds for this person, oldest first, and the files in storage */
export async function stored(userId: string): Promise<{ entries: Entry[]; files: string[] }> {
  const db = await pgAdmin()
  try {
    const entries = await db.query<Entry>('select kind, cv_path, answers, consent_locale, email from public.talent_entries where user_id = $1 order by id', [userId])
    const files = await db.query<{ name: string }>('select name from storage.objects where bucket_id = $1 and name like $2', [BUCKET, `${userId}/%`])
    return { entries: entries.rows, files: files.rows.map((row) => row.name) }
  } finally {
    await db.end()
  }
}

/** a stored CV's bytes */
export async function storedCv(path: string): Promise<Buffer> {
  const { data, error } = await cvs().download(path)
  if (error) throw error
  return Buffer.from(await data.arrayBuffer())
}

export const press = (page: Page, locale: Locale, key: StringKey) => page.getByRole('main').getByRole('button', { name: t(locale, key), exact: true }).click()
export const title = (page: Page, locale: Locale, key: StringKey) => page.getByRole('main').getByRole('heading', { name: t(locale, key), exact: true })

/** nothing may push the page sideways (WCAG 1.4.10) */
export async function fitsTheScreen(page: Page): Promise<void> {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
}

/** one question's control: the field itself, or the choice with this code */
const control = (page: Page, field: TalentField, code?: string) => page.locator(code === undefined ? `[name="${field.key}"]` : `[name="${field.key}"][value="${code}"]`)

export async function answer(page: Page, field: TalentField, value: unknown): Promise<void> {
  if (field.control === 'dropdown') await control(page, field).selectOption(String(value))
  else if (field.options) for (const code of [value].flat()) await control(page, field, String(code)).check()
  else await control(page, field).fill(String(value))
}

/** the question shows exactly its answer among these, or none; one that they don't ask for isn't there */
export async function showsAnswer(page: Page, field: TalentField, answers: Record<string, unknown>): Promise<void> {
  if (!isAsked(field, answers)) return expect(control(page, field), field.key).toHaveCount(0)
  const value = answers[field.key]
  if (field.options && field.control !== 'dropdown') {
    const chosen = [value ?? []].flat()
    for (const { code } of field.options) await expect(control(page, field, code), `${field.key} ${code}`).toBeChecked({ checked: chosen.includes(code) })
  } else await expect(control(page, field), field.key).toHaveValue(String(value ?? ''))
}

/** goes through the branch's sections, each once its heading has focus, to the consent step */
export async function eachSection(page: Page, locale: Locale, branch: Branch, visit: (section: TalentSection) => Promise<void>): Promise<void> {
  for (const section of sectionsFor(branch)) {
    await expect(title(page, locale, section.titleKey)).toBeFocused()
    await visit(section)
    await press(page, locale, 'talent.next')
  }
}

/** fills every section with `answers` and chooses the CV; ends on the consent step */
export async function fillSections(page: Page, locale: Locale, branch: Branch, answers: Record<string, unknown>, cv: string): Promise<void> {
  await eachSection(page, locale, branch, async (section) => {
    await fitsTheScreen(page)
    for (const field of section.fields) if (answers[field.key] !== undefined) await answer(page, field, answers[field.key])
    if (section.key === 'links') {
      await page.locator('input[type="file"]').setInputFiles(cv)
      await expect(page.getByText('cv.pdf')).toBeVisible()
    }
  })
}
