import { Activity } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TalentForm } from '@/app/[locale]/talent/TalentForm'
import { TalentJoin } from '@/app/[locale]/talent/TalentJoin'
import { talentFields, type TalentField } from '@/lib/talent/__fixtures__/fields'
import { label } from '@/lib/data/labels'
import type { Locale } from '@/lib/i18n/locale'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/*
  dev-1 D1-17: the talent form, generated from A-11's field list (here the provisional fixture), and
  the page around it. A-11's modules are mocked both where the page takes them now
  (lib/talent/stand-ins.ts) and at their real paths, so these tests stay as they are when A-11 lands.
*/
const state = vi.hoisted(() => ({
  open: true,
  final: true,
  session: null as null | { userId: string; email: string },
  data: { profile: null as unknown, talent: null as unknown },
  submit: vi.fn(),
  withdraw: vi.fn(),
  gate: vi.fn(),
  refresh: vi.fn(),
}))
const a11 = vi.hoisted(() => async () => {
  const fixture = await import('@/lib/talent/__fixtures__/fields')
  return {
    ...fixture,
    get TALENT_FORM_OPEN() {
      return state.open
    },
    get consentIsFinal() {
      return state.final
    },
    consentHtml: (locale: Locale) => (locale === 'ar' ? 'AR-CONSENT' : 'EN-CONSENT'),
    submitTalent: state.submit,
    withdrawTalent: state.withdraw,
  }
})
vi.mock('@/lib/talent/stand-ins', a11)
vi.mock('@/lib/talent/fields', a11)
vi.mock('@/lib/talent/consent', a11)
vi.mock('@/app/talent/actions', a11)
vi.mock('@/lib/config/flags', async (original) => ({
  ...(await original<typeof import('@/lib/config/flags')>()),
  get TALENT_FORM_OPEN() {
    return state.open
  },
}))
vi.mock('server-only', () => ({}))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => state.session, signOut: vi.fn() }))
vi.mock('@/lib/account/queries', () => ({ loadProfileAndTalent: async () => state.data }))
vi.mock('@/lib/profile/gate', () => ({ useProfileGate: () => state.gate }))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: vi.fn(async () => {}) }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => ({ refresh: state.refresh }) }))

const TalentPage = (await import('@/app/[locale]/talent/page')).default
const { TalentArea } = await import('@/app/[locale]/talent/TalentArea')

const PROFILE = {
  email: 'someone@gmail.com',
  full_name_ar: 'علي أحمد',
  major_code: 'SWE',
  major_other: null,
  academic_level_code: 'BACHELOR',
  gender: 'male' as const,
}

const CONSENT_AR = { text: 'AR-CONSENT', binding: null }
const CONSENT_EN = { text: 'EN-CONSENT', binding: 'AR-CONSENT' }

beforeEach(() => {
  state.open = true
  state.final = true
  state.session = null
  state.data = { profile: null, talent: null }
  for (const mock of [state.submit, state.withdraw, state.gate, state.refresh]) mock.mockReset()
})

function renderForm({ locale = 'ar', fields = talentFields, profile = PROFILE as typeof PROFILE | null }: { locale?: Locale; fields?: TalentField[]; profile?: typeof PROFILE | null } = {}) {
  return render(<TalentForm locale={locale} fields={fields} consent={locale === 'en' ? CONSENT_EN : CONSENT_AR} profile={profile} />)
}

const VALID = {
  full_name_en: 'Ali Ahmed',
  graduation_year: '2027',
  project_title: 'Drone swarm planner',
  project_description: 'Plans routes for a swarm of small drones in a crowded airspace.',
  skills: 'Python, ROS، CAD',
  cv_url: 'https://example.com/cv',
}

async function fill(user: ReturnType<typeof userEvent.setup>, values: Record<string, string> = VALID) {
  for (const [name, value] of Object.entries(values)) {
    const control = document.querySelector<HTMLInputElement>(`[name="${name}"]`)!
    await user.clear(control)
    if (value) await user.type(control, value)
  }
}

