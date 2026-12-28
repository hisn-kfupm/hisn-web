import { describe, expect, it } from 'vitest'
import { accountEvents, accountEventView, checkInOf, type MyRegistration } from '@/lib/account/my-events'
import type { PublicEvent } from '@/lib/events/types'
import { formatRiyadh, formatRiyadhTimeRange } from '@/lib/time/riyadh'

/* dev-1 D1-16: which of the person's registrations the account page lists, how, and in what order */

const NOW = Date.parse('2026-11-29T12:00:00Z')
const hours = (n: number) => new Date(NOW + n * 3_600_000).toISOString()

function event(id: number, startsIn: number, over: Partial<PublicEvent> = {}): PublicEvent {
  return {
    id,
    title: `فعالية ${id}`,
    description: 'وصف',
    titleEn: null,
    descriptionEn: null,
    departmentCode: null,
    startsAt: hours(startsIn),
    endsAt: hours(startsIn + 2),
    format: 'in_person',
    location: 'القاعة',
    presenter: null,
    capacity: 40,
    registrationClosesAt: hours(startsIn),
    status: 'published',
    imageUrl: null,
    recordingUrl: null,
    ...over,
  }
}

// the registration's id differs from its event's, so a mix-up shows
const row = (e: PublicEvent, status: MyRegistration['status'] = 'registered'): MyRegistration => ({ id: e.id + 1000, version: 2, event: e, status })
const ids = (list: { event: PublicEvent }[]) => list.map((item) => item.event.id)
const states = (list: { state: string }[]) => list.map((item) => item.state)

describe('accountEvents', () => {
  it('before the start: registered and waitlisted, with what each can do', () => {
    const { upcoming, past } = accountEvents([row(event(1, 24)), row(event(2, 48), 'waitlisted')], NOW)
    expect(states(upcoming)).toEqual(['registered', 'waitlisted'])
    expect(past).toEqual([])
  })

  it('under way: a registration shows the event as happening; a waitlist place no longer counts', () => {
    const { upcoming, past } = accountEvents([row(event(1, -1)), row(event(2, -1), 'waitlisted')], NOW)
    expect(ids(upcoming)).toEqual([1])
    expect(states(upcoming)).toEqual(['under_way'])
    expect(past).toEqual([])
  })

  it('ended: registrations move to past; waitlist places are dropped', () => {
    const { upcoming, past } = accountEvents([row(event(1, -5)), row(event(2, -5), 'waitlisted')], NOW)
    expect(upcoming).toEqual([])
    expect(ids(past)).toEqual([1])
    expect(states(past)).toEqual(['ended'])
  })

  it('a cancelled event says so, before and after its time, and a waitlist place for it shows until then', () => {
    const cancelled = { status: 'cancelled' as const }
    const { upcoming, past } = accountEvents(
      [row(event(1, 24, cancelled)), row(event(2, 24, cancelled), 'waitlisted'), row(event(3, -5, cancelled)), row(event(4, -5, cancelled), 'waitlisted')],
      NOW,
    )
    expect(ids(upcoming)).toEqual([1, 2])
    expect(states(upcoming)).toEqual(['cancelled', 'cancelled'])
    expect(ids(past)).toEqual([3])
    expect(states(past)).toEqual(['cancelled'])
  })

  it('at the very start the event is under way; at the very end it is past', () => {
    const starting = event(1, 0)
    expect(states(accountEvents([row(starting)], NOW).upcoming)).toEqual(['under_way'])
    const ending = event(2, -2)
    expect(accountEvents([row(ending)], NOW).upcoming).toEqual([])
    expect(states(accountEvents([row(ending)], NOW).past)).toEqual(['ended'])
  })

  it('upcoming soonest first; past latest first', () => {
    const { upcoming, past } = accountEvents([row(event(1, 72)), row(event(2, 24)), row(event(3, 48)), row(event(4, -30)), row(event(5, -10)), row(event(6, -50))], NOW)
    expect(ids(upcoming)).toEqual([2, 3, 1])
    expect(ids(past)).toEqual([5, 4, 6])
  })

  it('no position yet: the loader asks for waitlist places afterwards', () => {
    const { upcoming } = accountEvents([row(event(1, 24), 'waitlisted')], NOW)
    expect(upcoming[0].position).toBeNull()
  })
})

