'use server'

import { revalidatePath } from 'next/cache'
import type { SupabaseClient } from '@supabase/supabase-js'
import { eventErrors, eventSchema, riyadhLocalToUtc, type EventInput } from '@/lib/admin/event-schema'
import { requireAdmin } from '@/lib/admin/require-admin'
import { supabaseProdServer } from '@/lib/db/prod'
import type { FieldErrors } from '@/lib/forms/types'
import { LOCALES } from '@/lib/i18n/locale'

/*
  The admin's server actions (spec §7.11). Each one calls requireAdmin() first: the layout's check
  doesn't cover an action, which can be called on its own. Writes go through the admin's own session,
  so the admin policies (A-4) are the last line.
*/

// events (dev-1 D1-14, D1-15)

/** what changed that people already registered should hear about (D2-15 sends the notice) */
export type ChangedField = 'time' | 'location' | 'format' | 'meeting_url'

export type SaveEventResult =
  | {
      ok: true
      id: number
      capacityWarning?: { registered: number; capacity: number }
      changedFieldsWithRegistrants?: ChangedField[]
    }
  | { ok: false; errors: FieldErrors }

/** an event as it was before an update: what the update is compared with */
type Before = {
  capacity: number | null
  startsAt: string
  endsAt: string
  location: string | null
  format: string
  meetingUrl: string | null
}

/**
 * Creates the event (no id) or updates it (dev-1 D1-14), in this order:
 * 1. requireAdmin(), then the form's checks (eventSchema) again on the server;
 * 2. create: every column, capacity included; update: first read the current row and meeting link,
 *    then write every column except capacity;
 * 3. online → the meeting link into event_private; in person → that row removed;
 * 4. update with a different capacity → set_event_capacity (D2-10), which promotes waitlisted people
 *    when it rises (Abdullah sends their emails); the same capacity → no call;
 * 5–6. update → capacityWarning when fewer seats than people registered, and changedFieldsWithRegistrants
 *    when people are registered and the time, location, format or meeting link changed;
 * 7. the public pages that show events are revalidated, in both languages.
 * A new event is a draft (the column's default) until it is published (D1-15).
 * Throws on a database error, after taking back a new event whose meeting link couldn't be saved.
 */
export async function saveEvent(input: EventInput): Promise<SaveEventResult> {
  await requireAdmin()
  const parsed = eventSchema.safeParse(input)
  if (!parsed.success) return { ok: false, errors: eventErrors(parsed.error) }
  const event = parsed.data
  const db = await supabaseProdServer()
  const columns = eventColumns(event)

  let id: number
  let before: Before | null = null
  if (event.id === undefined) {
    const { data, error } = await db.from('events').insert({ ...columns, capacity: event.capacity }).select('id').single()
    if (error) throw new Error(`saveEvent: could not create the event (${error.message})`)
    id = Number(data.id)
  } else {
    id = event.id
    before = await readBefore(db, id)
    if (!before) return { ok: false, errors: { form: 'admin.error.notFound' } }
    const { error } = await db.from('events').update(columns).eq('id', id)
    if (error) throw new Error(`saveEvent: could not update event ${id} (${error.message})`)
  }

  // the meeting link lives in its own table, which only admins can read (A-4)
  const link =
    event.format === 'online'
      ? await db.from('event_private').upsert({ event_id: id, meeting_url: event.meetingUrl })
      : await db.from('event_private').delete().eq('event_id', id)
  if (link.error) {
    // half a new event: take it back, so that saving again doesn't make a second one
    if (!before) await db.from('events').delete().eq('id', id)
    throw new Error(`saveEvent: could not save the meeting link of event ${id} (${link.error.message})`)
  }

  const saved: Extract<SaveEventResult, { ok: true }> = { ok: true, id }
  if (before) {
    if (before.capacity !== event.capacity) {
      const { error } = await db.rpc('set_event_capacity', { p_event_id: id, p_capacity: event.capacity })
      if (error) throw new Error(`saveEvent: could not change the capacity of event ${id} (${error.message})`)
    }
    const registered = await countRegistered(db, id)
    if (event.capacity !== null && registered > event.capacity) saved.capacityWarning = { registered, capacity: event.capacity }
    const changed = changedFields(before, event)
    if (registered > 0 && changed.length > 0) saved.changedFieldsWithRegistrants = changed
  }

  revalidateEventPages(id)
  return saved
}

export type EventStatus = 'draft' | 'published' | 'cancelled'

const STATUSES: readonly string[] = ['draft', 'published', 'cancelled'] satisfies EventStatus[]

/** an id as the database makes them; an action can be called with anything */
const isEventId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0

/**
 * Publish, back to draft, or cancel (dev-1 D1-15; spec §7.11):
 * - published: an online event needs its meeting link (event_private) first → missing_meeting_url;
 * - draft: refused while anyone is registered or waitlisted → has_registrations;
 * - cancelled: always allowed. It sets the status and nothing else: no email. Admins cancel with
 *   D2-15's "cancel & notify", which calls this and then sends the notices.
 * Not ok, with no reason, for an event that isn't there or an input that isn't an id and a status.
 * The check and the write are two requests: a registration landing between them isn't caught (one
 * SQL function would close that gap).
 */
