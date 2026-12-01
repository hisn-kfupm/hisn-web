import { beforeEach, describe, expect, it, vi } from 'vitest'

/* dev-2 D2-13: the one-click endpoint's and the action's failures, with the token check and the write mocked */
vi.mock('server-only', () => ({}))
const audience = vi.hoisted(() => ({ unsubscribe: vi.fn(), announcementAudience: vi.fn() }))
vi.mock('@/lib/email/audience', () => audience)
const tokens = vi.hoisted(() => ({ verifyTokenDetailed: vi.fn() }))
vi.mock('@/lib/tokens/sign', () => tokens)
const report = vi.hoisted(() => ({ reportError: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => report)

import { GET, POST } from '@/app/api/unsubscribe/route'
import { confirmUnsubscribe } from '@/app/unsubscribe/actions'

const post = (query: string) => POST(new Request(`http://localhost/api/unsubscribe${query}`, { method: 'POST', body: 'List-Unsubscribe=One-Click' }))

beforeEach(() => {
  vi.clearAllMocks()
  tokens.verifyTokenDetailed.mockReturnValue({ ok: true, sub: 'someone@test.local' })
  audience.unsubscribe.mockResolvedValue(undefined)
})

describe('POST /api/unsubscribe', () => {
  it('checks the query’s token as an unsubscribe token and unsubscribes its address by header', async () => {
    expect((await post('?t=abc.def')).status).toBe(200)
    expect(tokens.verifyTokenDetailed).toHaveBeenCalledWith('abc.def', 'unsub')
    expect(audience.unsubscribe).toHaveBeenCalledWith('someone@test.local', 'header')
  })

  it('a write that fails is reported and answered 500, so the mail client can try again', async () => {
    audience.unsubscribe.mockRejectedValueOnce(new Error('db down'))
    const res = await post('?t=abc.def')
    expect(res.status).toBe(500)
    expect(await res.text()).toBe('')
    expect(report.reportError).toHaveBeenCalledTimes(1)
  })

  it('an invalid token never writes', async () => {
    tokens.verifyTokenDetailed.mockReturnValueOnce({ ok: false, reason: 'invalid' })
    expect((await post('?t=abc.def')).status).toBe(400)
    expect(audience.unsubscribe).not.toHaveBeenCalled()
  })
})

describe('GET /api/unsubscribe', () => {
  it('never checks or writes anything: it only sends the visitor to the confirm page', async () => {
    const res = await GET(new Request('http://localhost/api/unsubscribe?t=abc.def'))
    expect(res.status).toBe(307)
    expect(res.headers.get('Location')).toBe('/ar/unsubscribe?t=abc.def')
    expect(audience.unsubscribe).not.toHaveBeenCalled()
    expect(tokens.verifyTokenDetailed).not.toHaveBeenCalled()
  })

  it('keeps an odd token as one query value', async () => {
    const res = await GET(new Request('http://localhost/api/unsubscribe?t=a%26result%3Ddone'))
    expect(res.headers.get('Location')).toBe('/ar/unsubscribe?t=a%26result%3Ddone')
  })
})

describe('confirmUnsubscribe', () => {
  it('a write that fails is reported and thrown, so the page shows its error', async () => {
    audience.unsubscribe.mockRejectedValueOnce(new Error('db down'))
    await expect(confirmUnsubscribe('abc.def')).rejects.toThrow('db down')
    expect(report.reportError).toHaveBeenCalledTimes(1)
  })

  it('unsubscribes the token’s address by link', async () => {
    expect(await confirmUnsubscribe('abc.def')).toBe('done')
    expect(audience.unsubscribe).toHaveBeenCalledWith('someone@test.local', 'link')
    expect(report.reportError).not.toHaveBeenCalled()
  })
})
