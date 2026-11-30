import { expect, test } from '@playwright/test'
import { t } from '@/lib/i18n/t'
import { cleanUp, fillProfile, newEmail, signIn } from './helpers/people'

/*
  Run 2 of the e2e job (dev-2 D2-16): TALENT_FORM_OPEN=true with the final consent fixtures copied in (A-7). On /ar,
  a new person with a non-university address (so there is no email-domain gate) signs in, completes the profile,
  fills every field in talentFields, ticks consent and submits → the success screen shows the English name typed →
  /ar/account shows t('ar', 'talent.status.submitted', …).

  The first part runs now. The form part is fixme until the form exists: it is dev-1's D1-17, on A-11 (talentFields,
  the consent files and TALENT_FORM_OPEN). Whoever merges D1-17 replaces the fixme with the rest of the journey.
*/

test.afterAll(cleanUp)

test.describe('the talent form is open', { tag: '@talent-open' }, () => {
  test('a non-university address signs in and completes the profile', async ({ page }) => {
    await page.goto('/ar/sign-in?returnTo=/ar/account')
    await signIn(page, 'ar', newEmail('talent-open', 'gmail.test'))
    await expect(page).toHaveURL((url) => url.pathname === '/ar/account')
    // a new account's page asks for the profile first
    await fillProfile(page, 'ar')
    await expect(page.getByRole('button', { name: t('ar', 'account.save') })).toBeVisible()
    const talent = await page.goto('/ar/talent')
    expect(talent?.status()).toBe(200)
  })

  test.fixme('fills every talent field, consents and submits; the account page shows it submitted', async () => {})
})
