import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { serverEnv } from '@/lib/env'
import { latinDigits } from '@/lib/i18n/number'

/*
  The 8-digit code an online event's screen shows (spec §7.12). It changes every minute and is computed from
  TOKEN_SECRET, never stored. It says nothing about whether the event is under way: the caller checks that.
*/

const MINUTE_MS = 60_000

/** The ':' keeps this apart from the signed tokens (lib/tokens/sign.ts), whose signed text is always base64url. */
function codeFor(eventId: number, minute: number): string {
  const mac = createHmac('sha256', serverEnv().TOKEN_SECRET).update(`attendance-code:${eventId}:${minute}`).digest()
  // 48 bits, so taking the remainder favours no code noticeably
  return String(mac.readUIntBE(0, 6) % 100_000_000).padStart(8, '0')
}

const minuteOf = (at: Date) => Math.floor(at.getTime() / MINUTE_MS)

/** 8 digits, one per event and minute */
export function attendanceCode(eventId: number, at: Date): string {
  return codeFor(eventId, minuteOf(at))
}

/** Whether `input` is this minute's code or the previous one's. Spaces and Eastern Arabic digits are accepted. */
export function isCurrentCode(eventId: number, input: string, at: Date): boolean {
  const typed = latinDigits(input).replace(/\s/g, '')
  if (!/^[0-9]{8}$/.test(typed)) return false

  const given = Buffer.from(typed)
  const minute = minuteOf(at)
  // Both are always compared, so the time taken doesn't tell which one matched.
  const matches = [minute, minute - 1].map((m) => timingSafeEqual(given, Buffer.from(codeFor(eventId, m))))
  return matches.includes(true)
}
