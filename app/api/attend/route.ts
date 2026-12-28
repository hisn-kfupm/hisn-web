import { NextResponse } from 'next/server'
import { isCurrentCode } from '@/lib/attendance/code'
import { attendPass, attendPath, eventIdOf, onlineState, PASS_COOKIE, PASS_SECONDS } from '@/lib/attendance/online'
import { getPublicEvent } from '@/lib/events/queries'
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'

/*
  GET /api/attend?e=<event>&c=<code>&l=<language>: what the QR on an online event's screen opens (A-26, spec §7.12).
  A current code while the event runs is remembered on this device for 15 minutes, so signing in by email doesn't lose
  it. It records nothing (HR-5): the person confirms on the attendance page, where this always goes next. The address
  is built from a checked id and language only, so it never leaves the site.
*/
export async function GET(req: Request): Promise<Response> {
  const query = new URL(req.url).searchParams
  const l = query.get('l') ?? DEFAULT_LOCALE
  const locale = isLocale(l) ? l : DEFAULT_LOCALE
  const eventId = eventIdOf(query.get('e'))
  const now = new Date()

  const Location = eventId === null ? localePath(locale, '/events') : attendPath(eventId, locale)
  const res = new NextResponse(null, { status: 307, headers: { Location, 'Cache-Control': 'no-store' } })
  // the code first: a wrong one costs no database read
  if (eventId !== null && isCurrentCode(eventId, query.get('c') ?? '', now) && onlineState(await getPublicEvent(eventId), now) === 'open') {
    res.cookies.set(PASS_COOKIE, attendPass(eventId, now), { httpOnly: true, secure: true, sameSite: 'lax', maxAge: PASS_SECONDS, path: '/' })
  }
  return res
}
