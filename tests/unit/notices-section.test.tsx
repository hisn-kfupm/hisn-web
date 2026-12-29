import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'

/* dev-2 D2-15: which notice panels the edit page shows, with the database and D2-14's progress mocked */
const data = vi.hoisted(() => ({
  startedAt: null as string | null,
  progress: {} as Record<string, { total: number; sent: number; failed: number; queued: number; unsure?: number; outdated?: number }>,
  /** how many a cancellation would reach now (D2-14's cancellationRecipientCount) */
  pending: 0,
  emails: { failed: 0, unsure: 0 },
}))
vi.mock('@/lib/db/prod', () => ({
  supabaseProdServer: async () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { announcement_started_at: data.startedAt }, error: null }) }) }) }),
  }),
}))
vi.mock('@/lib/email/announce', () => ({
  noticeProgress: async (_id: number, kind: string) => data.progress[kind] ?? { total: 0, sent: 0, failed: 0, queued: 0 },
  cancellationRecipientCount: async () => data.pending,
}))
vi.mock('@/lib/email/outbox', () => ({ failedEmails: async () => data.emails }))
vi.mock('@/app/admin/actions', () => ({}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }))

import { NoticesSection } from '@/components/admin/NoticesSection'
import type { EventStatus } from '@/app/admin/actions'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

async function show(status: EventStatus, registered = 0) {
  const element = await NoticesSection({ id: 7, status, registered })
  return element === null ? null : render(element)
}
const panel = (kind: 'announcement' | 'event_cancelled' | 'event_changed') => document.getElementById(`admin-notice-${kind}`)
const canPreview = (kind: 'announcement' | 'event_cancelled' | 'event_changed') =>
  Boolean(panel(kind)?.querySelector('button') && [...panel(kind)!.querySelectorAll('button')].some((b) => b.textContent === t('ar', 'admin.notice.preview')))

beforeEach(() => {
  data.startedAt = null
  data.progress = {}
  data.pending = 0
  data.emails = { failed: 0, unsure: 0 }
})

describe('NoticesSection', () => {
  it('a draft: nothing to send, so nothing shown', async () => {
    expect(await show('draft')).toBeNull()
  })

  it('a published event with people registered: announcement, cancel & notify and the change notice can each start', async () => {
    await show('published', 3)
    expect(screen.getByRole('heading', { name: t('ar', 'admin.notice.section') })).toBeInTheDocument()
    expect(canPreview('announcement')).toBe(true)
    expect(canPreview('event_cancelled')).toBe(true)
    expect(canPreview('event_changed')).toBe(true)
  })

  it('nobody registered: no change notice to start', async () => {
    await show('published', 0)
    expect(panel('event_changed')).toBeNull()
  })

  it('announced: its progress, never a second start', async () => {
    data.startedAt = '2026-11-30T10:00:00Z'
    data.progress.announcement = { total: 40, sent: 25, failed: 0, queued: 15 }
    await show('published')
    expect(canPreview('announcement')).toBe(false)
    expect(panel('announcement')?.textContent).toContain(t('ar', 'admin.progress', { sent: fmtNum(25, 'ar'), total: fmtNum(40, 'ar') }))
  })

  it('cancelled and told: the cancellation’s progress; no announcement and no change notice', async () => {
    data.progress.event_cancelled = { total: 3, sent: 3, failed: 0, queued: 0 }
    await show('cancelled', 2)
    expect(panel('announcement')).toBeNull()
    expect(panel('event_changed')).toBeNull()
    expect(canPreview('event_cancelled')).toBe(false)
    expect(panel('event_cancelled')?.textContent).toContain(t('ar', 'admin.progress', { sent: fmtNum(3, 'ar'), total: fmtNum(3, 'ar') }))
  })

  // review fix (1 Dec): a cancelled event published again, and cancelled a second time
  it('cancelled a second time, with people registered since the first was sent: a second cancellation can start', async () => {
    data.progress.event_cancelled = { total: 3, sent: 3, failed: 0, queued: 0 }
    data.pending = 2
    await show('cancelled', 5)
    expect(canPreview('event_cancelled')).toBe(true)
  })

  it('cancelled with a cancellation still being sent: no second one until it is done, whoever is waiting', async () => {
    data.progress.event_cancelled = { total: 3, sent: 1, failed: 0, queued: 2 }
    data.pending = 1
    await show('cancelled', 4)
    expect(canPreview('event_cancelled')).toBe(false)
  })

  it('published again after a cancellation was sent: cancel & notify is offered again', async () => {
    data.progress.event_cancelled = { total: 3, sent: 3, failed: 0, queued: 0 }
    data.pending = 1
    await show('published', 4)
    expect(canPreview('event_cancelled')).toBe(true)
  })

  it('registration emails that failed: how many, and the button to resend them, whatever the event’s status', async () => {
    data.emails = { failed: 3, unsure: 0 }
    for (const status of ['published', 'cancelled'] as const) {
      const view = await show(status, 5)
      expect(document.getElementById('admin-registration-emails')?.textContent).toContain(t('ar', 'admin.notice.failed', { n: fmtNum(3, 'ar') }))
      expect(screen.getByRole('button', { name: t('ar', 'admin.notice.resend') })).toBeEnabled()
      view!.unmount()
    }
  })

  it('no registration email failed: nothing about them', async () => {
    await show('published', 5)
    expect(document.getElementById('admin-registration-emails')).toBeNull()
  })

  it('a notice’s failures that can’t go again: said, without the button', async () => {
    data.progress.event_cancelled = { total: 5, sent: 2, failed: 3, queued: 0, unsure: 2, outdated: 1 }
    await show('published', 5)
    expect(panel('event_cancelled')?.textContent).toContain(t('ar', 'admin.emails.unsure', { n: fmtNum(2, 'ar') }))
    expect(panel('event_cancelled')?.textContent).toContain(t('ar', 'admin.notice.outdated.event_cancelled', { n: fmtNum(1, 'ar') }))
    expect(screen.queryByRole('button', { name: t('ar', 'admin.notice.resend') })).toBeNull()
  })

  it('a change notice under way: its progress, and no new one until it is done', async () => {
    data.progress.event_changed = { total: 5, sent: 2, failed: 0, queued: 3 }
    await show('published', 5)
    expect(canPreview('event_changed')).toBe(false)
    expect(panel('event_changed')?.textContent).toContain(t('ar', 'admin.progress', { sent: fmtNum(2, 'ar'), total: fmtNum(5, 'ar') }))
  })
})
