import { expect, test, type Page } from '@playwright/test'
import { LOCALES, type Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'
import { cleanUp, fillProfile, newEmail, signIn } from './helpers/people'

/*
  Run 1 of the e2e job (dev-2 D2-16): with TALENT_FORM_OPEN=false and the placeholder consent text, /talent in both
  languages, signed out and signed in, says the form opens soon and has no form at all (HR-8).
*/

test.afterAll(cleanUp)

async function opensSoon(page: Page, locale: Locale): Promise<void> {
  await page.goto(`/${locale}/talent`)
  await expect(page.locator('html')).toHaveAttribute('lang', locale)
  await expect(page.getByRole('heading', { name: t(locale, 'talent.opensSoon'), exact: true })).toBeVisible()
  // the talent form would render in main; the header and footer are not this test's concern
  await expect(page.getByRole('main').locator('form')).toHaveCount(0)
}

test.describe('the talent form is closed', { tag: '@talent-closed' }, () => {
  test('signed out, in Arabic and English', async ({ page }) => {
    for (const locale of LOCALES) await opensSoon(page, locale)
  })

  test('signed in with a complete profile, in Arabic and English', async ({ page }) => {
    // a new account; its account page asks for the profile first
    await page.goto('/ar/sign-in?returnTo=/ar/account')
    await signIn(page, 'ar', newEmail('talent-closed'))
    await expect(page).toHaveURL((url) => url.pathname === '/ar/account')
    await fillProfile(page, 'ar')
    await expect(page.getByRole('button', { name: t('ar', 'account.save') })).toBeVisible()
    for (const locale of LOCALES) await opensSoon(page, locale)
  })
})
