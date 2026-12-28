import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/*
  A-28: which part of /talent each visitor gets. The page is the explanation and then either «يفتح قريبًا» or the
  joining section; TalentArea is the visitor's own part, read from their session. The form itself is in
  tests/unit/talent-form.test.tsx.
*/
const state = vi.hoisted(() => ({
  open: false,
  session: null as null | { userId: string; email: string },
  data: { profile: null as unknown, talent: null as unknown, attended: false },
  area: vi.fn(),
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/config/flags', async (original) => ({
  ...(await original<typeof import('@/lib/config/flags')>()),
  get TALENT_FORM_OPEN() {
    return state.open
  },
}))
vi.mock('@/lib/talent/consent', () => ({ consentIsFinal: true, consentHtml: (locale: Locale) => (locale === 'ar' ? '<p>AR-CONSENT</p>' : '<p>EN-CONSENT</p>') }))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => state.session, signOut: vi.fn() }))
vi.mock('@/lib/account/queries', () => ({ loadProfileAndTalent: async () => state.data }))
vi.mock('@/app/talent/actions', () => ({ loadOwnTalent: vi.fn(), startCvUpload: vi.fn(), submitTalent: vi.fn(), withdrawTalent: vi.fn() }))
vi.mock('@/lib/profile/gate', () => ({ useProfileGate: () => vi.fn() }))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: vi.fn(async () => {}) }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => ({ refresh: vi.fn() }) }))
// an async server component: the page tests only look at what it is given
vi.mock('@/app/[locale]/talent/TalentArea', () => ({ TalentArea: (props: unknown) => (state.area(props), null) }))

const TalentPage = (await import('@/app/[locale]/talent/page')).default
const { TalentArea } = await vi.importActual<typeof import('@/app/[locale]/talent/TalentArea')>('@/app/[locale]/talent/TalentArea')

/** a page's props for one language */
const inLocale = (locale: Locale) => ({ params: Promise.resolve({ locale }) })

const PROFILE = { email: 'someone@gmail.com', full_name_ar: 'علي أحمد', major_code: 'SWE', major_other: null, academic_level_code: 'BACHELOR', gender: 'male', announcements_opt_in: false, locale: 'ar' }
const SUBMITTED = { submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null }

beforeEach(() => {
  state.open = false
  state.session = null
  state.data = { profile: PROFILE, talent: null, attended: false }
  state.area.mockReset()
})

describe('talent page, form closed', () => {
  it('renders no form and says the form opens soon (HR-8)', async () => {
    const { container } = render(await TalentPage(inLocale('ar')))
    expect(container.querySelector('form')).toBeNull()
    expect(screen.getByText(t('ar', 'talent.opensSoon'))).toBeInTheDocument()
    expect(state.area).toHaveBeenCalledWith({ locale: 'ar', open: false })
  })

  it('has one h1, the approved line, and links to the events and the privacy page', async () => {
    render(await TalentPage(inLocale('ar')))
    const h1 = screen.getAllByRole('heading', { level: 1 })
    expect(h1).toHaveLength(1)
    expect(h1[0].textContent).toBe(t('ar', 'home.talent.line'))
    const hrefs = screen.getAllByRole('link').map((a) => a.getAttribute('href'))
    expect(hrefs).toContain('/ar/events')
    expect(hrefs).toContain('/ar/privacy')
  })

  it('never asks for the profile fields the server copies (HR-2)', async () => {
    const { container } = render(await TalentPage(inLocale('ar')))
    for (const name of ['email', 'full_name_ar', 'major_code', 'academic_level_code', 'gender']) {
      expect(container.querySelector(`[name="${name}"]`)).toBeNull()
    }
  })
})

it.each(['ar', 'en'] as const)('talent page on /%s, form open: the joining section takes the place of “opening soon”', async (locale) => {
  state.open = true
  const { container } = render(await TalentPage(inLocale(locale)))
  expect(screen.getByRole('heading', { name: t(locale, 'talent.form.title') })).toBeInTheDocument()
  expect(container.textContent).toContain(t(locale, 'talent.form.intro.1'))
  expect(screen.queryByText(t(locale, 'talent.opensSoon'))).toBeNull()
  expect(state.area).toHaveBeenCalledWith({ locale, open: true })
})

describe('the visitor’s own part (TalentArea)', () => {
  const area = async (locale: Locale = 'ar', open = true) => render(<>{await TalentArea({ locale, open })}</>)
  const signedIn = () => (state.session = { userId: 'u1', email: 'someone@gmail.com' })

  it.each(['ar', 'en'] as const)('signed out on /%s: a sign-in link that comes back here, and no form', async (locale) => {
    const { container } = await area(locale)
    expect(screen.getByRole('link', { name: t(locale, 'talent.signIn') })).toHaveAttribute('href', `/${locale}/sign-in?returnTo=/${locale}/talent`)
    expect(container.querySelector('form')).toBeNull()
  })

  it('signed in, not attended: opens after an event, and no form (HR-9)', async () => {
    signedIn()
    const { container } = await area()
    expect(screen.getByText(t('ar', 'talent.notAttended.title'))).toBeInTheDocument()
    expect(container.querySelector('form')).toBeNull()
  })

  it.each(['ar', 'en'] as const)('attended, with any email address, on /%s: the form', async (locale) => {
    signedIn()
    state.data.attended = true
    const { container } = await area(locale)
    expect(container.querySelector('form')).not.toBeNull()
  })

  it('already submitted: the status and withdraw, whatever the attendance', async () => {
    signedIn()
    state.data.talent = SUBMITTED
    const { container } = await area()
    expect(screen.getByRole('button', { name: t('ar', 'talent.withdraw') })).toBeInTheDocument()
    expect(container.querySelector('form')).toBeNull()
  })

  it('form closed: nothing for a visitor or someone who never sent it; someone who did can still withdraw, not edit', async () => {
    expect((await area('ar', false)).container).toBeEmptyDOMElement()
    signedIn()
    state.data.attended = true
    expect((await area('ar', false)).container).toBeEmptyDOMElement()
    state.data.talent = SUBMITTED
    await area('ar', false)
    expect(screen.getByRole('button', { name: t('ar', 'talent.withdraw') })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('ar', 'talent.edit') })).toBeNull()
  })

  it('the next person on the same tab starts with an empty form (P-1)', async () => {
    const user = userEvent.setup()
    signedIn()
    state.data.attended = true
    const { rerender } = render(<>{await TalentArea({ locale: 'ar', open: true })}</>)
    const name = () => document.querySelector<HTMLInputElement>('[name="full_name_en"]')!
    await user.type(name(), 'Ali Ahmed')
    state.session = { userId: 'u2', email: 'other@gmail.com' }
    rerender(<>{await TalentArea({ locale: 'ar', open: true })}</>)
    expect(name()).toHaveValue('')
  })
})
