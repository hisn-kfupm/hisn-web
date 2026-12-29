import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

/* dev-2 D2-15: the admin's notice panel (spec §7.11), with its server actions mocked */
const actions = vi.hoisted(() => ({
  previewNotice: vi.fn(),
  sendAnnouncementAction: vi.fn(),
  continueAction: vi.fn(),
  cancelAndNotifyAction: vi.fn(),
  notifyChangeAction: vi.fn(),
}))
vi.mock('@/app/admin/actions', () => actions)
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

import { NoticePanel } from '@/components/admin/NoticePanel'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

// approved values only: the email subjects of the seed's event 101
const arSubject = t('ar', 'email.announcement.subject', { title: 'فعالية تجريبية 101' })
const enSubject = t('en', 'email.announcement.subject', { title: 'Test event 101' })
const PREVIEW = {
  previews: { ar: { subject: arSubject, html: `<html dir="rtl"><body>${arSubject}</body></html>` }, en: { subject: enSubject, html: `<html dir="ltr"><body>${enSubject}</body></html>` } },
  recipients: 12,
}

/** continueAction's answer: this call's numbers, and where the notice stands on the server after it */
const answer = (sent: number, failed: number, remaining: number, progress: { total: number; sent: number; failed: number; queued: number; unsure?: number; outdated?: number }) => ({ sent, failed, remaining, progress })

const button = (key: Parameters<typeof t>[1]) => screen.getByRole('button', { name: t('ar', key) })
const progressText = (sent: number, total: number) => t('ar', 'admin.progress', { sent: fmtNum(sent, 'ar'), total: fmtNum(total, 'ar') })

/** calls that don't answer while the test looks; each is answered (nothing left) after its test, so no loop runs on */
let hanging: (() => void)[] = []
const never = () => new Promise((resolve) => hanging.push(() => resolve(answer(0, 0, 0, { total: 0, sent: 0, failed: 0, queued: 0 }))))
afterEach(async () => {
  for (const settle of hanging) settle()
  hanging = []
  await new Promise((resolve) => setTimeout(resolve, 0))
})

/** a button once it is there and enabled (the preview's call ends just after its result shows) */
async function ready(key: Parameters<typeof t>[1]) {
  const found = await screen.findByRole('button', { name: t('ar', key) })
  await waitFor(() => expect(found).toBeEnabled())
  return found
}

/** preview, send, then confirm in the dialog */
async function startSending(container: HTMLElement, kind: 'announcement' | 'event_cancelled' = 'announcement') {
  fireEvent.click(button('admin.notice.preview'))
  fireEvent.click(await ready(`admin.notice.send.${kind}`))
  const dialog = container.querySelector('dialog')!
  fireEvent.click(within(dialog).getByRole('button', { name: t('ar', 'admin.notice.confirm.yes') }))
  return dialog
}

beforeEach(() => {
  vi.clearAllMocks()
  actions.previewNotice.mockReset().mockResolvedValue(PREVIEW)
  actions.sendAnnouncementAction.mockReset().mockResolvedValue({ total: 12 })
  actions.continueAction.mockReset()
  actions.cancelAndNotifyAction.mockReset()
})

