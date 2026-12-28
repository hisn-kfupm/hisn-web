import 'server-only'
import { serverEnv } from '@/lib/env'
import { getPublicEvent } from '@/lib/events/queries'
import type { PublicEvent } from '@/lib/events/types'
import { DEFAULT_LOCALE, type Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { signToken, verifyToken } from '@/lib/tokens/sign'

/*
  Attendance at an online event (A-26, spec §7.12): the private link to its QR screen (what it shows: screen.ts), and
  the pass that remembers a scan. All of it is for published online events only; the database (check_in_online) checks the
  event again before it marks anyone.
*/

/** the httpOnly cookie that remembers a scan: one attend_pass, so a later event's scan replaces it */
export const PASS_COOKIE = 'hisn-attend'
/** 15 minutes: long enough to sign in with an emailed code */
export const PASS_SECONDS = 15 * 60

export const site = () => serverEnv().SITE_URL.replace(/\/+$/, '')

/** an event id as an address or a token carries it, or null */
export function eventIdOf(text: string | null | undefined): number | null {
  return text && /^[1-9]\d{0,14}$/.test(text) ? Number(text) : null
}

/** where a published online event is: from starts_at until ends_at it is open; null for any other event */
export function onlineState(event: PublicEvent | null, now: Date): 'before' | 'open' | 'ended' | null {
  if (!event || event.format !== 'online' || event.status !== 'published') return null
  const at = now.getTime()
  if (at < Date.parse(event.startsAt)) return 'before'
  return at < Date.parse(event.endsAt) ? 'open' : 'ended'
}

/** the private link to an event's QR screen; whoever has it can show the code */
export function screenUrl(eventId: number): string {
  return `${site()}${localePath(DEFAULT_LOCALE, '/attend/screen')}?${new URLSearchParams({ t: signToken({ kind: 'event_qr', sub: String(eventId) }) })}`
}

export const attendPath = (eventId: number, locale: Locale) => localePath(locale, `/events/${eventId}/attend`)

/** the attendance page's address without its scheme, for people to type: hisn-sa.org/ar/events/7/attend */
export const attendAddress = (eventId: number, locale: Locale) => `${site()}${attendPath(eventId, locale)}`.replace(/^https?:\/\//, '')

/** the event a QR screen's link opens, or null when it opens none: a bad token, or no published online event */
export async function screenEvent(token: string | null | undefined): Promise<PublicEvent | null> {
  const id = eventIdOf(token ? verifyToken(token, 'event_qr')?.sub : null)
  const event = id === null ? null : await getPublicEvent(id)
  return onlineState(event, new Date()) === null ? null : event
}

/** a scan of this event's current code, to keep in PASS_COOKIE */
export function attendPass(eventId: number, now: Date): string {
  return signToken({ kind: 'attend_pass', sub: String(eventId), exp: Math.floor(now.getTime() / 1000) + PASS_SECONDS })
}

/** whether PASS_COOKIE's value is an unexpired scan of this event */
export function isPassFor(eventId: number, cookie: string | undefined): boolean {
  return cookie !== undefined && verifyToken(cookie, 'attend_pass')?.sub === String(eventId)
}
