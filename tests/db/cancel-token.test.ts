import { render } from '@react-email/render'
import type { ReactNode } from 'react'
import { prerenderToNodeStream } from 'react-dom/static'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { SEED } from '../fixtures/seed'
import { addRegistration, clientAs, createEvent, createUser, pgAdmin } from './helpers'

vi.mock('server-only', () => ({}))
// The outbox is real; only the send itself is mocked.
const send = vi.hoisted(() => ({ sendEmail: vi.fn(), sendBatch: vi.fn() }))
vi.mock('@/lib/email/send', () => send)
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
// redirect() ends a server action by throwing; here it throws the address it was given
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Redirected(url)
  },
}))
// connection() needs Next's request scope; here every render is a request
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }))

import CancelPage, { generateMetadata } from '@/app/[locale]/registrations/cancel/page'
import { confirmCancelByToken, confirmCancelForm } from '@/app/registrations/cancel/actions'
import type { OutgoingEmail } from '@/lib/email/send'
import { flushQueuedForEvent } from '@/lib/email/outbox'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'
import { formatRiyadh, formatRiyadhTimeRange } from '@/lib/time/riyadh'
import { signToken } from '@/lib/tokens/sign'

class Redirected extends Error {
  constructor(readonly url: string) {
    super(`redirect to ${url}`)
  }
}

async function query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
  const db = await pgAdmin()
  try {
    return (await db.query(sql, params)).rows as T[]
  } finally {
    await db.end()
  }
}

const users: string[] = []
const events: number[] = []

async function newUser() {
  const user = await createUser()
  users.push(user.id)
  return user
}

async function newEvent(opts: Parameters<typeof createEvent>[0] = {}) {
  const id = await createEvent(opts)
  events.push(id)
  return id
}

type Row = { status: string; registration_version: number }
const rowOf = async (id: number) => (await query<Row>('select status, registration_version from registrations where id = $1', [id]))[0]
const seatsLeft = async (event: number) => (await query<{ n: number }>('select public.seats_left($1) as n', [event]))[0].n

/** what an email's cancel link carries: the registration and its version; `exp`: the event's start then, as the first links had it */
async function tokenFor(registrationId: number, opts: { exp?: number } = {}) {
  const [r] = await query<{ registration_version: number }>('select registration_version from registrations where id = $1', [registrationId])
  const payload = { kind: 'cancel' as const, sub: String(registrationId), ver: r.registration_version }
  return signToken({ ...payload, ...opts })
}

/** the event's start (and its end and close with it) moved to `from` now */
const moveStart = (event: number, from: string) =>
  query("update events set starts_at = now() + $2::interval, ends_at = now() + $2::interval + interval '2 hours', registration_closes_at = now() + $2::interval where id = $1", [event, from])

/** a new person with a registration (or a waitlist place) for the event, and the token of its cancel link */
async function booked(event: number, status: 'registered' | 'waitlisted' = 'registered') {
  const user = await newUser()
  const id = await addRegistration(user.id, event, status)
  return { user, id, token: await tokenFor(id) }
}

/** the page as the browser gets it: the whole tree, the Suspense boundary resolved; an error inside fails the test */
async function page(locale: Locale, query: { t?: string; result?: string }): Promise<string> {
  const element = (await CancelPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(query) })) as ReactNode
  const errors: unknown[] = []
  const { prelude } = await prerenderToNodeStream(element, { onError: (error) => void errors.push(error) })
  let html = ''
  for await (const chunk of prelude) html += chunk
  if (errors.length) throw errors[0]
  return html
}

/** a text as React writes it into HTML */
const html = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')

/** the cancel link's token in the last email sent to this address */
async function tokenSentTo(email: string): Promise<string> {
  const mail = send.sendEmail.mock.calls.map(([m]) => m as OutgoingEmail).filter((m) => m.to === email).at(-1)
  expect(mail, `an email to ${email}`).toBeDefined()
  const link = /\/registrations\/cancel\?t=([\w.-]+)/.exec(await render(mail!.react))
  expect(link, 'a cancel link').not.toBeNull()
  return link![1]
}

/** the kinds, addresses and statuses of an event's emails, oldest first */
const emails = (event: number) =>
  query<{ kind: string; email: string; status: string }>('select kind, email, status from email_deliveries where event_id = $1 order by id', [event])

/** an address the form action redirected to */
async function redirectOf(run: () => Promise<unknown>): Promise<string> {
  try {
    await run()
  } catch (thrown) {
    if (thrown instanceof Redirected) return thrown.url
    throw thrown
  }
  throw new Error('no redirect')
}

const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [name, value] of Object.entries(fields)) data.set(name, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  let n = 0
  send.sendEmail.mockImplementation(async () => ({ id: `msg-${++n}` }))
})

