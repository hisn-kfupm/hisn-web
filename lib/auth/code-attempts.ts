import 'server-only'
import { createHmac } from 'node:crypto'
import { headers } from 'next/headers'
import { visitorIp, visitorNetwork } from '@/lib/auth/visitor'
import { supabaseProdService } from '@/lib/db/prod'
import { serverEnv } from '@/lib/env'
import { reportError } from '@/lib/monitoring/report'

/*
  The site's own limit on sign-in code attempts (spec §7.1), beside Supabase's: in ten minutes, five wrong codes from one
  visitor for one email address, and thirty from one visitor in all. By visitor, so nobody can lock another person's
  address; only wrong codes count, so a lecture hall behind one address can sign in. Kept in the database, since each
  request may run on another server (start_code_attempt, supabase/migrations/…_sign_in_attempts.sql).
*/

/** neither the IP address nor the email is stored: only their HMACs, which mean nothing without TOKEN_SECRET */
const hash = (value: string) => createHmac('sha256', serverEnv().TOKEN_SECRET).update(`sign-in:${value}`).digest('hex')

/**
 * Counts an attempt before the code is checked, so attempts sent at once are all counted. Null: too many, check nothing.
 * undo() takes it back when the code was right, or could not be checked. Throws when it can't count (P-1: then no code
 * is checked).
 */
export async function startCodeAttempt(email: string): Promise<{ undo: () => Promise<void> } | null> {
  const ip = visitorIp(await headers())
  const network = ip && visitorNetwork(ip)
  const db = supabaseProdService()
  const { data: id, error } = await db.rpc('start_code_attempt', {
    // no address to go by (never on Vercel): only the email's own count
    p_visitor: network && hash(network),
    p_address: hash(`${network ?? ''} ${email}`),
  })
  if (error) throw new Error(`start_code_attempt: ${error.message}`)
  if (id === null) return null
  return {
    async undo() {
      const { error: undoError } = await db.from('sign_in_attempts').delete().eq('id', id)
      // one attempt too many is counted for ten minutes: no reason to stop a sign-in
      if (undoError) reportError(undoError, { level: 'error' })
    },
  }
}
