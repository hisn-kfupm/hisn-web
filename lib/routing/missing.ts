import { departments } from '@/lib/data/labels'
import { DEFAULT_LOCALE } from '@/lib/i18n/locale'
import { localeOfPath } from '@/lib/i18n/paths'

/*
  Which department and event pages don't exist, decided before rendering. With Cache Components a
  page sends its prerendered shell with a 200 before the request-time check runs, so notFound() in
  the page can show the 404 page but can't change the status; the Proxy uses this to answer with
  the real 404 first (Next docs: streaming guide, "Status codes"). The pages keep their notFound()
  calls as the fallback. The optional /ar or /en prefix covers the paths the pages move to (D1-1).
*/
const DEPARTMENT = /^\/(?:(?:ar|en)\/)?departments\/([^/]+)\/?$/
const EVENT = /^\/(?:(?:ar|en)\/)?events\/([^/]+)\/?$/
const ATTEND = /^\/(?:ar|en)\/events\/([^/]+)\/attend\/?$/
const SCREEN = /^\/(?:ar|en)\/attend\/screen\/?$/
/** an event number in an address: up to 15 digits, so the database never gets one past its bigint (it refuses the query) */
export const EVENT_ID = /^\d{1,15}$/

/**
 * The path that serves the site's 404 page in the address's own language: /ar/_not-found-page or
 * /en/_not-found-page, which no page claims, so app/[locale]/[...rest] (D1-5) answers it with
 * notFound() and app/[locale]/not-found.tsx renders in that language, with a 404 status. Not
 * '/_not-found-page' (it would match app/[locale] with the locale "_not-found-page") and not
 * '/_not-found' (cached for a year). The proxy has already sent addresses without a language to /ar.
 */
export function notFoundPath(pathname: string): string {
  return `/${localeOfPath(pathname) ?? DEFAULT_LOCALE}/_not-found-page`
}

/** true for /departments/<unknown slug> and /events/<id that isn't a public event> */
export async function isMissingPage(pathname: string, eventExists: (id: number) => Promise<boolean>): Promise<boolean> {
  const department = DEPARTMENT.exec(pathname)
  if (department) return !departments.some((d) => d.slug === department[1])
  const event = EVENT.exec(pathname)
  if (event) return !EVENT_ID.test(event[1]) || !(await eventExists(Number(event[1])))
  return false
}

type AttendanceLookups = {
  /** a published or cancelled online event */
  onlineEventExists: (id: number) => Promise<boolean>
  /** the ?t= of a QR screen's link opens one */
  screenWorks: (token: string | null) => Promise<boolean>
}

/** true for /events/<id that isn't an online event>/attend and /attend/screen with a link that shows nothing (A-26) */
export async function isMissingAttendance({ pathname, searchParams }: Pick<URL, 'pathname' | 'searchParams'>, lookups: AttendanceLookups): Promise<boolean> {
  const event = ATTEND.exec(pathname)
  if (event) return !EVENT_ID.test(event[1]) || !(await lookups.onlineEventExists(Number(event[1])))
  return SCREEN.test(pathname) && !(await lookups.screenWorks(searchParams.get('t')))
}