describe('NoticePanel', () => {
  it('the preview shows both languages in two iframes, with their subjects and the count; its labels are ar.json values', async () => {
    const { container } = render(<NoticePanel eventId={7} kind="announcement" canStart />)
    expect(screen.getByRole('heading', { name: t('ar', 'admin.notice.heading.announcement') })).toBeInTheDocument()
    fireEvent.click(button('admin.notice.preview'))
    await screen.findByText(t('ar', 'admin.notice.recipients', { n: fmtNum(12, 'ar') }))
    expect(actions.previewNotice).toHaveBeenCalledWith(7, 'announcement')
    const frames = [...container.querySelectorAll('iframe')]
    expect(frames.map((f) => [f.title, f.getAttribute('srcdoc'), f.getAttribute('sandbox')])).toStrictEqual([
      [t('ar', 'admin.notice.previewAr'), PREVIEW.previews.ar.html, ''],
      [t('ar', 'admin.notice.previewEn'), PREVIEW.previews.en.html, ''],
    ])
    expect(screen.getByText(arSubject)).toBeInTheDocument()
    expect(screen.getByText(enSubject)).toBeInTheDocument()
  })

  it('after confirming, every button is disabled while the sending runs, the dialog’s confirm included', async () => {
    actions.continueAction.mockImplementation(never)
    const { container } = render(<NoticePanel eventId={7} kind="announcement" canStart />)
    const dialog = await startSending(container)
    await waitFor(() => expect(actions.continueAction).toHaveBeenCalledWith(7, 'announcement', false))
    // the dialog closes once the send has started; its confirm stays disabled while the sending runs
    expect(within(dialog).getByRole('button', { name: t('ar', 'admin.notice.confirm.yes'), hidden: true })).toBeDisabled()
    for (const b of screen.queryAllByRole('button')) expect(b).toBeDisabled()
  })

  it('resuming a notice with failures: continue and resend are both disabled while a call runs', async () => {
    actions.continueAction.mockImplementation(never)
    render(<NoticePanel eventId={7} kind="announcement" canStart={false} progress={{ total: 10, sent: 6, failed: 2, queued: 2 }} />)
    expect(screen.getByText(progressText(6, 10))).toBeInTheDocument()
    fireEvent.click(button('admin.notice.continue'))
    await waitFor(() => expect(button('admin.notice.continue')).toBeDisabled())
    expect(button('admin.notice.resend')).toBeDisabled()
  })

  it('sends until nothing is left, showing the server’s progress, then says it is complete; preview and send never come back', async () => {
    actions.continueAction
      .mockResolvedValueOnce(answer(100, 0, 50, { total: 150, sent: 100, failed: 0, queued: 50 }))
      .mockResolvedValueOnce(answer(50, 0, 0, { total: 150, sent: 150, failed: 0, queued: 0 }))
    actions.sendAnnouncementAction.mockResolvedValue({ total: 150 })
    const { container } = render(<NoticePanel eventId={7} kind="announcement" canStart />)
    await startSending(container)
    await screen.findByText(t('ar', 'admin.notice.done'))
    expect(screen.getByText(progressText(150, 150))).toBeInTheDocument()
    expect(actions.continueAction).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: t('ar', 'admin.notice.preview') })).toBeNull()
    expect(screen.queryByRole('button', { name: t('ar', 'admin.notice.send.announcement') })).toBeNull()
  })

  it('the counts are the server’s: an earlier answer that was lost still shows', async () => {
    // this call sent 10, but the server has 12 sent (2 from a call whose answer never came back)
    actions.continueAction.mockResolvedValue(answer(10, 0, 0, { total: 12, sent: 12, failed: 0, queued: 0 }))
    render(<NoticePanel eventId={7} kind="announcement" canStart={false} progress={{ total: 12, sent: 0, failed: 0, queued: 12 }} />)
    fireEvent.click(button('admin.notice.continue'))
    await screen.findByText(t('ar', 'admin.notice.done'))
    expect(screen.getByText(progressText(12, 12))).toBeInTheDocument()
  })

  it('a run that ends with failures does not say complete: it says how many, and offers the resend', async () => {
    actions.continueAction.mockResolvedValue(answer(8, 2, 0, { total: 10, sent: 8, failed: 2, queued: 0 }))
    render(<NoticePanel eventId={7} kind="announcement" canStart={false} progress={{ total: 10, sent: 0, failed: 0, queued: 10 }} />)
    fireEvent.click(button('admin.notice.continue'))
    await screen.findByText(t('ar', 'admin.notice.failed', { n: fmtNum(2, 'ar') }))
    await ready('admin.notice.resend')
    expect(screen.queryByText(t('ar', 'admin.notice.done'))).toBeNull()
  })

  it('"resend to failed only" sends the failed again (failedOnly)', async () => {
    actions.continueAction.mockResolvedValue(answer(2, 0, 0, { total: 3, sent: 3, failed: 0, queued: 0 }))
    render(<NoticePanel eventId={7} kind="announcement" canStart={false} progress={{ total: 3, sent: 1, failed: 2, queued: 0 }} />)
    expect(screen.getByText(t('ar', 'admin.notice.failed', { n: fmtNum(2, 'ar') }))).toBeInTheDocument()
    fireEvent.click(button('admin.notice.resend'))
    await screen.findByText(t('ar', 'admin.notice.done'))
    expect(actions.continueAction).toHaveBeenCalledWith(7, 'announcement', true)
    expect(screen.getByText(progressText(3, 3))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('ar', 'admin.notice.resend') })).toBeNull()
  })

  // review of #85, finding 4
  it('failures that can’t go again: how many and why, and no resend', () => {
    for (const kind of ['event_changed', 'event_cancelled', 'announcement'] as const) {
      const view = render(<NoticePanel eventId={7} kind={kind} canStart={false} progress={{ total: 6, sent: 1, failed: 5, queued: 0, unsure: 3, outdated: 2 }} />)
      expect(screen.getByText(t('ar', 'admin.emails.unsure', { n: fmtNum(3, 'ar') }))).toBeInTheDocument()
      expect(screen.getByText(t('ar', `admin.notice.outdated.${kind}`, { n: fmtNum(2, 'ar') }))).toBeInTheDocument()
      expect(screen.queryByText(/تعذّر إرسال/)).toBeNull()
      expect(screen.queryByRole('button', { name: t('ar', 'admin.notice.resend') })).toBeNull()
      view.unmount()
    }
  })

  it('some can go again: only those are counted as failed, and sending them ends the run', async () => {
    actions.continueAction.mockResolvedValue(answer(1, 0, 0, { total: 6, sent: 4, failed: 2, queued: 0, unsure: 2, outdated: 0 }))
    render(<NoticePanel eventId={7} kind="event_cancelled" canStart={false} progress={{ total: 6, sent: 3, failed: 3, queued: 0, unsure: 2, outdated: 0 }} />)
    expect(screen.getByText(t('ar', 'admin.notice.failed', { n: fmtNum(1, 'ar') }))).toBeInTheDocument()
    fireEvent.click(button('admin.notice.resend'))
    await screen.findByText(t('ar', 'admin.notice.done'))
    expect(screen.queryByRole('button', { name: t('ar', 'admin.notice.resend') })).toBeNull()
    expect(screen.getByText(t('ar', 'admin.emails.unsure', { n: fmtNum(2, 'ar') }))).toBeInTheDocument()
  })

  it('a refusal is said, and nothing is sent', async () => {
    actions.sendAnnouncementAction.mockResolvedValue({ error: 'already_started' })
    const { container } = render(<NoticePanel eventId={7} kind="announcement" canStart />)
    await startSending(container)
    await screen.findByText(t('ar', 'admin.notice.error.already_started'))
    expect(actions.continueAction).not.toHaveBeenCalled()
  })

  it('a failed call is said, and sending can go on', async () => {
    actions.continueAction.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(answer(12, 0, 0, { total: 12, sent: 12, failed: 0, queued: 0 }))
    const { container } = render(<NoticePanel eventId={7} kind="announcement" canStart />)
    await startSending(container)
    await screen.findByText(t('ar', 'admin.notice.error.failed'))
    fireEvent.click(await ready('admin.notice.continue'))
    await screen.findByText(t('ar', 'admin.notice.done'))
  })

  it('when another call holds the rows (nothing sent, some left), it waits, tries again, then says so', async () => {
    actions.continueAction.mockResolvedValue(answer(0, 0, 5, { total: 5, sent: 0, failed: 0, queued: 5 }))
    render(<NoticePanel eventId={7} kind="announcement" canStart={false} progress={{ total: 5, sent: 0, failed: 0, queued: 5 }} pauseMs={1} />)
    fireEvent.click(button('admin.notice.continue'))
    await screen.findByText(t('ar', 'admin.notice.waiting'))
    expect(actions.continueAction).toHaveBeenCalledTimes(3)
    expect(button('admin.notice.continue')).toBeEnabled()
  })

  it('cancel & notify refreshes the page as soon as it has started (the status changed), before any sending', async () => {
    actions.continueAction.mockImplementation(never)
    actions.cancelAndNotifyAction.mockResolvedValue({ ok: true, total: 4 })
    const { container } = render(<NoticePanel eventId={7} kind="event_cancelled" canStart />)
    await startSending(container, 'event_cancelled')
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(actions.cancelAndNotifyAction).toHaveBeenCalledWith(7)
  })

  it('nobody to tell is said, after the start and for an announcement that went to nobody', async () => {
    actions.cancelAndNotifyAction.mockResolvedValue({ ok: true, total: 0 })
    const { container, unmount } = render(<NoticePanel eventId={7} kind="event_cancelled" canStart />)
    await startSending(container, 'event_cancelled')
    await screen.findByText(t('ar', 'admin.notice.nobody'))
    expect(actions.continueAction).not.toHaveBeenCalled()
    unmount()
    render(<NoticePanel eventId={7} kind="announcement" canStart={false} progress={{ total: 0, sent: 0, failed: 0, queued: 0 }} />)
    expect(screen.getByText(t('ar', 'admin.notice.nobody'))).toBeInTheDocument()
  })

  it('takes the page’s numbers when it is read again, and can no longer start once the page says so', () => {
    const { rerender } = render(<NoticePanel eventId={7} kind="event_changed" canStart progress={{ total: 0, sent: 0, failed: 0, queued: 0 }} />)
    expect(button('admin.notice.preview')).toBeEnabled()
    rerender(<NoticePanel eventId={7} kind="event_changed" canStart={false} progress={{ total: 4, sent: 1, failed: 0, queued: 3 }} />)
    expect(screen.getByText(progressText(1, 4))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('ar', 'admin.notice.preview') })).toBeNull()
  })
})
