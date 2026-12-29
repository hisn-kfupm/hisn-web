import { readFile } from 'node:fs/promises'
import { expect, test, type APIRequestContext, type Page } from '@playwright/test'
import type { Locale } from '@/lib/i18n/locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'
import { pgAdmin } from '../db/helpers'
import { SEED } from '../fixtures/seed'
import { graduateAnswers, studentAnswers } from '../fixtures/talent-answers'
import { attendedVia, screenPath } from './helpers/attendance'
import { countEmails, waitForEmail } from './helpers/mail'
import { cleanUp, fillProfile, linkIn, newEmail, newEvent, PROFILE_NAME, signIn, subjectStart } from './helpers/people'
import { answer, cleanUpTalent, eachSection, fillSections, press, showsAnswer, stored, storedCv, talentPerson, title } from './helpers/talent'

/*
  The whole way into قاعدة المواهب (A-29; spec §7.7, §7.12, §10.7), in run 3 of the e2e job, which shows both languages.
  Online: register, type the code on the event's screen, get the email once the event has ended, send the form with a
  CV, edit it, withdraw. Backup: the admin marks the person by hand. Refused: registered, but never attended.
  The door scan needs a camera: A-24's tests and the real-phone check in A-17 cover it.

  Time passes in the database only: the event's end moves into the past, and a queued email grows older. The cron is
  called as Vercel calls it.
*/

const CV = 'tests/fixtures/cv.pdf'

test.afterAll(async () => {
  await cleanUpTalent()
  await cleanUp()
})

async function sql(text: string, values: unknown[]): Promise<Record<string, unknown>[]> {
  const db = await pgAdmin()
  try {
    return (await db.query(text, values)).rows
  } finally {
    await db.end()
  }
}

/** an event that began 10 minutes ago and still takes registrations */
const underWay = (format: 'online' | 'in_person') => newEvent({ format, startsIn: '-10 minutes', closesIn: '1 hour' })

const endEvent = (eventId: number) => sql("update events set ends_at = now() - interval '1 minute' where id = $1", [eventId])

/** the next two runs of the cron, 10 minutes apart: the first may queue this person's talent email, the second sends it */
async function cronRuns(request: APIRequestContext, email: string): Promise<void> {
  for (let run = 0; run < 2; run++) {
    await sql("update email_deliveries set created_at = created_at - interval '10 minutes', attempted_at = attempted_at - interval '10 minutes' where kind = 'talent_open' and email = $1", [email])
    const response = await request.get('/api/cron/flush-email', { headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } })
    expect(response.status()).toBe(200)
  }
}

/** the "your talent form is open" emails: as the site recorded them, and in the person's inbox */
async function talentEmails(email: string, locale: Locale): Promise<{ recorded: unknown[]; inbox: number }> {
  const rows = await sql("select status from email_deliveries where kind = 'talent_open' and email = $1", [email])
  return { recorded: rows.map((row) => row.status), inbox: await countEmails(email, subjectStart('talent_open', locale)) }
}
const NO_EMAIL = { recorded: [], inbox: 0 }
const ONE_EMAIL = { recorded: ['sent'], inbox: 1 }

/** a new person registers from the event's page, signing in and completing the profile on the way; their id */
async function register(page: Page, locale: Locale, eventId: number, email: string): Promise<string> {
  const path = `/${locale}/events/${eventId}`
  await page.goto(path)
  await page.getByRole('link', { name: t(locale, 'register.open'), exact: true }).click()
  await signIn(page, locale, email)
  await expect(page).toHaveURL((url) => url.pathname === path)
  await page.getByRole('button', { name: t(locale, 'register.open'), exact: true }).click()
  await fillProfile(page, locale)
  await expect(page.getByRole('main').getByText(t(locale, 'register.registered'), { exact: true })).toBeVisible()
  return talentPerson(email)
}

/** /talent says the form opens after attending, and has no form */
async function opensAfterAttending(page: Page, locale: Locale): Promise<void> {
  await page.goto(`/${locale}/talent`)
  await expect(title(page, locale, 'talent.notAttended.title')).toBeVisible()
  await expect(page.getByRole('main').locator('form')).toHaveCount(0)
}

