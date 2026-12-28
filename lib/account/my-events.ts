import { eventText } from '@/lib/events/text'
import type { PublicEvent } from '@/lib/events/types'
import type { Locale } from '@/lib/i18n/locale'
import { formatRiyadh, formatRiyadhTimeRange } from '@/lib/time/riyadh'

/*
  Which of the person's registrations the account page lists, and how (dev-1 D1-16, spec §7.8).
  Pure, so the rules are tested apart from the page; the page passes "now" once per request.
*/

/** a live registration (registered or waitlisted) with its event, as the person's session reads it */
export type MyRegistration = { id: number; version: number; event: PublicEvent; status: 'registered' | 'waitlisted' }

/**
 * - registered: before the start; can be cancelled
 * - waitlisted: before the start; can be left; shows the place
 * - under_way: registered, between the start and the end; nothing to do (cancelling ends at the start)
 * - cancelled: the event was cancelled
 * - ended: registered for an event that is over
 */
export type AccountEventState = 'registered' | 'waitlisted' | 'under_way' | 'cancelled' | 'ended'

export type AccountEvent = {
  event: PublicEvent
  state: AccountEventState
  position: number | null
  registration: { id: number; version: number }
  /** the check-in QR as an <svg>, once withCheckInQrs (lib/account/queries.ts) has made it */
  qr: string | null
}

/**
 * Splits the registrations into upcoming (soonest first) and past (latest first). A waitlist place
 * counts only before the start: after it, nobody is promoted, so it is no longer listed.
 */
export function accountEvents(rows: MyRegistration[], now: number): { upcoming: AccountEvent[]; past: AccountEvent[] } {
  const upcoming: AccountEvent[] = []
  const past: AccountEvent[] = []
  for (const { id, version, event, status } of rows) {
    const item = { event, position: null, registration: { id, version }, qr: null }
    const cancelled = event.status === 'cancelled'
    if (now >= Date.parse(event.endsAt)) {
      if (status === 'registered') past.push({ ...item, state: cancelled ? 'cancelled' : 'ended' })
    } else if (now >= Date.parse(event.startsAt)) {
      if (status === 'registered') upcoming.push({ ...item, state: cancelled ? 'cancelled' : 'under_way' })
    } else {
      upcoming.push({ ...item, state: cancelled ? 'cancelled' : status })
    }
  }
  const byStart = (a: AccountEvent, b: AccountEvent) => Date.parse(a.event.startsAt) - Date.parse(b.event.startsAt) || a.event.id - b.event.id
  upcoming.sort(byStart)
  past.sort((a, b) => byStart(b, a))
  return { upcoming, past }
}

/**
 * The registration whose check-in QR shows (A-25, spec §7.12), or null: registered, in person, and not over.
 * Never a waitlist place, and an online event has no door.
 */
export function checkInOf({ event, state, registration }: AccountEvent): { id: number; version: number } | null {
  return event.format === 'in_person' && (state === 'registered' || state === 'under_way') ? registration : null
}

/** one event as the account list shows it: text formatted on the server, nothing the list doesn't show */
export type AccountEventView = {
  id: number
  title: string
  /** the title's language: Arabic on an English page when the event has no English title */
  titleLang: Locale
  /** the date block: «٢٠» and «ديسمبر» */
  day: string
  month: string
  /** «٢٠ ديسمبر ٢٠٢٦» */
  date: string
  /** «٦:٠٠–٨:٠٠ م» */
  time: string
  /** for <time dateTime> */
  startsAt: string
  state: AccountEventState
  position: number | null
  recording: boolean
  /** an online event under way: links to its attendance page (A-26, spec §7.12) */
  attend: boolean
  /** the check-in QR as an <svg>, where there is one to show */
  qr: string | null
}

/**
 * Formats one event for the list in the page's language. Dates are formatted here, on the server,
 * so the browser's own date formatting can't differ from the server's when the list hydrates.
 */
export function accountEventView({ event, state, position, qr }: AccountEvent, locale: Locale): AccountEventView {
  const { title, titleLang } = eventText(event, locale)
  return {
    id: event.id,
    title,
    titleLang,
    day: formatRiyadh(event.startsAt, 'day', locale),
    month: formatRiyadh(event.startsAt, 'month', locale),
    date: formatRiyadh(event.startsAt, 'date', locale),
    time: formatRiyadhTimeRange(event.startsAt, event.endsAt, locale),
    startsAt: event.startsAt,
    state,
    position,
    recording: event.recordingUrl !== null,
    attend: event.format === 'online' && state === 'under_way',
    qr,
  }
}
