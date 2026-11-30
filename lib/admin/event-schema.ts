import { z } from 'zod'
import { departments } from '@/lib/data/labels'
import type { FieldErrors } from '@/lib/forms/types'
import type { StringKey } from '@/lib/i18n/t'
import { youtubeId } from '@/lib/youtube'

/*
  The admin event form (dev-1 D1-14; spec §7.11): its input, its checks and Riyadh wall time. Every
  error is a key into ar.json (the admin is Arabic only), shown with t('ar', key). The form runs these
  checks in the browser before a round trip, and saveEvent runs them again: nothing server-only here.
*/

export type EventInput = {
  id?: number
  title: string
  description: string
  /** optional; trimmed, '' → null. Left empty, /en shows the Arabic text (D1-8) */
  titleEn: string | null
  descriptionEn: string | null
  departmentCode: string | null
  /** 'YYYY-MM-DDTHH:mm', Riyadh wall time */
  startsAtLocal: string
  endsAtLocal: string
  format: 'in_person' | 'online'
  location: string | null
  meetingUrl: string | null
  presenter: string | null
  capacity: number | null
  /** null → same as startsAtLocal */
  registrationClosesAtLocal: string | null
  imageUrl: string | null
  recordingUrl: string | null
}

/** Riyadh is UTC+3 all year: Saudi Arabia has no daylight saving */
const RIYADH_OFFSET_MS = 3 * 60 * 60 * 1000

const WALL_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/

/** a 'YYYY-MM-DDTHH:mm' wall time in ms as if it were UTC, or null when that date and time don't exist */
function wallTimeMs(local: string): number | null {
  const parts = WALL_TIME.exec(local)
  if (!parts) return null
  const [year, month, day, hour, minute] = parts.slice(1).map(Number)
  const ms = Date.UTC(year, month - 1, day, hour, minute)
  const back = new Date(ms)
  // Date.UTC rolls 30 February into March and reads years below 100 as 19xx: neither is the time typed
  const real =
    back.getUTCFullYear() === year &&
    back.getUTCMonth() === month - 1 &&
    back.getUTCDate() === day &&
    back.getUTCHours() === hour &&
    back.getUTCMinutes() === minute
  return real ? ms : null
}

/** Riyadh wall time 'YYYY-MM-DDTHH:mm' → UTC ISO with milliseconds (fixed UTC+3); a RangeError on anything else */
export function riyadhLocalToUtc(local: string): string {
  const ms = wallTimeMs(local)
  if (ms === null) throw new RangeError(`riyadhLocalToUtc: not a real YYYY-MM-DDTHH:mm wall time: ${local}`)
  return new Date(ms - RIYADH_OFFSET_MS).toISOString()
}

/** a stored timestamp (either '…Z' or Postgres's '…+00:00') → the Riyadh wall time the form shows, to the minute */
export function utcToRiyadhLocal(utc: string): string {
  const ms = Date.parse(utc)
  if (Number.isNaN(ms)) throw new RangeError(`utcToRiyadhLocal: not a timestamp: ${utc}`)
  return new Date(ms + RIYADH_OFFSET_MS).toISOString().slice(0, 16)
}

const error = (key: StringKey) => ({ error: key })

/** required text, trimmed */
const required = (key: StringKey) => z.string(error(key)).trim().min(1, error(key))

/** optional text, trimmed; empty → null */
const optional = (key: StringKey) =>
  z
    .string(error(key))
    .trim()
    .nullish()
    .transform((text) => text || null)

