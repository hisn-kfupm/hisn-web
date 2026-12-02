import { randomUUID } from 'node:crypto'
import type { ReactNode } from 'react'
import { prerenderToNodeStream } from 'react-dom/static'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createUser, pgAdmin } from './helpers'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))
// the real service client, except while a test makes its reads fail
const prod = vi.hoisted(() => ({ failReads: false }))
vi.mock('@/lib/db/prod', async (original) => {
  const real = await original<typeof import('@/lib/db/prod')>()
  const failing = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: { message: 'read failed' } }) }) }) }) }
  return { ...real, supabaseProdService: () => (prod.failReads ? failing : real.supabaseProdService()) }
})
// redirect() ends a server action by throwing; here it throws the address it was given
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Redirected(url)
  },
}))
// connection() needs Next's request scope; here every render is a request
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => undefined }))

import UnsubscribePage, { generateMetadata } from '@/app/[locale]/unsubscribe/page'
import { GET, POST } from '@/app/api/unsubscribe/route'
import { confirmUnsubscribe, confirmUnsubscribeForm } from '@/app/unsubscribe/actions'
import { unsubscribe } from '@/lib/email/audience'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'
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

// a@x.com is the task's example address (docs/tasks/dev-2.md, D2-13); every other address is new for its test
const EXAMPLE = 'a@x.com'
const made: string[] = [EXAMPLE]
const fresh = (what: string) => {
  const email = `${what}-${randomUUID()}@test.local`
  made.push(email)
  return email
}

async function clean(emails: string[]) {
  await query('delete from email_unsubscribes where email = any($1)', [emails])
  await query('delete from auth.users where lower(trim(email)) = any($1)', [emails])
}

/** what an announcement's links carry: the normalized address */
const tokenFor = (email: string) => signToken({ kind: 'unsub', sub: email.trim().toLowerCase() })
const rowsFor = (email: string) => query<{ email: string; source: string }>('select email, source from email_unsubscribes where email = $1', [email])

/** an account with the announcements box ticked */
async function optedIn(email: string) {
  made.push(email.trim().toLowerCase())
  const user = await createUser({ email })
  await query('update profiles set announcements_opt_in = true where id = $1', [user.id])
  return user
}
const optInOf = async (id: string) => (await query<{ announcements_opt_in: boolean }>('select announcements_opt_in from profiles where id = $1', [id]))[0].announcements_opt_in
const choiceOf = async (id: string) =>
  (await query<{ announcements_opt_in: boolean; announcements_updated_at: Date; updated_at: Date }>('select announcements_opt_in, announcements_updated_at, updated_at from profiles where id = $1', [id]))[0]

const oneClick = (token: string | null) =>
  POST(
    new Request(`http://localhost/api/unsubscribe${token === null ? '' : `?t=${token}`}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'List-Unsubscribe=One-Click',
    }),
  )

/** the page as the browser gets it: the whole tree, the Suspense boundary resolved; an error inside fails the test */
async function page(locale: Locale, query: { t?: string; result?: string }): Promise<string> {
  const element = (await UnsubscribePage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve(query) })) as ReactNode
  const errors: unknown[] = []
  const { prelude } = await prerenderToNodeStream(element, { onError: (error) => void errors.push(error) })
  let html = ''
  for await (const chunk of prelude) html += chunk
  if (errors.length) throw errors[0]
  return html
}

/** a text as React writes it into HTML */
const html = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')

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

beforeEach(() => clean([EXAMPLE]))
afterAll(() => clean(made))

/* dev-2 D2-13: the tests the task lists */
describe('unsubscribing', () => {
  it('GET /api/unsubscribe?t=… redirects (307) to the Arabic confirm page and writes nothing', async () => {
    const email = fresh('get')
    const token = tokenFor(email)
    const res = await GET(new Request(`http://localhost/api/unsubscribe?t=${token}`))
    expect(res.status).toBe(307)
    expect(res.headers.get('Location')).toMatch(new RegExp(`/ar/unsubscribe\\?t=${token.replace('.', '\\.')}$`))
    expect(await rowsFor(email)).toStrictEqual([])
  })

  it('POST /api/unsubscribe?t=… (one click) answers 200 with no body, records the header unsubscribe and unticks the profile', async () => {
    const user = await optedIn(EXAMPLE)
    const res = await oneClick(tokenFor(EXAMPLE))
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('')
    expect(await rowsFor(EXAMPLE)).toStrictEqual([{ email: EXAMPLE, source: 'header' }])
    expect(await optInOf(user.id)).toBe(false)
  })

  it('POST with a tampered token answers 400 and writes nothing', async () => {
    const token = tokenFor(EXAMPLE)
    const tampered = token.slice(0, 5) + (token[5] === 'A' ? 'B' : 'A') + token.slice(6)
    expect((await oneClick(tampered)).status).toBe(400)
    expect(await rowsFor(EXAMPLE)).toStrictEqual([])
  })

  it('confirmUnsubscribe with a valid token: done, recorded as the link', async () => {
    const email = fresh('link')
    expect(await confirmUnsubscribe(tokenFor(email))).toBe('done')
    expect(await rowsFor(email)).toStrictEqual([{ email, source: 'link' }])
  })

  it('rendering the page writes nothing, and it is in the route language', async () => {
    const email = fresh('render')
    expect(await page('en', { t: tokenFor(email) })).toContain(html(t('en', 'unsub.title')))
    expect(await page('ar', { t: tokenFor(email) })).toContain(html(t('ar', 'unsub.title')))
    expect(await rowsFor(email)).toStrictEqual([])
  })
})

