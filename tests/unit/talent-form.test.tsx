import { Activity } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { TalentForm } from '@/app/[locale]/talent/TalentForm'
import { TalentJoin } from '@/app/[locale]/talent/TalentJoin'
import { label } from '@/lib/data/labels'
import type { Locale } from '@/lib/i18n/locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { isAsked, otherKey, sectionsFor, talentSections, type Branch, type TalentField } from '@/lib/talent/fields'
import { formatRiyadh } from '@/lib/time/riyadh'
import { graduateAnswers, graduateOnly, studentAnswers, studentOnly } from '@/tests/fixtures/talent-answers'

/*
  A-28 (spec §7.7, §8.9): the talent form and the returning person's part, with the real sections and checks
  (lib/talent/fields.ts, cv.ts). The actions, the session and the browser's upload are stand-ins.
*/
const state = vi.hoisted(() => ({
  session: null as null | { userId: string; email: string },
  load: vi.fn(),
  start: vi.fn(),
  submit: vi.fn(),
  withdraw: vi.fn(),
  gate: vi.fn(),
  refresh: vi.fn(),
}))
vi.mock('@/app/talent/actions', () => ({ loadOwnTalent: state.load, startCvUpload: state.start, submitTalent: state.submit, withdrawTalent: state.withdraw }))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => state.session, signOut: vi.fn() }))
vi.mock('@/lib/profile/gate', () => ({ useProfileGate: () => state.gate }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => ({ refresh: state.refresh }) }))

/** the browser's upload: each PUT waits until the test answers it */
class FakeXhr {
  static puts: FakeXhr[] = []
  /** what the storage server answers at once; null leaves the PUT waiting */
  static answer: number | null = 200
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown
  status = 0
  upload: { onprogress: ((event: unknown) => void) | null } = { onprogress: null }
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  onabort: (() => void) | null = null
  ontimeout: (() => void) | null = null
  open(method: string, url: string) {
    Object.assign(this, { method, url })
  }
  setRequestHeader(name: string, value: string) {
    this.headers[name.toLowerCase()] = value
  }
  send(body: unknown) {
    this.body = body
    FakeXhr.puts.push(this)
    if (FakeXhr.answer !== null) queueMicrotask(() => this.finish(FakeXhr.answer!))
  }
  finish(status: number) {
    this.status = status
    this.onload?.()
  }
}

const PROFILE = {
  email: 'someone@gmail.com',
  full_name_ar: 'علي أحمد',
  major_code: 'SWE',
  major_other: null,
  academic_level_code: 'BACHELOR',
  gender: 'male' as const,
  announcements_opt_in: true,
}
const CONSENT = {
  ar: { text: '<p>AR-CONSENT</p>', binding: null },
  en: { text: '<p>EN-CONSENT</p>', binding: '<p>AR-CONSENT</p>' },
}
const PATH = 'u1/11111111-1111-4111-8111-111111111111.pdf'
const URL_ = 'https://talent.test/upload?token=one-time'

const pdf = (name = 'cv.pdf', content = '%PDF-1.4 fake') => new File([content], name, { type: 'application/pdf' })
const people = () => userEvent.setup({ applyAccept: false })
type User = ReturnType<typeof people>

beforeEach(() => {
  state.session = { userId: 'u1', email: PROFILE.email }
  for (const mock of [state.load, state.start, state.submit, state.withdraw, state.gate, state.refresh]) mock.mockReset()
  state.start.mockResolvedValue({ ok: true, path: PATH, url: URL_ })
  state.submit.mockResolvedValue({ ok: true })
  FakeXhr.puts = []
  FakeXhr.answer = 200
  vi.stubGlobal('XMLHttpRequest', FakeXhr)
})

type FormProps = Partial<Parameters<typeof TalentForm>[0]>
const form = ({ locale = 'ar', ...props }: FormProps = {}) => <TalentForm locale={locale} consent={CONSENT[locale]} profile={PROFILE} {...props} />

const button = (key: StringKey, locale: Locale = 'ar') => screen.getByRole('button', { name: t(locale, key) })
const next = (user: User, locale: Locale = 'ar') => user.click(button('talent.next', locale))
const heading = (key: StringKey, locale: Locale = 'ar') => screen.queryByRole('heading', { name: t(locale, key) })
const control = (name: string) => document.querySelector<HTMLInputElement>(`[name="${name}"]`)!
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!
const agree = (locale: Locale = 'ar') => screen.getByRole('checkbox', { name: t(locale, 'talent.consent.agree') })
const names = () => new Set([...document.querySelectorAll<HTMLInputElement>('form [name]')].map((el) => el.name))

/** answers a field the way a person does */
async function answer(user: User, field: TalentField, value: unknown) {
  if (field.kind === 'single' && field.control === 'dropdown') await user.selectOptions(control(field.key), String(value))
  else if (field.kind === 'single' || field.kind === 'multi') {
    for (const code of [value].flat()) await user.click(document.querySelector(`[name="${field.key}"][value="${code}"]`)!)
  } else {
    await user.clear(control(field.key))
    await user.type(control(field.key), String(value))
  }
}

async function answerSection(user: User, key: string, answers: Record<string, unknown>) {
  for (const field of talentSections.find((section) => section.key === key)!.fields) {
    if (answers[field.key] !== undefined) await answer(user, field, answers[field.key])
  }
}

/** from the first step to the CV's, with every answer already there */
async function toLinks(user: User, locale: Locale = 'ar') {
  for (let i = 0; i < 6; i++) await next(user, locale)
  expect(heading('talent.section.links.title', locale)).not.toBeNull()
}

/** a filled-in form, on its last step and agreed to, one press from being sent */
async function ready({ file = pdf(), locale = 'ar' as Locale, ...props }: FormProps & { file?: File | null } = {}) {
  const user = people()
  const view = render(form({ initial: studentAnswers, locale, ...props }))
  await toLinks(user, locale)
  if (file) await user.upload(fileInput(), file)
  await next(user, locale)
  await user.click(agree(locale))
  return { user, view, send: () => user.click(button('talent.submit', locale)) }
}

