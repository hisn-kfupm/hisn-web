import { beforeEach, describe, expect, it, vi } from 'vitest'

/* dev-2 D2-12: confirmCancelByToken's failures, with the database, the outbox and the token check mocked */
vi.mock('server-only', () => ({}))
const db = vi.hoisted(() => ({ rpc: vi.fn(), eventOf: vi.fn() }))
vi.mock('@/lib/db/prod', () => ({
  supabaseProdService: () => ({ rpc: db.rpc, from: () => ({ select: () => ({ eq: () => ({ single: db.eventOf }) }) }) }),
}))
const outbox = vi.hoisted(() => ({ flushQueuedForEvent: vi.fn() }))
vi.mock('@/lib/email/outbox', () => outbox)
const report = vi.hoisted(() => ({ reportError: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => report)
const cache = vi.hoisted(() => ({ revalidatePath: vi.fn() }))
vi.mock('next/cache', () => cache)
const tokens = vi.hoisted(() => ({ verifyTokenDetailed: vi.fn() }))
vi.mock('@/lib/tokens/sign', () => tokens)

import { confirmCancelByToken } from '@/app/registrations/cancel/actions'

beforeEach(() => {
  vi.clearAllMocks()
  tokens.verifyTokenDetailed.mockReturnValue({ ok: true, sub: '12', ver: 3 })
  db.rpc.mockResolvedValue({ data: 'cancelled', error: null })
  db.eventOf.mockResolvedValue({ data: { event_id: 7 }, error: null })
  outbox.flushQueuedForEvent.mockResolvedValue(undefined)
})

describe('confirmCancelByToken', () => {
  it('cancels the token’s registration at its version, sends what that queued, and refreshes the pages that show it', async () => {
    expect(await confirmCancelByToken('token')).toBe('cancelled')
    expect(tokens.verifyTokenDetailed).toHaveBeenCalledWith('token', 'cancel')
    expect(db.rpc).toHaveBeenCalledWith('cancel_registration_by_id', { p_registration_id: 12, p_version: 3 })
    expect(outbox.flushQueuedForEvent).toHaveBeenCalledWith(7)
    expect(cache.revalidatePath.mock.calls.map(([path]) => path).sort()).toStrictEqual(['/ar/account', '/ar/events/7', '/en/account', '/en/events/7'])
    expect(report.reportError).not.toHaveBeenCalled()
  })

  it('maps the database answers: not_found is already, started is started; neither sends anything', async () => {
    db.rpc.mockResolvedValueOnce({ data: 'not_found', error: null })
    expect(await confirmCancelByToken('token')).toBe('already')
    db.rpc.mockResolvedValueOnce({ data: 'started', error: null })
    expect(await confirmCancelByToken('token')).toBe('started')
    expect(outbox.flushQueuedForEvent).not.toHaveBeenCalled()
  })

  it('a token that fails the check never reaches the database: invalid → invalid, expired → started', async () => {
    tokens.verifyTokenDetailed.mockReturnValueOnce({ ok: false, reason: 'invalid' })
    expect(await confirmCancelByToken('token')).toBe('invalid')
    tokens.verifyTokenDetailed.mockReturnValueOnce({ ok: false, reason: 'expired' })
    expect(await confirmCancelByToken('token')).toBe('started')
    expect(db.rpc).not.toHaveBeenCalled()
  })

  it('a database error is reported and thrown; nothing is sent', async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    await expect(confirmCancelByToken('token')).rejects.toThrow('cancel_registration_by_id failed')
    expect(report.reportError).toHaveBeenCalledWith({ message: 'boom' }, { level: 'error' })
    expect(outbox.flushQueuedForEvent).not.toHaveBeenCalled()
  })

  it('an answer the function never gives is reported and thrown', async () => {
    db.rpc.mockResolvedValueOnce({ data: 'something else', error: null })
    await expect(confirmCancelByToken('token')).rejects.toThrow()
    expect(report.reportError).toHaveBeenCalledTimes(1)
  })

  it('a send that fails is reported and never changes the answer (the cron sends it later)', async () => {
    outbox.flushQueuedForEvent.mockRejectedValueOnce(new Error('smtp down'))
    expect(await confirmCancelByToken('token')).toBe('cancelled')
    expect(report.reportError).toHaveBeenCalledTimes(1)
    expect(cache.revalidatePath).toHaveBeenCalled()
  })

  it('when the event can’t be looked up after cancelling, that is reported and the answer stays cancelled', async () => {
    db.eventOf.mockResolvedValueOnce({ data: null, error: { message: 'gone' } })
    expect(await confirmCancelByToken('token')).toBe('cancelled')
    expect(report.reportError).toHaveBeenCalledTimes(1)
    expect(outbox.flushQueuedForEvent).not.toHaveBeenCalled()
  })
})
