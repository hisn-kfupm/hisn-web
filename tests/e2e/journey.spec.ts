import { expect, test } from '@playwright/test'
import { t } from '@/lib/i18n/t'
import { SEED } from '../fixtures/seed'
import { waitForEmail } from './helpers/mail'
import { payloadOf, readQr } from './helpers/qr'
import { cleanUp, fillProfile, linkIn, newEmail, signIn, subjectStart } from './helpers/people'

/*
  Spec §15, journey 1 (dev-2 D2-16), in Arabic: a new person registers for an open event, signing in and completing
  the profile on the way, gets the confirmation email, and cancels from its link. The link's page changes nothing
  until its button is pressed (HR-5).
*/

test.afterAll(cleanUp)

test('register through sign-in and the profile step, then cancel from the email link', async ({ page, context }) => {
  const email = newEmail('journey')
  const eventPath = `/ar/events/${SEED.events.open}`

  // signed out, register is a link to sign in that comes back here
  await page.goto(eventPath)
  await page.getByRole('link', { name: t('ar', 'register.open'), exact: true }).click()
  await expect(page).toHaveURL((url) => url.pathname === '/ar/sign-in' && url.searchParams.get('returnTo') === eventPath)

  await signIn(page, 'ar', email)
  await expect(page).toHaveURL((url) => url.pathname === eventPath)

  // no profile yet: the profile step opens, and saving it registers without a second click
  await page.getByRole('button', { name: t('ar', 'register.open'), exact: true }).click()
  await fillProfile(page, 'ar')
  await expect(page.getByText(t('ar', 'register.registered'), { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: t('ar', 'register.open'), exact: true })).toHaveCount(0)

  const confirmation = await waitForEmail(email, subjectStart('confirmation', 'ar'))
  const cancelLink = linkIn(confirmation.html, '/ar/registrations/cancel')

  // the event is in person: the email and the account page carry the same check-in QR (A-25, spec §7.12)
  const inEmail = readQr(await confirmation.image(/src="cid:([^"]+)"/.exec(confirmation.html)![1]))
  expect(payloadOf(inEmail)).toEqual({ kind: 'checkin', sub: expect.stringMatching(/^\d+$/), ver: 1 })
  await page.goto(linkIn(confirmation.html, '/ar/account'))
  const qr = page.getByRole('img', { name: t('ar', 'account.qr.label') }).filter({ visible: true })
  await expect(qr).toBeVisible()
  expect(readQr(await qr.screenshot())).toBe(inEmail)

  // opening the link shows what would be cancelled, and cancels nothing
  await page.goto(cancelLink)
  await expect(page.getByRole('main').getByText(t('ar', 'cancel.registration'))).toBeVisible()
  const eventPage = await context.newPage()
  await eventPage.goto(eventPath)
  // visible only: while a page streams in, React can hold hidden copies of a block for a moment
  await expect(eventPage.getByText(t('ar', 'register.registered'), { exact: true }).filter({ visible: true })).toBeVisible()

  // the button cancels
  await page.getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }).click()
  // in main: Next's route announcer repeats the page's heading
  await expect(page.getByRole('main').getByText(t('ar', 'cancel.result.cancelled'))).toBeVisible()

  await eventPage.reload()
  await expect(eventPage.getByRole('button', { name: t('ar', 'register.open'), exact: true })).toBeVisible()
  await expect(eventPage.getByText(t('ar', 'register.registered'), { exact: true })).toHaveCount(0)
})