afterAll(async () => {
  await query('delete from email_deliveries where event_id = any($1)', [events])
  await query('delete from events where id = any($1)', [events])
  await query('delete from auth.users where id = any($1)', [users])
})

/* dev-2 D2-12: the tests the task lists */
describe('the cancel page and confirmCancelByToken', () => {
  it('rendering the page with a valid token changes nothing', async () => {
    const event = await newEvent()
    const { id, token } = await booked(event)
    expect(await page('ar', { t: token })).toContain('<form')
    expect(await rowOf(id)).toStrictEqual({ status: 'registered', registration_version: 1 })
    expect(await emails(event)).toStrictEqual([])
    expect(send.sendEmail).not.toHaveBeenCalled()
  })

  it('renders in the route language (en, then ar) and still changes nothing', async () => {
    const { id, token } = await booked(await newEvent())
    expect(await page('en', { t: token })).toContain(html(t('en', 'cancel.registration')))
    expect((await rowOf(id)).status).toBe('registered')
    expect(await page('ar', { t: token })).toContain(html(t('ar', 'cancel.registration')))
    expect((await rowOf(id)).status).toBe('registered')
  })

  it('a valid token cancels: cancelled, and the row is cancelled', async () => {
    const { id, token } = await booked(await newEvent())
    expect(await confirmCancelByToken(token)).toBe('cancelled')
    expect((await rowOf(id)).status).toBe('cancelled')
  })

  it('the same token again answers already', async () => {
    const { token } = await booked(await newEvent())
    expect(await confirmCancelByToken(token)).toBe('cancelled')
    expect(await confirmCancelByToken(token)).toBe('already')
  })

  it('a token with one character changed is invalid', async () => {
    const { id, token } = await booked(await newEvent())
    const changed = token.slice(0, 5) + (token[5] === 'A' ? 'B' : 'A') + token.slice(6)
    expect(await confirmCancelByToken(changed)).toBe('invalid')
    expect((await rowOf(id)).status).toBe('registered')
  })

  it('once the event has started it answers started, and the row is unchanged', async () => {
    const event = await newEvent()
    const { id, token } = await booked(event)
    await moveStart(event, '-1 minute')
    expect(await confirmCancelByToken(token)).toBe('started')
    expect(await rowOf(id)).toStrictEqual({ status: 'registered', registration_version: 1 })
  })

  it('a waitlist place: cancelled, and nobody is promoted', async () => {
    // a free seat with people waiting (registration closed, or the capacity raised): only a freed seat promotes
    const event = await newEvent({ capacity: 2 })
    const seated = await booked(event)
    const leaving = await booked(event, 'waitlisted')
    const staying = await booked(event, 'waitlisted')
    expect(await seatsLeft(event)).toBe(1)
    expect(await confirmCancelByToken(leaving.token)).toBe('cancelled')
    expect((await rowOf(leaving.id)).status).toBe('cancelled')
    expect((await rowOf(staying.id)).status).toBe('waitlisted')
    expect((await rowOf(seated.id)).status).toBe('registered')
    expect(await seatsLeft(event)).toBe(1)
  })

  it('a stale link after registering again answers already, and the new registration stays', async () => {
    const event = await newEvent()
    const user = await newUser()
    const db = clientAs(user)
    expect((await db.rpc('register_for_event', { p_event_id: event })).data).toBe('registered')
    await flushQueuedForEvent(event) // the confirmation, as registerAction sends it
    const t1 = await tokenSentTo(user.email)
    expect(await confirmCancelByToken(t1)).toBe('cancelled')
    expect((await db.rpc('register_for_event', { p_event_id: event })).data).toBe('registered')
    const [{ id }] = await query<{ id: string }>('select id from registrations where event_id = $1 and user_id = $2', [event, user.id])
    expect(await rowOf(Number(id))).toStrictEqual({ status: 'registered', registration_version: 2 })
    expect(await confirmCancelByToken(t1)).toBe('already')
    expect(await rowOf(Number(id))).toStrictEqual({ status: 'registered', registration_version: 2 })
    // the page agrees: no button for the new registration, and no "already cancelled" while it stands
    for (const query of [{ t: t1 }, { t: t1, result: 'already' }]) {
      const out = await page('en', query)
      expect(out).toContain(html(t('en', 'cancel.invalid')))
      expect(out).not.toContain(html(t('en', 'cancel.result.already')))
      expect(out).not.toContain('<form')
    }
  })
})

