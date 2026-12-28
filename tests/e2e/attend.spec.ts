import { createHmac } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { t } from '@/lib/i18n/t'
import { addRegistration, createUser, pgAdmin } from '../db/helpers'
import { readQr } from './helpers/qr'
import { cleanUp, newEmail, newEvent, signIn } from './helpers/people'

/*
  A-26 (spec §7.12): the QR screen of an online event on a shared display, and an attendee's phone. The phone scans it,
  signs in with an emailed code and confirms; another person types the 8 digits instead.
*/

test.afterAll(cleanUp)

/** the private link, as the admin's copy button makes it (lib/tokens is server-only, so it is signed here) */
function screenPath(eventId: number, locale = 'ar'): string {
  const body = Buffer.from(JSON.stringify({ kind: 'event_qr', sub: String(eventId) })).toString('base64url')
  const signature = createHmac('sha256', process.env.TOKEN_SECRET!).update(body).digest('base64url')
  return `/${locale}/attend/screen?t=${body}.${signature}`
}

const running = () => newEvent({ format: 'online', startsIn: '-10 minutes' })

/** a registered person who can sign in */
async function registered(eventId: number, tag: string): Promise<string> {
  const email = newEmail(tag)
  const user = await createUser({ email })
  await addRegistration(user.id, eventId)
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
  return email
}

async function attendedVia(eventId: number, email: string): Promise<string | null> {
  const db = await pgAdmin()
  try {
    const { rows } = await db.query('select r.attended_via from registrations r join auth.users u on u.id = r.user_id where r.event_id = $1 and u.email = $2', [eventId, email])
    return rows[0].attended_via
  } finally {
    await db.end()
  }
}

test('scan the shared screen, sign in with an emailed code, confirm', async ({ browser }) => {
  const eventId = await running()
  const email = await registered(eventId, 'attend-scan')
  const attendPath = `/ar/events/${eventId}/attend`

  const display = await (await browser.newContext()).newPage()
  await display.goto(screenPath(eventId))
  const qr = display.getByRole('img', { name: t('ar', 'attend.screen.qr') }).filter({ visible: true })
  await expect(qr).toBeVisible()
  const scanned = readQr(await qr.screenshot())
  expect(new URL(scanned).pathname).toBe('/api/attend')

  const phone = await (await browser.newContext()).newPage()
  await phone.goto(scanned)
  await expect(phone).toHaveURL((url) => url.pathname === attendPath && url.search === '')
  // the pass is a cookie no script can read
  const pass = (await phone.context().cookies()).find((c) => c.name === 'hisn-attend')
  expect(pass).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax' })

  await phone.getByRole('main').getByRole('link', { name: t('ar', 'auth.signIn'), exact: true }).click()
  await signIn(phone, 'ar', email)
  await expect(phone).toHaveURL((url) => url.pathname === attendPath)
  // opening the link recorded nothing (HR-5)
  const confirm = phone.getByRole('button', { name: t('ar', 'attend.confirm.button') })
  await expect(confirm).toBeVisible()
  await expect(phone.getByLabel(t('ar', 'attend.code.label'))).toHaveCount(0)
  expect(await attendedVia(eventId, email)).toBeNull()

  await confirm.click()
  await expect(phone.getByText(t('ar', 'attend.done'))).toBeVisible()
  expect(await attendedVia(eventId, email)).toBe('online')
  expect((await phone.context().cookies()).some((c) => c.name === 'hisn-attend')).toBe(false)

  await phone.reload()
  await expect(phone.getByText(t('ar', 'attend.already')).filter({ visible: true })).toBeVisible()
})

test('in English: from the event page, a wrong code changes nothing, the code on the screen confirms', { tag: '@english' }, async ({ browser }) => {
  const eventId = await running()
  const email = await registered(eventId, 'attend-type')

  const display = await (await browser.newContext()).newPage()
  await display.goto(screenPath(eventId, 'en'))
  const shown = display.getByTestId('attendance-code').filter({ visible: true })
  await expect(shown).toHaveText(/^\d{4} \d{4}$/)

  const phone = await (await browser.newContext()).newPage()
  await phone.goto(`/en/events/${eventId}`)
  await phone.getByRole('link', { name: t('en', 'attend.link') }).filter({ visible: true }).click()
  await phone.getByRole('main').getByRole('link', { name: t('en', 'auth.signIn'), exact: true }).click()
  await signIn(phone, 'en', email)

  const field = phone.getByLabel(t('en', 'attend.code.label'))
  const confirm = phone.getByRole('button', { name: t('en', 'attend.confirm.button') })
  const code = (await shown.textContent())!
  await field.fill(code.startsWith('0') ? '11111111' : '00000000')
  await confirm.click()
  await expect(phone.getByText(t('en', 'attend.error.wrongCode'))).toBeVisible()
  expect(await attendedVia(eventId, email)).toBeNull()

  // as an Arabic keypad types it
  const now = (await shown.textContent())!
  await field.fill(now.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]))
  await confirm.click()
  await expect(phone.getByText(t('en', 'attend.done'))).toBeVisible()
  expect(await attendedVia(eventId, email)).toBe('online')
})

test('the code changes when the minute turns', async ({ page }) => {
  await page.goto(screenPath(await running()))
  const shown = page.getByTestId('attendance-code').filter({ visible: true })
  const first = (await shown.textContent())!
  await expect(shown).not.toHaveText(first, { timeout: 70_000 })
})

test('real 404s: a bad link, an in-person event, and an unknown event', async ({ request }) => {
  const [online, inPerson] = [await running(), await newEvent({ startsIn: '-10 minutes' })]
  // the real ones first: without them, a site with neither page would pass
  for (const path of [screenPath(online), `/ar/events/${online}/attend`]) {
    expect((await request.get(path)).status(), path).toBe(200)
  }
  for (const path of ['/ar/attend/screen', `${screenPath(online)}x`, screenPath(inPerson), `/ar/events/${inPerson}/attend`, '/en/events/999999999/attend']) {
    expect((await request.get(path)).status(), path).toBe(404)
  }
})
