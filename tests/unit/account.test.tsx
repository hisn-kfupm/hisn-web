import { Activity } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CompleteProfile } from '@/components/account/CompleteProfile'
import { MyEvents } from '@/components/account/MyEvents'
import { ProfileForm } from '@/components/account/ProfileForm'
import { ProfileSection } from '@/components/account/ProfileSection'
import { TalentStatus } from '@/components/account/TalentStatus'
import type { AccountEventView } from '@/lib/account/my-events'
import type { ProfileInput } from '@/lib/profile/schema'
import type { Locale } from '@/lib/i18n/locale'
import { fmtNum } from '@/lib/i18n/number'
import { t, type StringKey } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/*
  dev-1 D1-16: the account page's parts. saveProfile, cancelAction and useProfileGate are mocked where
  they live (D2-6, D2-7, D2-11).
*/
const mocks = vi.hoisted(() => ({
  saveProfile: vi.fn(),
  cancelAction: vi.fn(),
  gate: vi.fn(),
  getSession: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/app/account/actions', () => ({ saveProfile: mocks.saveProfile }))
vi.mock('@/app/events/[id]/actions', () => ({ cancelAction: mocks.cancelAction }))
vi.mock('@/lib/profile/gate', () => ({ useProfileGate: () => mocks.gate }))
vi.mock('@/lib/auth/session', () => ({ getSession: mocks.getSession }))
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: mocks.refresh }) }))

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset()
})

/**
 * A promise the test settles at its end. React 19 entangles async transitions: one left pending
 * forever would hold back every later transition, in the tests that follow too.
 */
function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => (resolve = done))
  return { promise, resolve }
}

const PROFILE: ProfileInput = {
  full_name_ar: 'سارة العتيبي',
  major_code: 'SWE',
  major_other: null,
  academic_level_code: 'BACHELOR',
  gender: 'female',
  announcements_opt_in: false,
  locale: 'ar',
}

function renderForm(over: Partial<ProfileInput> = {}, locale: Locale = 'ar') {
  return render(<ProfileForm locale={locale} email="sara@example.com" profile={{ ...PROFILE, ...over }} />)
}

const save = (locale: Locale = 'ar') => screen.getByRole('button', { name: t(locale, 'account.save') })

