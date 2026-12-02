'use client'
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { CircleAlert } from 'lucide-react'
import { Bdi } from '@/components/Bdi'
import { ArrowLink } from '@/components/ui/ArrowLink'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { getSession } from '@/lib/auth/session'
import { label } from '@/lib/data/labels'
import type { FieldErrors } from '@/lib/forms/types'
import type { Locale } from '@/lib/i18n/locale'
import { fmtNum, latinDigits } from '@/lib/i18n/number'
import { localePath } from '@/lib/i18n/paths'
import { t, type StringKey } from '@/lib/i18n/t'
import { useProfileGate } from '@/lib/profile/gate'
// A-11's lib/talent/fields.ts (talentAnswersSchema, TalentField) and app/talent/actions.ts (submitTalent) once it is on main
import { submitTalent, talentAnswersSchema, type TalentField } from '@/lib/talent/stand-ins'
import { SuccessScreen, type Answer } from './SuccessScreen'

/** the profile fields the server copies into a submission (HR-2), shown here read-only */
export type TalentProfile = { email: string; full_name_ar: string; major_code: string; major_other: string | null; academic_level_code: string; gender: 'male' | 'female' }

/** consent HTML from consentHtml(): the page's language, and on /en the binding Arabic text too */
export type Consent = { text: string; binding: string | null }

type Props = {
  locale: Locale
  /** A-11's talentFields: the form has a control for each, and nothing else */
  fields: TalentField[]
  consent: Consent
  /** null until the person completes the profile step, which sending then asks for */
  profile: TalentProfile | null
  /** the form was sent */
  onSent?: () => void
}

/** HR-2: never a control for these, whatever the field list says; the server copies them from the profile */
const PROFILE_KEYS = new Set(['email', 'full_name_ar', 'major_code', 'major_other', 'academic_level_code', 'gender'])

const labelClass = 'mb-2 block text-small font-semibold text-deep'
const fieldClass =
  'block min-h-12 w-full border-[1.5px] border-field bg-white px-3.5 py-2.5 text-body text-text transition-colors hover:border-teal focus:border-teal aria-[invalid=true]:border-danger'
const hintClass = 'mt-2 text-small text-muted'

/** the person's answers from what they typed: trimmed, tags split on either comma, empty optional fields left out */
function answersFrom(fields: TalentField[], values: Record<string, string>): Record<string, unknown> {
  const answers: Record<string, unknown> = {}
  for (const field of fields) {
    const value = (values[field.key] ?? '').trim()
    if (field.kind === 'tags') {
      const items = value.split(/[,،]/).map((item) => item.trim()).filter(Boolean)
      if (items.length > 0 || field.required) answers[field.key] = items
    } else if (value !== '') answers[field.key] = field.kind === 'year' ? Number(latinDigits(value)) : value
    // a required field left empty goes as '', so the check names it
    else if (field.required) answers[field.key] = ''
  }
  return answers
}

/** the first problem on each field, by key; one with no field goes on `form` */
function errorsFrom(issues: { path: PropertyKey[]; message: string }[]): FieldErrors {
  const errors: FieldErrors = {}
  for (const issue of issues) {
    const field = issue.path.length ? String(issue.path[0]) : 'form'
    errors[field] ??= issue.message as StringKey
  }
  return errors
}

/** a field's own error, beside it: text and an icon, never colour alone */
function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="mt-2 flex items-start gap-1.5 text-small font-semibold text-danger">
      <Icon icon={CircleAlert} size={16} className="mt-1 shrink-0" />
      {children}
    </p>
  )
}

/**
 * The قاعدة المواهب form (dev-1 D1-17, spec §7.7), generated from A-11's field list: one control per
 * field by kind, and never one for the profile fields the server copies (HR-2), which show read-only
 * above it with a link to the account. Then the consent: the page's language, and on /en the binding
 * Arabic text after it. The answers are checked here first (talentAnswersSchema) and again by
 * submitTalent; a missing profile opens the profile step and sends the same answers again. After a
 * successful send, the success screen shows the answers once, from what was typed: once the page is
 * hidden (Next keeps it alive in the tab), they are gone and the form is empty again.
 */
