import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { NextRequest } from 'next/server'

/*
  SITE_LOCALES: the languages the site shows. Unset it is "ar", as at launch: English is hidden everywhere, and its
  code and strings stay. The other suites run with "ar,en" (vitest.config.mts), so the English code stays tested.
*/
vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({
  signInWithOtp: vi.fn(),
  signOut: vi.fn(),
  updateUserById: vi.fn(),
  profileWrites: vi.fn(),
  redirect: vi.fn(),
  previewNotice: vi.fn(),
  saveProfile: vi.fn(),
}))
vi.mock('@supabase/ssr', () => ({ createServerClient: () => ({ auth: { getClaims: async () => ({ data: null, error: null }) } }) }))
vi.mock('@/lib/db/prod', () => {
  const profiles = {
    select: () => profiles,
    eq: () => profiles,
    maybeSingle: async () => ({ data: null, error: null }),
    insert: async (row: unknown) => {
      mocks.profileWrites(row)
      return { error: null }
    },
  }
  return {
    supabaseProdServer: async () => ({
      auth: { signInWithOtp: mocks.signInWithOtp, signOut: mocks.signOut, getUser: async () => ({ data: { user: { id: 'u1', email: 'a@b.com' } } }) },
      from: () => profiles,
    }),
    supabaseProdService: () => ({ auth: { admin: { updateUserById: mocks.updateUserById } } }),
  }
})
vi.mock('@/lib/profile/announcements', () => ({ applyAnnouncementChoice: vi.fn() }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({
  redirect: mocks.redirect,
  RedirectType: { replace: 'replace' },
  useRouter: () => ({ refresh: vi.fn() }),
  usePathname: () => '/ar/events',
  useSearchParams: () => new URLSearchParams(),
}))
vi.mock('@/app/admin/actions', () => ({ previewNotice: mocks.previewNotice }))

import nextConfig from '@/next.config'
import { proxy } from '@/proxy'
import { saveProfile } from '@/app/account/actions'
import { sendCode } from '@/app/sign-in/actions'
import { NoticePanel } from '@/components/admin/NoticePanel'
import { ProfileForm } from '@/components/account/ProfileForm'
import { LanguageSwitcher } from '@/components/LanguageSwitcher'
import { signInReturnTo } from '@/lib/auth/return-to'
import { signOut } from '@/lib/auth/session'
import { alternatesFor } from '@/lib/i18n/alternates'
import { siteLocale, siteLocales } from '@/lib/i18n/site-locales'
import { t } from '@/lib/i18n/t'
import type { ProfileInput } from '@/lib/profile/schema'
import { contentFiles } from '@/scripts/check-content'

const PROFILE: ProfileInput = { full_name_ar: 'سارة أحمد', major_code: 'SWE', major_other: null, academic_level_code: 'BACHELOR', gender: 'female', announcements_opt_in: false, locale: 'en' }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.signInWithOtp.mockResolvedValue({ error: null })
  mocks.signOut.mockResolvedValue({ error: null })
  mocks.updateUserById.mockResolvedValue({ error: null })
})
afterEach(() => vi.unstubAllEnvs())

describe('siteLocales', () => {
  it.each([
    [undefined, ['ar']],
    ['', ['ar']],
    ['ar', ['ar']],
    ['ar,en', ['ar', 'en']],
    [' en , ar ', ['ar', 'en']],
    // Arabic is always on: it is where every hidden address goes
    ['en', ['ar', 'en']],
    // a typing mistake leaves English hidden
    ['ar,english', ['ar']],
  ])('SITE_LOCALES=%j shows %j', (value, shown) => {
    vi.stubEnv('SITE_LOCALES', value)
    expect(siteLocales()).toEqual(shown)
  })

  it('siteLocale keeps a shown language and turns anything else into Arabic', () => {
    vi.stubEnv('SITE_LOCALES', 'ar,en')
    expect([siteLocale('en'), siteLocale('fr'), siteLocale(null)]).toEqual(['en', 'ar', 'ar'])
    vi.stubEnv('SITE_LOCALES', 'ar')
    expect([siteLocale('ar'), siteLocale('en')]).toEqual(['ar', 'ar'])
  })

  // client components (the account form, the notice panel) read it too, so the build puts its value in the code
  it('is built into the code by next.config', () => {
    expect(nextConfig.env).toHaveProperty('SITE_LOCALES')
  })
})