const success = (locale: Locale = 'ar') => screen.findByRole('heading', { name: t(locale, 'talent.success.title') })

describe('the steps', () => {
  const titles = (branch: Branch) => [...sectionsFor(branch).map((section) => section.titleKey), 'talent.consent.title' as StringKey]

  it.each([
    ['student', studentAnswers, 'graduate'],
    ['graduate', graduateAnswers, 'student'],
  ] as const)('a %s fills their own sections in order, and never sees the other branch’s', async (branch, answers, other) => {
    const user = people()
    render(form())
    const seen: string[] = []
    const otherTitle = t('ar', talentSections.find((section) => section.branch === other)!.titleKey)
    for (const section of sectionsFor(branch)) {
      seen.push(screen.getByRole('heading', { level: 3, name: t('ar', section.titleKey) }).textContent!)
      expect(screen.queryByRole('heading', { name: otherTitle })).toBeNull()
      await answerSection(user, section.key, answers)
      if (section.key === 'links') await user.upload(fileInput(), pdf())
      await next(user)
    }
    seen.push(heading('talent.consent.title')!.textContent!)
    expect(seen).toEqual(titles(branch).map((key) => t('ar', key)))

    await user.click(agree())
    await user.click(button('talent.submit'))
    await success()
    expect(state.submit).toHaveBeenCalledTimes(1)
    expect(state.submit).toHaveBeenCalledWith(answers, PATH, true, 'ar')
  }, 30_000)

  it('next checks this step only: its problems beside its fields, focus on the first, and the step stays', async () => {
    const user = people()
    render(form())
    await user.type(control('phone'), '12')
    await next(user)
    expect(heading('talent.section.personal.title')).not.toBeNull()
    expect(control('full_name_en')).toHaveAccessibleDescription(t('ar', 'talent.error.required'))
    expect(control('full_name_en')).toHaveFocus()
    expect(control('phone')).toHaveAccessibleDescription(expect.stringContaining(t('ar', 'talent.error.phone')))
    expect(screen.getByRole('alert')).toHaveTextContent(t('ar', 'talent.error.fix'))
    // only what the first section asks, not the rest of the form
    await answerSection(user, 'personal', studentAnswers)
    await next(user)
    expect(heading('talent.section.status.title')).not.toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a problem on a later step doesn’t block an earlier one', async () => {
    const user = people()
    render(form({ initial: { ...studentAnswers, tools: '' } }))
    for (let i = 0; i < 4; i++) await next(user)
    expect(heading('talent.section.experience.title')).not.toBeNull()
    await next(user)
    expect(heading('talent.section.experience.title')).not.toBeNull()
    expect(control('tools')).toHaveFocus()
  })

  it('moves focus to each step’s heading, says where it is, and back keeps the answers', async () => {
    const user = people()
    render(form({ locale: 'en' }))
    // loading the page must not move focus
    expect(document.body).toHaveFocus()
    expect(screen.getByText(t('en', 'talent.step', { n: 1, total: 8 }))).toBeInTheDocument()
    await answerSection(user, 'personal', studentAnswers)
    await next(user, 'en')
    expect(heading('talent.section.status.title', 'en')).toHaveFocus()
    expect(screen.getByText(t('en', 'talent.step', { n: 2, total: 8 }))).toBeInTheDocument()
    await user.click(button('talent.back', 'en'))
    expect(heading('talent.section.personal.title', 'en')).toHaveFocus()
    expect(control('full_name_en')).toHaveValue('Test Person')
    expect(screen.queryByRole('button', { name: t('en', 'talent.back') })).toBeNull()
  })

  it('changing the branch drops the other branch’s answers', async () => {
    const user = people()
    render(form({ initial: studentAnswers, hasCv: true }))
    await next(user)
    await user.click(document.querySelector('[name="status"][value="EMPLOYED"]')!)
    await next(user)
    await answerSection(user, 'graduate', graduateAnswers)
    // back to student: neither the graduate answers nor the first student ones are still there
    await user.click(button('talent.back'))
    await user.click(document.querySelector('[name="status"][value="STUDENT_UG"]')!)
    await next(user)
    expect(document.querySelectorAll('[name="training_done"]:checked')).toHaveLength(0)
    expect(control('training_start')).toHaveValue('')
    await answerSection(user, 'student', studentAnswers)
    for (let i = 0; i < 5; i++) await next(user)
    await user.click(agree())
    await user.click(button('talent.submit'))
    await success()
    const sent = state.submit.mock.calls[0][0]
    expect(sent).toMatchObject(studentOnly)
    for (const key of Object.keys(graduateOnly)) expect(sent).not.toHaveProperty(key)
  })

  it('changing the status inside a branch keeps its answers', async () => {
    const user = people()
    render(form({ initial: studentAnswers }))
    await next(user)
    await user.click(document.querySelector('[name="status"][value="STUDENT_PG"]')!)
    await next(user)
    expect(control('training_start')).toHaveValue('SUMMER_2027')
  })
})

