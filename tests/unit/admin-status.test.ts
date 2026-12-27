import { beforeEach, describe, expect, it, vi } from 'vitest'

/*
  dev-1 D1-15: setStatus and deleteEvent's rules against a client that records every call (no
  database; tests/db/admin-status.test.ts runs them against local Supabase in CI).
*/

type Call = { table: string; op: string; values?: Record<string, unknown>; filters: [string, unknown][]; statuses?: string[] }

const state = vi.hoisted(() => ({
  calls: [] as unknown[],
  /** the event's format; null = no such event */
  format: 'in_person' as 'in_person' | 'online' | null,
  hasLink: false,
  rows: { registered: 0, waitlisted: 0, cancelled: 0 } as Record<string, number>,
}))

function fakeDb() {
  return {
    from(table: string) {
      const call: Call = { table, op: 'select', filters: [] }
      state.calls.push(call)
      const answer = () => {
        if (table === 'registrations') {
          const statuses = call.statuses ?? Object.keys(state.rows)
          return { data: null, error: null, count: statuses.reduce((n, s) => n + (state.rows[s] ?? 0), 0) }
        }
        if (call.op === 'update' || call.op === 'delete') return { data: state.format ? [{ id: 5 }] : [], error: null }
        if (table === 'events') return { data: state.format ? { format: state.format } : null, error: null }
        return { data: state.hasLink ? { event_id: 5 } : null, error: null }
      }
      const builder = {
        select: () => builder,
        update(values: Record<string, unknown>) {
          Object.assign(call, { op: 'update', values })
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
        in(_column: string, values: string[]) {
          call.statuses = values
          return builder
        },
        maybeSingle: async () => answer(),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(answer()).then(resolve, reject),
      }
      return builder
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
import { deleteEvent, setStatus } from '@/app/admin/actions'

const writes = () => (state.calls as Call[]).filter((c) => c.op !== 'select')

beforeEach(() => {
  state.calls = []
  state.format = 'in_person'
  state.hasLink = false
  state.rows = { registered: 0, waitlisted: 0, cancelled: 0 }
  vi.mocked(revalidatePath).mockClear()
  vi.mocked(supabaseProdServer).mockClear()
})

describe('setStatus', () => {
  it('publishes an in-person event', async () => {
    expect(await setStatus(5, 'published')).toEqual({ ok: true })
    expect(writes()).toEqual([expect.objectContaining({ table: 'events', op: 'update', values: { status: 'published' }, filters: [['id', 5]] })])
  })

  it('an online event without its meeting link is not published', async () => {
    state.format = 'online'
    expect(await setStatus(5, 'published')).toEqual({ ok: false, reason: 'missing_meeting_url' })
    expect(writes()).toEqual([])
  })

  it('an online event with its meeting link is published', async () => {
    state.format = 'online'
    state.hasLink = true
    expect(await setStatus(5, 'published')).toEqual({ ok: true })
  })

  it('back to draft only with nobody registered or waiting', async () => {
    state.rows.waitlisted = 1
    expect(await setStatus(5, 'draft')).toEqual({ ok: false, reason: 'has_registrations' })
    state.rows = { registered: 1, waitlisted: 0, cancelled: 0 }
    expect(await setStatus(5, 'draft')).toEqual({ ok: false, reason: 'has_registrations' })
    expect(writes()).toEqual([])
    state.rows = { registered: 0, waitlisted: 0, cancelled: 4 }
    expect(await setStatus(5, 'draft')).toEqual({ ok: true })
    expect(writes()[0].values).toEqual({ status: 'draft' })
  })

  it('cancelling is always allowed and writes only the status', async () => {
    state.format = 'online'
    state.rows = { registered: 30, waitlisted: 5, cancelled: 2 }
    expect(await setStatus(5, 'cancelled')).toEqual({ ok: true })
    expect(writes()).toEqual([expect.objectContaining({ op: 'update', values: { status: 'cancelled' } })])
  })

  it('an event that is not there: not ok', async () => {
    state.format = null
    expect(await setStatus(5, 'cancelled')).toEqual({ ok: false })
  })

  it('anything but the three statuses or a whole id: not ok, and nothing read', async () => {
    expect(await setStatus(5, 'archived' as 'draft')).toEqual({ ok: false })
    expect(await setStatus(1.5, 'draft')).toEqual({ ok: false })
    expect(supabaseProdServer).not.toHaveBeenCalled()
  })

  it('checks the admin first', async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error('NEXT_REDIRECT'))
    await expect(setStatus(5, 'published')).rejects.toThrow('NEXT_REDIRECT')
    expect(supabaseProdServer).not.toHaveBeenCalled()
  })

  it('refreshes the public pages after a change, and only then', async () => {
    await setStatus(5, 'published')
    expect(revalidatePath).toHaveBeenCalledWith('/en/events/5')
    expect(revalidatePath).toHaveBeenCalledWith('/[locale]/departments/[slug]', 'page')
    vi.mocked(revalidatePath).mockClear()
    state.format = 'online'
    await setStatus(5, 'published')
    expect(revalidatePath).not.toHaveBeenCalled()
  })
})

describe('deleteEvent', () => {
  it('deletes an event nobody ever registered for', async () => {
    expect(await deleteEvent(5)).toEqual({ ok: true })
    expect(writes()).toEqual([expect.objectContaining({ table: 'events', op: 'delete', filters: [['id', 5]] })])
    expect(revalidatePath).toHaveBeenCalledWith('/ar/events')
  })

  it('keeps an event with any registration row, cancelled ones included', async () => {
    state.rows.cancelled = 1
    expect(await deleteEvent(5)).toEqual({ ok: false, reason: 'has_registrations' })
    expect(writes()).toEqual([])
  })

  it('checks the admin first', async () => {
    vi.mocked(requireAdmin).mockRejectedValueOnce(new Error('NEXT_REDIRECT'))
    await expect(deleteEvent(5)).rejects.toThrow('NEXT_REDIRECT')
    expect(supabaseProdServer).not.toHaveBeenCalled()
  })

  it('an event that is not there: not ok', async () => {
    state.format = null
    expect(await deleteEvent(5)).toEqual({ ok: false })
  })
})
