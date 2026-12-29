import 'server-only'
import { isIP } from 'node:net'

/*
  Who is signing in, for the limits on it (spec §7.1). Supabase Auth limits code requests, code checks and session
  renewals by IP address. The site calls it from the server, so to Supabase every visitor has the site's address and they
  all share one limit: one person guessing codes, or a busy evening, stops everyone. visitorFetch passes the visitor's
  own address on ("IP address forwarding", turned on in Supabase: docs/launch-runbook.md). Supabase believes it only with
  a secret API key (sb_secret_…), which also goes past row-level security, so that key is sent to Supabase Auth alone.

  Without SUPABASE_SECRET_KEY (locally, previews) sign-in works as before, under the shared limit.
*/

/**
 * The visitor's IP address, or null. Only from headers Vercel sets itself, over anything the visitor sent; never from
 * X-Forwarded-For, which anyone can write where nothing overwrites it.
 */
export function visitorIp(headers: Pick<Headers, 'get'>): string | null {
  const address = (headers.get('x-vercel-forwarded-for') ?? headers.get('x-real-ip'))?.split(',')[0].trim()
  return address && isIP(address) !== 0 ? address : null
}

/**
 * What counts as one visitor: an IPv4 address, or the first half (/64) of an IPv6 one, since one home or phone has all
 * the addresses in the other half.
 */
export function visitorNetwork(ip: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (mapped) return mapped[1]
  if (isIP(ip) !== 6) return ip
  const [head, tail] = ip.toLowerCase().split('%')[0].split('::')
  const start = head ? head.split(':') : []
  const end = tail ? tail.split(':') : []
  const groups = tail === undefined ? start : [...start, ...Array<string>(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end]
  return groups.slice(0, 4).map((group) => group.replace(/^0+(?=.)/, '')).join(':')
}

/**
 * fetch for a Supabase client that acts for a visitor: requests to Supabase Auth carry the visitor's address and the
 * secret key it needs; every other request goes out untouched, with the client's own key. A signed-in person's token
 * stays as it is. Read from process.env, not serverEnv(), which the proxy must not depend on.
 */
export function visitorFetch(projectUrl: string, publicKey: string, headers: Pick<Headers, 'get'>): typeof fetch {
  const secret = process.env.SUPABASE_SECRET_KEY
  const ip = visitorIp(headers)
  // the older service_role key is not accepted for this
  if (!ip || !secret?.startsWith('sb_secret_')) return (input, init) => fetch(input, init)
  const { origin } = new URL(projectUrl)
  return (input, init) => {
    // parsed first, so no spelling of another path passes for this one
    const url = new URL(input instanceof Request ? input.url : input)
    if (input instanceof Request || url.origin !== origin || !url.pathname.startsWith('/auth/v1/') || url.pathname.startsWith('/auth/v1/admin')) return fetch(input, init)
    const forwarded = new Headers(init?.headers)
    forwarded.set('apikey', secret)
    if (forwarded.get('authorization') === `Bearer ${publicKey}`) forwarded.set('authorization', `Bearer ${secret}`)
    forwarded.set('sb-forwarded-for', ip)
    return fetch(url, { ...init, headers: forwarded })
  }
}