describe('the questions', () => {
  it.each([
    ['ar', 'student', studentAnswers],
    ['en', 'graduate', graduateAnswers],
    ['ar', 'graduate', graduateAnswers],
    ['en', 'student', studentAnswers],
  ] as const)('on /%s a %s gets every question and every option, in the form’s order', async (locale, branch, answers) => {
    const user = people()
    render(form({ locale, initial: answers }))
    const everyName = new Set<string>()
    for (const section of sectionsFor(branch)) {
      const box = document.querySelector('form')!
      const order = [...box.querySelectorAll<HTMLElement>('[data-question]')]
      expect(order.map((el) => el.dataset.question)).toEqual([...section.fields.filter((f) => isAsked(f, answers)).map((f) => f.key), ...(section.key === 'links' ? ['cv'] : [])])
      section.fields.filter((f) => isAsked(f, answers)).forEach((field, i) => {
        expect(order[i].querySelector('label, legend')!.textContent).toContain(t(locale, field.labelKey))
        if (field.hintKey) expect(order[i].textContent).toContain(t(locale, field.hintKey))
        if (!field.options) return
        const dropdown = field.control === 'dropdown'
        const shown = dropdown
          ? [...order[i].querySelectorAll('option')].slice(1).map((el) => [el.value, el.textContent])
          : [...order[i].querySelectorAll<HTMLInputElement>(`input[type="${field.kind === 'multi' ? 'checkbox' : 'radio'}"]`)].map((el) => [el.value, el.closest('label')!.textContent])
        expect(shown).toEqual(field.options.map((option) => [option.code, t(locale, option.labelKey)]))
        expect(order[i].tagName).toBe(dropdown ? 'DIV' : 'FIELDSET')
      })
      for (const name of names()) everyName.add(name)
      if (section.key === 'links') await user.upload(fileInput(), pdf())
      await next(user, locale)
    }
    for (const name of names()) everyName.add(name)

    // HR-2, and what the form no longer asks; the English name and the exact major are asked
    for (const name of ['email', 'full_name_ar', 'name', 'major_code', 'major_other', 'major', 'academic_level_code', 'gender', 'programs', 'event_name', 'contact', 'announcements_opt_in']) {
      expect(everyName).not.toContain(name)
    }
    expect(everyName).toContain('full_name_en')
    expect(everyName).toContain('major_exact')
  })

  it.each([
    ['city', 'city_other', ['OTHER_KSA', 'ABROAD'], 'RIYADH', 'personal', 0],
    ['university', 'university_other', ['OTHER', 'ABROAD'], 'KSU', 'education', 3],
  ] as const)('%s: the box for %s shows, required, only with %s', async (key, text, asking, plain, section, steps) => {
    const user = people()
    render(form({ initial: studentAnswers }))
    for (let i = 0; i < steps; i++) await next(user)
    const here = () => heading(`talent.section.${section}.title`)
    expect(here()).not.toBeNull()
    expect(control(text)).toBeNull()
    for (const code of asking) {
      await user.selectOptions(control(key), code)
      expect(control(text)).toBeRequired()
      expect(screen.getByLabelText(t('ar', `talent.field.${text}.label`))).toBe(control(text))
      await user.selectOptions(control(key), plain)
      expect(control(text)).toBeNull()
    }
    await user.selectOptions(control(key), asking[0])
    await next(user)
    expect(here()).not.toBeNull()
    expect(control(text)).toHaveFocus()
    expect(control(text)).toHaveAccessibleDescription(t('ar', 'talent.error.required'))
    // the problem goes with the question, and is not there when it comes back unanswered
    await user.selectOptions(control(key), plain)
    await user.selectOptions(control(key), asking[1])
    expect(control(text)).not.toHaveAttribute('aria-invalid')
    await user.type(control(text), 'مسقط')
    await next(user)
    expect(here()).toBeNull()
  })

  it('sends the own city with «خارج المملكة», and nothing written for a question that is no longer asked', async () => {
    const { send } = await ready({ initial: { ...studentAnswers, city: 'ABROAD', city_other: 'مسقط', university_other: 'left over' } })
    await send()
    await success()
    expect(state.submit).toHaveBeenCalledWith({ ...studentAnswers, city: 'ABROAD', city_other: 'مسقط' }, PATH, true, 'ar')
  })

  it('shows the own major of «هندسة أخرى» from the profile, and the list’s name when there is none', () => {
    const { rerender } = render(form({ profile: { ...PROFILE, major_code: 'ENG_OTHER', major_other: 'هندسة الطيران' } }))
    expect(screen.getByText('هندسة الطيران')).toBeInTheDocument()
    rerender(form({ profile: { ...PROFILE, major_code: 'ENG_OTHER', major_other: null } }))
    expect(screen.getByText('هندسة أخرى')).toBeInTheDocument()
  })

  it('the four long lists are dropdowns, and nothing else is', () => {
    const dropdowns = talentSections.flatMap((section) => section.fields).filter((field) => field.control === 'dropdown')
    expect(dropdowns.map((field) => field.key).sort()).toEqual(['city', 'graduation_year', 'training_start', 'university'])
  })

  it('“other” opens a text field, which must be filled', async () => {
    const user = people()
    render(form({ initial: studentAnswers }))
    const key = otherKey('heard_from')
    expect(control(key)).toBeNull()
    await user.click(document.querySelector('[name="heard_from"][value="OTHER"]')!)
    await next(user)
    expect(control(key)).toHaveFocus()
    expect(control(key)).toHaveAccessibleDescription(t('ar', 'talent.error.other'))
    await user.type(control(key), 'بودكاست')
    await next(user)
    expect(heading('talent.section.status.title')).not.toBeNull()
  })

  it('shows the profile and the announcements subscription read-only, with a link to the account', () => {
    const { rerender } = render(form({ locale: 'en' }))
    expect(screen.getByText('علي أحمد')).toHaveAttribute('lang', 'ar')
    expect(screen.getByText('someone@gmail.com').tagName).toBe('BDI')
    expect(screen.getByText(label('majors', 'SWE', 'en'))).toBeInTheDocument()
    expect(screen.getByText(label('levels', 'BACHELOR', 'en'))).toBeInTheDocument()
    const contact = () => screen.getByText(t('en', 'talent.profile.announcements')).nextElementSibling
    expect(contact()).toHaveTextContent(t('en', 'talent.profile.announcements.yes'))
    rerender(form({ locale: 'en', profile: { ...PROFILE, announcements_opt_in: false } }))
    expect(contact()).toHaveTextContent(t('en', 'talent.profile.announcements.no'))
    expect(screen.getByRole('link', { name: t('en', 'talent.profile.edit') })).toHaveAttribute('href', '/en/account')
  })
})