/** the home page's talent button says this to this person, and leads to their part of /talent */
async function homeInvites(page: Page, locale: Locale, label: StringKey, part: '#talent-how' | '#talent-join'): Promise<void> {
  await page.goto(`/${locale}`)
  const cta = page.getByTestId('talent').getByRole('link').filter({ visible: true })
  await expect(cta).toHaveText(t(locale, label))
  await expect(cta).toHaveAttribute('href', `/${locale}/talent${part}`)
}

/** the consent step, then the success screen */
async function agreeAndSend(page: Page, locale: Locale): Promise<void> {
  const agree = page.getByRole('checkbox', { name: t(locale, 'talent.consent.agree') })
  await expect(agree).not.toBeChecked()
  await agree.check()
  await press(page, locale, 'talent.submit')
  await expect(title(page, locale, 'talent.success.title')).toBeVisible()
}

/** the account page's line about قاعدة المواهب, dated today */
async function accountShows(page: Page, locale: Locale, status: 'submitted' | 'withdrawn'): Promise<void> {
  await page.goto(`/${locale}/account`)
  const line = t(locale, `talent.status.${status}`, { date: formatRiyadh(new Date().toISOString(), 'date', locale) })
  await expect(page.getByText(line).filter({ visible: true })).toBeVisible()
}