const agree = (locale: Locale = 'ar') => screen.getByRole('checkbox', { name: t(locale, 'talent.consent.agree') })
const send = (locale: Locale = 'ar') => screen.getByRole('button', { name: t(locale, 'talent.submit') })
const fieldControls = (container: HTMLElement) => [...container.querySelectorAll('form input, form textarea, form select')].filter((el) => (el as HTMLInputElement).type !== 'checkbox')

describe('TalentForm', () => {
  it('with 7 fixture fields renders exactly 7 field inputs plus 1 consent checkbox', () => {
    const { container } = renderForm()
    expect(fieldControls(container)).toHaveLength(7)
    expect(container.querySelectorAll('form input[type="checkbox"]')).toHaveLength(1)
  })

  it('an 8th field in the list renders an 8th input, with no change to the component', () => {
    const linkedin: TalentField = { key: 'linkedin', labelKey: 'talent.field.linkedin', exportHeader: 'LinkedIn', kind: 'url', required: false }
    const { container } = renderForm({ fields: [...talentFields, linkedin] })
    expect(fieldControls(container)).toHaveLength(8)
    expect(container.querySelector('input[name="linkedin"][type="url"]')).not.toBeNull()
  })

  it('never has a control for the profile fields the server copies (HR-2)', () => {
    const { container } = renderForm()
    for (const name of ['email', 'full_name_ar', 'major_code', 'academic_level_code', 'gender']) {
      expect(container.querySelector(`[name="${name}"]`)).toBeNull()
    }
  })

  it('a control per kind: text, textarea, year 1980–2035, url, and a text field for the tags', () => {
    const { container } = renderForm()
    expect(container.querySelector('input[name="full_name_en"]')).toHaveAttribute('type', 'text')
    expect(container.querySelector('textarea[name="project_description"]')).not.toBeNull()
    const year = container.querySelector('input[name="graduation_year"]')
    expect(year).toHaveAttribute('type', 'number')
    expect(year).toHaveAttribute('min', '1980')
    expect(year).toHaveAttribute('max', '2035')
    expect(container.querySelector('input[name="cv_url"]')).toHaveAttribute('type', 'url')
    expect(container.querySelector('input[name="skills"]')).toHaveAttribute('type', 'text')
  })

  it('in English, each field’s label is its English string', () => {
    renderForm({ locale: 'en' })
    for (const field of talentFields) expect(screen.getByLabelText(new RegExp(t('en', field.labelKey).replace(/[()]/g, '\\$&')))).toBeInTheDocument()
  })

  it('in English, the English consent text comes first, then the binding Arabic text marked as Arabic', () => {
    const { container } = renderForm({ locale: 'en' })
    const text = container.textContent ?? ''
    expect(text.indexOf('EN-CONSENT')).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('EN-CONSENT')).toBeLessThan(text.indexOf('AR-CONSENT'))
    const arabic = screen.getByText('AR-CONSENT').closest('[lang="ar"]')
    expect(arabic).toHaveAttribute('dir', 'rtl')
  })

  it('in Arabic, only the Arabic consent text', () => {
    const { container } = renderForm({ locale: 'ar' })
    expect(container.textContent).toContain('AR-CONSENT')
    expect(container.textContent).not.toContain('EN-CONSENT')
  })

  it('in English, sending calls submitTalent with the answers, the consent and the page’s language', async () => {
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm({ locale: 'en' })
    await fill(user)
    await user.click(agree('en'))
    await user.click(send('en'))
    await waitFor(() => expect(state.submit).toHaveBeenCalledTimes(1))
    expect(state.submit).toHaveBeenCalledWith(
      expect.objectContaining({ full_name_en: 'Ali Ahmed', graduation_year: 2027, skills: ['Python', 'ROS', 'CAD'], cv_url: 'https://example.com/cv' }),
      true,
      'en',
    )
  })

  it('after a successful send, the success screen shows the answers as typed', async () => {
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    expect(await screen.findByRole('heading', { name: t('ar', 'talent.success.title') })).toBeInTheDocument()
    expect(screen.getByText('Ali Ahmed')).toBeInTheDocument()
    expect(screen.getByText('Python، ROS، CAD')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('ar', 'talent.submit') })).toBeNull()
  })

  it('the success screen copies the answers and prints', async () => {
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    renderForm()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    await user.click(await screen.findByRole('button', { name: t('ar', 'talent.success.copy') }))
    expect(writeText).toHaveBeenCalledTimes(1)
    expect(writeText.mock.calls[0][0]).toContain('Ali Ahmed')
    expect(writeText.mock.calls[0][0]).toContain(t('ar', 'talent.field.full_name_en'))
    expect(await screen.findByText(t('ar', 'talent.success.copied'))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.success.print') }))
    expect(print).toHaveBeenCalledTimes(1)
  })

  it('checks the answers before sending: each problem beside its field, focus on the first, nothing sent', async () => {
    const user = userEvent.setup()
    renderForm()
    await fill(user, { ...VALID, graduation_year: '1979', cv_url: 'http://example.com/cv' })
    await user.click(send())
    const year = document.querySelector<HTMLInputElement>('[name="graduation_year"]')!
    await waitFor(() => expect(year).toHaveAttribute('aria-invalid', 'true'))
    expect(year).toHaveAccessibleDescription(t('ar', 'talent.error.graduation_year'))
    expect(year).toHaveFocus()
    expect(document.querySelector('[name="cv_url"]')).toHaveAccessibleDescription(t('ar', 'talent.error.cv_url'))
    expect(screen.getByText(t('ar', 'talent.error.consent'))).toBeInTheDocument()
    expect(state.submit).not.toHaveBeenCalled()
  })

  it('splits the skills on either comma, and leaves out an empty optional field', async () => {
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm()
    await fill(user, { ...VALID, skills: ' Python ,ROS،، CAD ' })
    await user.click(agree())
    await user.click(send())
    await waitFor(() => expect(state.submit).toHaveBeenCalledTimes(1))
    const answers = state.submit.mock.calls[0][0]
    expect(answers.skills).toEqual(['Python', 'ROS', 'CAD'])
    expect(answers).not.toHaveProperty('github_url')
  })

  it('needs a profile: opens the profile step, then sends the same answers again', async () => {
    state.submit.mockResolvedValueOnce({ ok: false, reason: 'needs_profile' }).mockResolvedValueOnce({ ok: true })
    const user = userEvent.setup()
    renderForm({ profile: null })
    expect(screen.getByText(t('ar', 'talent.profile.missing'))).toBeInTheDocument()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    await waitFor(() => expect(state.gate).toHaveBeenCalledTimes(1))
    await state.gate.mock.calls[0][0]()
    await waitFor(() => expect(state.submit).toHaveBeenCalledTimes(2))
    expect(state.submit.mock.calls[1]).toEqual(state.submit.mock.calls[0])
    expect(await screen.findByRole('heading', { name: t('ar', 'talent.success.title') })).toBeInTheDocument()
  })

  it.each([
    [{ ok: false, reason: 'closed' }, 'talent.error.closed'],
    [{ ok: false, reason: 'failed' }, 'talent.error.failed'],
  ] as const)('the server’s answer %o shows %s', async (answer, key) => {
    state.submit.mockResolvedValue(answer)
    const user = userEvent.setup()
    renderForm()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', key))
  })

  it('a send that fails on the way shows the failure, and the answers stay', async () => {
    state.submit.mockRejectedValue(new Error('offline'))
    state.session = { userId: 'u1', email: 'someone@gmail.com' }
    const user = userEvent.setup()
    renderForm()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', 'talent.error.failed'))
    expect(document.querySelector('[name="full_name_en"]')).toHaveValue('Ali Ahmed')
  })

  it('the server’s own field errors show beside their fields', async () => {
    state.submit.mockResolvedValue({ ok: false, reason: 'invalid', errors: { project_title: 'talent.error.project_title' } })
    const user = userEvent.setup()
    renderForm()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    const title = document.querySelector('[name="project_title"]')!
    await waitFor(() => expect(title).toHaveAttribute('aria-invalid', 'true'))
    expect(title).toHaveAccessibleDescription(t('ar', 'talent.error.project_title'))
  })

  it('sends once, however many times the button is pressed while sending', async () => {
    let finish: (value: { ok: true }) => void = () => {}
    state.submit.mockReturnValue(new Promise((done) => (finish = done)))
    const user = userEvent.setup()
    renderForm()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    await waitFor(() => expect(send()).toBeDisabled())
    await user.click(send())
    expect(state.submit).toHaveBeenCalledTimes(1)
    finish({ ok: true })
    expect(await screen.findByRole('heading', { name: t('ar', 'talent.success.title') })).toBeInTheDocument()
  })

  it('a session that has ended says so, with a sign-in link that comes back here', async () => {
    state.submit.mockRejectedValue(new Error('unauthenticated'))
    state.session = null
    const user = userEvent.setup()
    renderForm({ locale: 'en' })
    await fill(user)
    await user.click(agree('en'))
    await user.click(send('en'))
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(t('en', 'talent.error.signedOut'))
    expect(within(alert).getByRole('link', { name: t('en', 'auth.signIn') })).toHaveAttribute('href', '/en/sign-in?returnTo=/en/talent')
    expect(document.querySelector('[name="full_name_en"]')).toHaveValue('Ali Ahmed')
  })

  it('sends once even when the form is submitted twice before it re-renders', async () => {
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    const { container } = renderForm()
    await fill(user)
    await user.click(agree())
    const form = container.querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    await waitFor(() => expect(state.submit).toHaveBeenCalledTimes(1))
  })

  it('never has a control for a profile field, even if the field list names one (HR-2)', () => {
    const email: TalentField = { key: 'email', labelKey: 'talent.field.cv_url', exportHeader: 'Email', kind: 'text', required: true }
    const gender: TalentField = { key: 'gender', labelKey: 'talent.field.cv_url', exportHeader: 'Gender', kind: 'text', required: false }
    const { container } = renderForm({ fields: [...talentFields, email, gender] })
    expect(container.querySelector('[name="email"]')).toBeNull()
    expect(container.querySelector('[name="gender"]')).toBeNull()
    expect(fieldControls(container)).toHaveLength(7)
  })

  it('the consent text scrolls by keyboard: a focusable region named by its heading', () => {
    renderForm({ locale: 'en' })
    const region = screen.getByRole('region', { name: t('en', 'talent.consent.title') })
    expect(region).toHaveAttribute('tabindex', '0')
    expect(region).toHaveTextContent('EN-CONSENT')
    expect(region).toHaveTextContent('AR-CONSENT')
  })

  it('the consent box is required, and described only by its error when it has one', async () => {
    const user = userEvent.setup()
    renderForm()
    expect(agree()).toBeRequired()
    expect(agree()).not.toHaveAttribute('aria-describedby')
    await user.click(send())
    await waitFor(() => expect(agree()).toHaveAccessibleDescription(t('ar', 'talent.error.consent')))
  })

  it('on the Arabic page the success screen gives the year in Eastern Arabic digits', async () => {
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    renderForm()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    expect(await screen.findByText(fmtNum(2027, 'ar', { useGrouping: false }))).toBeInTheDocument()
  })

  it('after a send, leaving the page and coming back shows an empty form, not the answers (Next keeps the page alive)', async () => {
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <TalentForm locale="ar" fields={talentFields} consent={CONSENT_AR} profile={PROFILE} />
      </Activity>
    )
    const { rerender } = render(page('visible'))
    await fill(user)
    await user.click(agree())
    await user.click(send())
    expect(await screen.findByRole('heading', { name: t('ar', 'talent.success.title') })).toBeInTheDocument()
    rerender(page('hidden'))
    rerender(page('visible'))
    await waitFor(() => expect(screen.queryByRole('heading', { name: t('ar', 'talent.success.title') })).toBeNull())
    expect(document.querySelector('[name="full_name_en"]')).toHaveValue('')
    expect(agree()).not.toBeChecked()
  })

  it('a draft not yet sent is still there after leaving and coming back', async () => {
    const user = userEvent.setup()
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <TalentForm locale="ar" fields={talentFields} consent={CONSENT_AR} profile={PROFILE} />
      </Activity>
    )
    const { rerender } = render(page('visible'))
    await user.type(document.querySelector<HTMLInputElement>('[name="full_name_en"]')!, 'Ali')
    rerender(page('hidden'))
    rerender(page('visible'))
    expect(document.querySelector('[name="full_name_en"]')).toHaveValue('Ali')
  })

  it('on the Arabic page the email is isolated in <bdi> too', () => {
    renderForm({ locale: 'ar' })
    expect(screen.getByText('someone@gmail.com').tagName).toBe('BDI')
  })

  it('shows the profile read-only above the form, with a link to edit it in the account', () => {
    renderForm({ locale: 'en' })
    expect(screen.getByText('علي أحمد')).toHaveAttribute('lang', 'ar')
    expect(screen.getByText('someone@gmail.com').tagName).toBe('BDI')
    expect(screen.getByText(label('majors', 'SWE', 'en'))).toBeInTheDocument()
    expect(screen.getByText(label('levels', 'BACHELOR', 'en'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('en', 'talent.profile.edit') })).toHaveAttribute('href', '/en/account')
  })
})

