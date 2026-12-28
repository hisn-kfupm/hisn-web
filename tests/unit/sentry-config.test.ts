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

describe('where the values live', () => {
  const read = (path: string) => readFileSync(path, 'utf8').replace(/^\s*#.*\n/gm, '')

  it('.env.example names the DSN without a value, and not the upload token, which the app never reads', () => {
    const example = read('.env.example')
    expect(example).toMatch(/^NEXT_PUBLIC_SENTRY_DSN=$/m)
    expect(example).not.toContain('SENTRY_AUTH_TOKEN')
  })

  // the `production` environment gives its secrets to runs from main only, after the owner's review
  it('only the step that builds production gets the token', () => {
    const main = read('.github/workflows/main.yml')
    const [deploy, ...others] = main.split(/^ {2}(?=[\w-]+:\n)/m).filter((job) => job.includes('SENTRY_AUTH_TOKEN'))
    expect(others).toEqual([])
    expect(deploy).toMatch(/^deploy:\n/)
    expect(deploy).toMatch(/^ {4}environment: production$/m)
    const steps = deploy.split(/^ {6}- /m).filter((step) => step.includes('SENTRY_AUTH_TOKEN'))
    expect(steps).toHaveLength(1)
    expect(steps[0]).toContain('run: vercel build --prod')
    expect(steps[0]).toContain('SENTRY_AUTH_TOKEN: ${{ secrets.SENTRY_AUTH_TOKEN }}')
    expect(steps[0]).toMatch(/SENTRY_ORG: .+\n\s+SENTRY_PROJECT: .+/)
  })

  it('no pull request job sees it', () => {
    expect(read('.github/workflows/pr.yml')).not.toContain('SENTRY')
  })
})
