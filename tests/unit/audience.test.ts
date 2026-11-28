import { beforeEach, describe, expect, it, vi } from 'vitest'

/* dev-2 D2-13: announcementAudience's paging and failures, and unsubscribe's call, with the database mocked */
vi.mock('server-only', () => ({}))
const report = vi.hoisted(() => ({ reportError: vi.fn() }))
vi.mock('@/lib/monitoring/report', () => report)

type Row = { email: string; locale: string }
type Answer = { data: Row[] | null; error: { message: string } | null }

const db = vi.hoisted(() => ({
  /** the answers to the audience's pages, in order; an empty page once they run out */
  pages: [] as { data: { email: string; locale: string }[] | null; error: { message: string } | null }[],
  /** each page's request: its filters, order and limit */
  asked: [] as Record<string, unknown>[],
  rpc: vi.fn(),
}))

/** a stand-in for the query builder: it records what was asked and answers the next page */
function audienceQuery() {
  const asked: Record<string, unknown> = {}
  db.asked.push(asked)
  const builder = {
    order: (column: string, opts?: unknown) => ((asked.order = [column, opts]), builder),
    limit: (n: number) => ((asked.limit = n), builder),
    gt: (column: string, value: unknown) => ((asked.gt = [column, value]), builder),
    then: (resolve: (a: Answer) => unknown, reject: (e: unknown) => unknown) => Promise.resolve(db.pages.shift() ?? { data: [], error: null }).then(resolve, reject),
  }
  return builder
}

vi.mock('@/lib/db/prod', () => ({ supabaseProdService: () => ({ rpc: db.rpc }) }))

import { announcementAudience, unsubscribe } from '@/lib/email/audience'

const rows = (from: number, n: number, locale = 'ar'): Row[] => Array.from({ length: n }, (_, i) => ({ email: `p${String(from + i).padStart(5, '0')}@test.local`, locale }))
const sorted = { order: ['email', { ascending: true }], limit: 1000 }

beforeEach(() => {
  vi.clearAllMocks()
  db.pages = []
  db.asked = []
  db.rpc.mockImplementation((fn: string) => (fn === 'announcement_audience' ? audienceQuery() : Promise.resolve({ data: null, error: null })))
})

describe('announcementAudience', () => {
  it('reads page after page by email until one comes back empty, so nobody past the API’s 1,000 rows is missed', async () => {
    db.pages = [{ data: rows(0, 1000), error: null }, { data: rows(1000, 3), error: null }]
    const audience = await announcementAudience()
    expect(audience).toHaveLength(1003)
    expect(db.asked).toStrictEqual([sorted, { ...sorted, gt: ['email', 'p00999@test.local'] }, { ...sorted, gt: ['email', 'p01002@test.local'] }])
  })

  it('a server that returns fewer rows than asked still gets read to the end', async () => {
    db.pages = [{ data: rows(0, 999), error: null }, { data: rows(999, 999), error: null }]
    expect(await announcementAudience()).toHaveLength(1998)
    expect(db.asked).toHaveLength(3)
  })

  it('an error on any page throws: never a partial audience', async () => {
    db.pages = [{ data: rows(0, 1000), error: null }, { data: null, error: { message: 'boom' } }]
    await expect(announcementAudience()).rejects.toThrow()
  })

  it('sorted by email, one entry per email, and a language that is not ar or en reads as ar', async () => {
    db.pages = [
      {
        data: [
          { email: 'b@test.local', locale: 'en' },
          { email: 'a@test.local', locale: 'ar' },
          { email: 'b@test.local', locale: 'ar' },
          { email: 'c@test.local', locale: 'xx' },
        ],
        error: null,
      },
    ]
    expect(await announcementAudience()).toStrictEqual([
      { email: 'a@test.local', locale: 'ar' },
      { email: 'b@test.local', locale: 'en' },
      { email: 'c@test.local', locale: 'ar' },
    ])
    expect(report.reportError).not.toHaveBeenCalled()
  })

  it('leaves out an address its own unsubscribe link could not match (normalizeEmail would change it), and reports the count only', async () => {
    db.pages = [{ data: [{ email: '﻿hidden@test.local', locale: 'ar' }, { email: 'kept@test.local', locale: 'en' }, { email: 'Upper@test.local', locale: 'ar' }], error: null }]
    expect(await announcementAudience()).toStrictEqual([{ email: 'kept@test.local', locale: 'en' }])
    expect(report.reportError).toHaveBeenCalledTimes(1)
    const [error] = report.reportError.mock.calls[0] as [Error]
    expect(error.message).toContain('2 address')
    expect(error.message).not.toMatch(/hidden|upper/i)
  })
})

describe('unsubscribe', () => {
  it('sends the normalized address and the source to unsubscribe_email', async () => {
    await unsubscribe('  Someone@Test.Local ', 'header')
    expect(db.rpc).toHaveBeenCalledWith('unsubscribe_email', { p_email: 'someone@test.local', p_source: 'header' })
  })

  it('a database error throws', async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } })
    await expect(unsubscribe('someone@test.local', 'link')).rejects.toThrow()
  })
})
