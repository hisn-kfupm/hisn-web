import type { PublicEvent } from '@/lib/events/types'
import { monthRangeUtc } from '@/lib/events/month'
import { PUBLIC_EVENT_COLUMNS, toPublicEvent } from '@/lib/events/rows'
import { standInRows, type EventRow } from '@/tests/fixtures/stand-in'

/*
  lib/events/queries.ts for unit tests, which have no database: the same functions over the
  stand-in rows (lib/events/stand-in.ts), filtered by the same rules the real queries use. Use:
    vi.mock('@/lib/events/queries', () => import('@/tests/fixtures/event-queries'))
  The real queries are tested against the seed in tests/db/queries.test.ts.
*/

export { PUBLIC_EVENT_COLUMNS, toPublicEvent }

type ListOptions = { limit: number; departmentCode?: string }
const inDepartment = (code?: string) => (r: EventRow) => code === undefined || r.department_code === code
const isPublic = (r: EventRow) => r.status === 'published' || r.status === 'cancelled'

export async function upcomingEvents({ limit, departmentCode }: ListOptions): Promise<PublicEvent[]> {
  const now = Date.now()
  return standInRows(now)
    .filter((r) => r.status === 'published' && Date.parse(r.starts_at) > now)
    .filter(inDepartment(departmentCode))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, limit)
    .map(toPublicEvent)
}

export async function latestRecordings({ limit, departmentCode }: ListOptions): Promise<PublicEvent[]> {
  const now = Date.now()
  return standInRows(now)
    .filter((r) => r.status === 'published' && Date.parse(r.ends_at) < now && r.recording_url !== null)
    .filter(inDepartment(departmentCode))
    .sort((a, b) => Date.parse(b.ends_at) - Date.parse(a.ends_at))
    .slice(0, limit)
    .map(toPublicEvent)
}

export async function getPublicEvent(id: number): Promise<PublicEvent | null> {
  const row = standInRows().find((r) => r.id === id && isPublic(r))
  return row ? toPublicEvent(row) : null
}

export async function eventExists(id: number): Promise<boolean> {
  return (await getPublicEvent(id)) !== null
}

export async function onlineEventExists(id: number): Promise<boolean> {
  return (await getPublicEvent(id))?.format === 'online'
}

export async function publicEventIds(): Promise<number[]> {
  return standInRows().filter(isPublic).map((r) => r.id)
}

export async function eventsInMonth(month: string): Promise<PublicEvent[]> {
  const { from, to } = monthRangeUtc(month)
  const [start, end] = [Date.parse(from), Date.parse(to)]
  return standInRows(Date.now())
    .filter(isPublic)
    .filter((r) => Date.parse(r.starts_at) >= start && Date.parse(r.starts_at) < end)
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .map(toPublicEvent)
}