export async function setStatus(id: number, to: EventStatus): Promise<{ ok: boolean; reason?: 'has_registrations' | 'missing_meeting_url' }> {
  await requireAdmin()
  if (!isEventId(id) || !STATUSES.includes(to)) return { ok: false }
  const db = await supabaseProdServer()
  if (to === 'published') {
    const event = await db.from('events').select('format').eq('id', id).maybeSingle()
    if (event.error) throw new Error(`setStatus: could not read event ${id} (${event.error.message})`)
    if (!event.data) return { ok: false }
    if (event.data.format === 'online') {
      const link = await db.from('event_private').select('event_id').eq('event_id', id).maybeSingle()
      if (link.error) throw new Error(`setStatus: could not read the meeting link of event ${id} (${link.error.message})`)
      if (!link.data) return { ok: false, reason: 'missing_meeting_url' }
    }
  } else if (to === 'draft' && (await countRegistrations(db, id, ['registered', 'waitlisted'])) > 0) {
    return { ok: false, reason: 'has_registrations' }
  }
  const { data, error } = await db.from('events').update({ status: to }).eq('id', id).select('id')
  if (error) throw new Error(`setStatus: could not set event ${id} to ${to} (${error.message})`)
  if (!data?.length) return { ok: false }
  revalidateEventPages(id)
  return { ok: true }
}

/**
 * Deletes an event nobody ever registered for (dev-1 D1-15). Any registration row, cancelled ones
 * included, keeps the event: records are kept, and the admin cancels it instead.
 */
export async function deleteEvent(id: number): Promise<{ ok: boolean; reason?: 'has_registrations' }> {
  await requireAdmin()
  if (!isEventId(id)) return { ok: false }
  const db = await supabaseProdServer()
  if ((await countRegistrations(db, id)) > 0) return { ok: false, reason: 'has_registrations' }
  const { data, error } = await db.from('events').delete().eq('id', id).select('id')
  if (error) throw new Error(`deleteEvent: could not delete event ${id} (${error.message})`)
  if (!data?.length) return { ok: false }
  revalidateEventPages(id)
  return { ok: true }
}

/** the public pages that show events, in both languages */
function revalidateEventPages(id: number) {
  for (const l of LOCALES) {
    revalidatePath(`/${l}`)
    revalidatePath(`/${l}/events`)
    revalidatePath(`/${l}/events/${id}`)
    revalidatePath(`/${l}/library`)
  }
  revalidatePath('/[locale]/departments/[slug]', 'page')
}

/** an event's registration rows, in the given statuses or in any */
async function countRegistrations(db: SupabaseClient, id: number, statuses?: string[]): Promise<number> {
  const rows = db.from('registrations').select('id', { count: 'exact', head: true }).eq('event_id', id)
  const { count, error } = await (statuses ? rows.in('status', statuses) : rows)
  if (error) throw new Error(`could not count the registrations of event ${id} (${error.message})`)
  return count ?? 0
}

/** the events columns the form writes, capacity aside; times from Riyadh wall time to UTC */
function eventColumns(event: EventInput) {
  const startsAt = riyadhLocalToUtc(event.startsAtLocal)
  return {
    title: event.title,
    description: event.description,
    title_en: event.titleEn,
    description_en: event.descriptionEn,
    department_code: event.departmentCode,
    starts_at: startsAt,
    ends_at: riyadhLocalToUtc(event.endsAtLocal),
    registration_closes_at: event.registrationClosesAtLocal === null ? startsAt : riyadhLocalToUtc(event.registrationClosesAtLocal),
    format: event.format,
    location: event.location,
    presenter: event.presenter,
    image_url: event.imageUrl,
    recording_url: event.recordingUrl,
  }
}

async function readBefore(db: SupabaseClient, id: number): Promise<Before | null> {
  const [event, link] = await Promise.all([
    db.from('events').select('capacity,starts_at,ends_at,location,format').eq('id', id).maybeSingle(),
    db.from('event_private').select('meeting_url').eq('event_id', id).maybeSingle(),
  ])
  if (event.error) throw new Error(`saveEvent: could not read event ${id} (${event.error.message})`)
  if (link.error) throw new Error(`saveEvent: could not read the meeting link of event ${id} (${link.error.message})`)
  if (!event.data) return null
  return {
    capacity: event.data.capacity,
    startsAt: event.data.starts_at,
    endsAt: event.data.ends_at,
    location: event.data.location,
    format: event.data.format,
    meetingUrl: link.data?.meeting_url ?? null,
  }
}

async function countRegistered(db: SupabaseClient, id: number): Promise<number> {
  const { count, error } = await db
    .from('registrations')
    .select('id', { count: 'exact', head: true })
    .eq('event_id', id)
    .eq('status', 'registered')
  if (error) throw new Error(`saveEvent: could not count the registrations of event ${id} (${error.message})`)
  return count ?? 0
}

/** the minute a timestamp falls in: the form edits to the minute, so seconds stored by SQL aren't a change */
const minute = (utc: string) => Math.floor(Date.parse(utc) / 60_000)

function changedFields(before: Before, event: EventInput): ChangedField[] {
  const changed: ChangedField[] = []
  const moved = (stored: string, local: string) => minute(stored) !== minute(riyadhLocalToUtc(local))
  if (moved(before.startsAt, event.startsAtLocal) || moved(before.endsAt, event.endsAtLocal)) changed.push('time')
  if (before.location !== event.location) changed.push('location')
  if (before.format !== event.format) changed.push('format')
  if (before.meetingUrl !== event.meetingUrl) changed.push('meeting_url')
  return changed
}
