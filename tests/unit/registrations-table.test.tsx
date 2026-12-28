import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'

/*
  A-23: the registrations list (spec §7.11, §7.12). The table's actions are mocked here;
  tests/db/attendance-actions.test.ts runs the real ones, and the page, against the database.
*/
const router = vi.hoisted(() => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => router }))
vi.mock('@/app/admin/attendance-actions', () => ({ markAttended: vi.fn(), unmarkAttended: vi.fn() }))

import { RegistrationsTable } from '@/components/admin/RegistrationsTable'
import { markAttended, unmarkAttended } from '@/app/admin/attendance-actions'
import { attendanceOpen, type EventRegistration } from '@/lib/admin/registrations'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

const person = (id: number, extra: Partial<EventRegistration> = {}): EventRegistration => ({
  id,
  name: `مستخدم ${id}`,
  email: `u${id}@test.local`,
  major: 'هندسة الاتصالات',
  level: 'ماجستير',
  gender: 'أنثى',
  status: 'registered',
  registeredAt: '١ ديسمبر ٢٠٢٦ في ٦:٠٠ م',
  waitlistPosition: null,
  attended: null,
  ...extra,
})
const MARK = { at: '٢٨ ديسمبر ٢٠٢٦ في ٧:٠٠ م', via: 'manual' } as const

const rowOf = (email: string) => screen.getByText(email).closest('tr')!
const markIn = (row: HTMLElement) => within(row).queryByRole('button', { name: /^تسجيل حضور/ })
const undoIn = (row: HTMLElement) => within(row).queryByRole('button', { name: /^تراجع عن حضور/ })
const count = (attended: number, total: number) =>
  t('ar', 'admin.registrations.attended', { n: fmtNum(attended, 'ar'), total: fmtNum(total, 'ar') })

beforeEach(() => {
  vi.mocked(markAttended).mockReset()
  vi.mocked(unmarkAttended).mockReset()
  router.refresh.mockReset()
})

