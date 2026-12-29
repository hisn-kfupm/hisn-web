import { expect, test } from '@playwright/test'
import { t } from '@/lib/i18n/t'
import { addRegistration, pgAdmin } from '../db/helpers'
import { attendedVia } from './helpers/attendance'
import { cleanUp, newEmail, newEvent, signIn, signInReady } from './helpers/people'

/* The door team (spec §7.13), on a phone: the admin adds a volunteer by email, who searches, marks and undoes, and gets nowhere else. */

test.afterAll(cleanUp)
test.use({ viewport: { width: 390, height: 844 } })

test('the admin adds a volunteer, who marks attendance by name and sees nothing else', async ({ browser }) => {
  const [today, later] = [await newEvent({ startsIn: '-10 minutes' }), await newEvent({ startsIn: '3 days' })]
  const [adminEmail, volunteerEmail, attendeeEmail] = [newEmail('door-admin'), newEmail('door-volunteer'), newEmail('door-attendee')]
  await signInReady(adminEmail, { isAdmin: true })
  await signInReady(volunteerEmail)
  const attendee = await signInReady(attendeeEmail)
  await addRegistration(attendee.id, today)
  const name = 'نورة بنت سالم'
  const db = await pgAdmin()
  try {
    await db.query('update profiles set full_name_ar = $1 where id = $2', [name, attendee.id])
  } finally {
    await db.end()
  }

  const admin = await (await browser.newContext()).newPage()
  await admin.goto('/admin')
  await signIn(admin, 'ar', adminEmail)
  await admin.getByRole('link', { name: t('ar', 'admin.doorTeam.title') }).click()
  await admin.getByLabel(t('ar', 'admin.doorTeam.email')).fill(volunteerEmail)
  await admin.getByRole('button', { name: t('ar', 'admin.doorTeam.add'), exact: true }).click()
  await expect(admin.getByText(volunteerEmail)).toBeVisible()

  const phone = await (await browser.newContext()).newPage()
  await phone.goto('/door')
  await signIn(phone, 'ar', volunteerEmail)
  await expect(phone).toHaveURL((url) => url.pathname === '/door')
  await expect(phone.locator(`a[href="/door/events/${later}"]`)).toHaveCount(0)
  await phone.locator(`a[href="/door/events/${today}"]`).click()

  // typed without the ta marbuta, as people do
  await phone.getByRole('searchbox').fill('نوره')
  await phone.getByRole('button', { name: t('ar', 'admin.door.search.submit'), exact: true }).click()
  await expect(phone.getByText(name)).toBeVisible()
  await expect(phone.getByText(attendeeEmail)).toHaveCount(0)
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBe(0)
  await phone.getByRole('button', { name: t('ar', 'admin.registrations.markFor', { name }) }).click()
  await expect(phone.getByText(t('ar', 'admin.registrations.result.marked'))).toBeVisible()
  expect(await attendedVia(today, attendeeEmail)).toBe('manual')

  await phone.getByRole('button', { name: t('ar', 'admin.registrations.undoFor', { name }) }).click()
  await phone.getByRole('button', { name: t('ar', 'admin.registrations.undoYes') }).click()
  await expect(phone.getByText(t('ar', 'admin.registrations.result.unmarked'))).toBeVisible()
  expect(await attendedVia(today, attendeeEmail)).toBeNull()

  for (const path of ['/admin', '/admin/door-team', `/admin/events/${today}/registrations`]) {
    await phone.goto(path)
    await expect(phone, path).toHaveURL((url) => url.pathname === '/ar')
  }
  expect((await phone.request.get('/admin/export/all-accounts')).status()).toBe(403)

  // removed: the door closes at once
  await admin.getByRole('button', { name: /إزالة/ }).first().click()
  await admin.getByRole('button', { name: t('ar', 'admin.doorTeam.removeYes') }).click()
  await expect(admin.getByText(volunteerEmail)).toHaveCount(0)
  await phone.goto('/door')
  await expect(phone).toHaveURL((url) => url.pathname === '/ar')
})
