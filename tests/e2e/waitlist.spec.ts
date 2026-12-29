import { expect, test, type Page } from '@playwright/test'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'
import { waitForEmail } from './helpers/mail'
import { cleanUp, fillProfile, newEmail, newEvent, signIn, subjectStart } from './helpers/people'

/*
  Spec §15, journey 2 (dev-2 D2-16): on an event with one seat, A registers and B joins the waitlist; when A
  cancels from their account, B is moved up, gets the "you have a seat" email, and their event page shows registered.
*/

test.afterAll(cleanUp)

/** from the event page, signed out: the action's link → sign in → back → the action → the profile step */
async function actSignedOut(page: Page, eventPath: string, label: string, email: string): Promise<void> {
  await page.goto(eventPath)
  await page.getByRole('link', { name: label, exact: true }).click()
  await signIn(page, 'ar', email)
  await expect(page).toHaveURL((url) => url.pathname === eventPath)
  await page.getByRole('button', { name: label, exact: true }).click()
  await fillProfile(page, 'ar')
}

test('a waitlisted person gets the seat when the registered one cancels from their account', async ({ browser }) => {
  const eventPath = `/ar/events/${await newEvent({ capacity: 1 })}`
  const a = await (await browser.newContext()).newPage()
  const b = await (await browser.newContext()).newPage()
  const emailB = newEmail('waitlist-b')

  await actSignedOut(a, eventPath, t('ar', 'register.open'), newEmail('waitlist-a'))
  await expect(a.getByText(t('ar', 'register.registered'), { exact: true })).toBeVisible()

  // the only seat is taken
  await b.goto(eventPath)
  // visible only: while a page streams in, React can hold hidden copies of a block for a moment
  await expect(b.getByRole('region', { name: t('ar', 'register.region') }).getByText('اكتملت المقاعد', { exact: true }).filter({ visible: true })).toBeVisible()
  await actSignedOut(b, eventPath, t('ar', 'waitlist.join'), emailB)
  await expect(b.getByText(t('ar', 'waitlist.position', { n: fmtNum(1, 'ar') }))).toBeVisible()

  await a.goto('/ar/account')
  const confirm = a.getByRole('dialog')
  // a click before React has hydrated the freshly loaded page is lost, so click again until the dialog opens
  await expect(async () => {
    if (!(await confirm.isVisible())) await a.getByRole('button', { name: t('ar', 'register.cancel') }).click({ timeout: 1_000 })
    await expect(confirm).toBeVisible({ timeout: 1_000 })
  }).toPass({ timeout: 15_000 })
  await confirm.getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }).click()
  await expect(a.getByText(t('ar', 'account.events.cancelled'))).toBeVisible()

  await waitForEmail(emailB, subjectStart('promoted', 'ar'))
  await b.reload()
  await expect(b.getByText(t('ar', 'register.registered'), { exact: true }).filter({ visible: true })).toBeVisible()
})
