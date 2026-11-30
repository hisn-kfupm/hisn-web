import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => router }))
vi.mock('@/app/admin/actions', () => ({ saveEvent: vi.fn(), setStatus: vi.fn(), deleteEvent: vi.fn() }))

import { StatusControls } from '@/components/admin/StatusControls'
import { WarningBanners } from '@/components/admin/WarningBanners'
import { EventForm } from '@/components/admin/EventForm'
import { deleteEvent, saveEvent, setStatus } from '@/app/admin/actions'
import type { EventInput } from '@/lib/admin/event-schema'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

afterEach(() => {
  vi.mocked(setStatus).mockReset()
  vi.mocked(deleteEvent).mockReset()
  vi.mocked(saveEvent).mockReset()
  router.refresh.mockReset()
  router.push.mockReset()
})

const button = (key: Parameters<typeof t>[1]) => screen.queryByRole('button', { name: t('ar', key) })

/* dev-1 D1-15 (spec §7.11): publish, unpublish, cancel and delete on the edit page, and its two warnings */
describe('StatusControls', () => {
  it('a draft: publish or delete', () => {
    render(<StatusControls id={5} status="draft" />)
    expect(screen.getByText(t('ar', 'admin.status.draft'))).toBeInTheDocument()
    expect(button('admin.status.publish')).not.toBeNull()
    expect(button('admin.status.delete')).not.toBeNull()
    expect(button('admin.status.unpublish')).toBeNull()
    expect(button('admin.status.cancel')).toBeNull()
  })

  it('published: back to draft, cancel or delete', () => {
    render(<StatusControls id={5} status="published" />)
    expect(button('admin.status.unpublish')).not.toBeNull()
    expect(button('admin.status.cancel')).not.toBeNull()
    expect(button('admin.status.delete')).not.toBeNull()
    expect(button('admin.status.publish')).toBeNull()
  })

  it('cancelled: publish again or delete', () => {
    render(<StatusControls id={5} status="cancelled" />)
    expect(button('admin.status.republish')).not.toBeNull()
    expect(button('admin.status.delete')).not.toBeNull()
    expect(button('admin.status.cancel')).toBeNull()
  })

  it('publishing calls setStatus, then shows the page again with its new status', async () => {
    vi.mocked(setStatus).mockResolvedValue({ ok: true })
    render(<StatusControls id={5} status="draft" />)
    fireEvent.click(button('admin.status.publish')!)
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
    expect(setStatus).toHaveBeenCalledWith(5, 'published')
    expect(await screen.findByText(t('ar', 'admin.status.changed'))).toBeInTheDocument()
  })

  it('a refused publish says why', async () => {
    vi.mocked(setStatus).mockResolvedValue({ ok: false, reason: 'missing_meeting_url' })
    render(<StatusControls id={5} status="draft" />)
    fireEvent.click(button('admin.status.publish')!)
    expect(await screen.findByText(t('ar', 'admin.status.reason.missingMeetingUrl'))).toBeInTheDocument()
    expect(router.refresh).not.toHaveBeenCalled()
  })

  it('a refused unpublish says why', async () => {
    vi.mocked(setStatus).mockResolvedValue({ ok: false, reason: 'has_registrations' })
    render(<StatusControls id={5} status="published" />)
    fireEvent.click(button('admin.status.unpublish')!)
    expect(await screen.findByText(t('ar', 'admin.status.reason.hasRegistrationsDraft'))).toBeInTheDocument()
  })

  it('cancelling asks first, then sets the status', async () => {
    vi.mocked(setStatus).mockResolvedValue({ ok: true })
    render(<StatusControls id={5} status="published" />)
    fireEvent.click(button('admin.status.cancel')!)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(t('ar', 'admin.status.cancelBody'))).toBeInTheDocument()
    expect(setStatus).not.toHaveBeenCalled()
    fireEvent.click(within(dialog).getByRole('button', { name: t('ar', 'admin.status.cancelYes') }))
    await waitFor(() => expect(setStatus).toHaveBeenCalledWith(5, 'cancelled'))
  })

  it('deleting asks first, then goes back to the list', async () => {
    vi.mocked(deleteEvent).mockResolvedValue({ ok: true })
    render(<StatusControls id={5} status="draft" />)
    fireEvent.click(button('admin.status.delete')!)
    expect(deleteEvent).not.toHaveBeenCalled()
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'admin.status.deleteYes') }))
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/admin'))
    expect(deleteEvent).toHaveBeenCalledWith(5)
  })

  it('a refused delete says why and stays', async () => {
    vi.mocked(deleteEvent).mockResolvedValue({ ok: false, reason: 'has_registrations' })
    render(<StatusControls id={5} status="published" />)
    fireEvent.click(button('admin.status.delete')!)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'admin.status.deleteYes') }))
    expect(await screen.findByText(t('ar', 'admin.status.reason.hasRegistrationsDelete'))).toBeInTheDocument()
    expect(router.push).not.toHaveBeenCalled()
  })

  it('a failure says so', async () => {
    vi.mocked(setStatus).mockRejectedValue(new Error('network'))
    render(<StatusControls id={5} status="draft" />)
    fireEvent.click(button('admin.status.publish')!)
    expect(await screen.findByText(t('ar', 'admin.status.reason.failed'))).toBeInTheDocument()
  })
})

describe('WarningBanners', () => {
  it('more people registered than the new capacity: the warning, in Arabic digits', () => {
    render(<WarningBanners capacityWarning={{ registered: 30, capacity: 20 }} registered={30} />)
    expect(screen.getByText(t('ar', 'admin.capacityWarning', { registered: fmtNum(30, 'ar'), capacity: fmtNum(20, 'ar') }))).toBeInTheDocument()
  })

  it('a change people registered haven’t heard about: how many, and a link to the notices, where the change notice is sent (D2-15)', () => {
    render(<WarningBanners changed={['time']} registered={3} />)
    expect(screen.getByText(t('ar', 'admin.notNotified', { n: fmtNum(3, 'ar') }))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('ar', 'admin.notify') })).toHaveAttribute('href', '#admin-notices')
  })

  it('nothing to warn about: nothing rendered', () => {
    const { container } = render(<WarningBanners registered={3} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('EventForm after a save', () => {
  const stored: EventInput = {
    id: 5,
    title: 'يوم الطائرات المسيّرة',
    description: 'وصف',
    titleEn: null,
    descriptionEn: null,
    departmentCode: null,
    startsAtLocal: '2026-12-01T18:00',
    endsAtLocal: '2026-12-01T20:00',
    format: 'in_person',
    location: 'مبنى ٢٢',
    meetingUrl: null,
    presenter: null,
    capacity: 20,
    registrationClosesAtLocal: null,
    imageUrl: null,
    recordingUrl: null,
  }

  it('shows the warnings the save reports', async () => {
    vi.mocked(saveEvent).mockResolvedValue({ ok: true, id: 5, capacityWarning: { registered: 30, capacity: 20 }, changedFieldsWithRegistrants: ['location'] })
    render(<EventForm initial={stored} registered={30} />)
    fireEvent.click(screen.getByRole('button', { name: t('ar', 'admin.form.save') }))
    expect(await screen.findByText(t('ar', 'admin.notNotified', { n: fmtNum(30, 'ar') }))).toBeInTheDocument()
    expect(screen.getByText(t('ar', 'admin.capacityWarning', { registered: fmtNum(30, 'ar'), capacity: fmtNum(20, 'ar') }))).toBeInTheDocument()
  })
})
