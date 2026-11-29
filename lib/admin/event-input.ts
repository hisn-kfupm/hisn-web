import { supabaseProdServer } from '@/lib/db/prod'
import { EVENT_ROW_COLUMNS, eventInputFromRow, type EventInput, type EventRow } from './event-schema'

/**
 * The edit form's input for one event (dev-1 D1-14), or null when there is no such event. Read with
 * the admin's own session: the A-4 policies let an admin read every event, drafts too, and its
 * meeting link. Call requireAdmin() before this. Throws on a database error.
 */
export async function eventForEdit(id: number): Promise<EventInput | null> {
  const db = await supabaseProdServer()
  const [event, link] = await Promise.all([
    db.from('events').select(EVENT_ROW_COLUMNS).eq('id', id).maybeSingle(),
    db.from('event_private').select('meeting_url').eq('event_id', id).maybeSingle(),
  ])
  if (event.error) throw new Error(`eventForEdit: could not read event ${id} (${event.error.message})`)
  if (link.error) throw new Error(`eventForEdit: could not read the meeting link of event ${id} (${link.error.message})`)
  if (!event.data) return null
  return eventInputFromRow(event.data as EventRow, (link.data?.meeting_url as string | undefined) ?? null)
}