describe('ProfileForm', () => {
  it('shows the email as text inside <bdi>, not as a field', () => {
    const { container } = renderForm()
    const email = screen.getByText('sara@example.com')
    expect(email.tagName).toBe('BDI')
    expect(email).toHaveAttribute('lang', 'en')
    expect(screen.queryByDisplayValue('sara@example.com')).toBeNull()
    expect(container.querySelector('input[type="email"], [name="email"]')).toBeNull()
  })

  it('offers exactly ar and en as the email language, preselected with the profile’s', () => {
    renderForm({ locale: 'en' })
    const group = screen.getByRole('group', { name: t('ar', 'account.emailLanguage') })
    const choices = within(group).getAllByRole('radio') as HTMLInputElement[]
    expect(choices.map((choice) => choice.value)).toEqual(['ar', 'en'])
    expect(choices.every((choice) => choice.name === 'locale')).toBe(true)
    expect(within(group).getByRole('radio', { name: 'English' })).toBeChecked()
    expect(within(group).getByRole('radio', { name: 'العربية' })).not.toBeChecked()
  })

  it('names each language in its own script, marked with its language', () => {
    renderForm()
    expect(screen.getByText('English')).toHaveAttribute('lang', 'en')
    expect(screen.getByText('العربية')).toHaveAttribute('lang', 'ar')
  })

  it('saves a new email language with the rest of the profile unchanged', async () => {
    mocks.saveProfile.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm({ locale: 'ar' })
    await user.click(screen.getByRole('radio', { name: 'English' }))
    await user.click(save())
    await waitFor(() => expect(mocks.saveProfile).toHaveBeenCalledTimes(1))
    expect(mocks.saveProfile.mock.calls[0][0].locale).toBe('en')
    expect(mocks.saveProfile).toHaveBeenCalledWith({ ...PROFILE, locale: 'en' })
  })

  it('starts from the profile as saved', () => {
    renderForm({ announcements_opt_in: true })
    expect(screen.getByLabelText(t('ar', 'account.name'))).toHaveValue('سارة العتيبي')
    expect(screen.getByLabelText(t('ar', 'account.major'))).toHaveValue('SWE')
    expect(screen.getByLabelText(t('ar', 'account.level'))).toHaveValue('BACHELOR')
    expect(screen.getByRole('radio', { name: t('ar', 'account.gender.female') })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: t('ar', 'account.announcements') })).toBeChecked()
    expect(screen.getByRole('radio', { name: 'العربية' })).toBeChecked()
  })

  it('shows «أخرى»’s typed major, and sends null for it once another major is chosen', async () => {
    mocks.saveProfile.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm({ major_code: 'OTHER', major_other: 'هندسة الطيران' })
    expect(screen.getByLabelText(t('ar', 'account.majorOther'))).toHaveValue('هندسة الطيران')
    await user.selectOptions(screen.getByLabelText(t('ar', 'account.major')), 'SWE')
    expect(screen.queryByLabelText(t('ar', 'account.majorOther'))).toBeNull()
    await user.click(save())
    await waitFor(() => expect(mocks.saveProfile).toHaveBeenCalledTimes(1))
    expect(mocks.saveProfile.mock.calls[0][0]).toMatchObject({ major_code: 'SWE', major_other: null })
  })

  it('«هندسة أخرى» asks for the major too, and sends it', async () => {
    mocks.saveProfile.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm()
    await user.selectOptions(screen.getByLabelText(t('ar', 'account.major')), 'هندسة أخرى')
    const own = screen.getByLabelText(t('ar', 'account.majorOther'))
    expect(own).toBeRequired()
    await user.type(own, 'هندسة الطيران')
    await user.click(save())
    await waitFor(() => expect(mocks.saveProfile).toHaveBeenCalledTimes(1))
    expect(mocks.saveProfile.mock.calls[0][0]).toMatchObject({ major_code: 'ENG_OTHER', major_other: 'هندسة الطيران' })
  })

  it('says when the save worked', async () => {
    mocks.saveProfile.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm()
    await user.click(save())
    expect(await screen.findByText(t('ar', 'account.saved'))).toBeInTheDocument()
  })

  it('shows each problem the save names beside its field, and moves focus to the first', async () => {
    mocks.saveProfile.mockResolvedValue({ ok: false, errors: { full_name_ar: 'account.error.invalid', locale: 'account.error.failed' } })
    const user = userEvent.setup()
    renderForm()
    await user.click(save())
    const name = screen.getByLabelText(t('ar', 'account.name'))
    await waitFor(() => expect(name).toHaveAttribute('aria-invalid', 'true'))
    expect(name).toHaveAccessibleDescription(t('ar', 'account.error.invalid'))
    expect(name).toHaveFocus()
    const group = screen.getByRole('group', { name: t('ar', 'account.emailLanguage') })
    expect(within(group).getByText(t('ar', 'account.error.failed'))).toBeInTheDocument()
    expect(screen.queryByText(t('ar', 'account.saved'))).toBeNull()
  })

  it('shows the general error for a key this page does not know', async () => {
    mocks.saveProfile.mockResolvedValue({ ok: false, errors: { full_name_ar: 'profile.error.fromANewerServer' as StringKey } })
    const user = userEvent.setup()
    renderForm()
    await user.click(save())
    expect(await screen.findByText(t('ar', 'account.error.invalid'))).toBeInTheDocument()
  })

  it('a save that fails says so; signed out, it links to sign-in and back here', async () => {
    mocks.saveProfile.mockRejectedValue(new Error('offline'))
    mocks.getSession.mockResolvedValue({ userId: 'u1', email: 'sara@example.com' })
    const user = userEvent.setup()
    renderForm()
    await user.click(save())
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', 'account.error.failed'))

    mocks.getSession.mockResolvedValue(null)
    await user.click(save())
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('ar', 'account.error.signedOut')))
    expect(within(screen.getByRole('alert')).getByRole('link', { name: t('ar', 'auth.signIn') })).toHaveAttribute('href', '/ar/sign-in?returnTo=/ar/account')
  })

  it('disables saving while a save runs', async () => {
    const answer = deferred<{ ok: true }>()
    mocks.saveProfile.mockReturnValue(answer.promise)
    const user = userEvent.setup()
    renderForm()
    await user.click(save())
    await waitFor(() => expect(save()).toBeDisabled())
    await user.click(save())
    expect(mocks.saveProfile).toHaveBeenCalledTimes(1)
    answer.resolve({ ok: true })
    await waitFor(() => expect(save()).toBeEnabled())
  })

  it('in English: English labels, and the Arabic name still written right to left', () => {
    renderForm({}, 'en')
    expect(save('en')).toBeInTheDocument()
    const name = screen.getByLabelText(t('en', 'account.name'))
    expect(name).toHaveAttribute('lang', 'ar')
    expect(name).toHaveAttribute('dir', 'rtl')
    expect(screen.getByRole('group', { name: t('en', 'account.emailLanguage') })).toBeInTheDocument()
  })
})

