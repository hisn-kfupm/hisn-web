import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { visitorFetch } from '@/lib/auth/visitor'
import { eventExists, onlineEventExists } from '@/lib/events/queries'
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/locale'
import { switchLocalePath } from '@/lib/i18n/paths'
import { siteLocales } from '@/lib/i18n/site-locales'
import { isMissingAttendance, isMissingPage, notFoundPath } from '@/lib/routing/missing'

/*
  Every request, in this order (dev-2 D2-4):
  1. Locale redirect: '/' and every path without /ar or /en go to their Arabic address, query kept.
     /admin, /door, /api, /_next and public files (the last segment has a '.') keep their address.
     A language the site hides (SITE_LOCALES) goes to the same Arabic page. The redirect is temporary (307), so
     browsers don't remember it once English is shown.
  2. The old photo credits page (/ar/credits) goes for good to the credits at the end of the privacy page.
  3. Real 404s for department and event pages that don't exist (dev-1 D1-9 and D1-11), and for attendance pages
     and QR screens that don't (A-26). A page under
     Cache Components starts its 200 response before notFound() can run, so this answers first: a
     missing page is rewritten to a path with no page, which is served as the 404 page in the
     address's language with a 404 status, while the address bar keeps the requested URL.
  4. The @supabase/ssr session refresh, on everything that passes through.
*/

const NO_LOCALE = new Set(['admin', 'door', 'api', '_next'])

/** the Arabic address for a path without a locale or in a hidden one, or null when the path keeps its address */
function localeRedirect(request: NextRequest): URL | null {
  const { pathname } = request.nextUrl
  const segments = pathname.split('/')
  if (isLocale(segments[1]) && !siteLocales().includes(segments[1])) {
    const url = request.nextUrl.clone()
    url.pathname = switchLocalePath(pathname, DEFAULT_LOCALE)
    return url
  }
  if (isLocale(segments[1]) || NO_LOCALE.has(segments[1]) || segments[segments.length - 1].includes('.')) return null
  const url = request.nextUrl.clone()
  url.pathname = pathname === '/' ? `/${DEFAULT_LOCALE}` : `/${DEFAULT_LOCALE}${pathname}`
  return url
}

/** where the old photo credits page moved, or null for any other path; localeRedirect has run, so the path has a locale */
function creditsRedirect(request: NextRequest): URL | null {
  const [, locale, ...rest] = request.nextUrl.pathname.split('/')
  if (!isLocale(locale) || rest.join('/') !== 'credits') return null
  const url = request.nextUrl.clone()
  url.pathname = `/${locale}/privacy`
  url.hash = 'privacy-credits'
  return url
}

/**
 * Renews an expired session and passes the request on. The renewed cookies go both to the browser
 * and to this request, so the page rendering now reads the new token.
 */
async function refreshSession(request: NextRequest): Promise<NextResponse> {
  let response = NextResponse.next({ request })
  // The proxy needs only the two public values; serverEnv() would fail every request over any missing server variable.
  const [url, key] = [process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!]
  const db = createServerClient(url, key, {
    global: { fetch: visitorFetch(url, key, request.headers) },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value)
        response = NextResponse.next({ request })
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options)
        // no-store: a CDN must never serve one person's session cookie to someone else
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value)
      },
    },
  })
  // Supabase's rule: nothing between creating the client and this call.
  await db.auth.getClaims()
  return response
}

/** loaded only for a QR screen: it reads serverEnv(), which no other page's request should depend on here */
async function screenWorks(token: string | null): Promise<boolean> {
  const { screenEvent } = await import('@/lib/attendance/online')
  return (await screenEvent(token)) !== null
}

export async function proxy(request: NextRequest) {
  const arabic = localeRedirect(request)
  if (arabic) return NextResponse.redirect(arabic)
  const credits = creditsRedirect(request)
  if (credits) return NextResponse.redirect(credits, 308)
  if ((await isMissingPage(request.nextUrl.pathname, eventExists)) || (await isMissingAttendance(request.nextUrl, { onlineEventExists, screenWorks }))) {
    return NextResponse.rewrite(new URL(notFoundPath(request.nextUrl.pathname), request.url))
  }
  return refreshSession(request)
}

export const config = {
  // everything but Next's own assets, the favicon and the cron routes (no session there)
  matcher: ['/((?!_next/static|_next/image|favicon.ico|api/cron).*)'],
}
