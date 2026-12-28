import type { PublicEvent } from './types'
import { monthRangeUtc } from './month'
import { PUBLIC_EVENT_COLUMNS, toPublicEvent } from './rows'
import { supabaseProdPublic } from '@/lib/db/prod-public'

export { PUBLIC_EVENT_COLUMNS, toPublicEvent }

/*
  Read queries for public events (dev-1 D1-8), through the anon client (lib/db/prod-public.ts):
  no cookies, so the homepage can cache them with 'use cache', and row-level security shows only
  published and cancelled events. Without a database (CI's `next build`) every list is empty and
  every lookup finds nothing.
*/

type ListOptions = { limit: number; departmentCode?: string }
type Rows = { data: unknown; error: { message: string; code?: string } | null }

/** the rows of a query, or a thrown error: a page must not quietly show no events on a failure */
function rows({ data, error }: Rows, what: string): Record<string, unknown>[] {
  if (error) throw new Error(`${what} failed: ${error.code ?? ''} ${error.message}`.trim())
  return (data as Record<string, unknown>[] | null) ?? []
}

/** Published events that haven't started, soonest first. */
export async function upcomingEvents({ limit, departmentCode }: ListOptions): Promise<PublicEvent[]> {
  const db = supabaseProdPublic()
  if (!db) return []
  let query = db.from('events').select(PUBLIC_EVENT_COLUMNS).eq('status', 'published').gt('starts_at', new Date().toISOString())
  if (departmentCode) query = query.eq('department_code', departmentCode)
  return rows(await query.order('starts_at', { ascending: true }).limit(limit), 'upcomingEvents').map(toPublicEvent)
}

/** Published events that have ended and have a recording, newest first. */
export async function latestRecordings({ limit, departmentCode }: ListOptions): Promise<PublicEvent[]> {
  const db = supabaseProdPublic()
  if (!db) return []
  let query = db
    .from('events')
    .select(PUBLIC_EVENT_COLUMNS)
    .eq('status', 'published')
    .lt('ends_at', new Date().toISOString())
    .not('recording_url', 'is', null)
  if (departmentCode) query = query.eq('department_code', departmentCode)
  return rows(await query.order('ends_at', { ascending: false }).limit(limit), 'latestRecordings').map(toPublicEvent)
}

/** One event if it's published or cancelled; drafts and unknown ids give null. */
export async function getPublicEvent(id: number): Promise<PublicEvent | null> {
  const db = supabaseProdPublic()
  if (!db) return null
  const [row] = rows(await db.from('events').select(PUBLIC_EVENT_COLUMNS).eq('id', id).in('status', ['published', 'cancelled']).limit(1), 'getPublicEvent')
  return row ? toPublicEvent(row) : null
}

/**
 * Whether getPublicEvent(id) would find an event, for the proxy's real 404s (proxy.ts) before the
 * event page renders. Same rule: published or cancelled.
 */
export async function eventExists(id: number): Promise<boolean> {
  const db = supabaseProdPublic()
  if (!db) return false
  return rows(await db.from('events').select('id').eq('id', id).in('status', ['published', 'cancelled']).limit(1), 'eventExists').length === 1
}

/** eventExists for online events only: the ones with an attendance page (A-26). */
export async function onlineEventExists(id: number): Promise<boolean> {
  return (await getPublicEvent(id))?.format === 'online'
}

/** The ids of every public event (published or cancelled), for the event page's prebuilt shells. */
export async function publicEventIds(): Promise<number[]> {
  const db = supabaseProdPublic()
  if (!db) return []
  return rows(await db.from('events').select('id').in('status', ['published', 'cancelled']).order('id', { ascending: true }), 'publicEventIds').map((r) => Number(r.id))
}

/**
 * Published and cancelled events that start inside the Riyadh month 'YYYY-MM', earliest first
 * (dev-1 D1-10, the calendar). Past events stay in: the calendar badges them «انتهت».
 */
export async function eventsInMonth(month: string): Promise<PublicEvent[]> {
  const db = supabaseProdPublic()
  if (!db) return []
  const { from, to } = monthRangeUtc(month)
  const query = db.from('events').select(PUBLIC_EVENT_COLUMNS).in('status', ['published', 'cancelled']).gte('starts_at', from).lt('starts_at', to)
  return rows(await query.order('starts_at', { ascending: true }), 'eventsInMonth').map(toPublicEvent)
}
