// The home page's talent button in its three states, streamed into a page that stays cached (A-30 review).
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

vi.mock('server-only', () => ({}))
const order = vi.hoisted(() => [] as string[])
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: vi.fn(async () => void order.push('connection')) }))
const state = vi.hoisted(() => ({ session: null as null | { userId: string; email: string }, open: true }))
vi.mock('@/lib/auth/session', () => ({
  getSession: vi.fn(async () => {
    order.push('session')
    return state.session
  }),
}))
vi.mock('@/lib/config/flags', () => ({
  get TALENT_FORM_OPEN() {
    return state.open
  },
}))
vi.mock('@/lib/account/queries', () => ({ loadTalentStanding: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => ({ reportError: vi.fn() }))

import { TalentCta } from '@/components/home/TalentCta'
import { TalentCtaLink } from '@/components/home/TalentCtaLink'
import { loadTalentStanding } from '@/lib/account/queries'
import { reportError } from '@/lib/monitoring/report'
import { t } from '@/lib/i18n/t'

const SENT = { submitted_at: '2026-12-20T10:00:00Z', withdrawn_at: null }
const WITHDRAWN = { submitted_at: '2026-12-20T10:00:00Z', withdrawn_at: '2026-12-21T10:00:00Z' }

beforeEach(() => {
  order.length = 0
  state.session = { userId: 'u1', email: 'a@b.com' }
  state.open = true
  vi.mocked(loadTalentStanding).mockReset().mockResolvedValue({ talent: null, attended: false })
  vi.mocked(reportError).mockClear()
})

const link = async (locale: 'ar' | 'en' = 'ar') => {
  render(await TalentCta({ locale }))
  const a = screen.getByRole('link')
  return [a.textContent, a.getAttribute('href')]
}

const HOW = ['كيف تنضم إلى قاعدة المواهب؟', '/ar/talent#talent-how']
const JOIN = ['انضم الآن', '/ar/talent#talent-join']
const FILE = ['ملفك في قاعدة المواهب', '/ar/talent#talent-join']

describe('TalentCta', () => {
  it('signed out: how to join, and nothing is read from the database', async () => {
    state.session = null
    expect(await link()).toEqual(HOW)
    expect(loadTalentStanding).not.toHaveBeenCalled()
  })

  it.each([
    ['not attended', null, false, true, HOW],
    ['attended, form open', null, true, true, JOIN],
    ['attended, form closed', null, true, false, HOW],
    ['joined', SENT, true, true, FILE],
    ['joined, form closed since', SENT, true, false, FILE],
    ['joined, attendance undone since', SENT, false, true, FILE],
    ['withdrawn, form open', WITHDRAWN, true, true, JOIN],
    ['withdrawn, form closed', WITHDRAWN, true, false, HOW],
  ] as const)('%s', async (_case, talent, attended, open, expected) => {
    state.open = open
    vi.mocked(loadTalentStanding).mockResolvedValue({ talent, attended })
    expect(await link()).toEqual(expected)
    expect(loadTalentStanding).toHaveBeenCalledWith('u1')
  })

  it('a failed read leaves the default button and is reported: the home page never breaks for it', async () => {
    vi.mocked(loadTalentStanding).mockRejectedValue(new Error('down'))
    expect(await link()).toEqual(HOW)
    expect(reportError).toHaveBeenCalledTimes(1)
  })

  it('waits for the request before reading the session, so a prerender never does', async () => {
    await link()
    expect(order).toEqual(['connection', 'session'])
  })

  it('stays in English on /en', async () => {
    vi.mocked(loadTalentStanding).mockResolvedValue({ talent: SENT, attended: true })
    expect(await link('en')).toEqual([t('en', 'home.talent.cta.joined'), '/en/talent#talent-join'])
  })

  it('the default is the same link the signed-out visitor gets', () => {
    render(<TalentCtaLink locale="ar" />)
    expect(screen.getByRole('link').textContent).toBe(HOW[0])
  })
})

it('the home page keeps the visitor’s own part outside its cached body', () => {
  const source = readFileSync('app/[locale]/page.tsx', 'utf8')
  const cached = source.slice(source.indexOf('async function bands('))
  expect(cached).toContain("'use cache'")
  expect(cached).not.toMatch(/TalentCta|getSession|connection\(/)
  expect(source.replace(/\s+/g, ' ')).toMatch(/<Suspense fallback=\{<TalentCtaLink locale=\{locale\} \/>\}> ?<TalentCta locale=\{locale\} \/> ?<\/Suspense>/)
})