test.describe('the way into the talent base', { tag: '@talent-open' }, () => {
  test('online: register, type the code, get the email after the event, send with a CV, edit, withdraw', async ({ page, browser, request }) => {
    test.setTimeout(240_000)
    const eventId = await underWay('online')
    const email = newEmail('talent-online', 'gmail.test')
    const userId = await register(page, 'ar', eventId, email)
    await opensAfterAttending(page, 'ar')
    await homeInvites(page, 'ar', 'home.talent.cta', '#talent-how')

    // the event's screen, in another browser
    const display = await (await browser.newContext()).newPage()
    await display.goto(screenPath(eventId))
    const shown = display.getByTestId('attendance-code').filter({ visible: true })
    await expect(shown).toHaveText(/^\d{4} \d{4}$/)

    // a wrong code changes nothing
    await page.goto(`/ar/events/${eventId}`)
    await page.getByRole('link', { name: t('ar', 'attend.link') }).filter({ visible: true }).click()
    const field = page.getByLabel(t('ar', 'attend.code.label'))
    const confirm = page.getByRole('button', { name: t('ar', 'attend.confirm.button') })
    await field.fill((await shown.textContent())!.startsWith('0') ? '11111111' : '00000000')
    await confirm.click()
    await expect(page.getByText(t('ar', 'attend.error.wrongCode'))).toBeVisible()
    expect(await attendedVia(eventId, email)).toBeNull()

    // the one on the screen confirms
    await field.fill((await shown.textContent())!)
    await confirm.click()
    await expect(page.getByText(t('ar', 'attend.done'))).toBeVisible()
    expect(await attendedVia(eventId, email)).toBe('online')
    await homeInvites(page, 'ar', 'home.talent.cta.open', '#talent-join')

    // the email waits for the event's end
    await cronRuns(request, email)
    expect(await talentEmails(email, 'ar')).toEqual(NO_EMAIL)
    await endEvent(eventId)
    await cronRuns(request, email)
    const open = await waitForEmail(email, subjectStart('talent_open', 'ar'))
    expect(await talentEmails(email, 'ar')).toEqual(ONE_EMAIL)

    // its link opens the form
    await page.goto(linkIn(open.html, '/ar/talent'))
    await title(page, 'ar', 'talent.section.personal.title').focus()
    await fillSections(page, 'ar', 'student', studentAnswers, CV)
    expect(await stored(userId)).toEqual({ entries: [], files: [] })
    await agreeAndSend(page, 'ar')
    const sent = await stored(userId)
    expect(sent.files).toHaveLength(1)
    const first = { kind: 'submission', cv_path: sent.files[0], answers: studentAnswers, consent_locale: 'ar', email }
    expect(sent.entries).toEqual([first])
    expect((await storedCv(sent.files[0])).equals(await readFile(CV))).toBe(true)
    await accountShows(page, 'ar', 'submitted')
    await homeInvites(page, 'ar', 'home.talent.cta.joined', '#talent-join')

    // edit: every old answer is there; the tools change, the city becomes one not in the list, and the CV stays
    const changes: Record<string, unknown> = { city: 'ABROAD', city_other: 'مسقط', tools: 'MATLAB, Python, Simulink' }
    const answers: Record<string, unknown> = { ...studentAnswers }
    await page.goto('/ar/talent')
    await press(page, 'ar', 'talent.edit')
    await eachSection(page, 'ar', 'student', async (section) => {
      for (const question of section.fields) {
        // the answers so far, as the city opens the question after it
        await showsAnswer(page, question, answers)
        if (question.key in changes) await answer(page, question, (answers[question.key] = changes[question.key]))
      }
      if (section.key === 'links') await expect(page.getByText(t('ar', 'talent.cv.onFile'))).toBeVisible()
    })
    await agreeAndSend(page, 'ar')
    const edited = { ...first, answers }
    expect(await stored(userId)).toEqual({ entries: [first, edited], files: sent.files })

    // no second email
    await cronRuns(request, email)
    expect(await talentEmails(email, 'ar')).toEqual(ONE_EMAIL)

    // withdraw: recorded after the submissions, and the form starts empty again
    await page.goto('/ar/talent')
    await press(page, 'ar', 'talent.withdraw')
    await page.getByRole('dialog').getByRole('button', { name: t('ar', 'talent.withdraw.yes') }).click()
    await expect(page.getByText(t('ar', 'talent.withdraw.done'))).toBeVisible()
    expect((await stored(userId)).entries).toEqual([first, edited, { kind: 'withdrawal', cv_path: null, answers: null, consent_locale: null, email: null }])
    await accountShows(page, 'ar', 'withdrawn')
    await homeInvites(page, 'ar', 'home.talent.cta.open', '#talent-join')
    await page.goto('/ar/talent')
    await expect(page.locator('[name="full_name_en"]')).toHaveValue('')
    await expect(page.getByRole('main').getByRole('button', { name: t('ar', 'talent.edit'), exact: true })).toHaveCount(0)
    await cronRuns(request, email)
    expect(await talentEmails(email, 'ar')).toEqual(ONE_EMAIL)
  })

  test('backup: the admin marks the person in the list, and they send the graduate form in English', async ({ page, browser, request }) => {
    const eventId = await underWay('in_person')
    const email = newEmail('talent-backup', 'gmail.test')
    const userId = await register(page, 'en', eventId, email)
    await opensAfterAttending(page, 'en')

    const admin = await (await browser.newContext()).newPage()
    const list = `/admin/events/${eventId}/registrations`
    await admin.goto(`/ar/sign-in?returnTo=${list}`)
    await signIn(admin, 'ar', SEED.admin.email)
    await expect(admin).toHaveURL((url) => url.pathname === list)
    const row = admin.getByRole('row').filter({ hasText: email })
    await row.getByRole('button', { name: t('ar', 'admin.registrations.markFor', { name: PROFILE_NAME }) }).click()
    await expect(admin.getByText(t('ar', 'admin.registrations.result.marked'))).toBeVisible()
    await expect(row.getByText(t('ar', 'admin.registrations.via.manual'))).toBeVisible()
    expect(await attendedVia(eventId, email)).toBe('manual')

    await page.goto('/en/talent')
    await title(page, 'en', 'talent.section.personal.title').focus()
    await fillSections(page, 'en', 'graduate', graduateAnswers, CV)
    await agreeAndSend(page, 'en')
    const { entries, files } = await stored(userId)
    expect(files).toHaveLength(1)
    expect(entries).toEqual([{ kind: 'submission', cv_path: files[0], answers: graduateAnswers, consent_locale: 'en', email }])
    await accountShows(page, 'en', 'submitted')

    // already sent when the event ends: nothing to invite them to
    await endEvent(eventId)
    await cronRuns(request, email)
    expect(await talentEmails(email, 'en')).toEqual(NO_EMAIL)
  })

  test('refused: registered but never attended, no form and no email', async ({ page, request }) => {
    const eventId = await underWay('online')
    const email = newEmail('talent-absent', 'gmail.test')
    await register(page, 'ar', eventId, email)
    await endEvent(eventId)
    await cronRuns(request, email)
    expect(await talentEmails(email, 'ar')).toEqual(NO_EMAIL)
    await opensAfterAttending(page, 'ar')
  })
})