/* The rest of the page's rules (spec §7.9, HR-5) */
describe('what the page shows', () => {
  it('the event, its Riyadh date and time, and one form carrying the token', async () => {
    const event = await newEvent()
    const { token } = await booked(event)
    const [e] = await query<{ title: string; starts_at: Date; ends_at: Date }>('select title, starts_at, ends_at from events where id = $1', [event])
    const out = await page('ar', { t: token })
    expect(out).toContain(e.title)
    expect(out).toContain(formatRiyadh(e.starts_at.toISOString(), 'date', 'ar'))
    expect(out).toContain(formatRiyadhTimeRange(e.starts_at.toISOString(), e.ends_at.toISOString(), 'ar'))
    expect(out.match(/<form/g)).toHaveLength(1)
    expect(out.match(/type="submit"/g)).toHaveLength(1)
    expect(out).toMatch(new RegExp(`<input type="hidden" name="t" value="${token}"`))
    expect(out).toContain(html(t('ar', 'register.confirm.cancel.yes')))
  })

  it('the form posts the page language, so the result comes back in it', async () => {
    const { token } = await booked(await newEvent())
    expect(await page('en', { t: token })).toContain('<input type="hidden" name="locale" value="en"/>')
    expect(await page('ar', { t: token })).toContain('<input type="hidden" name="locale" value="ar"/>')
  })

  it('an event the admin cancelled: its note, and no form', async () => {
    const event = await newEvent()
    const { id, token } = await booked(event)
    await query("update events set status = 'cancelled' where id = $1", [event])
    const out = await page('ar', { t: token })
    expect(out).toContain(html(t('ar', 'register.note.cancelled')))
    expect(out).not.toContain('<form')
    expect((await rowOf(id)).status).toBe('registered')
  })

  it('kept out of search results, and the token never sent on in a Referer (strict-origin keeps the form’s Origin)', async () => {
    expect(await generateMetadata({ params: Promise.resolve({ locale: 'en' }) })).toMatchObject({ robots: { index: false }, referrer: 'strict-origin' })
  })

  it('a waitlist place says so, with the leave wording', async () => {
    const event = await newEvent({ capacity: 1 })
    await booked(event)
    const { token } = await booked(event, 'waitlisted')
    const out = await page('en', { t: token })
    expect(out).toContain(html(t('en', 'cancel.waitlist')))
    expect(out).toContain(html(t('en', 'register.confirm.leave.yes')))
    expect(out).not.toContain(html(t('en', 'cancel.registration')))
  })

  it('on /en, an event without English text shows its Arabic title marked as Arabic', async () => {
    const event = await newEvent()
    const { token } = await booked(event)
    const [{ title }] = await query<{ title: string }>('select title from events where id = $1', [event])
    expect(await page('en', { t: token })).toMatch(new RegExp(`<[a-z0-9]+ lang="ar" dir="rtl">${title}<`))
  })

  it('on /en, an event with English text shows the English title', async () => {
    const event = await newEvent()
    // the seed's English title of event 101, so no new wording
    await query('update events set title_en = (select title_en from events where id = $2) where id = $1', [event, SEED.events.open])
    const { token } = await booked(event)
    const [{ title, title_en }] = await query<{ title: string; title_en: string }>('select title, title_en from events where id = $1', [event])
    const out = await page('en', { t: token })
    expect(out).toContain(title_en)
    expect(out).not.toContain(title)
  })

  it('a bad token: the invalid message, and no form', async () => {
    const { token } = await booked(await newEvent())
    for (const bad of [token.slice(0, -1), signToken({ kind: 'unsub', sub: 'someone@test.local' }), '']) {
      const out = await page('en', { t: bad })
      expect(out).toContain(html(t('en', 'cancel.invalid')))
      expect(out).not.toContain('<form')
    }
    expect(await page('ar', {})).toContain(html(t('ar', 'cancel.invalid')))
  })

  // the link follows the event's start as it is now, not as it was when the email went out
  it('an event moved later, past the start it had when the email went out: the link still shows the form and cancels', async () => {
    const event = await newEvent()
    const { id } = await booked(event)
    const token = await tokenFor(id, { exp: Math.floor(Date.now() / 1000) - 60 })
    await moveStart(event, '3 days')
    const out = await page('ar', { t: token })
    expect(out).not.toContain(html(t('ar', 'cancel.started')))
    expect(out).toContain('<form')
    expect(await confirmCancelByToken(token)).toBe('cancelled')
    expect((await rowOf(id)).status).toBe('cancelled')
  })

  it('the link in a real confirmation still works after the event moves later and its first start has passed', async () => {
    const event = await newEvent()
    const user = await newUser()
    expect((await clientAs(user).rpc('register_for_event', { p_event_id: event })).data).toBe('registered')
    await flushQueuedForEvent(event)
    const token = await tokenSentTo(user.email)
    await moveStart(event, '60 days')
    // 30 days on: past the start the email named, a month before the new one
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 30 * 86_400_000 })
    try {
      expect(await page('en', { t: token })).toContain('<form')
      expect(await confirmCancelByToken(token)).toBe('cancelled')
    } finally {
      vi.useRealTimers()
    }
  })

  it('an event moved earlier that has started: the started message, no form, and the action agrees', async () => {
    const event = await newEvent()
    const { id, token } = await booked(event)
    await query("update events set starts_at = now() - interval '1 minute', ends_at = now() + interval '1 hour', registration_closes_at = now() - interval '1 minute' where id = $1", [event])
    const out = await page('en', { t: token })
    expect(out).toContain(html(t('en', 'cancel.started')))
    expect(out).not.toContain('<form')
    expect(await confirmCancelByToken(token)).toBe('started')
    expect((await rowOf(id)).status).toBe('registered')
  })

  it('a link already used: already done, and no form', async () => {
    const { token } = await booked(await newEvent())
    await confirmCancelByToken(token)
    const out = await page('ar', { t: token })
    expect(out).toContain(html(t('ar', 'cancel.result.already')))
    expect(out).not.toContain('<form')
  })

  it('after the button: the result for that result, while the address cannot claim a cancellation that did not happen', async () => {
    const { token } = await booked(await newEvent())
    const claimed = await page('en', { t: token, result: 'cancelled' })
    expect(claimed).not.toContain(html(t('en', 'cancel.result.cancelled')))
    expect(claimed).toContain('<form')
    await confirmCancelByToken(token)
    expect(await page('en', { t: token, result: 'cancelled' })).toContain(html(t('en', 'cancel.result.cancelled')))
    expect(await page('en', { t: token, result: 'already' })).toContain(html(t('en', 'cancel.result.already')))
    expect(await page('en', { t: 'not-a-token', result: 'invalid' })).toContain(html(t('en', 'cancel.result.invalid')))
    expect(await page('en', { t: 'not-a-token', result: 'cancelled' })).toContain(html(t('en', 'cancel.invalid')))
  })
})

