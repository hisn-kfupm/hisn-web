import { expect, test } from '@playwright/test'
import { t } from '@/lib/i18n/t'
import { siteLocales } from '@/lib/i18n/site-locales'
import { formatRiyadh } from '@/lib/time/riyadh'
import { sectionsFor } from '@/lib/talent/fields'
import { addRegistration, pgAdmin } from '../db/helpers'
import { graduateAnswers, studentAnswers } from '../fixtures/talent-answers'
import { cleanUp, fillProfile, newEmail, newEvent, signIn } from './helpers/people'
import { cleanUpTalent, fillSections, fitsTheScreen, press, stored, talentPerson, title } from './helpers/talent'

/*
  Run 3 of the e2e job (dev-2 D2-16): TALENT_FORM_OPEN=true with the final consent fixtures copied in (A-7), in each
  language the site shows (CI shows both). A new person with a non-university address (so there is no email-domain gate)
  signs in and completes the profile; the form opens once they are marked as attended (HR-9). They fill it, upload a CV
  to real storage, send it, and edit it (A-28).
  The whole journey from registering to withdrawing is talent-journey.spec.ts (A-29).
*/

const CV = 'tests/fixtures/cv.pdf'

test.afterAll(async () => {
  await cleanUpTalent()
  await cleanUp()
})

/** marks the person as attended at an event of their own; their id */
async function markAttended(email: string): Promise<string> {
  const userId = await talentPerson(email)
  const registration = await addRegistration(userId, await newEvent({ startsIn: '-1 day' }))
  const db = await pgAdmin()
  try {
    await db.query("update registrations set attended_at = now(), attended_via = 'manual' where id = $1", [registration])
    return userId
  } finally {
    await db.end()
  }
}

test.describe('the talent form is open', { tag: '@talent-open' }, () => {
  for (const { locale, branch, answers, viewport } of [
    { locale: 'ar', branch: 'student', answers: studentAnswers, viewport: { width: 320, height: 700 } },
    { locale: 'en', branch: 'graduate', answers: graduateAnswers, viewport: { width: 1280, height: 900 } },
  ] as const) {
    if (!siteLocales().includes(locale)) continue
    test(`/${locale} at ${viewport.width} px: opens after attending, sends with a CV, and edits without one`, async ({ page }) => {
      await page.setViewportSize(viewport)
      const email = newEmail(`talent-${locale}`, 'gmail.test')
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))

      // signed out: a sign-in link that comes back here
      await page.goto(`/${locale}/talent`)
      await page.getByRole('main').getByRole('link', { name: t(locale, 'talent.signIn') }).click()
      await signIn(page, locale, email)
      await expect(page).toHaveURL((url) => url.pathname === `/${locale}/talent`)

      // never attended: no form (loaded afresh: Next keeps the sign-in page's form, hidden, after signing in)
      await page.goto(`/${locale}/talent`)
      await expect(title(page, locale, 'talent.notAttended.title')).toBeVisible()
      await expect(page.getByRole('main').locator('form')).toHaveCount(0)
      await page.goto(`/${locale}/account`)
      await fillProfile(page, locale)

      const userId = await markAttended(email)
      await page.goto(`/${locale}/talent`)
      await expect(title(page, locale, 'talent.section.personal.title')).toBeVisible()
      await title(page, locale, 'talent.section.personal.title').focus()
      await fillSections(page, locale, branch, answers, CV)

      const agree = page.getByRole('checkbox', { name: t(locale, 'talent.consent.agree') })
      await expect(agree).not.toBeChecked()
      await fitsTheScreen(page)
      await agree.check()

      // the upload is cut off: nothing is submitted, and the form is still there
      await page.route('**/storage/v1/object/upload/sign/**', (route) => (route.request().method() === 'PUT' ? route.abort() : route.fallback()))
      await press(page, locale, 'talent.submit')
      await expect(page.getByRole('main').getByRole('alert')).toContainText(t(locale, 'talent.error.cv.upload'))
      expect(await stored(userId)).toEqual({ entries: [], files: [] })
      await page.unroute('**/storage/v1/object/upload/sign/**')

      // again: the file is in storage, and the row points at it
      await press(page, locale, 'talent.submit')
      await expect(title(page, locale, 'talent.success.title')).toBeFocused()
      await fitsTheScreen(page)
      const first = await stored(userId)
      expect(first.entries).toEqual([{ kind: 'submission', cv_path: first.files[0], answers, consent_locale: locale, email }])
      expect(first.files).toHaveLength(1)
      // the page refreshes with the new log row, and the success screen stays
      await expect(page.getByText(t(locale, 'talent.status.submitted', { date: formatRiyadh(new Date().toISOString(), 'date', locale) }))).toBeVisible()
      await expect(title(page, locale, 'talent.success.title')).toBeVisible()

      // edit: the old answers, no new CV; they are not in the page until edit is pressed
      const response = await page.goto(`/${locale}/talent`)
      expect(await response!.text()).not.toContain(String(answers.linkedin))
      await press(page, locale, 'talent.edit')
      await expect(title(page, locale, 'talent.section.personal.title')).toBeFocused()
      const name = page.locator('[name="full_name_en"]')
      await expect(name).toHaveValue('Test Person')
      await name.fill('Edited Person')
      for (const section of sectionsFor(branch)) {
        await expect(title(page, locale, section.titleKey)).toBeVisible()
        await press(page, locale, 'talent.next')
      }
      await expect(agree).not.toBeChecked()
      await agree.check()
      await press(page, locale, 'talent.submit')
      await expect(title(page, locale, 'talent.success.title')).toBeVisible()
      const second = await stored(userId)
      expect(second.files).toEqual(first.files)
      expect(second.entries).toHaveLength(2)
      expect(second.entries[1]).toMatchObject({ cv_path: first.files[0], answers: { ...answers, full_name_en: 'Edited Person' } })

      // withdraw, from the page as it is when they come back
      await page.goto(`/${locale}/talent`)
      await press(page, locale, 'talent.withdraw')
      await page.getByRole('dialog').getByRole('button', { name: t(locale, 'talent.withdraw.yes') }).click()
      await expect(page.getByText(t(locale, 'talent.withdraw.done'))).toBeVisible()
      await expect(page.locator('[name="full_name_en"]')).toHaveValue('')
      expect(errors).toEqual([])
    })
  }
})
