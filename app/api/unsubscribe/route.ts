import { unsubscribe } from '@/lib/email/audience'
import { reportError } from '@/lib/monitoring/report'
import { verifyTokenDetailed } from '@/lib/tokens/sign'

/*
  The List-Unsubscribe address in announcement emails (dev-2 D2-13, spec §10.4, RFC 8058). It has no language: the
  token carries none. POST is the one-click unsubscribe mail clients send; GET only shows the confirm page (HR-5).
*/

/**
 * One click (RFC 8058): the token is the query's ?t=; the body ('List-Unsubscribe=One-Click') is ignored. 200 with
 * an empty body once unsubscribed, again on every repeat; 400 for a token that isn't a valid unsubscribe token;
 * 500 when the write fails, so the mail client can try again.
 */
export async function POST(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get('t')
  const verified = token ? verifyTokenDetailed(token, 'unsub') : null
  if (!verified?.ok) return new Response(null, { status: 400 })
  try {
    await unsubscribe(verified.sub, 'header')
  } catch (thrown) {
    reportError(thrown, { level: 'error' })
    return new Response(null, { status: 500 })
  }
  return new Response(null, { status: 200 })
}

/** Opening the address in a browser: a 307 to the Arabic confirm page (it has the language switcher). Never writes. */
export async function GET(req: Request): Promise<Response> {
  const token = new URL(req.url).searchParams.get('t')
  const location = token === null ? '/ar/unsubscribe' : `/ar/unsubscribe?${new URLSearchParams({ t: token })}`
  return new Response(null, { status: 307, headers: { Location: location } })
}