const VIEW = (over: Partial<AccountEventView> = {}): AccountEventView => ({
  id: 7,
  title: 'لقاء مع قادة القطاع',
  titleLang: 'ar',
  day: '٢٠',
  month: 'ديسمبر',
  date: '٢٠ ديسمبر ٢٠٢٦',
  time: '٦:٠٠–٨:٠٠ م',
  startsAt: '2026-12-20T15:00:00.000Z',
  state: 'registered',
  position: null,
  recording: false,
  attend: false,
  qr: null,
  ...over,
})

describe('MyEvents', () => {
  it('a waitlisted entry with position 2 shows that place', () => {
    render(<MyEvents locale="ar" upcoming={[VIEW({ state: 'waitlisted', position: 2 })]} past={[]} />)
    expect(screen.getByText(t('ar', 'waitlist.position', { n: fmtNum(2, 'ar') }))).toBeInTheDocument()
  })

  it('a waitlisted entry with no known place says the person is on the waitlist', () => {
    render(<MyEvents locale="ar" upcoming={[VIEW({ state: 'waitlisted', position: null })]} past={[]} />)
    expect(screen.getByText(t('ar', 'waitlist.on'))).toBeInTheDocument()
  })

  it('links each title to its event page in the page’s language', () => {
    render(<MyEvents locale="en" upcoming={[VIEW({ title: 'Meet the industry', titleLang: 'en' })]} past={[]} />)
    expect(screen.getByRole('link', { name: 'Meet the industry' })).toHaveAttribute('href', '/en/events/7')
  })

  it('on an English page, an Arabic title is isolated and marked as Arabic', () => {
    render(<MyEvents locale="en" upcoming={[VIEW()]} past={[]} />)
    const title = screen.getByText('لقاء مع قادة القطاع')
    expect(title.tagName).toBe('BDI')
    expect(title).toHaveAttribute('lang', 'ar')
    expect(title).toHaveAttribute('dir', 'rtl')
  })

  it('cancelling asks first, then cancels that event once and takes it off the list', async () => {
    mocks.cancelAction.mockResolvedValue('cancelled')
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW(), VIEW({ id: 8, title: 'ورشة' })]} past={[]} />)
    await user.click(screen.getAllByRole('button', { name: t('ar', 'register.cancel') })[0])
    const dialog = screen.getByRole('dialog', { name: t('ar', 'register.confirm.cancel.title') })
    expect(mocks.cancelAction).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeNull())
    expect(mocks.cancelAction).toHaveBeenCalledTimes(1)
    expect(mocks.cancelAction).toHaveBeenCalledWith(7)
    expect(screen.getByRole('link', { name: 'ورشة' })).toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'account.events.cancelled'))
    expect(screen.getByRole('heading', { name: t('ar', 'account.events.upcoming') })).toHaveFocus()
  })

  it('names the event each cancel button is for', () => {
    render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    expect(screen.getByRole('button', { name: t('ar', 'register.cancel') })).toHaveAccessibleDescription('لقاء مع قادة القطاع')
  })

  it('leaving the waitlist asks with the leave wording and says it is done', async () => {
    mocks.cancelAction.mockResolvedValue('cancelled')
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW({ state: 'waitlisted', position: 3 })]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'waitlist.leave') }))
    const dialog = screen.getByRole('dialog', { name: t('ar', 'register.confirm.leave.title') })
    await user.click(within(dialog).getByRole('button', { name: t('ar', 'register.confirm.leave.yes') }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'account.events.left')))
    expect(mocks.cancelAction).toHaveBeenCalledWith(7)
  })

  it('keeping the registration in the dialog cancels nothing', async () => {
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.keep') }))
    expect(mocks.cancelAction).not.toHaveBeenCalled()
    expect(screen.getByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeInTheDocument()
  })

  it('an event that has started keeps its place on the list and says why', async () => {
    mocks.cancelAction.mockResolvedValue('started')
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'register.started')))
    expect(screen.getByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeInTheDocument()
  })

  it('a registration that is already gone comes off the list', async () => {
    mocks.cancelAction.mockResolvedValue('not_found')
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'account.events.gone')))
    expect(screen.queryByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeNull()
  })

  it('a cancel that fails keeps the event and says so', async () => {
    mocks.cancelAction.mockRejectedValue(new Error('offline'))
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'register.error')))
    expect(screen.getByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeInTheDocument()
  })

  it('disables every cancel and leave button while one runs', async () => {
    const answer = deferred<'cancelled'>()
    mocks.cancelAction.mockReturnValue(answer.promise)
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW(), VIEW({ id: 8, title: 'ورشة', state: 'waitlisted', position: 1 })]} past={[]} />)
    await user.click(screen.getAllByRole('button', { name: t('ar', 'register.cancel') })[0])
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.getByRole('button', { name: t('ar', 'waitlist.leave') })).toBeDisabled())
    answer.resolve('cancelled')
    await waitFor(() => expect(screen.getByRole('button', { name: t('ar', 'waitlist.leave') })).toBeEnabled())
  })

  it('an event cancelled and then registered for again shows once the server’s list has it again', async () => {
    mocks.cancelAction.mockResolvedValue('cancelled')
    const user = userEvent.setup()
    const { rerender } = render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeNull())
    // the server's refreshed list: registered again (spec §7.5 allows it)
    rerender(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    expect(screen.getByRole('link', { name: 'لقاء مع قادة القطاع' })).toBeInTheDocument()
  })

  it('clears what the status line said once the page is hidden (Next keeps pages alive in the tab)', async () => {
    mocks.cancelAction.mockResolvedValue('started')
    const user = userEvent.setup()
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />
      </Activity>
    )
    const { rerender } = render(page('visible'))
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'register.started')))
    rerender(page('hidden'))
    rerender(page('visible'))
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(''))
  })

  it('a cancel that comes back started also moves focus to the list’s heading (its button goes once the page refreshes)', async () => {
    mocks.cancelAction.mockResolvedValue('started')
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.getByRole('heading', { name: t('ar', 'account.events.upcoming') })).toHaveFocus())
  })

  it('a cancelled event and one under way say so and offer no cancel', () => {
    render(<MyEvents locale="ar" upcoming={[VIEW({ state: 'cancelled' }), VIEW({ id: 8, title: 'ورشة', state: 'under_way' })]} past={[]} />)
    expect(screen.getByText(t('ar', 'register.cancelledEvent'))).toBeInTheDocument()
    expect(screen.getByText(t('ar', 'account.events.underWay'))).toBeInTheDocument()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('with nothing upcoming, says so and links to the calendar', () => {
    render(<MyEvents locale="ar" upcoming={[]} past={[]} />)
    expect(screen.getByText(t('ar', 'account.events.none'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('ar', 'account.events.browse') })).toHaveAttribute('href', '/ar/events')
    expect(screen.queryByRole('heading', { name: t('ar', 'account.events.past') })).toBeNull()
  })

  it('links a running online event to its attendance page (A-26)', () => {
    render(<MyEvents locale="en" upcoming={[VIEW({ state: 'under_way', attend: true }), VIEW({ id: 8, state: 'under_way' })]} past={[]} />)
    const links = screen.getAllByRole('link', { name: t('en', 'attend.link') })
    expect(links).toHaveLength(1)
    expect(links[0]).toHaveAttribute('href', '/en/events/7/attend')
  })

  it('lists past events, linking an ended one with a recording to it in the library', () => {
    render(<MyEvents locale="ar" upcoming={[]} past={[VIEW({ state: 'ended', recording: true }), VIEW({ id: 8, title: 'ورشة', state: 'ended' })]} />)
    expect(screen.getByRole('heading', { name: t('ar', 'account.events.past') })).toBeInTheDocument()
    expect(screen.getAllByText(t('ar', 'register.ended'))).toHaveLength(2)
    const recordings = screen.getAllByRole('link', { name: t('ar', 'event.watchRecording') })
    expect(recordings).toHaveLength(1)
    expect(recordings[0]).toHaveAttribute('href', '/ar/library#recording-7')
  })
})

