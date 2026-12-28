import { afterEach, describe, expect, it, vi } from 'vitest'
import { stripDraft, t } from '@/lib/i18n/t'
import { latestRecordings, upcomingEvents } from '@/lib/events/queries'
import ar from '@/lib/i18n/ar.json'
import en from '@/lib/i18n/en.json'

// no database in unit tests: the stand-in events (tests/fixtures), as the queries' own db test reads the seed
vi.mock('@/lib/events/queries', () => import('@/tests/fixtures/event-queries'))
vi.mock('@/lib/events/seats', () => import('@/tests/fixtures/event-seats'))

afterEach(() => vi.unstubAllEnvs())

// the Arabic is final (A-30), so the English drafts show how the marker behaves
describe('draft markers', () => {
  it('has none left in the Arabic', () => {
    expect(Object.entries(ar).filter(([, text]) => text.includes('«مؤقت»'))).toEqual([])
  })

  it('keeps « «مؤقت» » by default', () => {
    expect(t('en', 'nav.menuOpen')).toBe(en['nav.menuOpen'])
    expect(t('en', 'nav.menuOpen')).toContain('«مؤقت»')
  })

  it('strips the marker and its leading space when NEXT_PUBLIC_HIDE_DRAFT_MARKERS=1', () => {
    vi.stubEnv('NEXT_PUBLIC_HIDE_DRAFT_MARKERS', '1')
    expect(t('en', 'nav.menuOpen')).toBe(en['nav.menuOpen'].replace(' «مؤقت»', ''))
    expect(t('en', 'nav.menuOpen')).not.toContain('مؤقت')
    expect(t('en', 'seats.left', { n: 3 })).not.toContain('مؤقت')
  })

  it('leaves approved lines alone', () => {
    vi.stubEnv('NEXT_PUBLIC_HIDE_DRAFT_MARKERS', '1')
    expect(t('ar', 'brand.slogan')).toBe(ar['brand.slogan'])
    expect(t('ar', 'brand.closing')).toBe(ar['brand.closing'])
  })

  it('only reacts to the value 1', () => {
    vi.stubEnv('NEXT_PUBLIC_HIDE_DRAFT_MARKERS', '0')
    expect(t('en', 'nav.menuOpen')).toContain('«مؤقت»')
  })

  it('strips the marker from stand-in event titles and descriptions when the flag is on', async () => {
    vi.stubEnv('NEXT_PUBLIC_HIDE_DRAFT_MARKERS', '1')
    const events = [...(await upcomingEvents({ limit: 10 })), ...(await latestRecordings({ limit: 10 }))]
    expect(events.length).toBeGreaterThan(0)
    for (const e of events) {
      expect(e.title).not.toContain('مؤقت')
      expect(e.description).not.toContain('مؤقت')
    }
  })

  it('keeps the marker on stand-in rows without the flag', async () => {
    const [first] = await upcomingEvents({ limit: 1 })
    expect(first.title).toContain('«مؤقت»')
    expect(stripDraft('نص «مؤقت»')).toBe('نص «مؤقت»')
  })
})