describe('TalentJoin (a returning person)', () => {
  const join = (log: { submitted_at: string | null; withdrawn_at: string | null } | null) =>
    render(<TalentJoin locale="ar" fields={talentFields} consent={CONSENT_AR} profile={PROFILE} log={log} />)

  it('submitted and not withdrawn: the date, no form until they choose to send again', async () => {
    const user = userEvent.setup()
    const { container } = join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null })
    expect(screen.getByText(t('ar', 'talent.status.submitted', { date: formatRiyadh('2026-11-20T10:00:00Z', 'date', 'ar') }))).toBeInTheDocument()
    expect(container.querySelector('form')).toBeNull()
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.resubmit') }))
    expect(container.querySelector('form')).not.toBeNull()
    expect(document.querySelector('[name="full_name_en"]')).toHaveValue('')
  })

  it('withdrawing asks first, then withdraws and reloads the page', async () => {
    state.withdraw.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null })
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.withdraw') }))
    const dialog = screen.getByRole('dialog', { name: t('ar', 'talent.withdraw.title') })
    expect(state.withdraw).not.toHaveBeenCalled()
    await user.click(within(dialog).getByRole('button', { name: t('ar', 'talent.withdraw.yes') }))
    await waitFor(() => expect(state.withdraw).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(state.refresh).toHaveBeenCalledTimes(1))
    expect(screen.getByText(t('ar', 'talent.withdraw.done'))).toBeInTheDocument()
  })

  it('a withdrawal that fails says so, and nothing reloads', async () => {
    state.withdraw.mockResolvedValue({ ok: false })
    const user = userEvent.setup()
    join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null })
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.withdraw') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'talent.withdraw.yes') }))
    expect(await screen.findByText(t('ar', 'talent.withdraw.failed'))).toBeInTheDocument()
    expect(state.refresh).not.toHaveBeenCalled()
  })

  it('withdrawn: the date of the withdrawal, and the form to join again', () => {
    const { container } = join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: '2026-11-21T10:00:00Z' })
    expect(screen.getByText(t('ar', 'talent.status.withdrawn', { date: formatRiyadh('2026-11-21T10:00:00Z', 'date', 'ar') }))).toBeInTheDocument()
    expect(container.querySelector('form')).not.toBeNull()
    expect(screen.queryByRole('button', { name: t('ar', 'talent.withdraw') })).toBeNull()
  })

  it('“send a new form” puts focus in the new form', async () => {
    const user = userEvent.setup()
    join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null })
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.resubmit') }))
    await waitFor(() => expect(document.querySelector('[name="full_name_en"]')).toHaveFocus())
  })

  it('after withdrawing, focus is in the form, and the notice goes once they send again', async () => {
    state.withdraw.mockResolvedValue({ ok: true })
    state.submit.mockResolvedValue({ ok: true })
    const user = userEvent.setup()
    join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null })
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.withdraw') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'talent.withdraw.yes') }))
    await waitFor(() => expect(document.querySelector('[name="full_name_en"]')).toHaveFocus())
    expect(screen.getByText(t('ar', 'talent.withdraw.done'))).toBeInTheDocument()
    await fill(user)
    await user.click(agree())
    await user.click(send())
    expect(await screen.findByRole('heading', { name: t('ar', 'talent.success.title') })).toBeInTheDocument()
    expect(screen.queryByText(t('ar', 'talent.withdraw.done'))).toBeNull()
  })

  it('a withdrawal whose session has ended says so, with a sign-in link back here', async () => {
    state.withdraw.mockRejectedValue(new Error('unauthenticated'))
    state.session = null
    const user = userEvent.setup()
    join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null })
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.withdraw') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'talent.withdraw.yes') }))
    expect(await screen.findByText(t('ar', 'talent.error.signedOut'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('ar', 'auth.signIn') })).toHaveAttribute('href', '/ar/sign-in?returnTo=/ar/talent')
  })

  it('withdrawn elsewhere: once the page has the new log row, the form, not a withdraw that does nothing', () => {
    const { rerender } = join({ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null })
    expect(screen.getByRole('button', { name: t('ar', 'talent.withdraw') })).toBeInTheDocument()
    rerender(<TalentJoin locale="ar" fields={talentFields} consent={CONSENT_AR} profile={PROFILE} log={{ submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: '2026-11-21T10:00:00Z' }} />)
    expect(screen.queryByRole('button', { name: t('ar', 'talent.withdraw') })).toBeNull()
    expect(document.querySelector('form')).not.toBeNull()
  })

  it('leaving the page and coming back: the status again, and no old notice', async () => {
    state.withdraw.mockResolvedValue({ ok: false })
    const user = userEvent.setup()
    const log = { submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null }
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <TalentJoin locale="ar" fields={talentFields} consent={CONSENT_AR} profile={PROFILE} log={log} />
      </Activity>
    )
    const { rerender } = render(page('visible'))
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.withdraw') }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'talent.withdraw.yes') }))
    expect(await screen.findByText(t('ar', 'talent.withdraw.failed'))).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: t('ar', 'talent.resubmit') }))
    rerender(page('hidden'))
    rerender(page('visible'))
    await waitFor(() => expect(screen.getByRole('button', { name: t('ar', 'talent.resubmit') })).toBeInTheDocument())
    expect(screen.queryByText(t('ar', 'talent.withdraw.failed'))).toBeNull()
  })

  it('never sent: the form', () => {
    const { container } = join(null)
    expect(container.querySelector('form')).not.toBeNull()
  })
})

