import { createHash, timingSafeEqual } from 'node:crypto'
import { TALENT_FORM_OPEN } from '@/lib/config/flags'
import { retryNotices } from '@/lib/email/announce'
import { flushStale } from '@/lib/email/outbox'
import { sendTalentOpen } from '@/lib/email/talent-open'
import { serverEnv } from '@/lib/env'
import { reportError } from '@/lib/monitoring/report'

/*
  Vercel Cron, every 10 minutes (vercel.json): sends the emails an action left queued for more than 2 minutes
  (dev-2 D2-8, spec §10.3), and the failed ones whose next attempt is due. Vercel sends Authorization: Bearer
  <CRON_SECRET>; anything else gets 401.
  Then the change and cancellation notices that failed or were left halfway, and, while the talent form is open, "your
  talent form is open" (A-27, spec §10.7). Each comes after the emails people are waiting for, and its failure is
  reported without changing the answer or stopping the next.
*/

/** the two values compared in constant time (hashed first, so their lengths match) */
const same = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest())

export async function GET(request: Request): Promise<Response> {
  const authorization = request.headers.get('authorization')
  if (authorization === null || !same(authorization, `Bearer ${serverEnv().CRON_SECRET}`)) return new Response(null, { status: 401 })
  let flushed: Awaited<ReturnType<typeof flushStale>>
  try {
    flushed = await flushStale()
  } catch (thrown) {
    reportError(thrown, { level: 'error', tags: { alert: 'cron' } })
    return new Response(null, { status: 500 })
  }
  for (const next of [retryNotices, ...(TALENT_FORM_OPEN ? [sendTalentOpen] : [])]) {
    try {
      await next()
    } catch (thrown) {
      reportError(thrown, { level: 'error', tags: { alert: 'cron' } })
    }
  }
  return Response.json(flushed)
}
