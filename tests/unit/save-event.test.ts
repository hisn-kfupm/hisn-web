import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { EventInput } from '@/lib/admin/event-schema'

/*
  dev-1 D1-14: saveEvent's steps, in order, against a client that records every call (no database;
  tests/db/save-event.test.ts runs the same action against local Supabase in CI).
*/

type Call = { table: string; op: 'select' | 'insert' | 'update' | 'upsert' | 'delete'; values?: Record<string, unknown>; columns?: string; filters: [string, unknown][] }

const state = vi.hoisted(() => ({
  calls: [] as unknown[],
  rpc: [] as [string, Record<string, unknown>][],
  /** the row an update reads first; null = the event is gone */
  current: null as null | Record<string, unknown>,
  meetingUrl: null as string | null,
  registered: 0,
  failOn: null as null | string,
}))

function fakeDb() {
  return {
    from(table: string) {
      const call: Call = { table, op: 'select', filters: [] }
      state.calls.push(call)
      const answer = () => {
        if (state.failOn === `${table}.${call.op}`) return { data: null, error: { message: 'boom' }, count: null }
        if (call.op === 'insert') return { data: { id: 77 }, error: null }
        if (call.op !== 'select') return { data: null, error: null }
        if (table === 'events') return { data: state.current, error: null }
        if (table === 'event_private') return { data: state.meetingUrl ? { meeting_url: state.meetingUrl } : null, error: null }
        return { data: null, error: null, count: state.registered }
      }
      const builder = {
        select(columns: string) {
          if (call.op === 'select') call.columns = columns
          return builder
        },
        insert(values: Record<string, unknown>) {
          Object.assign(call, { op: 'insert', values })
          return builder
        },
        update(values: Record<string, unknown>) {
          Object.assign(call, { op: 'update', values })
          return builder
        },
        upsert(values: Record<string, unknown>) {
          Object.assign(call, { op: 'upsert', values })
          return builder
        },
        delete() {
          call.op = 'delete'
          return builder
        },
        eq(column: string, value: unknown) {
          call.filters.push([column, value])
          return builder
        },
        single: async () => answer(),
        maybeSingle: async () => answer(),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(answer()).then(resolve, reject),
      }
      return builder
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      state.rpc.push([name, args])
      return { data: [], error: state.failOn === 'rpc' ? { message: 'boom' } : null }
    },
  }
}

