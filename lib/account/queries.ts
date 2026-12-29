import 'server-only'
import { checkInOf, type AccountEvent, type MyRegistration } from './my-events'
import type { ProfileInput } from '@/lib/profile/schema'
import { qrSvg } from '@/lib/attendance/qr'
import { supabaseProdServer } from '@/lib/db/prod'
import { myWaitlistPosition } from '@/lib/events/mine'
import { PUBLIC_EVENT_COLUMNS, toPublicEvent } from '@/lib/events/rows'
import { signToken } from '@/lib/tokens/sign'

/*
  What the account page (dev-1 D1-16) and the talent page (A-28) read, all through the person's own session and client, so
  row-level security applies. An admin's session can read every profile and registration (A-4), so
  each query also asks for the person's own rows by id. The talent part is the submission log in the
  production database (A-5): when the person submitted and withdrew, never their answers, and never
  anything from the talent database (HR-1).
*/

/** the profile as stored, with its email (shown, never edited) */
export type AccountProfile = ProfileInput & { email: string; major_other: string | null }

/** the person's talent_submission_log row */
export type TalentLog = { submitted_at: string | null; withdrawn_at: string | null }

export type Account = { profile: AccountProfile | null; registrations: MyRegistration[]; talent: TalentLog | null }

const PROFILE_COLUMNS = 'email,full_name_ar,major_code,major_other,academic_level_code,gender,announcements_opt_in,locale'

type RegistrationRow = { id: number; registration_version: number; status: MyRegistration['status']; events: Record<string, unknown> | null }

type Result<T> = { data: T | null; error: { code?: string; message?: string } | null }

/** a query's rows, or a thrown error: the page must not show an empty account when a read fails */
function read<T>({ data, error }: Result<T>, what: string): T | null {
  if (error) throw new Error(`account ${what} failed: ${error.code ?? ''} ${error.message ?? ''}`.trim())
  return data
}

type Db = Awaited<ReturnType<typeof supabaseProdServer>>

async function readProfile(db: Db, userId: string): Promise<AccountProfile | null> {
  return read((await db.from('profiles').select(PROFILE_COLUMNS).eq('id', userId).maybeSingle()) as Result<AccountProfile>, 'profile')
}

async function readTalentLog(db: Db, userId: string): Promise<TalentLog | null> {
  return read((await db.from('talent_submission_log').select('submitted_at,withdrawn_at').eq('user_id', userId).maybeSingle()) as Result<TalentLog>, 'talent log')
}

/** the signed-in person's profile, live registrations and talent log row */
export async function loadAccount(userId: string): Promise<Account> {
  const db = await supabaseProdServer()
  const [profile, registrations, talent] = await Promise.all([
    readProfile(db, userId),
    // each registration with its event; an event the person can no longer see (a draft) comes back null
    db.from('registrations').select(`id,registration_version,status,events(${PUBLIC_EVENT_COLUMNS})`).eq('user_id', userId).in('status', ['registered', 'waitlisted']),
    readTalentLog(db, userId),
  ])
  const rows = read(registrations as Result<RegistrationRow[]>, 'registrations') ?? []
  return {
    profile,
    registrations: rows.flatMap((row) => (row.events ? [{ id: row.id, version: row.registration_version, event: toPublicEvent(row.events), status: row.status }] : [])),
    talent,
  }
}

/**
 * The signed-in person's profile, talent log row and attendance (HR-9), for the talent page (A-28). The attendance
 * only picks what the page shows: every talent action checks it again.
 */
export async function loadProfileAndTalent(userId: string): Promise<Pick<Account, 'profile' | 'talent'> & { attended: boolean }> {
  const db = await supabaseProdServer()
  const [profile, talent, attended] = await Promise.all([readProfile(db, userId), readTalentLog(db, userId), db.rpc('has_attended')])
  return { profile, talent, attended: read(attended as Result<boolean>, 'attendance') === true }
}

/** The signed-in person's talent log row and attendance alone: two small reads, for the home page's talent button. */
export async function loadTalentStanding(userId: string): Promise<Pick<Account, 'talent'> & { attended: boolean }> {
  const db = await supabaseProdServer()
  const [talent, attended] = await Promise.all([readTalentLog(db, userId), db.rpc('has_attended')])
  return { talent, attended: read(attended as Result<boolean>, 'attendance') === true }
}

/** each waitlisted event's place (D1-11's myWaitlistPosition, through the database's waitlist_position) */
export async function withWaitlistPositions(items: AccountEvent[]): Promise<AccountEvent[]> {
  return Promise.all(items.map(async (item) => (item.state === 'waitlisted' ? { ...item, position: await myWaitlistPosition(item.event.id) } : item)))
}

/**
 * Each registration's own check-in QR, where one shows (A-25, spec §7.12). It holds only the signed registration id
 * and version: no name, no email. Cancelling and registering again makes a new version, so an older one stops working.
 */
export async function withCheckInQrs(items: AccountEvent[]): Promise<AccountEvent[]> {
  return Promise.all(
    items.map(async (item) => {
      const registration = checkInOf(item)
      return registration ? { ...item, qr: await qrSvg(signToken({ kind: 'checkin', sub: String(registration.id), ver: registration.version })) } : item
    }),
  )
}