export function TalentForm({ locale, fields: listed, consent, profile, onSent }: Props) {
  const fields = listed.filter((field) => !PROFILE_KEYS.has(field.key))
  const id = useId()
  const gate = useProfileGate()
  const [values, setValues] = useState<Record<string, string>>({})
  const [agreed, setAgreed] = useState(false)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<'closed' | 'failed' | 'signedOut' | null>(null)
  const [sent, setSent] = useState<Answer[] | null>(null)
  /** one more on every send, so a repeated notice is a new alert and is read out again */
  const [attempt, setAttempt] = useState(0)
  const [pending, startTransition] = useTransition()
  /** set the moment a send starts, so a second tap before the re-render can't send again */
  const sending = useRef(false)
  const focusError = useRef(false)
  /** the answers were sent: the success screen is showing */
  const wasSent = useRef(false)

  const controlId = (key: string) => `${id}-${key}`
  const errorId = (key: string) => `${id}-${key}-error`
  const consentTitleId = `${id}-consent`
  const order = [...fields.map((field) => field.key), 'consent']

  useEffect(() => {
    if (!focusError.current) return
    focusError.current = false
    const first = order.find((key) => errors[key])
    if (first) document.getElementById(controlId(first))?.focus()
  })

  // Hidden (another page in the tab) after a send: the answers were shown once, so start over. A draft
  // not yet sent stays for when the person comes back.
  useLayoutEffect(
    () => () => {
      if (!wasSent.current) return
      wasSent.current = false
      setSent(null)
      setValues({})
      setAgreed(false)
      setErrors({})
      setFailure(null)
    },
    [],
  )

  const update = (key: string, value: string) => {
    setValues((now) => ({ ...now, [key]: value }))
    setErrors((now) => {
      if (!now[key]) return now
      const next = { ...now }
      delete next[key]
      return next
    })
  }

  // A key this page doesn't know (a newer server) shows the general error rather than taking the page down.
  const message = (key: StringKey) => {
    try {
      return t(locale, key)
    } catch {
      return t(locale, 'talent.error.invalid')
    }
  }

  /** what the success screen and the copied text show: each answered field under its label */
  const summary = (answers: Record<string, unknown>): Answer[] =>
    fields.flatMap((field) => {
      const value = answers[field.key]
      if (value === undefined || value === '' || (Array.isArray(value) && value.length === 0)) return []
      const shown = Array.isArray(value) ? value.join(locale === 'ar' ? '، ' : ', ') : typeof value === 'number' ? fmtNum(value, locale, { useGrouping: false }) : String(value)
      return [{ label: t(locale, field.labelKey), value: shown }]
    })

  const send = (answers: Record<string, unknown>) => {
    if (sending.current) return
    sending.current = true
    setFailure(null)
    setAttempt((n) => n + 1)
    startTransition(async () => {
      try {
        const result = await submitTalent(answers, true, locale)
        if (result.ok) {
          setErrors({})
          wasSent.current = true
          setSent(summary(answers))
          onSent?.()
        } else if (result.reason === 'needs_profile') {
          // the profile step, then the same answers again (spec §7.2)
          gate(async () => send(answers))
        } else if (result.reason === 'invalid') {
          focusError.current = true
          setErrors(result.errors && Object.keys(result.errors).length > 0 ? { ...result.errors } : { form: 'talent.error.invalid' })
        } else setFailure(result.reason)
      } catch {
        // Offline, the server failed, or the session ended (submitTalent throws 'unauthenticated', and
        // production hides the message): ask which. A check that fails too is taken as offline.
        const signedIn = await getSession().then(
          (session) => session !== null,
          () => true,
        )
        setFailure(signedIn ? 'failed' : 'signedOut')
      } finally {
        sending.current = false
      }
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (sending.current) return
    const answers = answersFrom(fields, values)
    const parsed = talentAnswersSchema.safeParse(answers)
    const problems: FieldErrors = parsed.success ? {} : errorsFrom(parsed.error.issues)
    if (!agreed) problems.consent = 'talent.error.consent'
    if (!parsed.success || !agreed) {
      focusError.current = true
      setFailure(null)
      setAttempt((n) => n + 1)
      setErrors(problems)
      return
    }
    // the answers as typed; submitTalent checks them again with the same schema
    send(answers)
  }

  if (sent) return <SuccessScreen locale={locale} answers={sent} />

  const invalid = (key: string) => (errors[key] ? true : undefined)
  const described = (key: string, ...more: (string | undefined)[]) => [...more, errors[key] ? errorId(key) : undefined].filter(Boolean).join(' ') || undefined
  const problem = (key: string) => {
    const error = errors[key]
    return error ? <FieldError id={errorId(key)}>{message(error)}</FieldError> : null
  }
  // errors with no control here: the form as a whole, or a field this form doesn't have
  const general = Object.entries(errors).flatMap(([key, error]) => (error && !order.includes(key) ? [error] : []))
  const hasFieldErrors = order.some((key) => errors[key])
  // consentHtml escapes the text and wraps each paragraph in <p> (A-11); space the paragraphs
  const consentClass = '[&_p+p]:mt-3'

  return (
    <form onSubmit={submit} noValidate aria-busy={pending || undefined} className="max-w-3xl">
      <div className="grid gap-8 border border-line bg-white p-5 sm:p-8">
        <section aria-labelledby={`${id}-profile`} className="border-s-4 border-mint bg-page p-4 sm:p-5">
          <h3 id={`${id}-profile`} className="text-h3 text-deep">
            {t(locale, 'talent.profile.title')}
          </h3>
          {profile ? (
            <>
              <dl className="mt-3 grid gap-x-8 gap-y-3 sm:grid-cols-2">
                <Item term={t(locale, 'account.name')}>{locale === 'ar' ? profile.full_name_ar : <Bdi lang="ar">{profile.full_name_ar}</Bdi>}</Item>
                <Item term={t(locale, 'account.email')}>
                  <Bdi lang="en">{profile.email}</Bdi>
                </Item>
                <Item term={t(locale, 'account.major')}>{profile.major_code === 'OTHER' && profile.major_other ? <Bdi>{profile.major_other}</Bdi> : label('majors', profile.major_code, locale)}</Item>
                <Item term={t(locale, 'account.level')}>{label('levels', profile.academic_level_code, locale)}</Item>
                <Item term={t(locale, 'account.gender')}>{t(locale, profile.gender === 'male' ? 'account.gender.male' : 'account.gender.female')}</Item>
              </dl>
              <ArrowLink href={localePath(locale, '/account')} className="mt-2">
                {t(locale, 'talent.profile.edit')}
              </ArrowLink>
            </>
          ) : (
            <p className="mt-2 text-muted">{t(locale, 'talent.profile.missing')}</p>
          )}
        </section>

        <div className="grid gap-6">
          {fields.map((field) => {
            const hint = field.kind === 'tags' ? `${id}-${field.key}-hint` : undefined
            const common = {
              id: controlId(field.key),
              name: field.key,
              value: values[field.key] ?? '',
              required: field.required,
              'aria-invalid': invalid(field.key),
              'aria-describedby': described(field.key, hint),
              className: fieldClass,
            }
            const onChange = (event: { target: { value: string } }) => update(field.key, event.target.value)
            return (
              <div key={field.key}>
                <label htmlFor={controlId(field.key)} className={labelClass}>
                  {t(locale, field.labelKey)}
                  {!field.required && <span className="font-normal text-muted"> ({t(locale, 'talent.optional')})</span>}
                </label>
                {field.kind === 'textarea' ? (
                  <textarea {...common} onChange={onChange} rows={6} dir="auto" maxLength={field.rules?.max} className={`${fieldClass} min-h-36`} />
                ) : field.kind === 'year' ? (
                  <input {...common} onChange={onChange} type="number" inputMode="numeric" min={field.rules?.min ?? 1980} max={field.rules?.max ?? 2035} dir="ltr" />
                ) : field.kind === 'url' ? (
                  <input {...common} onChange={onChange} type="url" inputMode="url" dir="ltr" autoComplete="url" />
                ) : (
                  <input {...common} onChange={onChange} type="text" dir="auto" maxLength={field.kind === 'text' ? field.rules?.max : undefined} />
                )}
                {hint && (
                  <p id={hint} className={hintClass}>
                    {t(locale, 'talent.tags.hint')}
                  </p>
                )}
                {problem(field.key)}
              </div>
            )
          })}
        </div>

        <div>
          <h3 id={consentTitleId} className="text-h3 text-deep">
            {t(locale, 'talent.consent.title')}
          </h3>
          {/* a region that takes focus, so a keyboard alone can scroll the whole text (Safari doesn't focus scroll boxes) */}
          <div
            role="region"
            aria-labelledby={consentTitleId}
            tabIndex={0}
            className="mt-3 max-h-80 overflow-y-auto border border-line bg-page p-4 text-small leading-[1.9] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal"
          >
            <div className={consentClass} dangerouslySetInnerHTML={{ __html: consent.text }} />
            {consent.binding !== null && (
              <div className="mt-4 border-t border-line pt-3">
                <p className="mb-2 font-semibold text-deep">{t(locale, 'talent.consent.binding')}</p>
                <div lang="ar" dir="rtl" className={consentClass} dangerouslySetInnerHTML={{ __html: consent.binding }} />
              </div>
            )}
          </div>
          <label className="mt-4 flex cursor-pointer items-start gap-3 text-body font-semibold text-deep">
            <input
              id={controlId('consent')}
              type="checkbox"
              name="consent"
              required
              checked={agreed}
              onChange={(event) => {
                setAgreed(event.target.checked)
                update('consent', '')
              }}
              aria-invalid={invalid('consent')}
              // the error only: the text is right above, and read in its own language there
              aria-describedby={described('consent')}
              className="mt-1 size-5 shrink-0 accent-teal"
            />
            <span>{t(locale, 'talent.consent.agree')}</span>
          </label>
          {problem('consent')}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        {/* full width on a phone, and wrapping: the label must never push the form sideways at 320 px */}
        <Button type="submit" disabled={pending} arrow className="w-full whitespace-normal sm:w-auto">
          {t(locale, 'talent.submit')}
        </Button>
        <p role="status" className="sr-only">
          {pending ? t(locale, 'talent.sending') : ''}
        </p>
      </div>
      {(failure || hasFieldErrors || general.length > 0) && (
        <div key={attempt} role="alert" className="mt-4 flex items-start gap-2 border border-danger/25 bg-danger-bg px-3 py-2.5 text-small font-semibold text-danger">
          <Icon icon={CircleAlert} size={18} className="mt-0.5 shrink-0" />
          <div>
            {(failure === 'closed' || failure === 'failed') && <p>{t(locale, failure === 'closed' ? 'talent.error.closed' : 'talent.error.failed')}</p>}
            {failure === 'signedOut' && (
              <p>
                {t(locale, 'talent.error.signedOut')}{' '}
                <Link href={`${localePath(locale, '/sign-in')}?returnTo=${localePath(locale, '/talent')}`} className="underline underline-offset-4">
                  {t(locale, 'auth.signIn')}
                </Link>
              </p>
            )}
            {hasFieldErrors && <p>{t(locale, 'talent.error.fix')}</p>}
            {general.map((key) => (
              <p key={key}>{message(key)}</p>
            ))}
          </div>
        </div>
      )}
    </form>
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