describe('the consent', () => {
  it('on /en, the English text and then the binding Arabic one, marked as Arabic', async () => {
    await ready({ locale: 'en' })
    const region = screen.getByRole('region', { name: t('en', 'talent.consent.title') })
    expect(region).toHaveAttribute('tabindex', '0')
    const text = region.textContent!
    expect(text.indexOf('EN-CONSENT')).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('EN-CONSENT')).toBeLessThan(text.indexOf('AR-CONSENT'))
    expect(screen.getByText('AR-CONSENT').closest('[lang="ar"]')).toHaveAttribute('dir', 'rtl')
  })

  it('on /ar, only the Arabic text; without the box ticked nothing is uploaded or sent', async () => {
    const { user, send } = await ready()
    expect(document.body.textContent).toContain('AR-CONSENT')
    expect(document.body.textContent).not.toContain('EN-CONSENT')
    expect(agree()).toBeRequired()
    await user.click(agree())
    await send()
    expect(agree()).toHaveAccessibleDescription(t('ar', 'talent.error.consent'))
    expect(agree()).toHaveFocus()
    expect(state.start).not.toHaveBeenCalled()
    expect(state.submit).not.toHaveBeenCalled()
  })

  it.each(['ar', 'en'] as const)('links to the privacy page, in a new tab so the answers are kept (%s)', async (locale) => {
    await ready({ locale })
    const link = screen.getByRole('link', { name: t(locale, 'talent.consent.privacy') })
    expect(link).toHaveAttribute('href', `/${locale}/privacy`)
    expect(link).toHaveAttribute('target', '_blank')
  })
})