/* The rest of the rules (spec §7.9, §10.2, §10.4; HR-5) */
describe('the one-click endpoint, more', () => {
  it('a second click is still 200, with one row', async () => {
    await oneClick(tokenFor(EXAMPLE))
    expect((await oneClick(tokenFor(EXAMPLE))).status).toBe(200)
    expect(await rowsFor(EXAMPLE)).toHaveLength(1)
  })

  it('no token, or a cancel link’s token, is 400', async () => {
    expect((await oneClick(null)).status).toBe(400)
    const cancel = signToken({ kind: 'cancel', sub: '1', ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 })
    expect((await oneClick(cancel)).status).toBe(400)
  })

  it('a GET without a token goes to the page, which says the link is not valid', async () => {
    const res = await GET(new Request('http://localhost/api/unsubscribe'))
    expect(res.status).toBe(307)
    expect(res.headers.get('Location')).toMatch(/\/ar\/unsubscribe$/)
  })

  it('a repeat leaves an unticked profile as it was: the time the person opted out stays', async () => {
    const email = fresh('repeat')
    const user = await createUser({ email }) // the box unticked
    await query("update profiles set announcements_updated_at = now() - interval '3 days' where id = $1", [user.id])
    const before = await choiceOf(user.id)
    expect((await oneClick(tokenFor(email))).status).toBe(200)
    expect((await oneClick(tokenFor(email))).status).toBe(200)
    expect(await choiceOf(user.id)).toStrictEqual(before)
  })

  it('unticks a profile whose address differs only in case', async () => {
    const email = `Mixed-${randomUUID()}@Test.Local`
    const user = await optedIn(email)
    expect((await oneClick(tokenFor(email))).status).toBe(200)
    expect(await optInOf(user.id)).toBe(false)
    expect(await rowsFor(email.toLowerCase())).toStrictEqual([{ email: email.toLowerCase(), source: 'header' }])
  })
})

describe('unsubscribe()', () => {
  it('stores the normalized address', async () => {
    const email = fresh('normalized')
    await unsubscribe(`  ${email.toUpperCase()} `, 'link')
    expect(await rowsFor(email)).toStrictEqual([{ email, source: 'link' }])
  })

  it('keeps the first unsubscribe: an address unsubscribed in its account stays recorded that way', async () => {
    const email = fresh('kept')
    await query("insert into email_unsubscribes (email, source) values ($1, 'profile')", [email])
    await unsubscribe(email, 'header')
    expect(await rowsFor(email)).toStrictEqual([{ email, source: 'profile' }])
  })
})

