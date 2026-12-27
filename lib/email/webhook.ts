import { normalizeEmail } from '@/lib/email/normalize'

/** what we read of a Resend webhook event (`EmailBouncedEvent` and `EmailComplainedEvent` in the `resend` package) */
export type ResendEvent = { type: string; data: { to: string[]; bounce?: { type?: string } } }

/**
 * The addresses an event says never to mail again, and why (A-18, spec §10.2): a permanent bounce or a spam
 * complaint. Null for everything else. A transient bounce (a full mailbox, a server that is down) can still
 * deliver next time, so it is left alone.
 */
export function suppressionFor(e: ResendEvent): { emails: string[]; source: 'bounce' | 'complaint' } | null {
  if (e.type === 'email.bounced' && e.data.bounce?.type === 'Permanent') return { emails: e.data.to.map(normalizeEmail), source: 'bounce' }
  if (e.type === 'email.complained') return { emails: e.data.to.map(normalizeEmail), source: 'complaint' }
  return null
}