describe('the CV', () => {
  const cvStep = async (props: FormProps = {}) => {
    const user = people()
    render(form({ initial: studentAnswers, ...props }))
    await toLinks(user)
    return user
  }

  it('is required the first time', async () => {
    const user = await cvStep()
    await next(user)
    expect(heading('talent.section.links.title')).not.toBeNull()
    expect(fileInput()).toHaveAccessibleDescription(expect.stringContaining(t('ar', 'talent.error.cv.required')))
    expect(fileInput()).toHaveFocus()
  })

  it.each([
    ['a 6 MB file', () => pdf('big.pdf', '%PDF-' + 'x'.repeat(6 * 1024 * 1024)), 'talent.error.cv.size'],
    ['a PNG', () => new File(['\u0089PNG'], 'photo.png', { type: 'image/png' }), 'talent.error.cv.type'],
    ['a fake PDF: its first bytes aren’t a PDF’s', () => pdf('fake.pdf', 'PK\u0003\u0004 a zip'), 'talent.error.cv.type'],
  ] as const)('%s is refused as soon as it is chosen, before any request', async (_what, file, key) => {
    const user = await cvStep()
    await user.upload(fileInput(), file())
    await waitFor(() => expect(fileInput()).toHaveAccessibleDescription(expect.stringContaining(t('ar', key))))
    await next(user)
    expect(heading('talent.section.links.title')).not.toBeNull()
    expect(state.start).not.toHaveBeenCalled()
    expect(FakeXhr.puts).toHaveLength(0)
    // a good file clears it
    await user.upload(fileInput(), pdf('good.pdf'))
    expect(await screen.findByText('good.pdf')).toBeInTheDocument()
    await next(user)
    expect(heading('talent.consent.title')).not.toBeNull()
  })

  it('checks the first bytes again when sending: a file that changed since is refused, and nothing is sent', async () => {
    const file = pdf()
    const { send } = await ready({ file })
    file.slice = () => new Blob(['PK\u0003\u0004'])
    await send()
    await waitFor(() => expect(fileInput()).toHaveAccessibleDescription(expect.stringContaining(t('ar', 'talent.error.cv.type'))))
    expect(state.start).not.toHaveBeenCalled()
    expect(state.submit).not.toHaveBeenCalled()
  })

  it('a slow check of an earlier file never overrules the file chosen after it', async () => {
    const user = await cvStep()
    let answerSlowly: (bytes: ArrayBuffer) => void = () => {}
    const slow = pdf('slow.pdf')
    slow.slice = () => ({ arrayBuffer: () => new Promise<ArrayBuffer>((done) => (answerSlowly = done)) }) as Blob
    await user.upload(fileInput(), slow)
    await user.upload(fileInput(), pdf('second.pdf'))
    await act(async () => answerSlowly(new Uint8Array([1, 2, 3, 4, 5]).buffer))
    expect(screen.getByText('second.pdf')).toBeInTheDocument()
    expect(fileInput()).not.toHaveAttribute('aria-invalid')
  })

  it('submits only after the upload has succeeded, with the new file’s path', async () => {
    FakeXhr.answer = null
    const file = pdf()
    const { send } = await ready({ file })
    await send()
    await waitFor(() => expect(FakeXhr.puts).toHaveLength(1))
    expect(state.start).toHaveBeenCalledWith({ size: file.size, type: 'application/pdf' })
    expect(FakeXhr.puts[0]).toMatchObject({ method: 'PUT', url: URL_, body: file, headers: { 'content-type': 'application/pdf' } })

    // half way, and all bytes sent but not yet accepted: still nothing submitted
    for (const loaded of [50, 100]) {
      act(() => FakeXhr.puts[0].upload.onprogress!({ lengthComputable: true, loaded, total: 100 }))
      expect(screen.getByRole('progressbar', { name: t('ar', 'talent.cv.uploading') })).toHaveAttribute('value', String(loaded))
      expect(state.submit).not.toHaveBeenCalled()
    }

    await act(async () => FakeXhr.puts[0].finish(200))
    await success()
    expect(state.submit).toHaveBeenCalledTimes(1)
    expect(state.submit).toHaveBeenCalledWith(studentAnswers, PATH, true, 'ar')
  })

  it.each([
    ['the storage server refuses it', (xhr: FakeXhr) => xhr.finish(400)],
    ['the storage server fails', (xhr: FakeXhr) => xhr.finish(500)],
    ['the connection drops', (xhr: FakeXhr) => xhr.onerror!()],
    ['the browser stops it', (xhr: FakeXhr) => xhr.onabort!()],
  ])('an upload that fails (%s) submits nothing, keeps every answer, and can be tried again', async (_what, fail) => {
    FakeXhr.answer = null
    const { user, send } = await ready()
    await send()
    await waitFor(() => expect(FakeXhr.puts).toHaveLength(1))
    await act(async () => fail(FakeXhr.puts[0]))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', 'talent.error.cv.upload'))
    expect(state.submit).not.toHaveBeenCalled()
    expect(agree()).toBeChecked()

    FakeXhr.answer = 200
    await user.click(button('talent.submit'))
    await success()
    expect(FakeXhr.puts).toHaveLength(2)
    expect(state.start).toHaveBeenCalledTimes(2) // a link works once
    expect(state.submit).toHaveBeenCalledTimes(1)
    expect(state.submit.mock.calls[0][0]).toEqual(studentAnswers)
  })

  it.each([
    [{ ok: false, reason: 'not_attended' }, 'talent.error.notAttended'],
    [{ ok: false, reason: 'closed' }, 'talent.error.closed'],
    [{ ok: false, reason: 'failed' }, 'talent.error.failed'],
  ] as const)('no link (%o): says why, uploads nothing and submits nothing', async (refused, key) => {
    state.start.mockResolvedValue(refused)
    const { send } = await ready()
    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', key))
    expect(FakeXhr.puts).toHaveLength(0)
    expect(state.submit).not.toHaveBeenCalled()
  })

  it('a submit that fails after the upload doesn’t upload again', async () => {
    state.submit.mockResolvedValueOnce({ ok: false, reason: 'failed' })
    const { user, send } = await ready()
    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', 'talent.error.failed'))
    await user.click(button('talent.submit'))
    await success()
    expect(FakeXhr.puts).toHaveLength(1)
    expect(state.start).toHaveBeenCalledTimes(1)
    expect(state.submit.mock.calls.map((call) => call[1])).toEqual([PATH, PATH])
  })

  it('choosing another file uploads again', async () => {
    const second = PATH.replace(/1\.pdf$/, '2.pdf')
    state.start.mockResolvedValueOnce({ ok: true, path: PATH, url: URL_ }).mockResolvedValueOnce({ ok: true, path: second, url: URL_ })
    state.submit.mockResolvedValueOnce({ ok: false, reason: 'failed' })
    const { user, send } = await ready()
    await send()
    await screen.findByRole('alert')
    await user.click(button('talent.back'))
    const other = pdf('other.pdf')
    await user.upload(fileInput(), other)
    await next(user)
    await user.click(button('talent.submit'))
    await success()
    expect(FakeXhr.puts.map((put) => put.body)).toEqual([expect.any(File), other])
    expect(state.submit.mock.calls.map((call) => call[1])).toEqual([PATH, second])
  })

  it('when the server refuses the path, the CV’s step says so and the file is uploaded again', async () => {
    state.submit.mockResolvedValueOnce({ ok: false, reason: 'invalid', errors: { cv: 'talent.error.cv.required' } })
    const { user, send } = await ready()
    await send()
    await waitFor(() => expect(heading('talent.section.links.title')).not.toBeNull())
    expect(fileInput()).toHaveFocus()
    expect(fileInput()).toHaveAccessibleDescription(expect.stringContaining(t('ar', 'talent.error.cv.required')))
    await next(user)
    await user.click(button('talent.submit'))
    await success()
    expect(FakeXhr.puts).toHaveLength(2)
  })

  it('with one on file: says so, starts no upload and sends null', async () => {
    const { send } = await ready({ file: null, hasCv: true })
    await send()
    await success()
    expect(state.start).not.toHaveBeenCalled()
    expect(FakeXhr.puts).toHaveLength(0)
    expect(state.submit).toHaveBeenCalledWith(studentAnswers, null, true, 'ar')
  })

  it('with one on file: a new file is uploaded and sent', async () => {
    const { send } = await ready({ hasCv: true })
    await send()
    await success()
    expect(FakeXhr.puts).toHaveLength(1)
    expect(state.submit.mock.calls[0][1]).toBe(PATH)
  })

  it('with one on file: a refused new file blocks the step until it is removed', async () => {
    const user = await cvStep({ hasCv: true })
    expect(screen.getByText(t('ar', 'talent.cv.onFile'))).toBeInTheDocument()
    await user.upload(fileInput(), pdf('fake.pdf', 'nope'))
    await waitFor(() => expect(fileInput()).toHaveAttribute('aria-invalid', 'true'))
    await next(user)
    expect(heading('talent.section.links.title')).not.toBeNull()
    await user.click(button('talent.cv.remove'))
    await next(user)
    expect(heading('talent.consent.title')).not.toBeNull()
  })
})

