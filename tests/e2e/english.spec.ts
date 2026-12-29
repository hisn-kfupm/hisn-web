import { expect, test, type Page } from '@playwright/test'
import { t } from '@/lib/i18n/t'
import { SEED } from '../fixtures/seed'
import { waitForEmail } from './helpers/mail'
import { cleanUp, fillProfile, linkIn, newEmail, signIn, subjectStart } from './helpers/people'

/*
  The English site (dev-2 D2-16, spec revision 2.3): the register journey on /en with English emails, the language
  switcher, and the root redirect. The @english tests need a build with SITE_LOCALES=ar,en: run 2.
*/

test.afterAll(cleanUp)

async function expectLanguage(page: Page, lang: 'ar' | 'en'): Promise<void> {
  await expect(page.locator('html')).toHaveAttribute('lang', lang)
  await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr')
}

test('the English journey: sign-in code, profile step and confirmation in English', { tag: '@english' }, async ({ page }) => {
  const email = newEmail('english')
  const eventPath = `/en/events/${SEED.events.open}`

  await page.goto(eventPath)
  await expectLanguage(page, 'en')
  await page.getByRole('link', { name: t('en', 'register.open'), exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/en/sign-in' && url.searchParams.get('returnTo') === eventPath)

  await signIn(page, 'en', email)
  // the code email was the English one (A-19)
  await waitForEmail(email, 'your Hisn sign-in code')
  await expect(page).toHaveURL((url) => url.pathname === eventPath)

  await page.getByRole('button', { name: t('en', 'register.open'), exact: true }).click()
  await fillProfile(page, 'en')
  await expect(page.getByRole('main').getByText(t('en', 'register.registered'), { exact: true })).toBeVisible()

  const confirmation = await waitForEmail(email, subjectStart('confirmation', 'en'))
  // the document itself, not only an English title inside it
  expect(confirmation.html).toMatch(/<html\b[^>]*\bdir="ltr"/)
  expect(confirmation.html).toMatch(/<html\b[^>]*\blang="en"/)
  expect(linkIn(confirmation.html, '/en/registrations/cancel')).toContain('/en/registrations/cancel?t=')

  // the profile step saved the page's language as the email language
  await page.goto('/en/account')
  const english = page.locator('input[name="locale"][value="en"]')
  // while the page streams in, a hidden copy of the form sits beside the shown one until React swaps it in
  await expect(english).toHaveCount(1)
  await expect(english).toBeChecked()
})

test('the language switcher keeps the page and its query', { tag: '@english' }, async ({ page }) => {
  const switcher = page.getByTestId('language-switcher').filter({ visible: true })

  // the page is prerendered, so the link gets its query once the page is interactive; the click comes after that
  await page.goto('/ar/events?m=2026-12')
  await expectLanguage(page, 'ar')
  await expect(switcher).toHaveAttribute('href', '/en/events?m=2026-12')
  await switcher.click()
  await expect(page).toHaveURL((url) => url.pathname === '/en/events' && url.search === '?m=2026-12')
  await expectLanguage(page, 'en')

  await expect(switcher).toHaveAttribute('href', '/ar/events?m=2026-12')
  await switcher.click()
  await expect(page).toHaveURL((url) => url.pathname === '/ar/events' && url.search === '?m=2026-12')
  await expectLanguage(page, 'ar')
})

test('the root lands on the Arabic home page', async ({ page }) => {
  await page.goto('/')
  await expect(page).toHaveURL((url) => url.pathname === '/ar')
  await expectLanguage(page, 'ar')
})
