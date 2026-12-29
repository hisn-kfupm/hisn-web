'use client'
import { useEffect, useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { CircleAlert } from 'lucide-react'
import { startCvUpload, submitTalent } from '@/app/talent/actions'
import { Bdi } from '@/components/Bdi'
import { ArrowLink } from '@/components/ui/ArrowLink'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import type { AccountProfile } from '@/lib/account/queries'
import { getSession } from '@/lib/auth/session'
import { label, majorName } from '@/lib/data/labels'
import type { FieldErrors } from '@/lib/forms/types'
import type { Locale } from '@/lib/i18n/locale'
import { fmtNum } from '@/lib/i18n/number'
import { localePath } from '@/lib/i18n/paths'
import { t, type StringKey } from '@/lib/i18n/t'
import { useProfileGate } from '@/lib/profile/gate'
import { profileErrors } from '@/lib/profile/schema'
import { BRANCH_FIELD, branchOf, OTHER_CODE, otherKey, sectionsFor, talentAnswersSchema, talentSections, type TalentSection } from '@/lib/talent/fields'
import { CvUpload, fileProblem, putCv } from './CvUpload'
import { FieldError, SectionFields, type Ids, type Values } from './SectionFields'
import { SuccessScreen, type Answer } from './SuccessScreen'

/** what the profile already answers (HR-2, "can we contact you"), shown here read-only */
export type TalentProfile = Omit<AccountProfile, 'locale'>

/** consent HTML from consentHtml(): the page's language, and on /en the binding Arabic text too */
export type Consent = { text: string; binding: string | null }

type Props = {
  locale: Locale
  consent: Consent
  /** null until the person completes the profile step, which sending then asks for */
  profile: TalentProfile | null
  /** the person's last answers, when editing them (loadOwnTalent) */
  initial?: Record<string, unknown>
  /** their last submission has a CV: a new one is optional */
  hasCv?: boolean
  /** the answers are about to be sent; not called when the page was left while the CV was uploading */
  onSending?: () => void
  /** the form was sent */
  onSent?: () => void
}

type Failure = 'closed' | 'not_attended' | 'failed' | 'upload' | 'signedOut'

const FAILURES: Record<Exclude<Failure, 'signedOut'>, StringKey> = {
  closed: 'talent.error.closed',
  not_attended: 'talent.error.notAttended',
  failed: 'talent.error.failed',
  upload: 'talent.error.cv.upload',
}

/** the last step, after the sections */
const CONSENT = 'consent'
/** the section the CV question ends */
const CV_SECTION = 'links'

/** every key whose problem shows on a section's step, in the order it is asked */
const keysOf = (section: TalentSection) => [...section.fields.flatMap((f) => (f.allowOther ? [f.key, otherKey(f.key)] : [f.key])), ...(section.key === CV_SECTION ? ['cv'] : [])]

/** stored answers as the form holds them: numbers as text */
function toValues(answers: Record<string, unknown>): Values {
  return Object.fromEntries(Object.entries(answers).map(([key, value]) => [key, Array.isArray(value) ? value.map(String) : String(value)]))
}

/**
 * The قاعدة المواهب form (A-28, spec §7.7): one step for each section of lib/talent/fields.ts and one for the consent.
 * "Next" checks its own step; the last step checks everything again, uploads the CV and only then sends the answers.
 * Answers live in this component's memory only: never in the address, storage or a log. After a successful send the
 * success screen shows them once; when the page is hidden (Next keeps it alive in the tab) they are gone.
 */
export function TalentForm({ locale, consent, profile, initial, hasCv = false, onSending, onSent }: Props) {
  const id = useId()
  const gate = useProfileGate()
  const [values, setValues] = useState<Values>(() => toValues(initial ?? {}))
  const [step, setStep] = useState(talentSections[0].key)
  const [cv, setCv] = useState<File | null>(null)
  /** why the last chosen file was refused */
  const [cvRefused, setCvRefused] = useState<StringKey | null>(null)
  const [agreed, setAgreed] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<Failure | null>(null)
  const [sent, setSent] = useState<Answer[] | null>(null)
  /** one more on every check or send, so a repeated notice is a new alert and is read out again */
  const [attempt, setAttempt] = useState(0)
  const [pending, setPending] = useState(false)
  /** the upload's percentage while it runs */
  const [progress, setProgress] = useState<number | null>(null)
  /** set the moment a send starts, so a second tap before the re-render can't send again */
  const sending = useRef(false)
  /** the file already in storage, and its path: not uploaded again when only the submit failed */
  const uploaded = useRef<{ file: File; path: string } | null>(null)
  /** one more for every choice, so a slow check of an earlier file is ignored */
  const choice = useRef(0)
  /** what takes focus after the next render: the step's heading, or its first problem */
  const focus = useRef<'heading' | 'error' | null>(null)
  const wasSent = useRef(false)
  /** false once the page is hidden, or this form is gone, while a send may still be running */
  const shown = useRef(true)
  const heading = useRef<HTMLHeadingElement>(null)

  const branch = branchOf(values)
  const sections = sectionsFor(branch)
  const steps = [...sections.map((section) => section.key), CONSENT]
  const index = steps.indexOf(step)
  const section = sections.find((s) => s.key === step)
  // before the branch is chosen its section is missing from the list, but still to come
  const total = steps.length + (branch ? 0 : 1)
  const keysOn = (key: string) => (key === CONSENT ? [CONSENT] : keysOf(sections.find((s) => s.key === key)!))
  const shownKeys = keysOn(step)

  const ids: Ids = { control: (key) => `${id}-${key}`, hint: (key) => `${id}-${key}-hint`, error: (key) => `${id}-${key}-error` }
  const consentTitleId = `${id}-consent-title`
  const stepId = `${id}-step`

  useEffect(() => {
    const target = focus.current
    focus.current = null
    if (target === 'heading') heading.current?.focus()
    if (target === 'error') {
      const first = shownKeys.find((key) => errors[key])
      if (first) document.getElementById(ids.control(first))?.focus()
    }
  })

  useLayoutEffect(() => {
    shown.current = true
    return () => {
      shown.current = false
    }
  }, [])

  // Hidden (another page in the tab) after a send: the answers were shown once, so start over. A draft not yet sent
  // stays for when the person comes back.
  useLayoutEffect(
    () => () => {
      if (!wasSent.current) return
      wasSent.current = false
      uploaded.current = null
      setSent(null)
      setValues({})
      setStep(talentSections[0].key)
      setCv(null)
      setCvRefused(null)
      setAgreed(false)
      setErrors({})
      setFailure(null)
    },
    [],
  )

  const clearError = (key: string) =>
    setErrors((now) => {
      if (!now[key]) return now
      const next = { ...now }
      delete next[key]
      return next
    })

  const change = (key: string, value: string | string[]) => {
    const next = { ...values, [key]: value }
    // another branch: the answers of the one left behind go, so they are neither sent nor there on a change of mind
    if (key === BRANCH_FIELD && branchOf(next) !== branch) {
      for (const left of talentSections.filter((s) => s.branch && s.branch !== branchOf(next))) for (const k of keysOf(left)) delete next[k]
    }
    setValues(next)
    clearError(key)
    // a question this answer opens or closes starts again without its old problem
    for (const f of talentSections.flatMap((s) => s.fields)) if (f.onlyWhen?.field === key) clearError(f.key)
  }

  const chooseCv = async (file: File | null) => {
    const turn = ++choice.current
    setCv(file)
    setCvRefused(null)
    clearError('cv')
    const refused = file && (await fileProblem(file))
    if (refused && turn === choice.current) {
      setCv(null)
      setCvRefused(refused)
    }
  }

  /** every problem with the form as it is now, each on its field */
  const problems = (): { answers: Record<string, unknown> | null; errors: FieldErrors } => {
    const parsed = talentAnswersSchema.safeParse(values)
    const found: FieldErrors = parsed.success ? {} : profileErrors(parsed.error)
    if (cvRefused) found.cv = cvRefused
    else if (!cv && !hasCv) found.cv = 'talent.error.cv.required'
    if (!agreed) found[CONSENT] = 'talent.error.consent'
    return { answers: parsed.success ? parsed.data : null, errors: found }
  }

  /** shows the problems, on the first step that has one, with focus on the first field */
  const showProblems = (found: FieldErrors) => {
    const first = steps.find((key) => keysOn(key).some((k) => found[k]))
    focus.current = 'error'
    if (first) setStep(first)
    setErrors(found)
  }

  const goTo = (key: string) => {
    focus.current = 'heading'
    setFailure(null)
    setStep(key)
  }

  const next = () => {
    const found = problems().errors
    const here = Object.fromEntries(Object.entries(found).filter(([key]) => shownKeys.includes(key)))
    setAttempt((n) => n + 1)
    if (Object.keys(here).length > 0) return showProblems(here)
    setErrors({})
    goTo(steps[index + 1])
  }

  // A key this page doesn't know (a newer server) shows the general error rather than taking the page down.
  const message = (key: StringKey) => {
    try {
      return t(locale, key)
    } catch {
      return t(locale, 'talent.error.form')
    }
  }
  const problem = (key: string) => {
    const error = errors[key] ?? (key === 'cv' ? cvRefused : null)
    return error ? message(error) : null
  }

  /** what the success screen and the copied text show: each answered question under its label */
  const summary = (answers: Record<string, unknown>): Answer[] => {
    const separator = locale === 'ar' ? '، ' : ', '
    const shown = sections.flatMap((s) =>
      s.fields.flatMap((f): Answer[] => {
        const value = answers[f.key]
        if (value === undefined) return []
        const option = (code: unknown) => {
          const text = t(locale, f.options!.find((o) => o.code === code)!.labelKey)
          return code === OTHER_CODE && f.allowOther ? `${text}: ${answers[otherKey(f.key)]}` : text
        }
        const text = f.options ? [value].flat().map(option).join(separator) : typeof value === 'number' ? fmtNum(value, locale, { useGrouping: false, maximumFractionDigits: 10 }) : String(value)
        return [{ key: f.key, label: t(locale, f.labelKey), value: text }]
      }),
    )
    return [...shown, { key: 'cv', label: t(locale, 'talent.cv.label'), value: cv ? cv.name : t(locale, 'talent.cv.kept') }]
  }

  /**
   * The chosen file's path in storage, or null when it isn't there: the reason is on screen, and nothing may be
   * submitted. Uploads it unless this same file is already up.
   */
  const pathOf = async (file: File, retry: () => void): Promise<string | null> => {
    if (uploaded.current?.file === file) return uploaded.current.path
    // checked again: the file may have changed on disk since it was chosen
    const refused = await fileProblem(file)
    if (refused) {
      setCv(null)
      setCvRefused(refused)
      showProblems({ cv: refused })
      return null
    }
    const link = await startCvUpload({ size: file.size, type: file.type })
    if (!link.ok) {
      refusedBy(link, retry)
      return null
    }
    try {
      setProgress(0)
      await putCv(link.url, file, setProgress)
    } catch {
      setFailure('upload')
      return null
    } finally {
      setProgress(null)
    }
    uploaded.current = { file, path: link.path }
    return link.path
  }

  /** what a refusal from either action shows */
  const refusedBy = (result: { reason: 'closed' | 'needs_profile' | 'not_attended' | 'invalid' | 'failed'; errors?: FieldErrors }, retry: () => void) => {
    // the profile step, then the same answers again (spec §7.2)
    if (result.reason === 'needs_profile') gate(async () => retry())
    else if (result.reason === 'invalid') showProblems(result.errors && Object.keys(result.errors).length > 0 ? result.errors : { form: 'talent.error.form' })
    else setFailure(result.reason)
  }

  const send = async (answers: Record<string, unknown>) => {
    if (sending.current) return
    sending.current = true
    setPending(true)
    setFailure(null)
    setErrors({})
    setAttempt((n) => n + 1)
    const retry = () => void send(answers)
    try {
      const path = cv && (await pathOf(cv, retry))
      // the server can't see whether the file arrived (HR-1), so without it nothing is submitted
      if (cv && !path) return
      // Left while the CV was uploading: the page has gone back to the status, and must not open an empty form there.
      if (shown.current) onSending?.()
      const result = await submitTalent(answers, path, true, locale)
      if (result.ok) {
        wasSent.current = true
        setSent(summary(answers))
        onSent?.()
        return
      }
      if (result.errors?.cv) uploaded.current = null
      refusedBy(result, retry)
    } catch {
      // Offline, the server failed, or the session ended (the actions throw 'unauthenticated', and production hides
      // the message): ask which. A check that fails too is taken as offline.
      const signedIn = await getSession().then(
        (session) => session !== null,
        () => true,
      )
      setFailure(signedIn ? 'failed' : 'signedOut')
    } finally {
      sending.current = false
      setPending(false)
    }
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (sending.current) return
    if (step !== CONSENT) return next()
    const { answers, errors: found } = problems()
    if (answers && Object.keys(found).length === 0) return void send(answers)
    setFailure(null)
    setAttempt((n) => n + 1)
    showProblems(found)
  }

  if (sent) return <SuccessScreen locale={locale} answers={sent} />

  // problems with no control on this step: the form as a whole, or a field this form doesn't have
  const known = steps.flatMap(keysOn)
  const general = Object.entries(errors).flatMap(([key, error]) => (error && !known.includes(key) ? [error] : []))
  const hasFieldErrors = shownKeys.some((key) => errors[key])
  // consentHtml escapes the text and wraps each paragraph in <p> (A-11); space the paragraphs
  const consentClass = '[&_p+p]:mt-3'

  return (
    <div className="grid max-w-3xl gap-6">
      <ProfileBlock id={`${id}-profile`} locale={locale} profile={profile} />

      <form onSubmit={submit} noValidate aria-busy={pending || undefined}>
        <div className="border border-line bg-white p-5 sm:p-8">
          <p id={stepId} className="text-small font-semibold text-muted">
            {t(locale, 'talent.step', { n: fmtNum(index + 1, locale), total: fmtNum(total, locale) })}
          </p>
          <div aria-hidden="true" className="mt-2 flex gap-1">
            {Array.from({ length: total }, (_, i) => (
              <span key={i} className={`h-1.5 flex-1 ${i <= index ? 'bg-teal' : 'bg-line'}`} />
            ))}
          </div>
          <h3 ref={heading} id={consentTitleId} data-step-heading tabIndex={-1} aria-describedby={stepId} className="mt-5 text-h3 text-deep outline-none">
            {t(locale, section ? section.titleKey : 'talent.consent.title')}
          </h3>
          {section?.descriptionKey && <p className="mt-2 text-muted">{t(locale, section.descriptionKey)}</p>}

          {section ? (
            <div className="mt-6 grid gap-7">
              <SectionFields locale={locale} section={section} values={values} ids={ids} problem={problem} onChange={change} />
              {section.key === CV_SECTION && <CvUpload locale={locale} ids={ids} file={cv} hasCv={hasCv} problem={problem('cv')} onChoose={chooseCv} />}
            </div>
          ) : (
            <>
              {/* a region that takes focus, so a keyboard alone can scroll the whole text (Safari doesn't focus scroll boxes) */}
              <div
                role="region"
                aria-labelledby={consentTitleId}
                tabIndex={0}
                className="mt-4 max-h-80 overflow-y-auto border border-line bg-page p-4 text-small leading-[1.9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
              >
                <div className={consentClass} dangerouslySetInnerHTML={{ __html: consent.text }} />
                {consent.binding !== null && (
                  <div className="mt-4 border-t border-line pt-3">
                    <p className="mb-2 font-semibold text-deep">{t(locale, 'talent.consent.binding')}</p>
                    <div lang="ar" dir="rtl" className={consentClass} dangerouslySetInnerHTML={{ __html: consent.binding }} />
                  </div>
                )}
              </div>
              {/* a new tab: leaving this page would lose the answers */}
              <ArrowLink href={localePath(locale, '/privacy')} target="_blank" className="mt-2">
                {t(locale, 'talent.consent.privacy')}
              </ArrowLink>
              <label className="mt-4 flex cursor-pointer items-start gap-3 text-body font-semibold text-deep">
                <input
                  id={ids.control(CONSENT)}
                  type="checkbox"
                  name={CONSENT}
                  required
                  disabled={pending}
                  checked={agreed}
                  onChange={(event) => {
                    setAgreed(event.target.checked)
                    clearError(CONSENT)
                  }}
                  aria-invalid={errors[CONSENT] ? true : undefined}
                  // the error only: the text is right above, and read in its own language there
                  aria-describedby={errors[CONSENT] ? ids.error(CONSENT) : undefined}
                  className="mt-1 size-5 shrink-0 accent-teal"
                />
                <span>{t(locale, 'talent.consent.agree')}</span>
              </label>
              {errors[CONSENT] && <FieldError id={ids.error(CONSENT)}>{problem(CONSENT)}</FieldError>}
            </>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
          {/* full width on a phone, and wrapping: a label must never push the form sideways at 320 px */}
          <Button key={section ? 'next' : 'send'} type="submit" disabled={pending} arrow className="w-full whitespace-normal sm:w-auto">
            {t(locale, section ? 'talent.next' : 'talent.submit')}
          </Button>
          {index > 0 && (
            <Button variant="ghost" disabled={pending} onClick={() => goTo(steps[index - 1])}>
              {t(locale, 'talent.back')}
            </Button>
          )}
          <p role="status" className={pending ? 'text-small font-semibold text-deep' : 'sr-only'}>
            {pending ? t(locale, progress === null ? 'talent.sending' : 'talent.cv.uploading') : ''}
          </p>
          {progress !== null && <progress max={100} value={progress} aria-label={t(locale, 'talent.cv.uploading')} className="h-2 w-full accent-teal" />}
        </div>
        {(failure || hasFieldErrors || general.length > 0) && (
          <div key={attempt} role="alert" className="mt-4 flex items-start gap-2 border border-danger/25 bg-danger-bg px-3 py-2.5 text-small font-semibold text-danger">
            <Icon icon={CircleAlert} size={18} className="mt-0.5 shrink-0" />
            <div>
              {failure && failure !== 'signedOut' && <p>{t(locale, FAILURES[failure])}</p>}
              {failure === 'signedOut' && <SignedOut locale={locale} />}
              {hasFieldErrors && <p>{t(locale, 'talent.error.fix')}</p>}
              {general.map((key) => (
                <p key={key}>{message(key)}</p>
              ))}
            </div>
          </div>
        )}
      </form>
    </div>
  )
}

/** the session has ended: says so, with a sign-in link that comes back here */
export function SignedOut({ locale }: { locale: Locale }) {
  return (
    <p>
      {t(locale, 'talent.error.signedOut')}{' '}
      <Link href={`${localePath(locale, '/sign-in')}?returnTo=${localePath(locale, '/talent')}`} className="underline underline-offset-4">
        {t(locale, 'auth.signIn')}
      </Link>
    </p>
  )
}

/** the profile and the announcements subscription, read-only: the server copies them, so the form never asks (HR-2) */
function ProfileBlock({ id, locale, profile }: { id: string; locale: Locale; profile: TalentProfile | null }) {
  return (
    <section aria-labelledby={id} className="border-s-4 border-mint bg-white p-4 sm:p-5">
      <h3 id={id} className="text-h3 text-deep">
        {t(locale, 'talent.profile.title')}
      </h3>
      {profile ? (
        <>
          <dl className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
            <Item term={t(locale, 'account.name')}>{locale === 'ar' ? profile.full_name_ar : <Bdi lang="ar">{profile.full_name_ar}</Bdi>}</Item>
            <Item term={t(locale, 'account.email')}>
              <Bdi lang="en">{profile.email}</Bdi>
            </Item>
            <Item term={t(locale, 'account.major')}><Bdi>{majorName(profile.major_code, profile.major_other, locale)}</Bdi></Item>
            <Item term={t(locale, 'account.level')}>{label('levels', profile.academic_level_code, locale)}</Item>
            <Item term={t(locale, 'account.gender')}>{t(locale, profile.gender === 'male' ? 'account.gender.male' : 'account.gender.female')}</Item>
            <Item term={t(locale, 'talent.profile.announcements')}>{t(locale, profile.announcements_opt_in ? 'talent.profile.announcements.yes' : 'talent.profile.announcements.no')}</Item>
          </dl>
          <ArrowLink href={localePath(locale, '/account')} className="mt-2">
            {t(locale, 'talent.profile.edit')}
          </ArrowLink>
        </>
      ) : (
        <p className="mt-2 text-muted">{t(locale, 'talent.profile.missing')}</p>
      )}
    </section>
  )
}

function Item({ term, children }: { term: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-small text-muted">{term}</dt>
      <dd className="font-semibold break-words text-deep">{children}</dd>
    </div>
  )
}
