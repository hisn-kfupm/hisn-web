import 'server-only'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { serverEnv } from '@/lib/env'

/*
  The signed tokens (spec §8.5). In email links: unsubscribe, and cancel a registration or waitlist place.
  For attendance (§7.12): the door QR, an online event's QR screen, and a remembered scan.
  Format: base64url(JSON.stringify(payload)) + '.' + base64url(HMAC-SHA256(TOKEN_SECRET, first part)).
  A token carries no language; the link's path does (/ar/… or /en/…).
*/

export type TokenPayload =
  | { kind: 'unsub'; sub: string } // sub = normalized email; no expiry
  | { kind: 'cancel'; sub: string; ver: number } // no expiry: the event may move, so its start now decides
  | { kind: 'checkin'; sub: string; ver: number } // registration id and version; no expiry (the event may move)
  | { kind: 'event_qr'; sub: string } // event id; no expiry; the screen checks the event's time
  | { kind: 'attend_pass'; sub: string; exp: number } // event id; 15 minutes; only ever in an httpOnly cookie
// cancel: sub = registration id as string; ver = registrations.registration_version. Links sent before 29 Dec 2026 also
// carry exp, the event's start as it was then; it is ignored.
// exp = Unix SECONDS

export type TokenKind = TokenPayload['kind']

/** what each kind carries besides sub, matching TokenPayload */
const CARRIES: Record<TokenKind, { ver: boolean; exp: boolean }> = {
  unsub: { ver: false, exp: false },
  cancel: { ver: true, exp: false },
  checkin: { ver: true, exp: false },
  event_qr: { ver: false, exp: false },
  attend_pass: { ver: false, exp: true },
}

type VerifyResult = { ok: true; sub: string; ver?: number } | { ok: false; reason: 'invalid' | 'expired' }

const invalid = (): VerifyResult => ({ ok: false, reason: 'invalid' })

function signature(body: string): string {
  return createHmac('sha256', serverEnv().TOKEN_SECRET).update(body).digest('base64url')
}

export function signToken(p: TokenPayload): string {
  const body = Buffer.from(JSON.stringify(p), 'utf8').toString('base64url')
  return `${body}.${signature(body)}`
}

/**
 * Compares the encoded signatures rather than the decoded bytes: base64url decoding is lenient, so
 * comparing bytes would let several spellings of one signature pass. Each token has exactly one.
 */
function sameSignature(given: string, expected: string): boolean {
  const a = Buffer.from(given, 'utf8')
  const b = Buffer.from(expected, 'utf8')
  return a.length === b.length && timingSafeEqual(a, b)
}

/** the payload part as a JSON object, or null */
function decode(body: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * Bad format, bad signature, wrong kind, or a payload that does not match TokenPayload (ver must be
 * an integer ≥ 1 and exp a finite number, for the kinds that carry them) → 'invalid'. Only a well-formed token of a
 * kind with exp can be 'expired': exp <= the current Unix second.
 */
export function verifyTokenDetailed(t: string, kind: TokenKind): VerifyResult {
  const parts = t.split('.')
  if (parts.length !== 2 || !parts[0] || !parts[1]) return invalid()
  const [body, sig] = parts
  if (!sameSignature(sig, signature(body))) return invalid()

  const payload = decode(body)
  if (!payload || payload.kind !== kind || typeof payload.sub !== 'string') return invalid()

  const { sub, ver, exp } = payload
  const carries = CARRIES[kind]
  if (carries.ver && (typeof ver !== 'number' || !Number.isInteger(ver) || ver < 1)) return invalid()
  if (carries.exp) {
    // Without a finite exp the token would never expire.
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return invalid()
    if (exp <= Math.floor(Date.now() / 1000)) return { ok: false, reason: 'expired' }
  }
  return carries.ver ? { ok: true, sub, ver: ver as number } : { ok: true, sub }
}

/** verifyTokenDetailed without the reason: null for any failure; ver only for the kinds that carry it */
export function verifyToken(t: string, kind: TokenKind): { sub: string; ver?: number } | null {
  const result = verifyTokenDetailed(t, kind)
  if (!result.ok) return null
  return result.ver === undefined ? { sub: result.sub } : { sub: result.sub, ver: result.ver }
}
