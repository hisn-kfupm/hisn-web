// `next build` prerenders /[locale]/[...rest] without knowing its address, so usePathname() (and
// useSearchParams()) suspend there. A client component that reads them outside a <Suspense>
// boundary fails the build ("usePathname() in a Client Component outside <Suspense>"). These
// tests suspend those hooks the same way and render on the server: without a boundary,
// renderToStaticMarkup throws, as the build does.
import { useEffect } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'

const nav = vi.hoisted(() => ({ suspend: false, pathname: '/ar/not-a-page', search: '' }))
/** never settles: the address isn't known while prerendering */
const pending = vi.hoisted(() => new Promise<never>(() => {}))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  usePathname: () => {
    if (nav.suspend) throw pending
    return nav.pathname
  },
  useSearchParams: () => {
    if (nav.suspend) throw pending
    return new URLSearchParams(nav.search)
  },
}))
vi.mock('@/app/account/actions', () => ({ saveProfile: vi.fn() }))
vi.mock('@/lib/auth/session', () => ({ getSession: vi.fn(async () => null), signOut: vi.fn() }))

import { HeaderShell } from '@/components/HeaderShell'
import { ProfileGateProvider, useProfileGate } from '@/lib/profile/gate'

afterEach(() => {
  nav.suspend = false
})

/** the markup without React's Suspense markers (<!--$-->, <!--/$-->, <!--$?--> …) */
const withoutMarkers = (html: string) => html.replace(/<!--.*?-->/g, '')

/** server markup while the address is unknown, and once it is known */
function bothWays(element: React.ReactElement): { unknown: string; known: string } {
  nav.suspend = true
  const unknown = renderToStaticMarkup(element)
  nav.suspend = false
  const known = renderToStaticMarkup(element)
  return { unknown, known }
}

function UsesGate() {
  const gate = useProfileGate()
  useEffect(() => void gate, [gate])
  return <p>page content</p>
}

describe('prerendering with an address that is not known yet', () => {
  it('HeaderShell renders the header and its contents', () => {
    nav.suspend = true
    const html = renderToStaticMarkup(
      <HeaderShell>
        <nav>links</nav>
      </HeaderShell>,
    )
    expect(html).toContain('data-testid="site-header"')
    expect(html).toContain('<nav>links</nav>')
  })

  it('ProfileGateProvider renders the page, and useProfileGate works inside it', () => {
    nav.suspend = true
    const html = renderToStaticMarkup(
      <ProfileGateProvider locale="ar">
        <UsesGate />
      </ProfileGateProvider>,
    )
    expect(html).toContain('<p>page content</p>')
  })

  it('nothing flickers: HeaderShell and ProfileGateProvider render the same markup either way', () => {
    const shell = bothWays(
      <HeaderShell>
        <nav>links</nav>
      </HeaderShell>,
    )
    expect(withoutMarkers(shell.unknown)).toBe(withoutMarkers(shell.known))

    const gate = bothWays(
      <ProfileGateProvider locale="ar">
        <UsesGate />
      </ProfileGateProvider>,
    )
    expect(withoutMarkers(gate.unknown)).toBe(withoutMarkers(gate.known))
  })
})
