import 'server-only'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { cookies, headers } from 'next/headers'
import { visitorIp, visitorNetwork } from '@/lib/auth/visitor'
import { supabaseProdService } from '@/lib/db/prod'
import { serverEnv } from '@/lib/env'
import { reportError } from '@/lib/monitoring/report'

/*
  The site's own limit on sign-in code attempts (spec §7.1), beside Supabase's: five wrong codes for an email address in
  ten minutes. Nobody can use up someone else's five, not even on the same Wi-Fi, where a whole campus may have one IP
  address: the browser a code was sent for carries a signed cookie (rememberBrowser) and is counted by itself. Without
  that cookie, an attempt is counted with its network: five for the email, and 500 wrong codes in all.

  Asking for a code from new browsers gives new tries, but no more than five for each code Supabase sends (one a minute
  for an address). Kept in the database, since each request may run on another server (start_code_attempt,
  supabase/migrations/…_sign_in_attempts.sql).
*/

const COOKIE = 'hisn-code'
/** as long as the code itself: old cookies must not add up to more tries */
const VALID_MS = 10 * 60_000

/** what is stored or handed out is only ever an HMAC, which means nothing without TOKEN_SECRET */
const hash = (value: string) => createHmac('sha256', serverEnv().TOKEN_SECRET).update(`sign-in:${value}`).digest('hex')
const sign = (until: string, id: string, email: string) => hash(`browser ${until} ${id} ${email}`)

/** the id this browser got when a code was sent for the email, while that code may be right; null otherwise */
async function browserId(email: string): Promise<string | null> {
  const [until, id, mac, ...rest] = (await cookies()).get(COOKIE)?.value.split('.') ?? []
  if (!until || !id || !mac || rest.length > 0) return null
  const [given, right] = [Buffer.from(mac), Buffer.from(sign(until, id, email))]
  if (given.length !== right.length || !timingSafeEqual(given, right)) return null
  return Date.now() < Number(until) ? id : null
}

/** After a code was sent: remembers that this browser asked for it. Another code for the same email keeps its count. */
export async function rememberBrowser(email: string): Promise<void> {
  const id = (await browserId(email)) ?? randomBytes(16).toString('hex')
  const until = String(Date.now() + VALID_MS)
  const jar = await cookies()
  jar.set(COOKIE, `${until}.${id}.${sign(until, id, email)}`, { httpOnly: true, secure: true, sameSite: 'lax', maxAge: VALID_MS / 1000, path: '/' })
}

/**
 * Counts an attempt before the code is checked, so attempts sent at once are all counted. Null: too many, check nothing.
 * Then say how it went: undo() when the code was right or could not be checked, wrong() when it was wrong. Throws when it
 * can't count (P-1: then no code is checked).
 */
export async function startCodeAttempt(email: string): Promise<{ undo: () => Promise<void>; wrong: () => Promise<void> } | null> {
  const id = await browserId(email)
  const ip = visitorIp(await headers())
  const network = ip && visitorNetwork(ip)
  const db = supabaseProdService()
  const { data: row, error } = await db.rpc('start_code_attempt', {
    // null: no network to count with. A known browser, or no address to go by (never on Vercel)
    p_visitor: id === null && network ? hash(network) : null,
    p_address: id === null ? hash(`${network ?? ''} ${email}`) : hash(`browser ${id} ${email}`),
  })
  if (error) throw new Error(`start_code_attempt: ${error.message}`)
  if (row === null) return null
  // a row left as it was still counts for its email for ten minutes: no reason to stop a sign-in
  const settle = async (write: PromiseLike<{ error: unknown }>) => {
    const { error: writeError } = await write
    if (writeError) reportError(writeError, { level: 'error' })
  }
  return {
    undo: () => settle(db.from('sign_in_attempts').delete().eq('id', row)),
    wrong: () => settle(db.from('sign_in_attempts').update({ wrong: true }).eq('id', row)),
  }
}
