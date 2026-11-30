import { afterEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import type { EventInput } from '@/lib/admin/event-schema'

const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn() }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => router }))
vi.mock('@/app/admin/actions', () => ({ saveEvent: vi.fn() }))

import { EventForm } from '@/components/admin/EventForm'
import { saveEvent } from '@/app/admin/actions'
import { emptyEvent } from '@/lib/admin/event-schema'
import { t } from '@/lib/i18n/t'

afterEach(() => {
  vi.mocked(saveEvent).mockReset()
  router.replace.mockReset()
  router.refresh.mockReset()
})

const stored: EventInput = {
  id: 5,
  title: 'يوم الطائرات المسيّرة',
  description: 'لقاء مع مهندسي الأنظمة غير المأهولة.',
  titleEn: 'Drone Day',
  descriptionEn: null,
  departmentCode: 'SYSTEMS_INTEGRATION',
  startsAtLocal: '2026-12-01T18:00',
  endsAtLocal: '2026-12-01T20:00',
  format: 'in_person',
  location: 'مبنى ٢٢، القاعة ١',
  meetingUrl: null,
  presenter: null,
  capacity: 40,
  registrationClosesAtLocal: null,
  imageUrl: null,
  recordingUrl: null,
}

const field = (key: string) => screen.getByLabelText(t('ar', key as Parameters<typeof t>[1]), { exact: false }) as HTMLInputElement
const type = (key: string, value: string) => fireEvent.change(field(key), { target: { value } })
const save = () => fireEvent.click(screen.getByRole('button', { name: t('ar', 'admin.form.save') }))

/* dev-1 D1-14 (spec §7.11): the admin's create/edit form, Arabic only */
describe('EventForm', () => {
  it('types the English title and description left to right, in English, and needs neither', () => {
    render(<EventForm initial={emptyEvent()} />)
    for (const key of ['admin.field.titleEn', 'admin.field.descriptionEn']) {
      expect(field(key)).toHaveAttribute('dir', 'ltr')
      expect(field(key)).toHaveAttribute('lang', 'en')
      expect(field(key)).not.toBeRequired()
    }
  })

  it('asks for the meeting link only for an online event', () => {
    render(<EventForm initial={emptyEvent()} />)
    expect(screen.queryByLabelText(t('ar', 'admin.field.meetingUrl'), { exact: false })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: t('ar', 'event.format.online') }))
    expect(field('admin.field.meetingUrl')).toHaveAttribute('type', 'url')
  })

  it('shows each problem beside its field and saves nothing', async () => {
    render(<EventForm initial={stored} />)
    type('admin.field.endsAt', '2026-12-01T17:00')
    type('admin.field.title', '')
    save()
    expect(await screen.findByText(t('ar', 'admin.error.endsAt'))).toBeInTheDocument()
    expect(screen.getByText(t('ar', 'admin.error.title'))).toBeInTheDocument()
    expect(field('admin.field.endsAt')).toHaveAttribute('aria-invalid', 'true')
    expect(field('admin.field.endsAt').getAttribute('aria-describedby')).toContain(screen.getByText(t('ar', 'admin.error.endsAt')).closest('[id]')!.id)
    expect(document.activeElement).toBe(field('admin.field.title'))
    expect(saveEvent).not.toHaveBeenCalled()
  })

  it('creates an event from what was typed, then opens its edit page', async () => {
    vi.mocked(saveEvent).mockResolvedValue({ ok: true, id: 77 })
    render(<EventForm initial={emptyEvent()} />)
    type('admin.field.title', 'يوم الطائرات المسيّرة')
    type('admin.field.description', 'وصف')
    type('admin.field.startsAt', '2026-12-01T18:00')
    type('admin.field.endsAt', '2026-12-01T20:00')
    type('admin.field.location', 'مبنى ٢٢')
    type('admin.field.capacity', '٤٠')
    save()
    await waitFor(() => expect(saveEvent).toHaveBeenCalledTimes(1))
    expect(vi.mocked(saveEvent).mock.calls[0][0]).toEqual({
      title: 'يوم الطائرات المسيّرة',
      description: 'وصف',
      titleEn: '',
      descriptionEn: '',
      departmentCode: null,
      startsAtLocal: '2026-12-01T18:00',
      endsAtLocal: '2026-12-01T20:00',
      format: 'in_person',
      location: 'مبنى ٢٢',
      meetingUrl: null,
      presenter: '',
      capacity: 40,
      registrationClosesAtLocal: null,
      imageUrl: '',
      recordingUrl: '',
    })
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/admin/events/77?saved=1'))
  })

  it('saves an edit under the same id, with no limit when capacity is empty, and says it was saved', async () => {
    vi.mocked(saveEvent).mockResolvedValue({ ok: true, id: 5 })
    render(<EventForm initial={stored} />)
    type('admin.field.capacity', '')
    save()
    expect(await screen.findByText(t('ar', 'admin.form.saved'))).toBeInTheDocument()
    expect(vi.mocked(saveEvent).mock.calls[0][0]).toMatchObject({ id: 5, capacity: null, titleEn: 'Drone Day' })
    expect(router.refresh).toHaveBeenCalled()
  })

  it('shows the errors the server sends back', async () => {
    vi.mocked(saveEvent).mockResolvedValue({ ok: false, errors: { recordingUrl: 'admin.error.recordingUrl' } })
    render(<EventForm initial={stored} />)
    save()
    expect(await screen.findByText(t('ar', 'admin.error.recordingUrl'))).toBeInTheDocument()
  })

  it('says so when the save fails, and keeps what was typed', async () => {
    vi.mocked(saveEvent).mockRejectedValue(new Error('network'))
    render(<EventForm initial={stored} />)
    type('admin.field.presenter', 'م. سارة')
    save()
    expect(await screen.findByText(t('ar', 'admin.error.saveFailed'))).toBeInTheDocument()
    expect(field('admin.field.presenter').value).toBe('م. سارة')
  })

  it('confirms a new event after it opens on its edit page', () => {
    render(<EventForm initial={stored} justSaved />)
    expect(screen.getByText(t('ar', 'admin.form.saved'))).toBeInTheDocument()
  })

  it('fills an edit with the event as stored', () => {
    render(<EventForm initial={stored} />)
    expect(field('admin.field.title').value).toBe(stored.title)
    expect(field('admin.field.startsAt').value).toBe('2026-12-01T18:00')
    expect(field('admin.field.capacity').value).toBe('40')
    expect(field('admin.field.titleEn').value).toBe('Drone Day')
    expect((screen.getByRole('combobox', { name: t('ar', 'admin.field.department') }) as HTMLSelectElement).value).toBe('SYSTEMS_INTEGRATION')
  })
})