/* A-25, spec §7.12 */
describe('checkInOf: whose QR shows', () => {
  const listed = (e: PublicEvent, status: MyRegistration['status'] = 'registered') => {
    const { upcoming, past } = accountEvents([row(e, status)], NOW)
    return [...upcoming, ...past].map(checkInOf)
  }

  it('registered for an in-person event, before it and while it is under way: the registration and its version', () => {
    expect(listed(event(1, 24))).toEqual([{ id: 1001, version: 2 }])
    expect(listed(event(1, -1))).toEqual([{ id: 1001, version: 2 }])
  })

  it('nobody else: online, waitlisted, ended or cancelled', () => {
    expect(listed(event(1, 24, { format: 'online' }))).toEqual([null])
    expect(listed(event(1, -1, { format: 'online' }))).toEqual([null])
    expect(listed(event(1, 24), 'waitlisted')).toEqual([null])
    expect(listed(event(1, -2))).toEqual([null])
    expect(listed(event(1, 24, { status: 'cancelled' }))).toEqual([null])
  })
})

describe('accountEventView', () => {
  const item = {
    event: event(9, 24, { titleEn: 'Meet the industry', recordingUrl: null }),
    state: 'waitlisted' as const,
    position: 4,
    registration: { id: 1009, version: 1 },
    qr: null,
  }

  it('formats the date and time in Riyadh time, in the page’s language', () => {
    const view = accountEventView(item, 'ar')
    expect(view.date).toBe(formatRiyadh(item.event.startsAt, 'date', 'ar'))
    expect(view.time).toBe(formatRiyadhTimeRange(item.event.startsAt, item.event.endsAt, 'ar'))
    expect(view.day).toBe(formatRiyadh(item.event.startsAt, 'day', 'ar'))
    expect(view.month).toBe(formatRiyadh(item.event.startsAt, 'month', 'ar'))
    expect(view.startsAt).toBe(item.event.startsAt)
    expect(accountEventView(item, 'en').date).toBe(formatRiyadh(item.event.startsAt, 'date', 'en'))
  })

  it('takes the title in the page’s language, falling back to the Arabic', () => {
    expect(accountEventView(item, 'en')).toMatchObject({ title: 'Meet the industry', titleLang: 'en' })
    expect(accountEventView(item, 'ar')).toMatchObject({ title: 'فعالية 9', titleLang: 'ar' })
    const arabicOnly = { ...item, event: { ...item.event, titleEn: null } }
    expect(accountEventView(arabicOnly, 'en')).toMatchObject({ title: 'فعالية 9', titleLang: 'ar' })
  })

  it('keeps the id, state and place, and says whether there is a recording', () => {
    expect(accountEventView(item, 'ar')).toMatchObject({ id: 9, state: 'waitlisted', position: 4, recording: false })
    const recorded = { ...item, event: { ...item.event, recordingUrl: 'https://youtu.be/abc' } }
    expect(accountEventView(recorded, 'ar').recording).toBe(true)
  })

  it('links to the attendance page only while a registered online event runs (A-26)', () => {
    const online = { ...item.event, format: 'online' as const }
    expect(accountEventView({ ...item, event: online, state: 'under_way' }, 'ar').attend).toBe(true)
    for (const state of ['registered', 'waitlisted', 'cancelled', 'ended'] as const) expect(accountEventView({ ...item, event: online, state }, 'ar').attend, state).toBe(false)
    expect(accountEventView({ ...item, event: { ...online, format: 'in_person' }, state: 'under_way' }, 'ar').attend).toBe(false)
  })

  it('passes only what the list shows: no description, place, meeting details or registration id', () => {
    expect(Object.keys(accountEventView(item, 'ar')).sort()).toEqual(['attend', 'date', 'day', 'id', 'month', 'position', 'qr', 'recording', 'startsAt', 'state', 'time', 'title', 'titleLang'])
  })
})