describe('RegistrationsTable', () => {
  it('has the CSV columns in the CSV order, then attendance', () => {
    render(<RegistrationsTable rows={[person(1)]} canMark />)
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      t('ar', 'admin.export.col.name'),
      t('ar', 'admin.export.col.email'),
      t('ar', 'admin.export.col.major'),
      t('ar', 'admin.export.col.level'),
      t('ar', 'admin.export.col.gender'),
      t('ar', 'admin.export.col.status'),
      t('ar', 'admin.export.col.registeredAt'),
      t('ar', 'admin.export.col.waitlistPosition'),
      t('ar', 'admin.registrations.col.attendance'),
    ])
  })

  it('wraps the email in a left-to-right <bdi>', () => {
    render(<RegistrationsTable rows={[person(1)]} canMark />)
    const email = screen.getByText('u1@test.local')
    expect(email.tagName).toBe('BDI')
    expect(email).toHaveAttribute('dir', 'ltr')
  })

  it('mark: calls the action and reads the list again; the row then shows «يدوي» and the count goes up', async () => {
    vi.mocked(markAttended).mockResolvedValue({ result: 'marked' })
    const { rerender } = render(<RegistrationsTable rows={[person(1), person(2)]} canMark />)
    expect(screen.getByText(count(0, 2))).toBeInTheDocument()
    fireEvent.click(markIn(rowOf('u1@test.local'))!)
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1))
    expect(markAttended).toHaveBeenCalledWith(1)

    rerender(<RegistrationsTable rows={[person(1, { attended: MARK }), person(2)]} canMark />)
    const row = rowOf('u1@test.local')
    expect(row).toHaveTextContent('يدوي')
    expect(row).toHaveTextContent(MARK.at)
    expect(markIn(row)).toBeNull()
    expect(screen.getByText(count(1, 2))).toBeInTheDocument()
  })

  it('names the other two methods', () => {
    render(
      <RegistrationsTable
        rows={[person(1, { attended: { ...MARK, via: 'door' } }), person(2, { attended: { ...MARK, via: 'online' } })]}
        canMark
      />,
    )
    expect(rowOf('u1@test.local')).toHaveTextContent(t('ar', 'admin.registrations.via.door'))
    expect(rowOf('u2@test.local')).toHaveTextContent(t('ar', 'admin.registrations.via.online'))
  })

  it('undo asks first and says the talent form closes; cancelling changes nothing', async () => {
    vi.mocked(unmarkAttended).mockResolvedValue({ result: 'unmarked' })
    render(<RegistrationsTable rows={[person(1, { attended: MARK })]} canMark />)
    fireEvent.click(undoIn(rowOf('u1@test.local'))!)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText(t('ar', 'admin.registrations.undoBody'))).toBeInTheDocument()
    expect(t('ar', 'admin.registrations.undoBody')).toContain('نموذج')
    fireEvent.click(within(dialog).getByRole('button', { name: t('ar', 'admin.registrations.undoKeep') }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(unmarkAttended).not.toHaveBeenCalled()

    fireEvent.click(undoIn(rowOf('u1@test.local'))!)
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'admin.registrations.undoYes') }))
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1))
    expect(unmarkAttended).toHaveBeenCalledWith(1)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('waitlisted and cancelled rows have no button', () => {
    render(
      <RegistrationsTable
        rows={[person(1, { status: 'waitlisted', waitlistPosition: 3 }), person(2, { status: 'cancelled' })]}
        canMark
      />,
    )
    expect(rowOf('u1@test.local')).toHaveTextContent(fmtNum(3, 'ar'))
    for (const email of ['u1@test.local', 'u2@test.local']) expect(within(rowOf(email)).queryByRole('button')).toBeNull()
    expect(screen.getByText(count(0, 0))).toBeInTheDocument()
  })

  it('before marking opens: no mark button and a line saying when; an existing mark can still be undone', () => {
    render(<RegistrationsTable rows={[person(1), person(2, { attended: MARK })]} canMark={false} />)
    expect(markIn(rowOf('u1@test.local'))).toBeNull()
    expect(undoIn(rowOf('u2@test.local'))).not.toBeNull()
    expect(screen.getByText(t('ar', 'admin.registrations.notOpen'))).toBeInTheDocument()
  })

  it('two quick clicks → one call', async () => {
    let finish!: (value: { result: 'marked' }) => void
    vi.mocked(markAttended).mockReturnValue(new Promise((resolve) => (finish = resolve)))
    render(<RegistrationsTable rows={[person(1)]} canMark />)
    const button = markIn(rowOf('u1@test.local'))!
    fireEvent.click(button)
    fireEvent.click(button)
    await act(async () => finish({ result: 'marked' }))
    expect(markAttended).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['already', 'admin.registrations.result.already'],
    ['not_registered', 'admin.registrations.result.notRegistered'],
    ['not_open', 'admin.registrations.result.notOpen'],
    ['not_found', 'admin.registrations.result.notFound'],
  ] as const)('a mark answered %s says so and reads the list again', async (result, key) => {
    vi.mocked(markAttended).mockResolvedValue({ result })
    render(<RegistrationsTable rows={[person(1)]} canMark />)
    fireEvent.click(markIn(rowOf('u1@test.local'))!)
    expect(await screen.findByText(t('ar', key))).toBeInTheDocument()
    expect(router.refresh).toHaveBeenCalled()
  })

  it('a failed call says so and the button works again', async () => {
    vi.mocked(markAttended).mockRejectedValue(new Error('offline'))
    render(<RegistrationsTable rows={[person(1)]} canMark />)
    fireEvent.click(markIn(rowOf('u1@test.local'))!)
    expect(await screen.findByText(t('ar', 'admin.registrations.result.failed'))).toBeInTheDocument()
    expect(markIn(rowOf('u1@test.local'))).toBeEnabled()
  })

  it('search narrows the list by name or email; the attended line still counts everyone', () => {
    render(
      <RegistrationsTable
        rows={[person(1, { name: 'أحمد علي', attended: MARK }), person(2, { name: 'سارة خالد' }), person(3, { name: 'نورة سعد' })]}
        canMark
      />,
    )
    const search = screen.getByRole('searchbox', { name: t('ar', 'admin.registrations.search') })
    const emails = () => screen.queryAllByText(/@test\.local$/).map((e) => e.textContent)
    fireEvent.change(search, { target: { value: 'ساره' } }) // ه typed for ة
    expect(emails()).toEqual(['u2@test.local'])
    fireEvent.change(search, { target: { value: ' U3@TEST ' } })
    expect(emails()).toEqual(['u3@test.local'])
    expect(screen.getByText(count(1, 3))).toBeInTheDocument()
    fireEvent.change(search, { target: { value: 'لا أحد' } })
    expect(emails()).toEqual([])
    expect(screen.getByText(t('ar', 'admin.registrations.noMatch'))).toBeInTheDocument()
    fireEvent.change(search, { target: { value: '' } })
    expect(emails()).toHaveLength(3)
  })

  it('an event without registrations says so', () => {
    render(<RegistrationsTable rows={[]} canMark />)
    expect(screen.getByText(t('ar', 'admin.registrations.none'))).toBeInTheDocument()
    expect(screen.queryByRole('table')).toBeNull()
  })
})

describe('attendanceOpen: when the button shows', () => {
  const event = { status: 'published', startsAt: '2026-12-28T15:00:00Z' } as const
  it('from exactly 3 hours before the start, with no end', () => {
    expect(attendanceOpen(event, new Date('2026-12-28T11:59:59Z'))).toBe(false)
    expect(attendanceOpen(event, new Date('2026-12-28T12:00:00Z'))).toBe(true)
    expect(attendanceOpen(event, new Date('2027-06-01T00:00:00Z'))).toBe(true)
  })
  it('only for a published event', () => {
    for (const status of ['draft', 'cancelled'] as const) expect(attendanceOpen({ ...event, status }, new Date('2026-12-29T00:00:00Z'))).toBe(false)
  })
})
