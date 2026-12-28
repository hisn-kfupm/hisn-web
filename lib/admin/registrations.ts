import { label } from '@/lib/data/labels'
import type { supabaseProdServer } from '@/lib/db/prod'
import { t, type StringKey } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/*
  One event's registrations as the admin reads them, Arabic labels included: the CSV (A-14) and the
  on-screen list (A-23) both use readRegistrations(), so they have the same people in the same order.
  The caller checks the admin first and passes their own session's client, so the admin policies
  (A-4) decide what is returned.
*/

export type Db = Awaited<ReturnType<typeof supabaseProdServer>>

export type RegistrationStatus = 'registered' | 'waitlisted' | 'cancelled'
export type AttendedVia = 'door' | 'online' | 'manual'

export type Person = {
  full_name_ar: string
  email: string
  major_code: string
  major_other: string | null
  academic_level_code: string
  gender: 'male' | 'female'
}

/** a registration ready to show: labels in Arabic, times in Riyadh */
export type EventRegistration = {
  id: number
  name: string
  email: string
  major: string | null
  level: string
  gender: string
  status: RegistrationStatus
  registeredAt: string
  /** from 1, for waitlisted people only */
  waitlistPosition: number | null
  attended: { at: string; via: AttendedVia } | null
}

type RegistrationRow = {
  id: number
  status: RegistrationStatus
  created_at: string
  waitlisted_at: string | null
  cancelled_at: string | null
  attended_at: string | null
  attended_via: AttendedVia | null
  profiles: Person
}

export const REGISTRATION_STATUS_KEY: Record<RegistrationStatus, StringKey> = {
  registered: 'admin.export.status.registered',
  waitlisted: 'admin.export.status.waitlisted',
  cancelled: 'admin.export.status.cancelled',
}

/** PostgREST answers no request with more rows than this (max_rows in supabase/config.toml) */
export const PAGE = 1000

/** name, email, major, level and gender, as the admin reads them */
export function personLabels(p: Person) {
  return {
    name: p.full_name_ar,
    email: p.email,
    major: p.major_code === 'OTHER' ? p.major_other : label('majors', p.major_code, 'ar'),
    level: label('levels', p.academic_level_code, 'ar'),
    gender: t('ar', p.gender === 'male' ? 'admin.export.gender.male' : 'admin.export.gender.female'),
  }
}

/**
 * Every row, a page at a time, by id: each page asks for the rows after the last id already read
 * (keyset paging). Paging by position (range) would skip a row whenever one before it is deleted
 * between two pages, and repeat one when a row is added before it; by id, a row that exists for the
 * whole read appears exactly once. `page(after)` must filter id > after (when not null), order by
 * id and limit to PAGE.
 */
export async function readAll<T extends { id: string | number }>(
  page: (after: T['id'] | null) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const rows: T[] = []
  let after: T['id'] | null = null
  for (;;) {
    const { data, error } = await page(after)
    if (error) throw new Error(`admin: could not read the rows (${error.message})`)
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) return rows
    after = data[data.length - 1].id
  }
}

/** earliest first, nulls last, then by id */
function byTime(column: 'created_at' | 'waitlisted_at' | 'cancelled_at') {
  return (a: RegistrationRow, b: RegistrationRow) => {
    const x = a[column] === null ? Infinity : Date.parse(a[column])
    const y = b[column] === null ? Infinity : Date.parse(b[column])
    return x === y ? a.id - b.id : x < y ? -1 : 1
  }
}

/** All of an event's registrations: registered by created_at, the waitlist by position, then cancelled by cancelled_at. */
export async function readRegistrations(db: Db, eventId: number): Promise<EventRegistration[]> {
  const rows = await readAll<RegistrationRow>((after) => {
    const query = db
      .from('registrations')
      .select(
        'id, status, created_at, waitlisted_at, cancelled_at, attended_at, attended_via, profiles(full_name_ar, email, major_code, major_other, academic_level_code, gender)',
      )
      .eq('event_id', eventId)
    return (after === null ? query : query.gt('id', after))
      .order('id')
      .limit(PAGE)
      .overrideTypes<RegistrationRow[], { merge: false }>()
  })

  const show = (r: RegistrationRow, waitlistPosition: number | null): EventRegistration => ({
    id: r.id,
    ...personLabels(r.profiles),
    status: r.status,
    registeredAt: formatRiyadh(r.created_at, 'datetime', 'ar'),
    waitlistPosition,
    attended: r.attended_at && r.attended_via ? { at: formatRiyadh(r.attended_at, 'datetime', 'ar'), via: r.attended_via } : null,
  })
  const group = (status: RegistrationStatus, column: 'created_at' | 'waitlisted_at' | 'cancelled_at') =>
    rows.filter((r) => r.status === status).sort(byTime(column))
  return [
    ...group('registered', 'created_at').map((r) => show(r, null)),
    ...group('waitlisted', 'waitlisted_at').map((r, i) => show(r, i + 1)),
    ...group('cancelled', 'cancelled_at').map((r) => show(r, null)),
  ]
}

const OPENS_BEFORE_START = 3 * 60 * 60 * 1000

/**
 * Whether the mark button shows (spec §7.12): a published event, from 3 hours before its start, with
 * no end. The database function (mark_attended, A-22) makes the same check and has the last word.
 */
export function attendanceOpen(event: { status: string; startsAt: string }, now: Date = new Date()): boolean {
  return event.status === 'published' && now.getTime() >= Date.parse(event.startsAt) - OPENS_BEFORE_START
}
