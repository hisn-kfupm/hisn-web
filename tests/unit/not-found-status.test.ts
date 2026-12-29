// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server'

// Requests that pass through also refresh the Supabase session (D2-4); no session here.
vi.mock('@supabase/ssr', () => ({
  createServerClient: () => ({ auth: { getClaims: async () => ({ data: null, error: null }) } }),
}))

vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ TOKEN_SECRET: 'unit-test-secret-0123456789abcdef', SITE_URL: 'http://localhost' }) }))
// no database in unit tests: eventExists answers from the stand-in events (tests/fixtures)
vi.mock('@/lib/events/queries', () => import('@/tests/fixtures/event-queries'))
import { config, proxy } from '@/proxy'
import { departments } from '@/lib/data/labels'
import { STAND_IN_IDS } from '@/tests/fixtures/stand-in'
import { isMissingAttendance, isMissingPage, notFoundPath } from '@/lib/routing/missing'

/*
  Unknown department and event pages must answer 404, not 200 (Abdullah, 22 Nov). With Cache
  Components the page starts streaming its 200 shell before notFound() can run, so the check
  happens in the Proxy, before rendering (Next docs: streaming guide, "Status codes").
*/
const exists = async (id: number) => id === 9001

describe('isMissingPage', () => {
  it('flags an unknown department slug and lets the six through', async () => {
    expect(await isMissingPage('/departments/nope', exists)).toBe(true)
    for (const d of departments) expect(await isMissingPage(`/departments/${d.slug}`, exists)).toBe(false)
  })

  it('flags an unknown or non-numeric event id and lets a public event through', async () => {
    expect(await isMissingPage('/events/999999', exists)).toBe(true)
    expect(await isMissingPage('/events/abc', exists)).toBe(true)
    expect(await isMissingPage('/events/12a', exists)).toBe(true)
    expect(await isMissingPage('/events/9001', exists)).toBe(false)
  })

  // the database refuses a number past bigint, and the page answered 500: such an address never reaches it
  it('flags an event number too long to be an id without asking the database', async () => {
    const lookup = vi.fn(async () => true)
    for (const id of ['99999999999999999999', '9223372036854775808', '9'.repeat(400)]) {
      expect(await isMissingPage(`/ar/events/${id}`, lookup), id).toBe(true)
      expect(await isMissingAttendance(new URL(`/ar/events/${id}/attend`, 'http://localhost'), { onlineEventExists: lookup, screenWorks: async () => true }), id).toBe(true)
    }
    expect(lookup).not.toHaveBeenCalled()
  })

  it('reads the /ar and /en paths the pages move to as well', async () => {
    expect(await isMissingPage('/en/departments/nope', exists)).toBe(true)
    expect(await isMissingPage('/ar/events/999999', exists)).toBe(true)
    expect(await isMissingPage('/ar/events/9001', exists)).toBe(false)
    expect(await isMissingPage('/en/departments/cybersecurity', exists)).toBe(false)
  })

  it('leaves every other path alone', async () => {
    for (const p of ['/', '/events', '/library', '/departments', '/events/9001/extra', '/talent']) {
      expect(await isMissingPage(p, exists)).toBe(false)
    }
  })
})

/* A-26: only an online event has an attendance page, and only a signed link has a QR screen */
describe('isMissingAttendance', () => {
  const lookups = { onlineEventExists: async (id: number) => id === 9003, screenWorks: async (token: string | null) => token === 'good' }
  const missing = (path: string) => isMissingAttendance(new URL(path, 'http://localhost'), lookups)

  it('flags the attendance page of an unknown, in-person or badly named event', async () => {
    expect(await missing('/ar/events/9003/attend')).toBe(false)
    for (const p of ['/ar/events/9001/attend', '/en/events/999999/attend', '/en/events/abc/attend']) expect(await missing(p), p).toBe(true)
  })

  it('flags a QR screen whose link does not work', async () => {
    expect(await missing('/ar/attend/screen?t=good')).toBe(false)
    for (const p of ['/ar/attend/screen', '/en/attend/screen?t=bad', '/ar/attend/screen/?t=']) expect(await missing(p), p).toBe(true)
  })

  it('leaves every other path alone', async () => {
    for (const p of ['/ar/events/9001', '/ar/events/9001/attend/extra', '/ar/events', '/api/attend', '/api/attend/screen']) expect(await missing(p), p).toBe(false)
  })
})

describe('proxy', () => {
  const run = (path: string) => proxy(new NextRequest(`http://localhost${path}`))

  // Unprefixed paths are redirected to /ar first (D2-4, tests/unit/proxy.test.ts), so these carry a locale.
  it('rewrites a missing page to the 404 page in its own language, before it renders', async () => {
    for (const p of ['/ar/departments/nope', '/ar/events/abc', '/ar/events/99999999999999999999']) {
      expect((await run(p)).headers.get('x-middleware-rewrite'), p).toBe('http://localhost/ar/_not-found-page')
    }
    for (const p of ['/en/events/999999', `/en/events/${STAND_IN_IDS.draft}`, '/en/departments/nope']) {
      expect((await run(p)).headers.get('x-middleware-rewrite'), p).toBe('http://localhost/en/_not-found-page')
    }
  })

  it('does the same for an attendance page or a QR screen that is not there (A-26)', async () => {
    for (const p of ['/ar/events/9001/attend', '/ar/events/999999/attend', '/ar/attend/screen', '/ar/attend/screen?t=x.y']) {
      expect((await run(p)).headers.get('x-middleware-rewrite'), p).toBe('http://localhost/ar/_not-found-page')
    }
    // 9003 is online
    expect((await run('/en/events/9003/attend')).headers.get('x-middleware-next')).toBe('1')
  })

  it('targets a path under a real locale that no page claims, which app/[locale]/[...rest] answers with notFound()', () => {
    // '/_not-found-page' would match app/[locale] (locale "_not-found-page") and get Next's bare 404;
    // '/_not-found' is cached for a year
    expect(notFoundPath('/ar/events/1')).toBe('/ar/_not-found-page')
    expect(notFoundPath('/en/departments/nope')).toBe('/en/_not-found-page')
    expect(notFoundPath('/events/1')).toBe('/ar/_not-found-page')
  })

  it('lets real pages through untouched, a cancelled event included', async () => {
    for (const p of ['/ar/events/9001', `/en/events/${STAND_IN_IDS.cancelled}`, `/ar/events/${STAND_IN_IDS.pastWithRecording}`, '/en/departments/sector-awareness']) {
      const res = await run(p)
      expect(res.headers.get('x-middleware-rewrite'), p).toBeNull()
      expect(res.headers.get('x-middleware-next'), p).toBe('1')
    }
  })

  // D2-4 widened the matcher to every page; these must stay covered
  it('runs on the department and event pages, with or without a locale', () => {
    for (const p of ['/departments/nope', '/events/999999', '/ar/departments/nope', '/en/events/999999']) {
      expect(unstable_doesMiddlewareMatch({ config, url: `http://localhost${p}` }), p).toBe(true)
    }
  })
})
