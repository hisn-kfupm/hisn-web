// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AccountEvent } from '@/lib/account/my-events'
import { PUBLIC_EVENT_COLUMNS } from '@/lib/events/rows'

vi.mock('server-only', () => ({}))

/*
  dev-1 D1-16: loading the account through the person's own session. The stand-in client records
  each query and answers per table. Row-level security shows an admin every profile and
  registration (A-4), so every query must ask for the person's own rows by id.
*/
type Call = { table: string; select?: string; filters: unknown[][]; single: boolean }

const db = vi.hoisted(() => ({
  calls: [] as Call[],
  data: {} as Record<string, unknown>,
  errors: {} as Record<string, unknown>,
}))

vi.mock('@/lib/db/prod', () => ({
  supabaseProdServer: async () => ({
    from(table: string) {
      const call: Call = { table, filters: [], single: false }
      db.calls.push(call)
      const result = () => ({ data: db.data[table] ?? null, error: db.errors[table] ?? null })
      const query = {
        select: (columns: string) => ((call.select = columns), query),
        eq: (column: string, value: unknown) => (call.filters.push(['eq', column, value]), query),
        in: (column: string, values: unknown[]) => (call.filters.push(['in', column, values]), query),
        maybeSingle: async () => ((call.single = true), result()),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject),
      }
      return query
    },
    rpc: async (name: string) => {
      db.calls.push({ table: `rpc ${name}`, filters: [], single: false })
      return { data: db.data[name] ?? null, error: db.errors[name] ?? null }
    },
  }),
}))

const positions = vi.hoisted(() => ({ byEvent: {} as Record<number, number | null>, asked: [] as number[] }))
vi.mock('@/lib/events/mine', () => ({
  myWaitlistPosition: async (eventId: number) => {
    positions.asked.push(eventId)
    return positions.byEvent[eventId] ?? null
  },
}))

// the QR is tested in tests/unit/qr.test.ts; here only which token goes into it
vi.mock('@/lib/attendance/qr', () => ({ qrSvg: async (text: string) => `<svg>${text}</svg>` }))
vi.mock('@/lib/tokens/sign', () => ({ signToken: (payload: unknown) => JSON.stringify(payload) }))

const { loadAccount, loadProfileAndTalent, withCheckInQrs, withWaitlistPositions } = await import('@/lib/account/queries')

const USER = '00000000-0000-4000-8000-000000000001'

const PROFILE_ROW = {
  email: 'sara@example.com',
  full_name_ar: 'سارة العتيبي',
  major_code: 'SWE',
  major_other: null,
  academic_level_code: 'BACHELOR',
  gender: 'female',
  announcements_opt_in: true,
  locale: 'en',
}

function eventRow(id: number, over: Record<string, unknown> = {}) {
  return {
    id,
    title: `فعالية ${id}`,
    description: 'وصف',
    title_en: null,
    description_en: null,
    department_code: null,
    starts_at: '2026-12-20T15:00:00+00:00',
    ends_at: '2026-12-20T17:00:00+00:00',
    format: 'in_person',
    location: 'القاعة',
    presenter: null,
    capacity: 40,
    registration_closes_at: '2026-12-20T15:00:00+00:00',
    status: 'published',
    image_url: null,
    recording_url: null,
    ...over,
  }
}

const callFor = (table: string) => db.calls.find((call) => call.table === table)

beforeEach(() => {
  db.calls = []
  db.data = { profiles: PROFILE_ROW, registrations: [], talent_submission_log: null }
  db.errors = {}
  positions.byEvent = {}
  positions.asked = []
})