describe('sending', () => {
  it('the success screen shows the answers once, by their labels, with copy and print', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    const print = vi.spyOn(window, 'print').mockImplementation(() => {})
    const onSent = vi.fn()
    const { user, send } = await ready({ locale: 'en', onSent, initial: { ...studentAnswers, heard_from: 'OTHER', heard_from_other: 'A podcast' } })
    vi.spyOn(navigator.clipboard, 'writeText').mockImplementation(writeText)
    await send()
    expect(await success('en')).toHaveFocus()
    expect(onSent).toHaveBeenCalledTimes(1)
    const shown = (key: StringKey) => screen.getByText(t('en', key)).nextElementSibling
    expect(shown('talent.field.full_name_en.label')).toHaveTextContent('Test Person')
    expect(shown('talent.field.city.label')).toHaveTextContent(t('en', 'talent.option.city.DHAHRAN'))
    expect(shown('talent.field.heard_from.label')).toHaveTextContent(`${t('en', 'talent.option.heard_from.OTHER')}: A podcast`)
    expect(shown('talent.field.skills.label')).toHaveTextContent(`${t('en', 'talent.option.skills.ELECTRONICS')}, ${t('en', 'talent.option.skills.EMBEDDED')}`)
    expect(shown('talent.field.gpa.label')).toHaveTextContent('3.45')
    expect(shown('talent.cv.label')).toHaveTextContent('cv.pdf')
    expect(document.querySelector('form')).toBeNull()
    await user.click(button('talent.success.copy', 'en'))
    expect(writeText.mock.calls[0][0]).toContain(`${t('en', 'talent.field.full_name_en.label')}: Test Person`)
    expect(await screen.findByText(t('en', 'talent.success.copied'))).toBeInTheDocument()
    await user.click(button('talent.success.print', 'en'))
    expect(print).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['closed', 'talent.error.closed'],
    ['not_attended', 'talent.error.notAttended'],
    ['failed', 'talent.error.failed'],
  ] as const)('the server answers %s: its message, and the answers stay', async (reason, key) => {
    state.submit.mockResolvedValue({ ok: false, reason })
    const { user, send } = await ready()
    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', key))
    await user.click(button('talent.back'))
    expect(control('linkedin')).toHaveValue(String(studentAnswers.linkedin))
    expect(screen.getByText('cv.pdf')).toBeInTheDocument()
  })

  it('the server’s own problem takes the person to its step and field', async () => {
    state.submit.mockResolvedValue({ ok: false, reason: 'invalid', errors: { major_exact: 'talent.error.tooLong', tools: 'talent.error.tooLong' } })
    const { send } = await ready()
    await send()
    await waitFor(() => expect(heading('talent.section.education.title')).not.toBeNull())
    expect(control('major_exact')).toHaveFocus()
    expect(control('major_exact')).toHaveAccessibleDescription(expect.stringContaining(t('ar', 'talent.error.tooLong')))
  })

  it('needs a profile: opens the profile step, then sends the same answers, without a second upload', async () => {
    state.submit.mockResolvedValueOnce({ ok: false, reason: 'needs_profile' })
    const { send } = await ready({ profile: null })
    expect(screen.getByText(t('ar', 'talent.profile.missing'))).toBeInTheDocument()
    await send()
    await waitFor(() => expect(state.gate).toHaveBeenCalledTimes(1))
    await act(async () => state.gate.mock.calls[0][0]())
    await success()
    expect(state.submit.mock.calls[1]).toEqual(state.submit.mock.calls[0])
    expect(FakeXhr.puts).toHaveLength(1)
  })

  it.each(['start', 'submit'] as const)('a session that ended before %s says so, with a sign-in link back here', async (which) => {
    state[which].mockRejectedValue(new Error('unauthenticated'))
    const { send } = await ready({ locale: 'en' })
    state.session = null
    await send()
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(t('en', 'talent.error.signedOut'))
    expect(within(alert).getByRole('link', { name: t('en', 'auth.signIn') })).toHaveAttribute('href', '/en/sign-in?returnTo=/en/talent')
  })

  it('offline: the failure, not a lost form', async () => {
    state.submit.mockRejectedValue(new Error('offline'))
    const { send } = await ready()
    await send()
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', 'talent.error.failed'))
    expect(agree()).toBeChecked()
  })

  it('sends once, even when submitted twice before it re-renders', async () => {
    await ready()
    const el = document.querySelector('form')!
    fireEvent.submit(el)
    fireEvent.submit(el)
    await success()
    expect(state.start).toHaveBeenCalledTimes(1)
    expect(FakeXhr.puts).toHaveLength(1)
    expect(state.submit).toHaveBeenCalledTimes(1)
  })

  it('keeps nothing in storage or the address, and logs nothing', async () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => {}))
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const address = location.href
    const { send } = await ready()
    await send()
    await success()
    expect(setItem).not.toHaveBeenCalled()
    expect(location.href).toBe(address)
    for (const log of logs) expect(log).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  const kept = (mode: 'visible' | 'hidden', props: FormProps = {}) => <Activity mode={mode}>{form(props)}</Activity>

  it('after a send, leaving the page and coming back shows an empty form (Next keeps the page alive)', async () => {
    const user = people()
    const { rerender } = render(kept('visible', { initial: studentAnswers, hasCv: true }))
    for (let i = 0; i < 7; i++) await next(user)
    await user.click(agree())
    await user.click(button('talent.submit'))
    await success()
    rerender(kept('hidden'))
    rerender(kept('visible'))
    await waitFor(() => expect(heading('talent.section.personal.title')).not.toBeNull())
    expect(control('full_name_en')).toHaveValue('')
  })

  it('a draft not yet sent is still there after leaving and coming back', async () => {
    const user = people()
    const { rerender } = render(kept('visible'))
    await user.type(control('full_name_en'), 'Ali')
    rerender(kept('hidden'))
    rerender(kept('visible'))
    expect(control('full_name_en')).toHaveValue('Ali')
  })
})

