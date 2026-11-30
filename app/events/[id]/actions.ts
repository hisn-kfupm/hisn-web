'use server'
import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/auth/session'
import { supabaseProdServer } from '@/lib/db/prod'
import { flushQueuedForEvent } from '@/lib/email/outbox'
import type { CancelResult, JoinWaitlistResult, RegisterResult } from '@/lib/events/types'
import { reportError } from '@/lib/monitoring/report'
import { withProfile } from '@/lib/profile/guard'

/*
  The event page's three actions (dev-2 D2-11, spec §7.5). Each calls its database function (D2-9, D2-10), sends the
  emails that change queued right away, and refreshes the event and account pages in both languages. Outside
  app/[locale]: only pages move there. The actions take no locale; each email goes out in its own row's language
  (D2-8). A server action's argument comes from the browser, so the event id is checked like any input.
*/

type Joined = Exclude<JoinWaitlistResult, { needsProfile: true }>

/** an event id is a positive whole number; anything else can't name an event */
const isEventId = (id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0

/** the database function's answer; a failure is reported and thrown, so the button shows its error */
async function call(fn: 'register_for_event' | 'join_waitlist' | 'cancel_my_registration', eventId: number): Promise<unknown> {
  const db = await supabaseProdServer()
  const { data, error } = await db.rpc(fn, { p_event_id: eventId })
  if (error) {
    reportError(error, { level: 'error' })
    throw new Error(`${fn} failed`)
  }
  return data
}

/** Sends what the change queued. A failure is reported and never changes the answer: the cron sends it later. */
async function sendNow(eventId: number): Promise<void> {
  try {
    await flushQueuedForEvent(eventId)
  } catch (thrown) {
    reportError(thrown, { level: 'error' })
  }
}

function refresh(eventId: number): void {
  revalidatePath(`/ar/events/${eventId}`)
  revalidatePath(`/en/events/${eventId}`)
  revalidatePath('/ar/account')
  revalidatePath('/en/account')
}

/** Register for an event; someone without a profile gets { needsProfile: true } (useProfileGate). */
export async function registerAction(eventId: number): Promise<RegisterResult> {
  if (!isEventId(eventId)) return 'not_found'
  return withProfile(async () => {
    const result = (await call('register_for_event', eventId)) as Exclude<RegisterResult, { needsProfile: true }>
    await sendNow(eventId)
    refresh(eventId)
    return result
  })
}

/** Join a full event's waitlist; the answer carries the place in it. */
export async function joinWaitlistAction(eventId: number): Promise<JoinWaitlistResult> {
  if (!isEventId(eventId)) return { result: 'not_found', position: undefined }
  return withProfile(async () => {
    const rows = (await call('join_waitlist', eventId)) as { result: Joined['result']; position: number | null }[] | null
    const row = rows?.[0]
    if (!row) {
      const failure = new Error('join_waitlist answered no row')
      reportError(failure, { level: 'error' })
      throw failure
    }
    await sendNow(eventId)
    refresh(eventId)
    return { result: row.result, position: row.position ?? undefined }
  })
}

/** Cancel your seat or leave the waitlist. Needs a session, not a profile check. */
export async function cancelAction(eventId: number): Promise<CancelResult> {
  if (!isEventId(eventId)) return 'not_found'
  if (!(await getSession())) throw new Error('unauthenticated')
  const result = (await call('cancel_my_registration', eventId)) as CancelResult
  await sendNow(eventId)
  refresh(eventId)
  return result
}
