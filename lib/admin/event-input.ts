import type { EventStatus } from '@/app/admin/actions'
import { supabaseProdServer } from '@/lib/db/prod'
import { EVENT_ROW_COLUMNS, eventInputFromRow, type EventInput, type EventRow } from './event-schema'

export type EventForEdit = { input: EventInput; status: EventStatus; registered: number }

/**
 * One event for its edit page (dev-1 D1-14, D1-15): the form's input, its status and how many people
 * are registered; null when there is no such event. Read with the admin's own session: the A-4
 * policies let an admin read every event, drafts too, its meeting link and its registrations. Call
 * requireAdmin() before this. Throws on a database error.
 */
export async function eventForEdit(id: number): Promise<EventForEdit | null> {
  const db = await supabaseProdServer()
  const [event, link, registered] = await Promise.all([
    db.from('events').select(`${EVENT_ROW_COLUMNS},status`).eq('id', id).maybeSingle(),
    db.from('event_private').select('meeting_url').eq('event_id', id).maybeSingle(),
    db.from('registrations').select('id', { count: 'exact', head: true }).eq('event_id', id).eq('status', 'registered'),
  ])
  if (event.error) throw new Error(`eventForEdit: could not read event ${id} (${event.error.message})`)
  if (link.error) throw new Error(`eventForEdit: could not read the meeting link of event ${id} (${link.error.message})`)
  if (registered.error) throw new Error(`eventForEdit: could not count the registrations of event ${id} (${registered.error.message})`)
  if (!event.data) return null
  const row = event.data as EventRow & { status: EventStatus }
  return {
    input: eventInputFromRow(row, (link.data?.meeting_url as string | undefined) ?? null),
    status: row.status,
    registered: registered.count ?? 0,
  }
}
