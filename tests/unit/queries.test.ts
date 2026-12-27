import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
  dev-1 D1-8: the row → PublicEvent mapping every public query shares, and the columns they ask for.
  The queries' own rules (published only, order, limits, departments) run against the seed in
  tests/db/queries.test.ts; here a stand-in client records each select and answers with rows that
  carry a meeting link, which must never come out.
*/
const db = vi.hoisted(() => ({ selects: [] as string[], rows: [] as Record<string, unknown>[] }))
vi.mock('@/lib/db/prod-public', () => ({
  supabaseProdPublic: () => ({
    from: () => {
      const query = {
        select: (columns: string) => (db.selects.push(columns), query),
        eq: () => query,
        gt: () => query,
        lt: () => query,
        gte: () => query,
        not: () => query,
        in: () => query,
        order: () => query,
        limit: () => query,
        then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: db.rows, error: null }).then(resolve),
      }
      return query
    },
  }),
}))

import { eventsInMonth, getPublicEvent, latestRecordings, PUBLIC_EVENT_COLUMNS, toPublicEvent, upcomingEvents } from '@/lib/events/queries'

const row = {
  id: 7,
  title: 'ت',
  description: 'و',
  title_en: null,
  description_en: null,
  department_code: 'SECTOR_AWARENESS',
  starts_at: '2026-11-20T15:00:00Z',
  ends_at: '2026-11-20T17:00:00Z',
  format: 'online',
  location: null,
  presenter: 'Ali',
  capacity: 30,
  registration_closes_at: '2026-11-20T15:00:00Z',
  status: 'published',
  image_url: null,
  recording_url: null,
  meeting_url: 'https://meet.example/secret',
}

beforeEach(() => {
  db.selects = []
  db.rows = [row]
})

describe('toPublicEvent', () => {
  it('maps snake_case columns to camelCase fields', () => {
    expect(toPublicEvent(row)).toEqual({
      id: 7,
      title: 'ت',
      description: 'و',
      titleEn: null,
      descriptionEn: null,
      departmentCode: 'SECTOR_AWARENESS',
      startsAt: '2026-11-20T15:00:00Z',
      endsAt: '2026-11-20T17:00:00Z',
      format: 'online',
      location: null,
      presenter: 'Ali',
      capacity: 30,
      registrationClosesAt: '2026-11-20T15:00:00Z',
      status: 'published',
      imageUrl: null,
      recordingUrl: null,
    })
  })

  it('copies the optional English title and description, and null where a row has none', () => {
    expect(toPublicEvent({ ...row, title_en: 'Drone Day', description_en: 'About drones' })).toMatchObject({
      title: 'ت',
      titleEn: 'Drone Day',
      descriptionEn: 'About drones',
    })
    expect(toPublicEvent({ ...row, title_en: null, description_en: null })).toMatchObject({ titleEn: null, descriptionEn: null })
  })

  it('treats English text that is only blanks as none, so /en falls back to the Arabic', () => {
    expect(toPublicEvent({ ...row, title_en: '   ', description_en: '' })).toMatchObject({ titleEn: null, descriptionEn: null })
  })

  it('drops columns outside the public list, such as meeting_url', () => {
    expect(JSON.stringify(toPublicEvent(row))).not.toContain('secret')
  })

  it('never exposes meeting_url, with the English columns filled in too', () => {
    const event = toPublicEvent({ ...row, title_en: 'Drone Day', description_en: 'About drones' })
    expect(Object.keys(event)).not.toContain('meeting_url')
    expect(Object.keys(event)).not.toContain('meetingUrl')
    expect(JSON.stringify(event)).not.toContain('secret')
  })

  it('PUBLIC_EVENT_COLUMNS is exactly the public fields, in snake_case, English text included', () => {
    expect(PUBLIC_EVENT_COLUMNS).toBe(
      'id,title,description,title_en,description_en,department_code,starts_at,ends_at,format,location,presenter,capacity,registration_closes_at,status,image_url,recording_url',
    )
    expect(PUBLIC_EVENT_COLUMNS).not.toContain('meeting')
  })
})

describe('the public queries', () => {
  it('ask only for PUBLIC_EVENT_COLUMNS and never pass on meeting_url, whatever comes back', async () => {
    const results = [
      ...(await upcomingEvents({ limit: 3 })),
      ...(await latestRecordings({ limit: 3 })),
      ...(await eventsInMonth('2026-11')),
      await getPublicEvent(7),
    ]
    expect(db.selects).toEqual([PUBLIC_EVENT_COLUMNS, PUBLIC_EVENT_COLUMNS, PUBLIC_EVENT_COLUMNS, PUBLIC_EVENT_COLUMNS])
    expect(results).toHaveLength(4)
    for (const event of results) {
      expect(Object.keys(event!)).not.toContain('meeting_url')
      expect(JSON.stringify(event)).not.toContain('secret')
    }
  })
})