const isWebAddress = (text: string) => {
  try {
    const { protocol } = new URL(text)
    return protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

/** an optional http(s) address: never javascript: or data: in a page or an email */
const optionalAddress = (key: StringKey) => optional(key).refine((text) => text === null || isWebAddress(text), error(key))

const wallTime = (key: StringKey) => z.string(error(key)).refine((local) => wallTimeMs(local) !== null, error(key))

const departmentCodes = new Set(departments.map((d) => d.code))

/**
 * A check across fields runs whenever the fields it reads are fine, so the form shows every problem
 * at once (zod skips an object's own checks once any field fails, unless `when` says otherwise).
 */
const whenFine = (...fields: (keyof EventInput)[]) => ({
  when: (payload: z.core.ParsePayload) =>
    typeof payload.value === 'object' &&
    payload.value !== null &&
    !payload.issues.some((issue) => {
      const field = issue.path?.[0]
      return field === undefined || fields.includes(field as keyof EventInput)
    }),
})

export const eventSchema: z.ZodType<EventInput> = z
  .object(
    {
      id: z.int(error('admin.error.invalid')).positive(error('admin.error.invalid')).optional(),
      title: required('admin.error.title'),
      description: required('admin.error.description'),
      titleEn: optional('admin.error.invalid'),
      descriptionEn: optional('admin.error.invalid'),
      departmentCode: optional('admin.error.department').refine(
        (code) => code === null || departmentCodes.has(code),
        error('admin.error.department'),
      ),
      startsAtLocal: wallTime('admin.error.startsAt'),
      endsAtLocal: wallTime('admin.error.endsAt'),
      format: z.enum(['in_person', 'online'], error('admin.error.format')),
      location: optional('admin.error.location'),
      meetingUrl: optionalAddress('admin.error.meetingUrl'),
      presenter: optional('admin.error.invalid'),
      // whole numbers Postgres's int can hold; null = no limit
      capacity: z.int32(error('admin.error.capacity')).min(1, error('admin.error.capacity')).nullable(),
      registrationClosesAtLocal: optional('admin.error.closesAt').refine(
        (local) => local === null || wallTimeMs(local) !== null,
        error('admin.error.closesAt'),
      ),
      imageUrl: optionalAddress('admin.error.imageUrl'),
      recordingUrl: optional('admin.error.recordingUrl').refine(
        (url) => url === null || youtubeId(url) !== null,
        error('admin.error.recordingUrl'),
      ),
    },
    error('admin.error.invalid'),
  )
  .refine((e) => wallTimeMs(e.endsAtLocal)! > wallTimeMs(e.startsAtLocal)!, {
    path: ['endsAtLocal'],
    ...error('admin.error.endsAt'),
    ...whenFine('startsAtLocal', 'endsAtLocal'),
  })
  .refine((e) => e.format !== 'in_person' || e.location !== null, {
    path: ['location'],
    ...error('admin.error.location'),
    ...whenFine('format', 'location'),
  })
  .refine((e) => e.format !== 'online' || e.meetingUrl !== null, {
    path: ['meetingUrl'],
    ...error('admin.error.meetingUrl'),
    ...whenFine('format', 'meetingUrl'),
  })
  // an in-person event has no meeting link: saveEvent removes its event_private row
  .transform((e) => ({ ...e, meetingUrl: e.format === 'online' ? e.meetingUrl : null }))

/** the first problem on each field, as FieldErrors; a problem that is no field's goes on `form` */
export function eventErrors(problem: z.ZodError): FieldErrors {
  const errors: FieldErrors = {}
  for (const issue of problem.issues) {
    const field = issue.path.length && issue.path[0] !== 'id' ? String(issue.path[0]) : 'form'
    const key = issue.message.startsWith('admin.error.') ? (issue.message as StringKey) : 'admin.error.invalid'
    errors[field] ??= key
  }
  return errors
}

/** the create form's blank input */
export function emptyEvent(): EventInput {
  return {
    title: '',
    description: '',
    titleEn: null,
    descriptionEn: null,
    departmentCode: null,
    startsAtLocal: '',
    endsAtLocal: '',
    format: 'in_person',
    location: null,
    meetingUrl: null,
    presenter: null,
    capacity: null,
    registrationClosesAtLocal: null,
    imageUrl: null,
    recordingUrl: null,
  }
}

/** an events row as the API returns it, with the columns the form edits */
export type EventRow = {
  id: number
  title: string
  description: string
  title_en: string | null
  description_en: string | null
  department_code: string | null
  starts_at: string
  ends_at: string
  format: 'in_person' | 'online'
  location: string | null
  presenter: string | null
  capacity: number | null
  registration_closes_at: string
  image_url: string | null
  recording_url: string | null
}

export const EVENT_ROW_COLUMNS =
  'id,title,description,title_en,description_en,department_code,starts_at,ends_at,format,location,presenter,capacity,registration_closes_at,image_url,recording_url'

/** the edit form's input for a stored event and its meeting link (event_private) */
export function eventInputFromRow(row: EventRow, meetingUrl: string | null): EventInput {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    titleEn: row.title_en,
    descriptionEn: row.description_en,
    departmentCode: row.department_code,
    startsAtLocal: utcToRiyadhLocal(row.starts_at),
    endsAtLocal: utcToRiyadhLocal(row.ends_at),
    format: row.format,
    location: row.location,
    meetingUrl,
    presenter: row.presenter,
    capacity: row.capacity,
    // closing at the start shows empty, which means "when it starts": it then moves with the start
    registrationClosesAtLocal:
      Date.parse(row.registration_closes_at) === Date.parse(row.starts_at) ? null : utcToRiyadhLocal(row.registration_closes_at),
    imageUrl: row.image_url,
    recordingUrl: row.recording_url,
  }
}
