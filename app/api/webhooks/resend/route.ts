import { Webhook } from 'svix'
import { supabaseProdService } from '@/lib/db/prod'
import { suppressionFor, type ResendEvent } from '@/lib/email/webhook'
import { serverEnv } from '@/lib/env'
import { reportError } from '@/lib/monitoring/report'

/*
  Resend calls this when an email bounces or is reported as spam (A-18, spec §10.2). The address goes into
  email_unsubscribes and its profile's announcements turn off, so it is never sent another announcement.
  Anyone can reach this address, so nothing is read from the body until its signature is verified.
*/

const answer = (status: number) => new Response(null, { status })

/**
 * 200 once handled, also for an event that changes nothing; 400 for a bad or missing signature, or one signed more
 * than 5 minutes ago; 500 when we could not do it (no secret set, a database error), so Resend sends it again.
 */
export async function POST(req: Request): Promise<Response> {
  let webhook: Webhook
  try {
    const secret = serverEnv().RESEND_WEBHOOK_SECRET
    if (!secret) throw new Error('RESEND_WEBHOOK_SECRET is not set')
    webhook = new Webhook(secret)
  } catch (thrown) {
    reportError(thrown, { level: 'error' })
    return answer(500)
  }

  // the exact bytes received: the signature covers them, not the parsed event
  const body = await req.text()
  let event: ResendEvent
  try {
    webhook.verify(body, {
      'svix-id': req.headers.get('svix-id') ?? '',
      'svix-timestamp': req.headers.get('svix-timestamp') ?? '',
      'svix-signature': req.headers.get('svix-signature') ?? '',
    })
    event = JSON.parse(body) as ResendEvent // verify() only checks; it does not return the event
  } catch {
    return answer(400)
  }

  try {
    const { emails, source } = suppressionFor(event) ?? { emails: [], source: null }
    for (const email of emails) {
      const { error } = await supabaseProdService().rpc('suppress_email', { p_email: email, p_source: source })
      // the message only: addresses are personal data
      if (error) throw new Error(`resend webhook: could not write (${error.message})`)
    }
  } catch (thrown) {
    reportError(thrown, { level: 'error' })
    return answer(500)
  }
  return answer(200)
}
