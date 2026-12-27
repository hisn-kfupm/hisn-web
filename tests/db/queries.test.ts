import { existsSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { departments } from '@/lib/data/labels'
import { eventExists, eventsInMonth, getPublicEvent, latestRecordings, publicEventIds, upcomingEvents } from '@/lib/events/queries'
import { getSeatsLeft, seatsTaken } from '@/lib/events/seats'
import { SEED } from '@/tests/fixtures/seed'

// the public client reads the two public values from the environment; `npm run env:local` writes them
if (existsSync('.env.local')) process.loadEnvFile('.env.local')

/* dev-1 D1-8, against the seed (supabase start, npm run db:reset, npm run env:local) */
describe('public event queries', () => {
  it('upcomingEvents: at most the limit, published, not started yet', async () => {
    const events = await upcomingEvents({ limit: 3 })
    expect(events.length).toBeLessThanOrEqual(3)
    for (const e of events) {
      expect(e.status).toBe('published')
      expect(new Date(e.startsAt).getTime()).toBeGreaterThan(Date.now())
    }
  })

  it('never lists a draft', async () => {
    expect((await upcomingEvents({ limit: 100 })).map((e) => e.id)).not.toContain(SEED.events.draft)
  })

  it('filters by department', async () => {
    const code = departments[0].code
    const events = await upcomingEvents({ limit: 100, departmentCode: code })
    expect(events.length).toBeGreaterThan(0)
    for (const e of events) expect(e.departmentCode).toBe(code)
  })

  it('returns the English columns and never the meeting link', async () => {
    const [first] = await upcomingEvents({ limit: 1 })
    const keys = Object.keys(first)
    expect(keys).toContain('titleEn')
    expect(keys).toContain('descriptionEn')
    expect(keys).not.toContain('meetingUrl')
    expect(keys).not.toContain('meeting_url')
  })

  it('latestRecordings: ended, with a recording', async () => {
    const recordings = await latestRecordings({ limit: 100 })
    for (const e of recordings) {
      expect(e.recordingUrl).not.toBeNull()
      expect(new Date(e.endsAt).getTime()).toBeLessThan(Date.now())
    }
    const ids = recordings.map((e) => e.id)
    expect(ids).toContain(SEED.events.pastWithRecording)
    expect(ids).not.toContain(SEED.events.pastNoRecording)
  })

  it('getPublicEvent: null for a draft, the event for a cancelled one', async () => {
    expect(await getPublicEvent(SEED.events.draft)).toBeNull()
    expect((await getPublicEvent(SEED.events.cancelled))?.status).toBe('cancelled')
  })

  it('eventExists follows the same rule, for the proxy’s real 404s', async () => {
    expect(await eventExists(SEED.events.open)).toBe(true)
    expect(await eventExists(SEED.events.cancelled)).toBe(true)
    expect(await eventExists(SEED.events.draft)).toBe(false)
    expect(await eventExists(999999)).toBe(false)
  })

  it('publicEventIds: published and cancelled, never a draft', async () => {
    const ids = await publicEventIds()
    expect(ids).toContain(SEED.events.open)
    expect(ids).toContain(SEED.events.cancelled)
    expect(ids).not.toContain(SEED.events.draft)
  })

  it('eventsInMonth: the month of an open event includes it, and no draft', async () => {
    const open = await getPublicEvent(SEED.events.open)
    const month = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Riyadh', year: 'numeric', month: '2-digit' }).format(new Date(open!.startsAt))
    const ids = (await eventsInMonth(month)).map((e) => e.id)
    expect(ids).toContain(SEED.events.open)
    expect(ids).not.toContain(SEED.events.draft)
  })
})

describe('seats (rpc seats_left)', () => {
  it('a full event has no seats left; an open one has some', async () => {
    expect(await getSeatsLeft(SEED.events.fullWithWaitlist)).toBe(0)
    expect(await getSeatsLeft(SEED.events.open)).toBeGreaterThan(0)
  })

  it('seatsTaken counts registrations for events with a capacity', async () => {
    const taken = await seatsTaken([SEED.events.fullWithWaitlist, SEED.events.unlimited])
    expect(taken.get(SEED.events.fullWithWaitlist)).toBeGreaterThan(0)
    expect(taken.has(SEED.events.unlimited)).toBe(false)
  })
})
