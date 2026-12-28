import { expect, test } from '@playwright/test'
import { t } from '@/lib/i18n/t'
import { SEED } from '../fixtures/seed'
import { waitForEmail } from './helpers/mail'
import { cleanUp, fillProfile, linkIn, newEmail, signIn, subjectStart } from './helpers/people'

/*
  The launch setting, SITE_LOCALES unset or "ar": English is hidden, not deleted. Runs in run 1; run 2 builds with
  SITE_LOCALES=ar,en, where the @english tests show it still works.
*/

test.afterAll(cleanUp)

test.describe('English is hidden', { tag: '@arabic-only' }, () => {
  test('/en addresses land on the same Arabic page', async ({ page, request }) => {
    const redirect = await request.get('/en/events?m=2026-12', { maxRedirects: 0 })
    expect(redirect.status()).toBe(307)
    expect(new URL(redirect.headers().location, 'http://localhost:3000')).toMatchObject({ pathname: '/ar/events', search: '?m=2026-12' })

    await page.goto('/en')
    await expect(page).toHaveURL((url) => url.pathname === '/ar')
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar')
  })

  test('no language switcher, link or hreflang to /en', async ({ page }) => {
    for (const path of ['/ar', '/ar/events', `/ar/events/${SEED.events.open}`]) {
      await page.goto(path)
      await expect(page.locator('link[rel="alternate"][hreflang="ar"]'), path).toHaveCount(1)
      await expect(page.locator('link[hreflang="en"]'), path).toHaveCount(0)
      await expect(page.getByTestId('language-switcher'), path).toHaveCount(0)
      await expect(page.locator('a[href^="/en"]'), path).toHaveCount(0)
    }
  })

  test('from an old /en sign-in link: Arabic code email, Arabic page, Arabic confirmation', async ({ page }) => {
    const email = newEmail('english-hidden')
    const eventPath = `/ar/events/${SEED.events.open}`
    await page.goto(`/en/sign-in?returnTo=/en/events/${SEED.events.open}`)
    await expect(page).toHaveURL((url) => url.pathname === '/ar/sign-in')
    await signIn(page, 'ar', email)
    expect((await waitForEmail(email, 'رمز الدخول إلى حصن')).html).toMatch(/<html\b[^>]*\blang="ar"/)
    await expect(page).toHaveURL((url) => url.pathname === eventPath)

    await page.getByRole('button', { name: t('ar', 'register.open'), exact: true }).click()
    await fillProfile(page, 'ar')
    const confirmation = await waitForEmail(email, subjectStart('confirmation', 'ar'))
    expect(linkIn(confirmation.html, '/ar/registrations/cancel')).toContain('?t=')

    // one language, so no email-language choice
    await page.goto('/ar/account')
    await expect(page.getByRole('button', { name: t('ar', 'account.save') })).toBeVisible()
    await expect(page.locator('input[name="locale"]')).toHaveCount(0)
  })
})
