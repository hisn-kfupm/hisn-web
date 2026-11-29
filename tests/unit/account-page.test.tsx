import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import type { Account } from '@/lib/account/queries'
import { alternatesFor } from '@/lib/i18n/alternates'
import { t } from '@/lib/i18n/t'

/*
  dev-1 D1-16: /[locale]/account. Signed out → sign-in, coming back here; signed in → the person's
  events, profile and talent status; signed in with no profile yet → the profile step. The loader
  is mocked here; tests/unit/account-queries.test.ts and tests/db/account.test.ts cover it.
*/
vi.mock('server-only', () => ({}))

const mocks = vi.hoisted(() => ({
  session: null as null | { userId: string; email: string },
  account: null as unknown,
  loaded: [] as string[],
  gate: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => mocks.session }))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: vi.fn(async () => {}) }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  redirect: (url: string) => {
    throw new Error(`NEXT_REDIRECT ${url}`)
  },
  useRouter: () => ({ refresh: mocks.refresh }),
}))
vi.mock('@/lib/account/queries', () => ({
  loadAccount: async (userId: string) => {
    mocks.loaded.push(userId)
    return mocks.account
  },
  withWaitlistPositions: async <T,>(items: T) => items,
}))
vi.mock('@/lib/account/stand-ins', () => ({ saveProfile: vi.fn(), cancelAction: vi.fn(), useProfileGate: () => mocks.gate }))
vi.mock('@/lib/profile/gate', () => ({ useProfileGate: () => mocks.gate }))

const page = await import('@/app/[locale]/account/page')
const AccountPage = page.default

const inLocale = (locale: 'ar' | 'en') => ({ params: Promise.resolve({ locale }) })

const PROFILE = {
  email: 'sara@example.com',
  full_name_ar: 'سارة العتيبي',
  major_code: 'SWE',
  major_other: null,
  academic_level_code: 'BACHELOR',
  gender: 'female' as const,
  announcements_opt_in: false,
  locale: 'ar' as const,
}

const LATER = {
  id: 41,
  title: 'لقاء مع قادة القطاع',
  description: 'وصف',
  titleEn: null,
  descriptionEn: null,
  departmentCode: null,
  startsAt: '2099-01-10T15:00:00.000Z',
  endsAt: '2099-01-10T17:00:00.000Z',
  format: 'in_person' as const,
  location: 'القاعة',
  presenter: null,
  capacity: 40,
  registrationClosesAt: '2099-01-10T15:00:00.000Z',
  status: 'published' as const,
  imageUrl: null,
  recordingUrl: null,
}

beforeEach(() => {
  mocks.session = null
  mocks.account = null
  mocks.loaded = []
  mocks.gate.mockReset()
  mocks.refresh.mockReset()
})

describe('account page', () => {
  it('signed out: goes to sign-in in the page’s language, coming back here, before reading anything', async () => {
    await expect(AccountPage(inLocale('ar'))).rejects.toThrow('NEXT_REDIRECT /ar/sign-in?returnTo=/ar/account')
    await expect(AccountPage(inLocale('en'))).rejects.toThrow('NEXT_REDIRECT /en/sign-in?returnTo=/en/account')
    expect(mocks.loaded).toEqual([])
  })

  it('blocks on the server, so that redirect is a real one and nothing renders first', () => {
    expect(page.instant).toBe(false)
  })

  it('lists its language versions, is titled «حسابي», and is kept out of search results', async () => {
    for (const locale of ['ar', 'en'] as const) {
      const metadata = await page.generateMetadata(inLocale(locale))
      expect(metadata.alternates).toEqual(alternatesFor('/account', locale))
      expect(metadata.title).toBe(t(locale, 'auth.account'))
      expect(metadata.robots).toEqual({ index: false })
    }
  })

  it('signed in: the person’s events, profile and talent status, under one h1', async () => {
    mocks.session = { userId: 'u1', email: 'sara@example.com' }
    const account: Account = { profile: PROFILE, registrations: [{ event: LATER, status: 'registered' }], talent: null }
    mocks.account = account
    render(await AccountPage(inLocale('ar')))
    expect(mocks.loaded).toEqual(['u1'])
    const h1 = screen.getAllByRole('heading', { level: 1 })
    expect(h1).toHaveLength(1)
    expect(h1[0]).toHaveTextContent(t('ar', 'auth.account'))
    for (const title of ['account.events.title', 'account.profile.title', 'nav.talent'] as const) {
      expect(screen.getByRole('heading', { level: 2, name: new RegExp(t('ar', title)) })).toBeInTheDocument()
    }
    expect(screen.getByRole('link', { name: 'لقاء مع قادة القطاع' })).toHaveAttribute('href', '/ar/events/41')
    expect(screen.getByText('sara@example.com').tagName).toBe('BDI')
    expect(screen.getByRole('button', { name: t('ar', 'account.save') })).toBeInTheDocument()
    expect(screen.getByText(t('ar', 'talent.status.none'))).toBeInTheDocument()
    expect(mocks.gate).not.toHaveBeenCalled()
  })

  it('in English: English text throughout', async () => {
    mocks.session = { userId: 'u1', email: 'sara@example.com' }
    mocks.account = { profile: PROFILE, registrations: [], talent: null } satisfies Account
    render(await AccountPage(inLocale('en')))
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(t('en', 'auth.account'))
    expect(screen.getByText(t('en', 'account.events.none'))).toBeInTheDocument()
    expect(screen.getByText(t('en', 'talent.status.none'))).toBeInTheDocument()
  })

  it('signed in with no profile yet: asks for it, and shows no profile form', async () => {
    mocks.session = { userId: 'u2', email: 'new@example.com' }
    mocks.account = { profile: null, registrations: [], talent: null } satisfies Account
    render(await AccountPage(inLocale('ar')))
    expect(screen.queryByRole('button', { name: t('ar', 'account.save') })).toBeNull()
    expect(screen.getByRole('button', { name: t('ar', 'account.completeProfile') })).toBeInTheDocument()
    expect(mocks.gate).toHaveBeenCalledTimes(1)
  })
})