describe('with English hidden', () => {
  beforeEach(() => vi.stubEnv('SITE_LOCALES', undefined))

  const go = async (path: string) => {
    const res = await proxy(new NextRequest(`http://localhost${path}`))
    return [res.status, res.headers.get('location')]
  }

  it('/en and every page under it redirect to the Arabic page, query kept, temporarily', async () => {
    expect(await go('/en')).toEqual([307, 'http://localhost/ar'])
    expect(await go('/en/events?m=2026-12')).toEqual([307, 'http://localhost/ar/events?m=2026-12'])
    // links in emails already sent
    expect(await go('/en/registrations/cancel?t=a.b')).toEqual([307, 'http://localhost/ar/registrations/cancel?t=a.b'])
    // a token or a file name with a dot is still a page address under /en
    expect(await go('/en/x.y')).toEqual([307, 'http://localhost/ar/x.y'])
  })

  it('leaves Arabic, admin and API addresses alone', async () => {
    for (const path of ['/ar', '/ar/events', '/admin', '/api/unsubscribe']) expect(await go(path), path).toEqual([200, null])
  })

  it('no language switcher', () => {
    for (const variant of ['bar', 'menu'] as const) expect(render(<LanguageSwitcher locale="ar" variant={variant} />).container).toBeEmptyDOMElement()
  })

  it('no hreflang to /en', () => {
    expect(alternatesFor('/events', 'ar')).toEqual({ canonical: '/ar/events', languages: { ar: '/ar/events', 'x-default': '/ar/events' } })
  })

  it('prerenders only /ar', async () => {
    const { generateStaticParams } = await import('@/app/[locale]/layout')
    expect(generateStaticParams()).toEqual([{ locale: 'ar' }])
  })

  it('sign-in asks for the Arabic code email and returns to Arabic pages', async () => {
    await sendCode('a@gmail.com', 'en')
    expect(mocks.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ options: { shouldCreateUser: true, data: { locale: 'ar' } } }))
    expect(signInReturnTo('/en/events/7?x=1', 'ar')).toBe('/ar/events/7?x=1')
    expect(signInReturnTo('/en', 'ar')).toBe('/ar')
    expect(signInReturnTo('/ar/account', 'ar')).toBe('/ar/account')
    expect(signInReturnTo('/admin', 'ar')).toBe('/admin')
  })

  it('signing out goes to /ar', async () => {
    await signOut('en')
    expect(mocks.redirect).toHaveBeenCalledWith('/ar')
  })

  it('the account form offers no email language, and keeps the saved one for when English is back', async () => {
    const { container } = render(<ProfileForm locale="ar" email="a@b.com" profile={PROFILE} />)
    expect(container.querySelector('[name="locale"]')).toBeNull()
    expect(screen.queryByText(t('ar', 'account.emailLanguage'))).toBeNull()

    await saveProfile(PROFILE)
    expect(mocks.profileWrites).toHaveBeenCalledWith(expect.objectContaining({ locale: 'en' }))
    // but the sign-in code email reads this one
    expect(mocks.updateUserById).toHaveBeenCalledWith('u1', { user_metadata: { locale: 'ar' } })
  })

  it('the admin previews only the Arabic email', async () => {
    const mail = (subject: string) => ({ subject, html: '<p></p>' })
    mocks.previewNotice.mockResolvedValue({ previews: { ar: mail('a'), en: mail('e') }, recipients: 2 })
    const { container } = render(<NoticePanel eventId={7} kind="announcement" canStart />)
    screen.getByRole('button', { name: t('ar', 'admin.notice.preview') }).click()
    await screen.findByTitle(t('ar', 'admin.notice.previewAr'))
    expect(container.querySelectorAll('iframe')).toHaveLength(1)
  })

  it('check:content skips en.json, and checks it again once English is on', () => {
    expect(contentFiles()).toContain('lib/i18n/ar.json')
    expect(contentFiles()).not.toContain('lib/i18n/en.json')
    vi.stubEnv('SITE_LOCALES', 'ar,en')
    expect(contentFiles()).toContain('lib/i18n/en.json')
  })
})
