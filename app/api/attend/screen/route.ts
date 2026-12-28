import { screenFor } from '@/lib/attendance/screen'
import { DEFAULT_LOCALE, isLocale } from '@/lib/i18n/locale'

/*
  GET /api/attend/screen?t=…&l=…: what an online event's QR screen shows now (A-26, spec §7.12). The screen asks again
  each time the code changes. The signed link is the only key: no session, and nothing personal in the answer.
  `l` is the screen's language, for the QR's address. A link that shows nothing → 404.
*/

const HEADERS = { 'Cache-Control': 'no-store' }

export async function GET(req: Request): Promise<Response> {
  const query = new URL(req.url).searchParams
  const locale = query.get('l') ?? DEFAULT_LOCALE
  const found = await screenFor(query.get('t'), isLocale(locale) ? locale : DEFAULT_LOCALE, new Date())
  return found ? Response.json(found.screen, { headers: HEADERS }) : new Response(null, { status: 404, headers: HEADERS })
}
