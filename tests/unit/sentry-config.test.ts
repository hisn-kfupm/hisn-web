// @vitest-environment node
// A-15: the browser, the server and the edge each start Sentry with the scrub filter, and only when a DSN is set.
import { existsSync, readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const sentry = vi.hoisted(() => ({ init: vi.fn(), captureRequestError: vi.fn(), captureRouterTransitionStart: vi.fn() }))
vi.mock('@sentry/nextjs', () => sentry)

const DSN = 'https://public@sentry.test/1'

beforeEach(() => {
  vi.resetModules()
  sentry.init.mockClear()
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', DSN)
})
afterEach(() => vi.unstubAllEnvs())

const configs = {
  browser: () => import('@/instrumentation-client'),
  server: () => import('@/sentry.server.config'),
  edge: () => import('@/sentry.edge.config'),
}

describe.each(Object.entries(configs))('Sentry in the %s', (_, load) => {
  it('starts once, with every privacy option as scrub.ts sets it', async () => {
    await load()
    // after load(), so it is the copy of the module that the config read
    const { sentryPrivacy } = await import('@/lib/monitoring/scrub')
    expect(sentry.init).toHaveBeenCalledTimes(1)
    const [options] = sentry.init.mock.calls[0]
    expect(options).toMatchObject({ dsn: DSN, tracesSampleRate: 0.1 })
    for (const [name, value] of Object.entries(sentryPrivacy)) expect(options[name], name).toBe(value)
    // anything else set here could record more than scrub.ts knows about
    expect(Object.keys(options).sort()).toEqual(['dsn', 'tracesSampleRate', ...Object.keys(sentryPrivacy)].sort())
  })
})

describe('instrumentation.ts', () => {
  it.each(['nodejs', 'edge'])('starts Sentry once in the %s runtime', async (runtime) => {
    vi.stubEnv('NEXT_RUNTIME', runtime)
    await (await import('@/instrumentation')).register()
    expect(sentry.init).toHaveBeenCalledTimes(1)
  })

  it("reports the errors Next catches on the server", async () => {
    expect((await import('@/instrumentation')).onRequestError).toBe(sentry.captureRequestError)
  })
})

it('page changes in the browser are traced', async () => {
  expect((await import('@/instrumentation-client')).onRouterTransitionStart).toBe(sentry.captureRouterTransitionStart)
})

it('the old browser file name, which Turbopack ignores, is not used', () => {
  expect(existsSync('sentry.client.config.ts')).toBe(false)
})

describe('.env.example', () => {
  it.each(['NEXT_PUBLIC_SENTRY_DSN', 'SENTRY_AUTH_TOKEN', 'SENTRY_ORG', 'SENTRY_PROJECT'])('names %s and holds no value for it', (name) => {
    expect(readFileSync('.env.example', 'utf8')).toMatch(new RegExp(`^${name}=$`, 'm'))
  })
})
