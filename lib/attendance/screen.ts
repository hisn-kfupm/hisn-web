import 'server-only'
import { attendanceCode } from './code'
import { onlineState, screenEvent, site } from './online'
import { qrSvg } from './qr'
import type { ScreenState } from './screen-state'
import type { PublicEvent } from '@/lib/events/types'
import type { Locale } from '@/lib/i18n/locale'

const MINUTE_MS = 60_000

/**
 * What an online event's QR screen shows now (A-26, spec §7.12), or null when its link opens nothing. The code and its
 * QR exist only while the event runs; the QR opens the site in the screen's language.
 */
export async function screenFor(token: string | null | undefined, locale: Locale, now: Date): Promise<{ event: PublicEvent; screen: ScreenState } | null> {
  const event = await screenEvent(token)
  const state = onlineState(event, now)
  if (!event || state === null) return null
  if (state !== 'open') return { event, screen: { state } }

  const code = attendanceCode(event.id, now)
  const nextMinute = (Math.floor(now.getTime() / MINUTE_MS) + 1) * MINUTE_MS
  return {
    event,
    screen: {
      state,
      code,
      qr: await qrSvg(`${site()}/api/attend?${new URLSearchParams({ e: String(event.id), c: code, l: locale })}`),
      nextAt: new Date(Math.min(nextMinute, Date.parse(event.endsAt))).toISOString(),
    },
  }
}