describe('confirmCancelByToken, more', () => {
  it('sends the cancel confirmation straight away; a freed seat promotes the first person waiting, who is told too', async () => {
    const event = await newEvent({ capacity: 1 })
    const seated = await booked(event)
    const waiting = await booked(event, 'waitlisted')
    expect(await confirmCancelByToken(seated.token)).toBe('cancelled')
    expect((await rowOf(waiting.id)).status).toBe('registered')
    expect(send.sendEmail.mock.calls.map(([m]) => (m as OutgoingEmail).to).sort()).toStrictEqual([seated.user.email, waiting.user.email].sort())
    expect(await emails(event)).toStrictEqual([
      { kind: 'cancel_confirmation', email: seated.user.email, status: 'sent' },
      { kind: 'promoted', email: waiting.user.email, status: 'sent' },
    ])
  })

  it('a token for something that is not a registration id is invalid', async () => {
    for (const sub of ['abc', '1.5', '-3', '0', '']) expect(await confirmCancelByToken(signToken({ kind: 'cancel', sub, ver: 1 }))).toBe('invalid')
    expect(await confirmCancelByToken(signToken({ kind: 'cancel', sub: '999999999', ver: 1 }))).toBe('already')
  })

  it('an argument that is not a string (a server action takes whatever the browser sends) is invalid', async () => {
    for (const bad of [undefined, null, 42, { t: 'x' }]) expect(await confirmCancelByToken(bad as unknown as string)).toBe('invalid')
  })
})

describe('the form action', () => {
  it('cancels, then shows the result on the page in the language it came from', async () => {
    const { id, token } = await booked(await newEvent())
    const url = await redirectOf(() => confirmCancelForm(form({ t: token, locale: 'en' })))
    expect(url).toBe(`/en/registrations/cancel?t=${token}&result=cancelled`)
    expect((await rowOf(id)).status).toBe('cancelled')
    expect(await redirectOf(() => confirmCancelForm(form({ t: token, locale: 'ar' })))).toBe(`/ar/registrations/cancel?t=${token}&result=already`)
  })

  it('any other language goes to the Arabic page; no token is invalid', async () => {
    const { token } = await booked(await newEvent())
    expect(await redirectOf(() => confirmCancelForm(form({ t: token, locale: 'fr' })))).toMatch(/^\/ar\/registrations\/cancel\?/)
    expect(await redirectOf(() => confirmCancelForm(form({ locale: 'en' })))).toBe('/en/registrations/cancel?result=invalid')
  })

  it('a huge token is not copied into the address', async () => {
    const url = await redirectOf(() => confirmCancelForm(form({ t: 'x'.repeat(5000), locale: 'en' })))
    expect(url).toBe('/en/registrations/cancel?result=invalid')
  })
})