/* A-25, spec §7.12 */
describe('MyEvents: the check-in QR', () => {
  const SVG = '<svg viewBox="0 0 49 49"><path d="M4 4h7"/></svg>'

  it.each(['ar', 'en'] as const)('shows the QR with its label, named for its event, on white (%s)', (locale) => {
    render(<MyEvents locale={locale} upcoming={[VIEW({ qr: SVG })]} past={[]} />)
    const qr = screen.getByRole('img', { name: t(locale, 'account.qr.label') })
    expect(qr.querySelector('svg')).not.toBeNull()
    expect(qr).toHaveAccessibleDescription('لقاء مع قادة القطاع')
    expect(qr).toHaveClass('bg-white')
    expect(screen.getByText(t(locale, 'account.qr.label'))).toBeVisible()
    expect(screen.getByText(t(locale, 'account.qr.hint'))).toBeVisible()
  })

  it('an event without one shows no QR and no label', () => {
    render(<MyEvents locale="ar" upcoming={[VIEW()]} past={[]} />)
    expect(screen.queryByRole('img', { name: t('ar', 'account.qr.label') })).toBeNull()
    expect(screen.queryByText(t('ar', 'account.qr.label'))).toBeNull()
  })

  it('cancelling the registration takes its QR away with it', async () => {
    mocks.cancelAction.mockResolvedValue('cancelled')
    const user = userEvent.setup()
    render(<MyEvents locale="ar" upcoming={[VIEW({ qr: SVG })]} past={[]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'register.cancel') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'register.confirm.cancel.yes') }))
    await waitFor(() => expect(screen.queryByRole('img', { name: t('ar', 'account.qr.label') })).toBeNull())
  })
})

