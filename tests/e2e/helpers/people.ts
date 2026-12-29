import { expect, type Page } from '@playwright/test'
import type { DeliveryKind } from '@/lib/email/types'
import type { Locale } from '@/lib/i18n/locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { createEvent, createUser, pgAdmin } from '../../db/helpers'
import { latestCodeFor } from './mail'

/*
  Steps the journeys share (dev-2 D2-16): new addresses and events, signing in with the emailed code, the profile
  step, and deleting what a spec file made. The sample values are ones the repo already uses
  (tests/db/save-profile.test.ts, the profile step's tests).
*/

const emails: string[] = []
const events: number[] = []

/** a new address for this run (e2e-<tag>-<time>-<random>@test.local), deleted again by cleanUp() */
export function newEmail(tag: string, domain = 'test.local'): string {
  const email = `e2e-${tag}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@${domain}`
  emails.push(email)
  return email
}

/** a new published event (tests.create_event, A-4), deleted again by cleanUp() */
export async function newEvent(opts: Parameters<typeof createEvent>[0] = {}): Promise<number> {
  const id = await createEvent(opts)
  events.push(id)
  return id
}

/** deletes the emails, events and accounts this spec file made; profiles and registrations go with their account */
export async function cleanUp(): Promise<void> {
  const db = await pgAdmin()
  try {
    await db.query('delete from email_deliveries where email = any($1) or event_id = any($2)', [emails, events])
    await db.query('delete from events where id = any($1)', [events])
    await db.query('delete from auth.users where email = any($1)', [emails])
  } finally {
    await db.end()
  }
  emails.length = 0
  events.length = 0
}

/** a person with a profile who can sign in with the emailed code */
export async function signInReady(email: string, opts: { isAdmin?: boolean } = {}): Promise<{ id: string; email: string }> {
  const user = await createUser({ email, ...opts })
  // tests.create_user's row is bare; Supabase Auth signs in only a complete one (as supabase/seed.sql writes them)
  const db = await pgAdmin()
  try {
    await db.query(
      `update auth.users set instance_id = '00000000-0000-0000-0000-000000000000', aud = 'authenticated', role = 'authenticated',
              email_confirmed_at = now(), confirmation_token = '', recovery_token = '', email_change = '', email_change_token_new = '',
              raw_app_meta_data = '{"provider": "email", "providers": ["email"]}', raw_user_meta_data = '{}', created_at = now(), updated_at = now()
        where id = $1`,
      [user.id],
    )
  } finally {
    await db.end()
  }
  return user
}

/** on the sign-in page: the email, then the code that arrives for it */
export async function signIn(page: Page, locale: Locale, email: string): Promise<void> {
  await page.getByLabel(t(locale, 'signin.email')).fill(email)
  await page.getByRole('button', { name: t(locale, 'signin.send') }).click()
  // the code field appears once the code is on its way
  const codeField = page.getByLabel(t(locale, 'signin.code'), { exact: true })
  await expect(codeField).toBeVisible()
  await codeField.fill(await latestCodeFor(email))
  await page.getByRole('button', { name: t(locale, 'signin.verify'), exact: true }).click()
}

/** the name fillProfile gives everyone */
export const PROFILE_NAME = 'سارة أحمد'

/** the profile step, in the page's language; the announcements box is left unticked */
export async function fillProfile(page: Page, locale: Locale): Promise<void> {
  const dialog = page.getByRole('dialog', { name: t(locale, 'profile.title') })
  await expect(dialog).toBeVisible()
  await dialog.getByLabel(t(locale, 'profile.name')).fill(PROFILE_NAME)
  await dialog.getByLabel(t(locale, 'profile.major'), { exact: true }).selectOption('OTHER')
  await dialog.getByLabel(t(locale, 'profile.majorOther')).fill('هندسة الأنظمة')
  await dialog.getByLabel(t(locale, 'profile.level')).selectOption('BACHELOR')
  await dialog.getByLabel(t(locale, 'profile.gender.female')).check()
  await expect(dialog.getByLabel(t(locale, 'profile.announcements'))).not.toBeChecked()
  await dialog.getByRole('button', { name: t(locale, 'profile.save') }).click()
  await expect(dialog).toBeHidden()
}

/** the start of an email's subject in `locale`, up to the event title (the title differs per event) */
export function subjectStart(kind: DeliveryKind, locale: Locale): string {
  const title = '\u0000'
  return t(locale, `email.${kind}.subject` as StringKey, { title }).split(title)[0]
}

/** the first link in an email's html whose path starts with `path` (e.g. '/ar/registrations/cancel') */
export function linkIn(html: string, path: string): string {
  for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
    const url = new URL(href.replaceAll('&amp;', '&'))
    if (url.pathname.startsWith(path)) return url.toString()
  }
  throw new Error(`no link to ${path} in the email`)
}