describe('loadAccount', () => {
  it('reads the profile, the registrations and the talent log by the person’s own id', async () => {
    await loadAccount(USER)
    expect(callFor('profiles')).toMatchObject({ filters: [['eq', 'id', USER]], single: true })
    expect(callFor('registrations')?.filters).toEqual([
      ['eq', 'user_id', USER],
      ['in', 'status', ['registered', 'waitlisted']],
    ])
    expect(callFor('talent_submission_log')).toMatchObject({ select: 'submitted_at,withdrawn_at', filters: [['eq', 'user_id', USER]], single: true })
  })

  it('never reads talent answers or anything from the talent database', async () => {
    await loadAccount(USER)
    expect(db.calls.map((call) => call.table).sort()).toEqual(['profiles', 'registrations', 'talent_submission_log'])
  })

  it('gives the profile with its email and email language', async () => {
    const { profile } = await loadAccount(USER)
    expect(profile).toEqual({ ...PROFILE_ROW })
    expect(callFor('profiles')?.select).toBe('email,full_name_ar,major_code,major_other,academic_level_code,gender,announcements_opt_in,locale')
  })

  it('no profile yet: null', async () => {
    db.data.profiles = null
    expect((await loadAccount(USER)).profile).toBeNull()
  })

  it('takes each registration’s event with the public columns only, and skips events the person can no longer see', async () => {
    db.data.registrations = [
      { id: 501, registration_version: 1, status: 'registered', events: eventRow(1) },
      { id: 502, registration_version: 3, status: 'waitlisted', events: eventRow(2, { title_en: 'Workshop' }) },
      // a draft (unpublished after the registration): row-level security hides the event
      { id: 503, registration_version: 1, status: 'registered', events: null },
    ]
    const { registrations } = await loadAccount(USER)
    expect(callFor('registrations')?.select).toBe(`id,registration_version,status,events(${PUBLIC_EVENT_COLUMNS})`)
    expect(registrations.map((r) => [r.id, r.version, r.event.id, r.status])).toEqual([
      [501, 1, 1, 'registered'],
      [502, 3, 2, 'waitlisted'],
    ])
    expect(registrations[1].event.titleEn).toBe('Workshop')
    expect(registrations[0].event).not.toHaveProperty('meeting_url')
  })

  it('gives the talent log row as it is, or null', async () => {
    expect((await loadAccount(USER)).talent).toBeNull()
    db.data.talent_submission_log = { submitted_at: '2026-11-20T10:00:00+00:00', withdrawn_at: null }
    expect((await loadAccount(USER)).talent).toEqual({ submitted_at: '2026-11-20T10:00:00+00:00', withdrawn_at: null })
  })

  it.each(['profiles', 'registrations', 'talent_submission_log'])('a failed read of %s throws rather than showing an empty account', async (table) => {
    db.errors[table] = { code: '500', message: 'boom' }
    await expect(loadAccount(USER)).rejects.toThrow(/boom/)
  })
})

describe('loadProfileAndTalent (the talent page, A-28)', () => {
  it('reads only the person’s own profile and log row, and whether they attended', async () => {
    db.data.talent_submission_log = { submitted_at: '2026-11-20T10:00:00+00:00', withdrawn_at: null }
    db.data.has_attended = true
    expect(await loadProfileAndTalent(USER)).toEqual({ profile: PROFILE_ROW, talent: { submitted_at: '2026-11-20T10:00:00+00:00', withdrawn_at: null }, attended: true })
    expect(db.calls.map((call) => call.table).sort()).toEqual(['profiles', 'rpc has_attended', 'talent_submission_log'])
    expect(callFor('profiles')).toMatchObject({ filters: [['eq', 'id', USER]], single: true })
    expect(callFor('talent_submission_log')).toMatchObject({ select: 'submitted_at,withdrawn_at', filters: [['eq', 'user_id', USER]], single: true })
  })

  it('no profile yet: null; anything but true is not attended', async () => {
    db.data.profiles = null
    expect(await loadProfileAndTalent(USER)).toEqual({ profile: null, talent: null, attended: false })
  })

  it.each(['profiles', 'talent_submission_log', 'has_attended'])('a failed %s read throws, and is never read as attended', async (what) => {
    db.data.has_attended = true
    db.errors[what] = { code: '500', message: 'boom' }
    await expect(loadProfileAndTalent(USER)).rejects.toThrow(/boom/)
  })
})

describe('withWaitlistPositions', () => {
  it('asks for the place of each waitlisted event, and only those', async () => {
    positions.byEvent = { 2: 3 }
    const base = { event: { id: 0 } as never, position: null, registration: { id: 0, version: 1 }, qr: null }
    const items = [
      { ...base, event: { id: 1 } as never, state: 'registered' as const },
      { ...base, event: { id: 2 } as never, state: 'waitlisted' as const },
      { ...base, event: { id: 3 } as never, state: 'cancelled' as const },
    ]
    const withPlaces = await withWaitlistPositions(items)
    expect(positions.asked).toEqual([2])
    expect(withPlaces.map((item) => item.position)).toEqual([null, 3, null])
  })
})

/* A-25, spec §7.12 */
describe('withCheckInQrs', () => {
  const item = (state: AccountEvent['state'], format: 'in_person' | 'online' = 'in_person'): AccountEvent => ({
    event: { id: 1, format } as AccountEvent['event'],
    state,
    position: null,
    registration: { id: 501, version: 3 },
    qr: null,
  })

  it('gives each in-person registration its own QR: the registration id and version, and nothing else', async () => {
    const items = await withCheckInQrs([item('registered'), item('under_way')])
    const svg = '<svg>{"kind":"checkin","sub":"501","ver":3}</svg>'
    expect(items.map((i) => i.qr)).toEqual([svg, svg])
  })

  it('gives none to an online, waitlisted, cancelled or ended one', async () => {
    const items = await withCheckInQrs([item('registered', 'online'), item('waitlisted'), item('cancelled'), item('ended')])
    expect(items.map((i) => i.qr)).toEqual([null, null, null, null])
  })
})