describe('TalentStatus', () => {
  it('submitted: the date it was sent', () => {
    render(<TalentStatus locale="ar" log={{ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null }} />)
    expect(screen.getByText(t('ar', 'talent.status.submitted', { date: formatRiyadh('2026-11-20T10:00:00Z', 'date', 'ar') }))).toBeInTheDocument()
  })

  it('withdrawn: the date of the withdrawal', () => {
    render(<TalentStatus locale="ar" log={{ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: '2026-11-21T10:00:00Z' }} />)
    expect(screen.getByText(t('ar', 'talent.status.withdrawn', { date: formatRiyadh('2026-11-21T10:00:00Z', 'date', 'ar') }))).toBeInTheDocument()
  })

  it('no row: not joined', () => {
    render(<TalentStatus locale="ar" log={null} />)
    expect(screen.getByText(t('ar', 'talent.status.none'))).toBeInTheDocument()
  })

  it('in English, no row: not joined, in English', () => {
    render(<TalentStatus locale="en" log={null} />)
    expect(screen.getByText(t('en', 'talent.status.none'))).toBeInTheDocument()
  })

  it('links to the talent page in the page’s language', () => {
    render(<TalentStatus locale="en" log={null} />)
    expect(screen.getByRole('link', { name: t('en', 'account.talent.link') })).toHaveAttribute('href', '/en/talent')
  })
})

describe('ProfileSection', () => {
  it('with a profile: the form, with nothing focused and nothing announced', () => {
    render(<ProfileSection locale="ar" email="sara@example.com" profile={PROFILE} />)
    expect(screen.getByLabelText(t('ar', 'account.name'))).not.toHaveFocus()
    expect(screen.queryByText(t('ar', 'account.saved'))).toBeNull()
    expect(mocks.gate).not.toHaveBeenCalled()
  })

  it('once the profile step saves, the form takes its place with the name focused, and says the details are saved', async () => {
    const { rerender } = render(<ProfileSection locale="ar" email="sara@example.com" profile={null} />)
    expect(screen.getByRole('button', { name: t('ar', 'account.completeProfile') })).toBeInTheDocument()
    await mocks.gate.mock.calls[0][0]()
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
    // the refreshed page now has the profile
    rerender(<ProfileSection locale="ar" email="sara@example.com" profile={PROFILE} />)
    await waitFor(() => expect(screen.getByLabelText(t('ar', 'account.name'))).toHaveFocus())
    // read out from a status line that was already on the page
    expect(screen.getByText(t('ar', 'account.saved')).closest('[role="status"]')).not.toBeNull()
  })
})

describe('CompleteProfile (signed in, no profile yet)', () => {
  it('asks for the profile once as the page opens, and reloads the page once it is saved', async () => {
    const { rerender } = render(<CompleteProfile locale="ar" />)
    rerender(<CompleteProfile locale="ar" />)
    expect(mocks.gate).toHaveBeenCalledTimes(1)
    await mocks.gate.mock.calls[0][0]()
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
  })

  it('its button asks again, after the profile step was closed', async () => {
    const user = userEvent.setup()
    render(<CompleteProfile locale="ar" />)
    await user.click(screen.getByRole('button', { name: t('ar', 'account.completeProfile') }))
    expect(mocks.gate).toHaveBeenCalledTimes(2)
    expect(screen.getByText(t('ar', 'account.noProfile'))).toBeInTheDocument()
  })
})