describe('talent page', () => {
  const inLocale = (locale: Locale) => ({ params: Promise.resolve({ locale }) })

  it('flag off: no form, and «يفتح قريبًا»', async () => {
    state.open = false
    const { container } = render(await TalentPage(inLocale('ar')))
    expect(container.querySelector('form')).toBeNull()
    expect(screen.getByText(t('ar', 'talent.opensSoon'))).toBeInTheDocument()
  })

  it('flag on but the consent text not final: no form, and «يفتح قريبًا» (HR-8)', async () => {
    state.final = false
    const { container } = render(await TalentPage(inLocale('ar')))
    expect(container.querySelector('form')).toBeNull()
    expect(screen.getByText(t('ar', 'talent.opensSoon'))).toBeInTheDocument()
  })

  it('open: the joining section takes the place of «يفتح قريبًا»', async () => {
    render(await TalentPage(inLocale('en')))
    expect(screen.getByRole('heading', { name: new RegExp(t('en', 'talent.form.title')) })).toBeInTheDocument()
    expect(screen.queryByText(t('en', 'talent.opensSoon'))).toBeNull()
  })

  it('open, signed in as someone@gmail.com with a complete profile: the form (no email-domain check)', async () => {
    state.session = { userId: 'u1', email: 'someone@gmail.com' }
    state.data = { profile: PROFILE, talent: null }
    const { container } = render(await TalentArea({ locale: 'ar' }))
    expect(container.querySelector('form')).not.toBeNull()
  })

  it('open, a returning person: the date they joined', async () => {
    state.session = { userId: 'u1', email: 'someone@gmail.com' }
    state.data = { profile: PROFILE, talent: { submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null } }
    render(await TalentArea({ locale: 'en' }))
    expect(screen.getByText(t('en', 'talent.status.submitted', { date: formatRiyadh('2026-11-20T10:00:00Z', 'date', 'en') }))).toBeInTheDocument()
  })

  it('open on /en: the English consent text, then the binding Arabic text marked as Arabic', async () => {
    state.session = { userId: 'u1', email: 'someone@gmail.com' }
    state.data = { profile: PROFILE, talent: null }
    const { container } = render(await TalentArea({ locale: 'en' }))
    const text = container.textContent ?? ''
    expect(text.indexOf('EN-CONSENT')).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('EN-CONSENT')).toBeLessThan(text.indexOf('AR-CONSENT'))
    expect(screen.getByText('AR-CONSENT').closest('[lang="ar"]')).toHaveAttribute('dir', 'rtl')
  })

  it('open on /ar: only the Arabic consent text', async () => {
    state.session = { userId: 'u1', email: 'someone@gmail.com' }
    state.data = { profile: PROFILE, talent: null }
    const { container } = render(await TalentArea({ locale: 'ar' }))
    expect(container.textContent).toContain('AR-CONSENT')
    expect(container.textContent).not.toContain('EN-CONSENT')
  })

  it('the next person on the same tab starts with an empty form (P-1)', async () => {
    const user = userEvent.setup()
    state.session = { userId: 'u1', email: 'someone@gmail.com' }
    state.data = { profile: PROFILE, talent: null }
    const { rerender } = render(await TalentArea({ locale: 'ar' }))
    await user.type(document.querySelector<HTMLInputElement>('[name="full_name_en"]')!, 'Ali Ahmed')
    state.session = { userId: 'u2', email: 'other@gmail.com' }
    state.data = { profile: { ...PROFILE, email: 'other@gmail.com', full_name_ar: 'سارة' }, talent: null }
    rerender(await TalentArea({ locale: 'ar' }))
    expect(document.querySelector('[name="full_name_en"]')).toHaveValue('')
  })

  it.each(['ar', 'en'] as const)('open and signed out on /%s: a sign-in link that comes back here, and no form', async (locale) => {
    const { container } = render(await TalentArea({ locale }))
    expect(screen.getByRole('link', { name: t(locale, 'talent.signIn') })).toHaveAttribute('href', `/${locale}/sign-in?returnTo=/${locale}/talent`)
    expect(container.querySelector('form')).toBeNull()
  })
})
