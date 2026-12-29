import { afterEach, describe, expect, it, vi } from 'vitest'
// the header's account menu and auth entry use the real session (D2-4); signed out here
vi.mock('@/lib/auth/session', () => ({ getSession: vi.fn(async () => null), signOut: vi.fn() }))
import { render, screen } from '@testing-library/react'
import CatchAll from '@/app/[locale]/[...rest]/page'
import ErrorPage from '@/app/[locale]/error'
import NotFound from '@/app/[locale]/not-found'
import { Footer } from '@/components/Footer'
import { Header } from '@/components/Header'
import { localeOf, pageLocale } from '@/lib/i18n/page-locale'
import { t } from '@/lib/i18n/t'
import { setRootLocale } from '@/tests/stubs/root-params'

const report = vi.hoisted(() => ({ reportError: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => report)
const route = vi.hoisted(() => ({ params: { locale: 'ar' } as Record<string, string> }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND')
  }),
  useParams: () => route.params,
}))

afterEach(() => {
  setRootLocale('ar')
  route.params = { locale: 'ar' }
  report.reportError.mockClear()
})

/** the internal links in a rendered tree */
const internalLinks = (container: HTMLElement) =>
  [...container.querySelectorAll('a')].map((a) => a.getAttribute('href') ?? '').filter((href) => href.startsWith('/'))

/* dev-1 D1-2: every call is t(locale, …) with the page's locale */
describe('the page locale', () => {
  it('comes from params, and any other language is a 404', async () => {
    await expect(localeOf(Promise.resolve({ locale: 'en' }))).resolves.toBe('en')
    await expect(localeOf(Promise.resolve({ locale: 'fr' }))).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('comes from the root segment where a page has no params', async () => {
    setRootLocale('en')
    await expect(pageLocale()).resolves.toBe('en')
    setRootLocale('fr')
    await expect(pageLocale()).rejects.toThrow('NEXT_NOT_FOUND')
  })
})

describe('in English', () => {
  it('the 404 page follows the address, and its ways back stay in English', async () => {
    setRootLocale('en')
    const { container } = render(await NotFound())
    expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(t('en', 'notFound.title'))
    expect(screen.queryByText(t('ar', 'notFound.title'))).toBeNull()
    const links = internalLinks(container)
    expect(links).toContain('/en')
    expect(links).toContain('/en/events')
    for (const href of links) expect(href).toMatch(/^\/en(\/|$)/)
  })

  it('an unknown address under /en reaches the catch-all page, which answers with the 404', () => {
    // app/[locale]/[...rest]: notFound() renders app/[locale]/not-found.tsx in the address's language
    expect(() => CatchAll()).toThrow('NEXT_NOT_FOUND')
  })

  it('the error page reads the language from the address, with English text and links', () => {
    route.params = { locale: 'en' }
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { container } = render(<ErrorPage error={new Error('boom')} retry={() => {}} />)
      expect(screen.getByRole('heading', { level: 1 }).textContent).toContain(t('en', 'error.title'))
      expect(screen.getByRole('button', { name: t('en', 'error.retry') })).toBeInTheDocument()
      const links = internalLinks(container)
      expect(links).toContain('/en')
      for (const href of links) expect(href).toMatch(/^\/en(\/|$)/)
    } finally {
      logged.mockRestore()
    }
  })

  it('the error page reports what broke in the browser, but not again what the server already reported', () => {
    route.params = { locale: 'en' }
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const error = new Error('boom')
      render(<ErrorPage error={error} retry={() => {}} />)
      expect(report.reportError).toHaveBeenCalledExactlyOnceWith(error, { level: 'error' })
      report.reportError.mockClear()
      // Next marks a server error with a digest; instrumentation.ts has sent it, with its real message
      render(<ErrorPage error={Object.assign(new Error('An error occurred in the Server Components render'), { digest: '123' })} retry={() => {}} />)
      expect(report.reportError).not.toHaveBeenCalled()
    } finally {
      logged.mockRestore()
    }
  })

  it('the footer links stay in English: the sections, privacy and the image credits', () => {
    const { container } = render(<Footer locale="en" />)
    const links = internalLinks(container)
    expect(links).toEqual(expect.arrayContaining(['/en/events', '/en/library', '/en/talent', '/en/privacy', '/en/credits']))
    for (const href of links) expect(href).toMatch(/^\/en\//)
    expect(container.querySelector('a[href^="mailto:"]')).not.toBeNull()
  })

  it('the header has the English labels and Latin digits', () => {
    const { container } = render(<Header locale="en" session={null} />)
    expect(screen.getAllByText(t('en', 'nav.events')).length).toBeGreaterThan(0)
    expect(screen.queryByText(t('ar', 'nav.events'))).toBeNull()
    expect(container.textContent).not.toMatch(/[٠-٩]/)
  })

  it('the footer sets the closing line in English quotation marks', () => {
    // with the draft marker shown the line ends in «مؤقت» and is set plain; demos hide it
    process.env.NEXT_PUBLIC_HIDE_DRAFT_MARKERS = '1'
    try {
      const { container } = render(<Footer locale="en" />)
      const marks = [...container.querySelectorAll('[data-closing] .text-mint')].map((mark) => mark.textContent)
      expect(marks).toEqual(['“', '”'])
    } finally {
      delete process.env.NEXT_PUBLIC_HIDE_DRAFT_MARKERS
    }
  })
})