// app/admin/actions.ts also holds the notice actions (D2-15), whose email code imports 'server-only'
vi.mock('server-only', () => ({}))
vi.mock('@/lib/admin/require-admin', () => ({ requireAdmin: vi.fn(async () => ({ userId: 'admin-1' })) }))
vi.mock('@/lib/db/prod', () => ({ supabaseProdServer: vi.fn(async () => fakeDb()) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))

import { revalidatePath } from 'next/cache'
import { requireAdmin } from '@/lib/admin/require-admin'
import { supabaseProdServer } from '@/lib/db/prod'
import { saveEvent } from '@/app/admin/actions'

const calls = () => state.calls as Call[]
const writes = () => calls().filter((c) => c.op !== 'select')

const input: EventInput = {
  title: 'يوم الطائرات المسيّرة',
  description: 'لقاء مع مهندسي الأنظمة غير المأهولة.',
  titleEn: '',
  descriptionEn: null,
  departmentCode: 'SYSTEMS_INTEGRATION',
  startsAtLocal: '2026-12-01T18:00',
  endsAtLocal: '2026-12-01T20:00',
  format: 'in_person',
  location: 'مبنى ٢٢، القاعة ١',
  meetingUrl: null,
  presenter: 'م. سارة',
  capacity: 40,
  registrationClosesAtLocal: null,
  imageUrl: null,
  recordingUrl: null,
}

/** the row as the database holds it before an update: the same event as `input` */
const stored = {
  capacity: 40,
  starts_at: '2026-12-01T15:00:00+00:00',
  ends_at: '2026-12-01T17:00:00+00:00',
  location: 'مبنى ٢٢، القاعة ١',
  format: 'in_person',
}

beforeEach(() => {
  state.calls = []
  state.rpc = []
  state.current = { ...stored }
  state.meetingUrl = null
  state.registered = 0
  state.failOn = null
  vi.mocked(revalidatePath).mockClear()
  vi.mocked(requireAdmin).mockClear()
})

describe('saveEvent: create', () => {
  it('inserts every column, capacity included, with Riyadh wall time stored as UTC and empty English as null', async () => {
    expect(await saveEvent(input)).toEqual({ ok: true, id: 77 })
    expect(writes()).toHaveLength(2)
    expect(writes()[0]).toMatchObject({ table: 'events', op: 'insert' })
    expect(writes()[0].values).toEqual({
      title: 'يوم الطائرات المسيّرة',
      description: 'لقاء مع مهندسي الأنظمة غير المأهولة.',
      title_en: null,
      description_en: null,
      department_code: 'SYSTEMS_INTEGRATION',
      starts_at: '2026-12-01T15:00:00.000Z',
      ends_at: '2026-12-01T17:00:00.000Z',
      registration_closes_at: '2026-12-01T15:00:00.000Z',
      format: 'in_person',
      location: 'مبنى ٢٢، القاعة ١',
      presenter: 'م. سارة',
      capacity: 40,
      image_url: null,
      recording_url: null,
    })
    expect(state.rpc).toEqual([])
  })

  it('never sets the status: a new event is a draft until it is published', async () => {
    await saveEvent(input)
    expect(writes()[0].values).not.toHaveProperty('status')
  })

  it('online: writes the meeting link to event_private, not to events', async () => {
    await saveEvent({ ...input, format: 'online', location: null, meetingUrl: 'https://meet.example/drones' })
    expect(writes()[0].values).not.toHaveProperty('meeting_url')
    expect(writes()[1]).toMatchObject({ table: 'event_private', op: 'upsert', values: { event_id: 77, meeting_url: 'https://meet.example/drones' } })
  })

  it('in person: removes any event_private row', async () => {
    await saveEvent(input)
    expect(writes()[1]).toMatchObject({ table: 'event_private', op: 'delete', filters: [['event_id', 77]] })
  })

  it('an explicit registration close is kept', async () => {
    await saveEvent({ ...input, registrationClosesAtLocal: '2026-11-30T23:59' })
    expect(writes()[0].values?.registration_closes_at).toBe('2026-11-30T20:59:00.000Z')
  })

  it('removes the new event again when its meeting link could not be saved', async () => {
    state.failOn = 'event_private.upsert'
    await expect(saveEvent({ ...input, format: 'online', meetingUrl: 'https://meet.example/drones' })).rejects.toThrow()
    expect(writes().at(-1)).toMatchObject({ table: 'events', op: 'delete', filters: [['id', 77]] })
  })
})

describe('saveEvent: update', () => {
  const edit = { ...input, id: 5 }

  it('reads the current row first, then writes every column except capacity', async () => {
    expect(await saveEvent(edit)).toEqual({ ok: true, id: 5 })
    const first = calls().findIndex((c) => c.table === 'events')
    expect(calls()[first]).toMatchObject({ op: 'select', filters: [['id', 5]] })
    const update = writes()[0]
    expect(update).toMatchObject({ table: 'events', op: 'update', filters: [['id', 5]] })
    expect(update.values).not.toHaveProperty('capacity')
    expect(update.values).toMatchObject({ title: input.title, title_en: null, description_en: null, starts_at: '2026-12-01T15:00:00.000Z' })
    expect(calls().indexOf(update)).toBeGreaterThan(first)
  })

  it('same capacity: no set_event_capacity call', async () => {
    await saveEvent({ ...edit, title: 'عنوان آخر' })
    expect(state.rpc).toEqual([])
  })

  it('a new capacity goes through set_event_capacity, which promotes the waitlist', async () => {
    await saveEvent({ ...edit, capacity: 60 })
    expect(state.rpc).toEqual([['set_event_capacity', { p_event_id: 5, p_capacity: 60 }]])
  })

  it('no limit before or after counts as a change too', async () => {
    await saveEvent({ ...edit, capacity: null })
    expect(state.rpc).toEqual([['set_event_capacity', { p_event_id: 5, p_capacity: null }]])
    state.rpc = []
    state.current = { ...stored, capacity: null }
    await saveEvent({ ...edit, capacity: 10 })
    expect(state.rpc).toEqual([['set_event_capacity', { p_event_id: 5, p_capacity: 10 }]])
  })

  it('warns when the new capacity is below the people registered', async () => {
    state.registered = 30
    expect(await saveEvent({ ...edit, capacity: 20 })).toEqual({ ok: true, id: 5, capacityWarning: { registered: 30, capacity: 20 } })
  })

  it('lists what changed for people already registered: time, location, format, meeting link', async () => {
    state.registered = 3
    const moved = await saveEvent({ ...edit, startsAtLocal: '2026-12-01T19:00', location: 'مبنى ٥٩' })
    expect(moved).toEqual({ ok: true, id: 5, changedFieldsWithRegistrants: ['time', 'location'] })

    state.meetingUrl = 'https://meet.example/old'
    state.current = { ...stored, format: 'online' }
    const online = await saveEvent({ ...edit, format: 'online', meetingUrl: 'https://meet.example/new' })
    expect(online).toEqual({ ok: true, id: 5, changedFieldsWithRegistrants: ['meeting_url'] })

    const inPerson = await saveEvent(edit)
    expect(inPerson).toEqual({ ok: true, id: 5, changedFieldsWithRegistrants: ['format', 'meeting_url'] })
  })

  it('the same changes with nobody registered: nothing to report', async () => {
    expect(await saveEvent({ ...edit, startsAtLocal: '2026-12-01T19:00', location: 'مبنى ٥٩' })).toEqual({ ok: true, id: 5 })
  })

  it('an end time that moves is a time change too', async () => {
    state.registered = 1
    expect(await saveEvent({ ...edit, endsAtLocal: '2026-12-01T21:00' })).toMatchObject({ changedFieldsWithRegistrants: ['time'] })
  })

  it('seconds stored by SQL are not a time change: the form edits to the minute', async () => {
    state.registered = 1
    state.current = { ...stored, starts_at: '2026-12-01T15:00:42.5+00:00' }
    expect(await saveEvent(edit)).toEqual({ ok: true, id: 5 })
  })

  it('an event that no longer exists: an error for the form and nothing written', async () => {
    state.current = null
    expect(await saveEvent(edit)).toEqual({ ok: false, errors: { form: 'admin.error.notFound' } })
    expect(writes()).toEqual([])
  })

  it('a database error stops the save', async () => {
    state.failOn = 'events.update'
    await expect(saveEvent(edit)).rejects.toThrow(/boom/)
    expect(state.rpc).toEqual([])
  })
})

describe('saveEvent: guard, validation and pages', () => {
  it('checks the admin first: when requireAdmin redirects, nothing is read or written', async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error('NEXT_REDIRECT'))
    vi.mocked(supabaseProdServer).mockClear()
    await expect(saveEvent(input)).rejects.toThrow('NEXT_REDIRECT')
    expect(supabaseProdServer).not.toHaveBeenCalled()
  })

  it('an invalid input: the errors by field, and no database call', async () => {
    vi.mocked(supabaseProdServer).mockClear()
    expect(await saveEvent({ ...input, endsAtLocal: '2026-12-01T17:00' })).toEqual({ ok: false, errors: { endsAtLocal: 'admin.error.endsAt' } })
    expect(supabaseProdServer).not.toHaveBeenCalled()
  })

  it('refreshes the public pages that show events, in both languages', async () => {
    await saveEvent({ ...input, id: 5 })
    const paths = vi.mocked(revalidatePath).mock.calls
    for (const l of ['ar', 'en']) {
      for (const path of [`/${l}`, `/${l}/events`, `/${l}/events/5`, `/${l}/library`]) expect(paths).toContainEqual([path])
    }
    expect(paths).toContainEqual(['/[locale]/departments/[slug]', 'page'])
  })

  it('nothing is refreshed when nothing was saved', async () => {
    await saveEvent({ ...input, capacity: 0 })
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})