describe('TalentJoin (a returning person)', () => {
  const SUBMITTED = { submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: null }
  const WITHDRAWN = { submitted_at: '2026-11-20T10:00:00Z', withdrawn_at: '2026-11-21T10:00:00Z' }
  type JoinProps = Partial<Parameters<typeof TalentJoin>[0]>
  const joinView = (props: JoinProps = {}) => <TalentJoin locale="ar" open attended consent={CONSENT.ar} profile={PROFILE} log={SUBMITTED} {...props} />
  const join = (props: JoinProps = {}) => render(joinView(props))
  const editButton = () => button('talent.edit')
  const status = (log: typeof SUBMITTED | typeof WITHDRAWN) =>
    log.withdrawn_at ? t('ar', 'talent.status.withdrawn', { date: formatRiyadh(log.withdrawn_at, 'date', 'ar') }) : t('ar', 'talent.status.submitted', { date: formatRiyadh(log.submitted_at, 'date', 'ar') })
  const loaded = (answers: Record<string, unknown>, hasCv = true) => ({ ok: true, entry: { answers, hasCv } })
  const withdraw = async (user: User) => {
    await user.click(button('talent.withdraw'))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'talent.withdraw.yes') }))
  }

  it('submitted: the date, edit and withdraw, and no answers until edit is pressed', () => {
    join()
    expect(screen.getByText(status(SUBMITTED))).toBeInTheDocument()
    expect(editButton()).toBeInTheDocument()
    expect(document.querySelector('form')).toBeNull()
    expect(state.load).not.toHaveBeenCalled()
  })

  it.each([
    ['not attended any more', { attended: false }],
    ['the form is closed', { open: false }],
  ])('submitted, %s: the date and withdraw, but no edit', async (_what, props) => {
    state.withdraw.mockResolvedValue({ ok: true })
    const user = people()
    join(props)
    expect(screen.getByText(status(SUBMITTED))).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('ar', 'talent.edit') })).toBeNull()
    await withdraw(user)
    const done = await screen.findByText(t('ar', 'talent.withdraw.done'))
    await waitFor(() => expect(done).toHaveFocus()) // the buttons are gone
    expect(document.querySelector('form')).toBeNull()
  })

  it('edit fills in every kind of answer; the consent stays unticked', async () => {
    let finish: (value: unknown) => void = () => {}
    state.load.mockReturnValue(new Promise((done) => (finish = done)))
    const old = { ...studentAnswers, opportunity_types: ['INTERNSHIP', 'OTHER'], opportunity_types_other: 'إيفاد' }
    const user = people()
    join()
    await user.click(editButton())
    expect(screen.getByText(t('ar', 'talent.edit.loading'))).toBeInTheDocument()
    expect(document.querySelector('form')).toBeNull()
    await act(async () => finish(loaded(old)))

    await waitFor(() => expect(heading('talent.section.personal.title')).toHaveFocus())
    expect(control('full_name_en')).toHaveValue('Test Person') // text
    expect(document.querySelector('[name="nationality"][value="SAUDI"]')).toBeChecked() // radio
    expect(control('city')).toHaveValue('DHAHRAN') // dropdown
    for (let i = 0; i < 3; i++) await next(user)
    expect(control('gpa')).toHaveValue('3.45') // number
    await next(user)
    expect(control('experience_summary')).toHaveValue('خبرة تجريبية') // long text
    await next(user)
    expect([...document.querySelectorAll<HTMLInputElement>('[name="opportunity_types"]:checked')].map((el) => el.value)).toEqual(['INTERNSHIP', 'OTHER'])
    expect(control('opportunity_types_other')).toHaveValue('إيفاد')
    await next(user)
    expect(control('linkedin')).toHaveValue(String(studentAnswers.linkedin)) // link
    expect(screen.getByText(t('ar', 'talent.cv.onFile'))).toBeInTheDocument()
    await next(user)
    expect(agree()).not.toBeChecked()
    await user.click(agree())
    await user.click(button('talent.submit'))
    await success()
    expect(state.submit).toHaveBeenCalledWith(old, null, true, 'ar')
  })

  it.each([
    ['answers failed', () => state.load.mockResolvedValueOnce({ ok: false, reason: 'failed' }), 'talent.edit.failed'],
    ['never answers', () => state.load.mockRejectedValueOnce(new Error('offline')), 'talent.edit.failed'],
    ['answers not_attended', () => state.load.mockResolvedValueOnce({ ok: false, reason: 'not_attended' }), 'talent.error.notAttended'],
    ['answers closed', () => state.load.mockResolvedValueOnce({ ok: false, reason: 'closed' }), 'talent.error.closed'],
  ] as const)('a load that %s shows the error and no form, and can be tried again', async (_what, fail, key) => {
    fail()
    state.load.mockResolvedValueOnce(loaded(studentAnswers))
    const user = people()
    join()
    await user.click(editButton())
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', key))
    expect(document.querySelector('form')).toBeNull()
    await user.click(button('talent.edit.retry'))
    await waitFor(() => expect(control('full_name_en')).toHaveValue('Test Person'))
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a load whose session has ended says so, with a sign-in link', async () => {
    state.load.mockRejectedValue(new Error('unauthenticated'))
    state.session = null
    const user = people()
    join()
    await user.click(editButton())
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(t('ar', 'talent.error.signedOut'))
    expect(within(alert).getByRole('link')).toHaveAttribute('href', '/ar/sign-in?returnTo=/ar/talent')
  })

  it('leaving while the answers load: they never open on their own', async () => {
    let finish: (value: unknown) => void = () => {}
    state.load.mockReturnValue(new Promise((done) => (finish = done)))
    const user = people()
    const page = (mode: 'visible' | 'hidden') => <Activity mode={mode}>{joinView()}</Activity>
    const { rerender } = render(page('visible'))
    await user.click(editButton())
    rerender(page('hidden'))
    await act(async () => finish(loaded(studentAnswers)))
    rerender(page('visible'))
    expect(document.querySelector('form')).toBeNull()
    expect(editButton()).toBeEnabled()
  })

  it.each([
    ['is saved', { ok: true }],
    ['fails', { ok: false, reason: 'failed' }],
  ])('editing, leaving while a new CV uploads, and the edit %s: coming back shows the status, never an empty form', async (_, outcome) => {
    FakeXhr.answer = null
    state.load.mockResolvedValue(loaded(studentAnswers))
    state.submit.mockResolvedValue(outcome)
    const user = people()
    const page = (mode: 'visible' | 'hidden') => <Activity mode={mode}>{joinView()}</Activity>
    const { rerender } = render(page('visible'))
    await user.click(editButton())
    await waitFor(() => expect(document.querySelector('form')).not.toBeNull())
    await toLinks(user)
    await user.upload(fileInput(), pdf())
    await next(user)
    await user.click(agree())
    await user.click(button('talent.submit'))
    await waitFor(() => expect(FakeXhr.puts).toHaveLength(1))
    rerender(page('hidden'))
    await act(async () => FakeXhr.puts[0].finish(200))
    await waitFor(() => expect(state.submit).toHaveBeenCalledTimes(1))
    rerender(page('visible'))
    await waitFor(() => expect(editButton()).toBeEnabled())
    expect(button('talent.withdraw')).toBeEnabled()
    expect(document.querySelector('form')).toBeNull()
  })

  it('a first submission, leaving and coming back while the CV uploads: the success screen still stays', async () => {
    FakeXhr.answer = null
    const user = people()
    const page = (mode: 'visible' | 'hidden', log: typeof SUBMITTED | null = null) => <Activity mode={mode}>{joinView({ log })}</Activity>
    const { rerender } = render(page('visible'))
    state.submit.mockImplementation(async () => {
      rerender(page('visible', SUBMITTED))
      return { ok: true }
    })
    for (const section of sectionsFor('student')) {
      await answerSection(user, section.key, studentAnswers)
      if (section.key === 'links') await user.upload(fileInput(), pdf())
      await next(user)
    }
    await user.click(agree())
    await user.click(button('talent.submit'))
    await waitFor(() => expect(FakeXhr.puts).toHaveLength(1))
    rerender(page('hidden'))
    rerender(page('visible'))
    await act(async () => FakeXhr.puts[0].finish(200))
    expect(await success()).toBeInTheDocument()
  }, 30_000)

  it('a first submission keeps its success screen when the refreshed page already has the log row', async () => {
    // submitTalent revalidates /talent, so the new log row can arrive with its answer
    const user = people()
    const view = join({ log: null })
    state.submit.mockImplementation(async () => {
      view.rerender(joinView({ log: SUBMITTED }))
      return { ok: true }
    })
    for (const section of sectionsFor('student')) {
      await answerSection(user, section.key, studentAnswers)
      if (section.key === 'links') await user.upload(fileInput(), pdf())
      await next(user)
    }
    await user.click(agree())
    await user.click(button('talent.submit'))
    expect(await success()).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: t('ar', 'talent.edit') })).toBeNull()
  }, 30_000)

  it('withdrawing asks first, then withdraws, reloads the page, and joining again starts empty', async () => {
    state.withdraw.mockResolvedValue({ ok: true })
    const user = people()
    join()
    await user.click(button('talent.withdraw'))
    expect(screen.getByRole('dialog', { name: t('ar', 'talent.withdraw.title') })).toBeInTheDocument()
    expect(state.withdraw).not.toHaveBeenCalled()
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('ar', 'talent.withdraw.yes') }))
    await waitFor(() => expect(state.refresh).toHaveBeenCalledTimes(1))
    // refresh() is called inside the transition, before React has shown its result
    expect(await screen.findByText(t('ar', 'talent.withdraw.done'))).toBeInTheDocument()
    await waitFor(() => expect(heading('talent.section.personal.title')).toHaveFocus())
    expect(control('full_name_en')).toHaveValue('')
    expect(state.load).not.toHaveBeenCalled()
  })

  it('a withdrawal that fails says so, and nothing reloads', async () => {
    state.withdraw.mockResolvedValue({ ok: false })
    const user = people()
    join()
    await withdraw(user)
    expect(await screen.findByText(t('ar', 'talent.withdraw.failed'))).toBeInTheDocument()
    expect(state.refresh).not.toHaveBeenCalled()
  })

  it('a withdrawal whose session has ended says so, with a sign-in link back here', async () => {
    state.withdraw.mockRejectedValue(new Error('unauthenticated'))
    state.session = null
    const user = people()
    join()
    await withdraw(user)
    expect(await screen.findByText(t('ar', 'talent.error.signedOut'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('ar', 'auth.signIn') })).toHaveAttribute('href', '/ar/sign-in?returnTo=/ar/talent')
  })

  it('withdrawn: the date, and an empty form that needs a CV', () => {
    join({ log: WITHDRAWN })
    expect(screen.getByText(status(WITHDRAWN))).toBeInTheDocument()
    expect(control('full_name_en')).toHaveValue('')
    expect(screen.queryByRole('button', { name: t('ar', 'talent.withdraw') })).toBeNull()
  })

  it('withdrawn and not attended: the date, and no form', () => {
    join({ log: WITHDRAWN, attended: false })
    expect(screen.getByText(status(WITHDRAWN))).toBeInTheDocument()
    expect(document.querySelector('form')).toBeNull()
    expect(screen.getByText(t('ar', 'talent.notAttended.body'))).toBeInTheDocument()
  })

  it('never sent, not attended: opens after an event, with a link to the events, and no form (HR-9)', () => {
    join({ log: null, attended: false })
    expect(screen.getByRole('heading', { name: t('ar', 'talent.notAttended.title') })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t('ar', 'talent.opensSoon.cta') })).toHaveAttribute('href', '/ar/events')
    expect(document.querySelector('form')).toBeNull()
  })

  it('withdrawn in another tab: once the page has the new log row, the form, not a withdraw that does nothing', () => {
    const { rerender } = join()
    rerender(joinView({ log: WITHDRAWN }))
    expect(screen.queryByRole('button', { name: t('ar', 'talent.withdraw') })).toBeNull()
    expect(document.querySelector('form')).not.toBeNull()
  })

  it('leaving the page and coming back: the status again, with no old notice and no old answers', async () => {
    state.withdraw.mockResolvedValue({ ok: false })
    state.load.mockResolvedValue(loaded(studentAnswers))
    const user = people()
    const page = (mode: 'visible' | 'hidden') => <Activity mode={mode}>{joinView()}</Activity>
    const { rerender } = render(page('visible'))
    await withdraw(user)
    expect(await screen.findByText(t('ar', 'talent.withdraw.failed'))).toBeInTheDocument()
    await user.click(editButton())
    await waitFor(() => expect(document.querySelector('form')).not.toBeNull())
    rerender(page('hidden'))
    rerender(page('visible'))
    await waitFor(() => expect(editButton()).toBeInTheDocument())
    expect(document.querySelector('form')).toBeNull()
    expect(screen.queryByText(t('ar', 'talent.withdraw.failed'))).toBeNull()
  })
})
