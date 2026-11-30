import type { PublicEvent } from './types'
import { stripDraft } from '@/lib/i18n/t'

/*
  An events row as the public may see it (dev-1 D1-8). Pure, so tests and lib/events/queries.ts
  share it; queries.ts re-exports both names.
*/

export const PUBLIC_EVENT_COLUMNS =
  'id,title,description,title_en,description_en,department_code,starts_at,ends_at,format,location,presenter,capacity,registration_closes_at,status,image_url,recording_url'

/** an optional text column: null when the row has none, or only blanks */
const optionalText = (value: unknown) => (typeof value === 'string' && value.trim() !== '' ? stripDraft(value) : null)

/** snake_case row → PublicEvent; copies only the public columns, so nothing else can leak */
export function toPublicEvent(row: Record<string, unknown>): PublicEvent {
  return {
    id: Number(row.id),
    // draft copy carries « «مؤقت» »; demos (NEXT_PUBLIC_HIDE_DRAFT_MARKERS=1) leave it out
    title: stripDraft(row.title as string),
    description: stripDraft(row.description as string),
    titleEn: optionalText(row.title_en),
    descriptionEn: optionalText(row.description_en),
    departmentCode: row.department_code as string | null,
    startsAt: row.starts_at as string,
    endsAt: row.ends_at as string,
    format: row.format as PublicEvent['format'],
    location: row.location as string | null,
    presenter: row.presenter === null || row.presenter === undefined ? null : stripDraft(row.presenter as string),
    capacity: row.capacity as number | null,
    registrationClosesAt: row.registration_closes_at as string,
    status: row.status as PublicEvent['status'],
    imageUrl: row.image_url as string | null,
    recordingUrl: row.recording_url as string | null,
  }
}