describe('confirmUnsubscribe, more', () => {
  it('a bad token, or an argument that is not a string, is invalid and writes nothing', async () => {
    const email = fresh('bad')
    const token = tokenFor(email)
    for (const bad of [token.slice(0, -1), signToken({ kind: 'cancel', sub: '1', ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 }), '', 42, null]) {
      expect(await confirmUnsubscribe(bad as string)).toBe('invalid')
    }
    expect(await rowsFor(email)).toStrictEqual([])
  })
})

describe('what the page shows', () => {
  it('the address, isolated as English, and one form carrying the token and the page language', async () => {
    const email = fresh('shown')
    const token = tokenFor(email)
    const out = await page('ar', { t: token })
    // Bdi gives an English value its direction too (D1-5), so a Latin address lays out left to right in Arabic text
    expect(out).toContain(`<bdi lang="en" dir="ltr">${email}</bdi>`)
    expect(out.match(/<form/g)).toHaveLength(1)
    expect(out.match(/type="submit"/g)).toHaveLength(1)
    expect(out).toContain(`<input type="hidden" name="t" value="${token}"/>`)
    expect(out).toContain('<input type="hidden" name="locale" value="ar"/>')
    expect(out).toContain(html(t('ar', 'unsub.confirm')))
    expect(await page('en', { t: token })).toContain('<input type="hidden" name="locale" value="en"/>')
  })

  it('a bad token: the invalid message, and no form', async () => {
    for (const bad of [tokenFor(fresh('bad')).slice(0, -1), signToken({ kind: 'cancel', sub: '1', ver: 1, exp: Math.floor(Date.now() / 1000) + 3600 }), '']) {
      const out = await page('en', { t: bad })
      expect(out).toContain(html(t('en', 'unsub.invalid')))
      expect(out).not.toContain('<form')
    }
    expect(await page('ar', {})).toContain(html(t('ar', 'unsub.invalid')))
  })

  it('an address already unsubscribed: already, and no form', async () => {
    const email = fresh('already')
    await unsubscribe(email, 'header')
    const out = await page('ar', { t: tokenFor(email) })
    expect(out).toContain(html(t('ar', 'unsub.already')))
    expect(out).not.toContain('<form')
  })

  it('after the button: done, while the address cannot claim an unsubscribe that did not happen', async () => {
    const email = fresh('result')
    const token = tokenFor(email)
    const claimed = await page('en', { t: token, result: 'done' })
    expect(claimed).not.toContain(html(t('en', 'unsub.result.done')))
    expect(claimed).toContain('<form')
    await confirmUnsubscribe(token)
    expect(await page('en', { t: token, result: 'done' })).toContain(html(t('en', 'unsub.result.done')))
  })

  it('a database read that fails is an error, never the confirm step', async () => {
    const token = tokenFor(fresh('read-fails'))
    prod.failReads = true
    try {
      await expect(page('en', { t: token })).rejects.toBeTruthy()
    } finally {
      prod.failReads = false
    }
  })

  it('kept out of search results, and the token never sent on in a Referer', async () => {
    expect(await generateMetadata({ params: Promise.resolve({ locale: 'en' }) })).toMatchObject({ robots: { index: false }, referrer: 'strict-origin' })
  })
})

describe('the form action', () => {
  it('unsubscribes, then shows the result on the page in the language it came from', async () => {
    const email = fresh('form')
    const token = tokenFor(email)
    expect(await redirectOf(() => confirmUnsubscribeForm(form({ t: token, locale: 'en' })))).toBe(`/en/unsubscribe?t=${token}&result=done`)
    expect(await rowsFor(email)).toStrictEqual([{ email, source: 'link' }])
  })

  it('any other language goes to the Arabic page; no token or a huge one is invalid and not copied into the address', async () => {
    const token = tokenFor(fresh('form-locale'))
    expect(await redirectOf(() => confirmUnsubscribeForm(form({ t: token, locale: 'fr' })))).toBe(`/ar/unsubscribe?t=${token}&result=done`)
    expect(await redirectOf(() => confirmUnsubscribeForm(form({ locale: 'en' })))).toBe('/en/unsubscribe?result=invalid')
    expect(await redirectOf(() => confirmUnsubscribeForm(form({ t: 'x'.repeat(5000), locale: 'en' })))).toBe('/en/unsubscribe?result=invalid')
  })
})
