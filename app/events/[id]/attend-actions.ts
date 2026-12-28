'use server'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { isCurrentCode } from '@/lib/attendance/code'
import { isPassFor, onlineState, PASS_COOKIE } from '@/lib/attendance/online'
import { getSession } from '@/lib/auth/session'
import { supabaseProdService } from '@/lib/db/prod'
import { getPublicEvent } from '@/lib/events/queries'
import { reportError } from '@/lib/monitoring/report'

/*
  "Confirm attendance" at an online event (A-26, spec §7.12). The database can't check the code, so check_in_online is
  open to the service key only and this action stands in front of it: a session, then a remembered scan of this event or
  the code on the screen now. The person marked is always the session's own. Outside app/[locale]: only pages move there.
*/

type Answer = 'checked_in' | 'already' | 'not_registered' | 'not_open'
const ANSWERS: readonly unknown[] = ['checked_in', 'already', 'not_registered', 'not_open'] satisfies Answer[]

export async function confirmAttendance(eventId: number, code: string | null): Promise<{ result: Answer | 'wrong_code' | 'signed_out' }> {
  const session = await getSession()
  if (!session) return { result: 'signed_out' }
  // the arguments come from the browser and can be anything
  if (typeof eventId !== 'number' || !Number.isSafeInteger(eventId) || eventId < 1) return { result: 'wrong_code' }

  const jar = await cookies()
  if (!isPassFor(eventId, jar.get(PASS_COOKIE)?.value)) {
    const now = new Date()
    if (typeof code !== 'string' || !isCurrentCode(eventId, code, now)) return { result: 'wrong_code' }
    // The database allows 15 minutes after the end, for scans made during the event; a typed code gets none.
    if (onlineState(await getPublicEvent(eventId), now) !== 'open') return { result: 'not_open' }
  }

  const { data, error } = await supabaseProdService().rpc('check_in_online', { p_event_id: eventId, p_user_id: session.userId })
  if (error || !ANSWERS.includes(data)) {
    reportError(error ?? new Error(`check_in_online answered ${JSON.stringify(data)}`), { level: 'error' })
    throw new Error('check_in_online failed')
  }
  const result = data as Answer
  if (result === 'checked_in' || result === 'already') jar.delete(PASS_COOKIE)
  if (result === 'checked_in') {
    // attending opens the talent form (HR-9)
    for (const locale of ['ar', 'en']) {
      for (const path of [`/events/${eventId}/attend`, '/account', '/talent']) revalidatePath(`/${locale}${path}`)
    }
  }
  return { result }
}
