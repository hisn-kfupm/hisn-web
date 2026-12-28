import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Account } from '@/lib/account/queries'
import { alternatesFor } from '@/lib/i18n/alternates'
import { fmtNum } from '@/lib/i18n/number'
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
  // each waitlisted event's place, as the database would answer
  withWaitlistPositions: async (items: { state: string; position: number | null }[]) =>
    items.map((item) => (item.state === 'waitlisted' ? { ...item, position: 2 } : item)),
  // which ones get a QR is tested with the real function (account-queries.test.ts)
  withCheckInQrs: async (items: { state: string }[]) => items.map((item) => ({ ...item, qr: item.state === 'registered' ? '<svg></svg>' : null })),
}))
vi.mock('@/app/account/actions', () => ({ saveProfile: vi.fn() }))
vi.mock('@/app/events/[id]/actions', () => ({ cancelAction: vi.fn(async () => 'cancelled') }))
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
    const account: Account = { profile: PROFILE, registrations: [{ id: 501, version: 1, event: LATER, status: 'registered' }], talent: null }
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
    expect(screen.getByRole('img', { name: t('ar', 'account.qr.label') })).toBeInTheDocument()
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

  it('shows a waitlisted event’s place, as the database gives it', async () => {
    mocks.session = { userId: 'u1', email: 'sara@example.com' }
    mocks.account = { profile: PROFILE, registrations: [{ id: 501, version: 1, event: LATER, status: 'waitlisted' }], talent: null } satisfies Account
    render(await AccountPage(inLocale('ar')))
    expect(screen.getByText(t('ar', 'waitlist.position', { n: fmtNum(2, 'ar') }))).toBeInTheDocument()
  })

  it('the next person in the same tab never sees what the previous one typed, cancelled or was told (P-1)', async () => {
    const user = userEvent.setup()
    mocks.session = { userId: 'u1', email: 'sara@example.com' }
    mocks.account = { profile: PROFILE, registrations: [{ id: 501, version: 1, event: LATER, status: 'registered' }], talent: null } satisfies Account
    const { rerender } = render(await AccountPage(inLocale('ar')))
    await user.type(screen.getByLabelText(t('ar', 'account.name')), ' ب')
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.getByText(t('ar', 'account.events.cancelled'))).toBeInTheDocument())

    // someone else signs in on the same tab; Next may keep this page alive and only re-render it
    mocks.session = { userId: 'u2', email: 'khalid@example.com' }
    mocks.account = {
      profile: { ...PROFILE, email: 'khalid@example.com', full_name_ar: 'خالد الحربي', gender: 'male' },
      registrations: [{ id: 501, version: 1, event: LATER, status: 'registered' }],
      talent: null,
    } satisfies Account
    rerender(await AccountPage(inLocale('ar')))
    expect(screen.getByLabelText(t('ar', 'account.name'))).toHaveValue('خالد الحربي')
    expect(screen.getByRole('radio', { name: t('ar', 'account.gender.male') })).toBeChecked()
    expect(screen.getByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeInTheDocument()
    expect(screen.queryByText(t('ar', 'account.events.cancelled'))).toBeNull()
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
