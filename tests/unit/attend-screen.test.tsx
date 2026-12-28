import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { PublicEvent } from '@/lib/events/types'
import { t } from '@/lib/i18n/t'
import { AFTER, BEFORE, DURING, ONLINE } from '@/tests/fixtures/online-event'

/*
  A-26: the private QR screen of an online event (spec §7.12), its data route and its page. Whoever has the link may
  open it, so it answers with the code only while the event runs, and never with anything personal.
*/
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ TOKEN_SECRET: 'unit-test-secret-0123456789abcdef', SITE_URL: 'https://hisn.example/' }) }))
const db = vi.hoisted(() => ({ event: null as unknown }))
vi.mock('@/lib/events/queries', () => ({ getPublicEvent: async (id: number) => ((db.event as PublicEvent | null)?.id === id ? db.event : null) }))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
const qr = vi.hoisted(() => ({ texts: [] as string[] }))
vi.mock('@/lib/attendance/qr', () => ({
  qrSvg: async (text: string) => {
    qr.texts.push(text)
    return '<svg data-qr="1"></svg>'
  },
}))

import { GET } from '@/app/api/attend/screen/route'
import ScreenPage, { generateMetadata } from '@/app/[locale]/attend/screen/page'
import { attendanceCode } from '@/lib/attendance/code'
import { screenUrl } from '@/lib/attendance/online'
import { signToken } from '@/lib/tokens/sign'

const good = () => signToken({ kind: 'event_qr', sub: String(ONLINE.id) })
const get = (token: string | null, locale?: string) => {
  const query = new URLSearchParams({ ...(token === null ? {} : { t: token }), ...(locale ? { l: locale } : {}) })
  return GET(new Request(`https://hisn.example/api/attend/screen?${query}`))
}
const page = (token: string | string[] | undefined, locale: 'ar' | 'en' = 'ar') =>
  ScreenPage({ params: Promise.resolve({ locale }), searchParams: Promise.resolve({ t: token }) })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(DURING)
  db.event = ONLINE
  qr.texts = []
})
afterEach(() => {
  vi.useRealTimers()
})

const bad: [string, () => string | null][] = [
  ['no token', () => null],
  ['a tampered token', () => `${good()}x`],
  ['a check-in token', () => signToken({ kind: 'checkin', sub: String(ONLINE.id), ver: 1 })],
  ['a remembered scan', () => signToken({ kind: 'attend_pass', sub: String(ONLINE.id), exp: 4_000_000_000 })],
  ['a token for no event', () => signToken({ kind: 'event_qr', sub: 'abc' })],
]
const without: [string, PublicEvent | null][] = [
  ['an in-person event', { ...ONLINE, format: 'in_person' }],
  ['a cancelled event', { ...ONLINE, status: 'cancelled' }],
  ['a draft or deleted event', null],
]

describe('GET /api/attend/screen', () => {
  it.each(bad)('%s → 404', async (_what, token) => {
    const res = await get(token())
    expect(res.status).toBe(404)
    expect(res.headers.get('cache-control')).toContain('no-store')
    expect(await res.text()).toBe('')
  })

  it.each(without)('%s → 404, no code', async (_what, event) => {
    db.event = event
    const res = await get(good())
    expect(res.status).toBe(404)
    expect(await res.text()).toBe('')
  })

  it('during the event: the code, its QR and when it changes, and nothing else', async () => {
    const res = await get(good())
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toContain('no-store')
    const code = attendanceCode(ONLINE.id, DURING)
    expect(await res.json()).toEqual({ state: 'open', code, qr: '<svg data-qr="1"></svg>', nextAt: '2027-01-10T16:01:00.000Z' })
    expect(qr.texts).toEqual([`https://hisn.example/api/attend?e=${ONLINE.id}&c=${code}&l=ar`])
  })

  it("the QR opens the site in the screen's language; an unknown one is Arabic", async () => {
    await get(good(), 'en')
    await get(good(), 'fr')
    expect(qr.texts.map((text) => new URL(text).searchParams.get('l'))).toEqual(['en', 'ar'])
  })

  it('opens at the very start, and changes at the end when that comes before the minute is over', async () => {
    vi.setSystemTime(new Date(ONLINE.startsAt))
    expect((await (await get(good())).json()).state).toBe('open')
    db.event = { ...ONLINE, endsAt: '2027-01-10T16:00:40.000Z' }
    vi.setSystemTime(DURING)
    expect((await (await get(good())).json()).nextAt).toBe('2027-01-10T16:00:40.000Z')
  })

  it.each([
    ['before', BEFORE],
    ['ended', AFTER],
  ])('%s: the state only, no code', async (state, at) => {
    vi.setSystemTime(at)
    const res = await get(good())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ state })
    expect(qr.texts).toEqual([])
  })
})

describe('/[locale]/attend/screen', () => {
  it.each(bad)('%s → not found', async (_what, token) => {
    await expect(page(token() ?? undefined)).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it.each(without)('%s → not found', async (_what, event) => {
    db.event = event
    await expect(page(good())).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it.each(['ar', 'en'] as const)('in %s: the title, the QR, the code as 4 + 4, and where to type it', async (locale) => {
    render(await page(good(), locale))
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(locale === 'ar' ? ONLINE.title : ONLINE.titleEn)
    expect(screen.getByRole('img', { name: t(locale, 'attend.screen.qr') })).toBeInTheDocument()
    const code = attendanceCode(ONLINE.id, DURING)
    expect(screen.getByTestId('attendance-code').textContent).toBe(`${code.slice(0, 4)} ${code.slice(4)}`)
    expect(screen.getByText(`hisn.example/${locale}/events/${ONLINE.id}/attend`)).toBeInTheDocument()
  })

  it.each([
    ['before', BEFORE],
    ['ended', AFTER],
  ] as const)('%s: says so and shows no code', async (state, at) => {
    vi.setSystemTime(at)
    render(await page(good()))
    expect(screen.getByText(t('ar', `attend.screen.${state}`))).toBeInTheDocument()
    expect(screen.queryByTestId('attendance-code')).toBeNull()
    expect(screen.queryByRole('img', { name: t('ar', 'attend.screen.qr') })).toBeNull()
  })

  it('is not indexed, and its address is not sent to other sites', async () => {
    const meta = await generateMetadata({ params: Promise.resolve({ locale: 'ar' }) })
    expect(meta.robots).toEqual({ index: false, follow: false })
    expect(meta.referrer).toBe('strict-origin')
  })
})

describe('screenUrl', () => {
  it('is the page with a token that opens it', async () => {
    const url = new URL(screenUrl(ONLINE.id))
    expect(url.origin + url.pathname).toBe('https://hisn.example/ar/attend/screen')
    expect((await get(url.searchParams.get('t'))).status).toBe(200)
  })
})
