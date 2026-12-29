'use client'
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { Bdi } from '@/components/Bdi'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { saveProfile } from '@/app/account/actions'
import type { ProfileInput } from '@/lib/profile/schema'
import { getSession } from '@/lib/auth/session'
import { academicLevels, label, majors, needsMajorText } from '@/lib/data/labels'
import type { FieldErrors } from '@/lib/forms/types'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { siteLocales } from '@/lib/i18n/site-locales'
import { t, type StringKey } from '@/lib/i18n/t'

type Props = {
  locale: Locale
  /** profiles.email: shown, never edited */
  email: string
  /** the profile as saved */
  profile: ProfileInput
  /** the form has just replaced the profile step, whose save created this profile */
  justCompleted?: boolean
}

type Fields = Omit<ProfileInput, 'major_other'> & { major_other: string }

/** the fields with a control of their own, in the order they appear */
const ORDER = ['full_name_ar', 'major_code', 'major_other', 'academic_level_code', 'gender', 'locale', 'announcements_opt_in'] as const
type Field = (typeof ORDER)[number]

const labelClass = 'mb-2 block text-small font-semibold text-deep'
const fieldClass =
  'block min-h-12 w-full border-[1.5px] border-field bg-white px-3.5 py-2.5 text-body text-text transition-colors hover:border-teal focus:border-teal aria-[invalid=true]:border-danger'
const hintClass = 'mt-2 text-small text-muted'
const choiceClass =
  'flex min-h-12 cursor-pointer items-center gap-2.5 border-[1.5px] border-field bg-white px-4 text-body font-semibold text-deep transition-colors hover:border-teal has-checked:border-teal has-checked:bg-teal-50'

/** each language in its own script, as the language switcher names it (spec §6.3, §7.8: «العربية» / "English") */
const languageName = (language: Locale) => t(language === 'ar' ? 'en' : 'ar', 'lang.switch')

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
 * The account's profile (dev-1 D1-16, spec §7.8): the Arabic name, major (with a typed major for
 * «أخرى» and «هندسة أخرى»), academic level, gender, the announcements box and the email language, all editable; the
 * email shown as text. The email language sets the language of every email to this person
 * (profiles.locale, A-19), not the page's. As in the profile step (D2-7), the server checks
 * everything: saveProfile names each problem, shown under its field, and focus moves to the first.
 */
export function ProfileForm({ locale, email, profile, justCompleted = false }: Props) {
  const id = useId()
  const [fields, setFields] = useState<Fields>(() => ({ ...profile, major_other: profile.major_other ?? '' }))
  const [errors, setErrors] = useState<FieldErrors>({})
  const [failure, setFailure] = useState<'failed' | 'signedOut' | null>(null)
  const [saved, setSaved] = useState(false)
  /** one more on every save, so a repeated notice is a new alert and is read out again */
  const [attempt, setAttempt] = useState(0)
  const [pending, startTransition] = useTransition()
  /** set the moment a save starts, so a second tap before the re-render can't send it again */
  const saving = useRef(false)
  /** a save came back with errors: focus the first field that has one */
  const focusError = useRef(false)

  const controlId = (field: Field) => `${id}-${field}`
  const errorId = (field: Field) => `${id}-${field}-error`
  /** a radio group is focused on its chosen option */
  const focusTarget = (field: Field) => (field === 'gender' ? `${id}-gender-${fields.gender}` : field === 'locale' ? `${id}-locale-${fields.locale}` : controlId(field))
  /** major_other has a field only while the major is «أخرى» or «هندسة أخرى» */
  const shown = (field: Field) => field !== 'major_other' || needsMajorText(fields.major_code)

  // just after the profile step: its button is gone, so focus would drop to the page; the first field takes it
  useEffect(() => {
    if (justCompleted) document.getElementById(`${id}-full_name_ar`)?.focus()
  }, [justCompleted, id])

  useEffect(() => {
    if (!focusError.current) return
    focusError.current = false
    const first = ORDER.find((field) => errors[field] && shown(field))
    if (first) document.getElementById(focusTarget(first))?.focus()
  })

  const update = <K extends keyof Fields>(field: K, value: Fields[K]) => {
    setFields((now) => ({ ...now, [field]: value }))
    setSaved(false)
    // the error on a changed field (and on the typed major, once the major changes) no longer applies
    setErrors((now) => {
      const stale = field === 'major_code' ? ['major_code', 'major_other'] : [field]
      if (!stale.some((key) => now[key])) return now
      const next = { ...now }
      for (const key of stale) delete next[key]
      return next
    })
  }

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (saving.current) return
    saving.current = true
    setFailure(null)
    setSaved(false)
    setAttempt((n) => n + 1)
    // as typed: saveProfile trims and checks it, and names every problem
    const input: ProfileInput = {
      full_name_ar: fields.full_name_ar,
      major_code: fields.major_code,
      major_other: needsMajorText(fields.major_code) ? fields.major_other : null,
      academic_level_code: fields.academic_level_code,
      gender: fields.gender,
      announcements_opt_in: fields.announcements_opt_in,
      locale: fields.locale,
    }
    startTransition(async () => {
      try {
        const result = await saveProfile(input)
        if (result.ok) {
          setErrors({})
          setSaved(true)
        } else {
          focusError.current = true
          setErrors({ ...result.errors })
        }
      } catch {
        // Offline, the server could not save, or the session ended (saveProfile throws
        // 'unauthenticated', and production hides the message): ask which. A check that fails too is
        // taken as offline.
        const signedIn = await getSession().then(
          (session) => session !== null,
          () => true,
        )
        setFailure(signedIn ? 'failed' : 'signedOut')
      } finally {
        saving.current = false
      }
    })
  }

  const invalid = (field: Field) => (errors[field] ? true : undefined)
  const described = (field: Field, hint?: string) => [hint, errors[field] ? errorId(field) : undefined].filter(Boolean).join(' ') || undefined
  // A key this page doesn't know (a newer server) shows the general error rather than taking the page down.
  const message = (key: StringKey) => {
    try {
      return t(locale, key)
    } catch {
      return t(locale, 'account.error.invalid')
    }
  }
  const problem = (field: Field) => {
    const key = errors[field]
    return key ? <FieldError id={errorId(field)}>{message(key)}</FieldError> : null
  }
  // errors with no control on show: the form as a whole, a field this form doesn't have, a hidden one
  const general = Object.entries(errors).flatMap(([field, key]) => (key && !((ORDER as readonly string[]).includes(field) && shown(field as Field)) ? [key] : []))
  const hintId = `${id}-locale-hint`
  const languages = siteLocales()

  return (
    <form onSubmit={submit} noValidate aria-busy={pending || undefined} className="max-w-3xl">
      <div className="grid gap-8 border border-line bg-white p-5 sm:p-8">
        <div>
          <p className={labelClass}>{t(locale, 'account.email')}</p>
          <p className="text-[1.0625rem] font-semibold break-all text-deep">
            <Bdi lang="en">{email}</Bdi>
          </p>
          <p className={hintClass}>{t(locale, 'account.email.note')}</p>
        </div>

        <div className="grid gap-6 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor={controlId('full_name_ar')} className={labelClass}>
              {t(locale, 'account.name')}
            </label>
            {/* the Arabic name on /en too, so it is written right to left */}
            <input
              id={controlId('full_name_ar')}
              name="full_name_ar"
              type="text"
              lang="ar"
              dir="rtl"
              autoComplete="off"
              required
              value={fields.full_name_ar}
              onChange={(event) => update('full_name_ar', event.target.value)}
              aria-invalid={invalid('full_name_ar')}
              aria-describedby={described('full_name_ar')}
              className={fieldClass}
            />
            {problem('full_name_ar')}
          </div>

          <div>
            <label htmlFor={controlId('major_code')} className={labelClass}>
              {t(locale, 'account.major')}
            </label>
            <select
              id={controlId('major_code')}
              name="major_code"
              required
              value={fields.major_code}
              onChange={(event) => update('major_code', event.target.value)}
              aria-invalid={invalid('major_code')}
              aria-describedby={described('major_code')}
              className={fieldClass}
            >
              {majors.map((major) => (
                <option key={major.code} value={major.code}>
                  {label('majors', major.code, locale)}
                </option>
              ))}
            </select>
            {problem('major_code')}
          </div>

          {needsMajorText(fields.major_code) && (
            <div>
              <label htmlFor={controlId('major_other')} className={labelClass}>
                {t(locale, 'account.majorOther')}
              </label>
              <input
                id={controlId('major_other')}
                name="major_other"
                type="text"
                dir="auto"
                autoComplete="off"
                required
                value={fields.major_other}
                onChange={(event) => update('major_other', event.target.value)}
                aria-invalid={invalid('major_other')}
                aria-describedby={described('major_other')}
                className={fieldClass}
              />
              {problem('major_other')}
            </div>
          )}

          <div>
            <label htmlFor={controlId('academic_level_code')} className={labelClass}>
              {t(locale, 'account.level')}
            </label>
            <select
              id={controlId('academic_level_code')}
              name="academic_level_code"
              required
              value={fields.academic_level_code}
              onChange={(event) => update('academic_level_code', event.target.value)}
              aria-invalid={invalid('academic_level_code')}
              aria-describedby={described('academic_level_code')}
              className={fieldClass}
            >
              {academicLevels.map((level) => (
                <option key={level.code} value={level.code}>
                  {label('levels', level.code, locale)}
                </option>
              ))}
            </select>
            {problem('academic_level_code')}
          </div>

        </div>

        <fieldset className="min-w-0" aria-describedby={described('gender')}>
          <legend className={labelClass}>{t(locale, 'account.gender')}</legend>
          <div className="flex flex-wrap gap-3">
            {(['male', 'female'] as const).map((value) => (
              <label key={value} className={choiceClass}>
                <input
                  id={`${id}-gender-${value}`}
                  type="radio"
                  name="gender"
                  value={value}
                  checked={fields.gender === value}
                  onChange={() => update('gender', value)}
                  aria-describedby={described('gender')}
                  className="size-4 accent-teal"
                />
                {t(locale, value === 'male' ? 'account.gender.male' : 'account.gender.female')}
              </label>
            ))}
          </div>
          {problem('gender')}
        </fieldset>

        {/* no choice while the site shows one language; the saved one is kept */}
        {languages.length > 1 && (
          <fieldset className="min-w-0" aria-describedby={described('locale', hintId)}>
            <legend className={labelClass}>{t(locale, 'account.emailLanguage')}</legend>
            <div className="flex flex-wrap gap-3">
              {languages.map((language) => (
                <label key={language} className={choiceClass}>
                  <input
                    id={`${id}-locale-${language}`}
                    type="radio"
                    name="locale"
                    value={language}
                    checked={fields.locale === language}
                    onChange={() => update('locale', language)}
                    aria-describedby={described('locale', hintId)}
                    className="size-4 accent-teal"
                  />
                  <Bdi lang={language}>{languageName(language)}</Bdi>
                </label>
              ))}
            </div>
            <p id={hintId} className={hintClass}>
              {t(locale, 'account.emailLanguage.hint')}
            </p>
            {problem('locale')}
          </fieldset>
        )}

        <div>
          <label className="flex cursor-pointer items-start gap-3 text-body text-deep">
            <input
              id={controlId('announcements_opt_in')}
              type="checkbox"
              name="announcements_opt_in"
              checked={fields.announcements_opt_in}
              onChange={(event) => update('announcements_opt_in', event.target.checked)}
              aria-invalid={invalid('announcements_opt_in')}
              aria-describedby={described('announcements_opt_in')}
              className="mt-1 size-5 shrink-0 accent-teal"
            />
            <span>{t(locale, 'account.announcements')}</span>
          </label>
          {problem('announcements_opt_in')}
        </div>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3">
        {/* full width on a phone, and wrapping: the label must never push the form sideways at 320 px */}
        <Button type="submit" disabled={pending} className="w-full whitespace-normal sm:w-auto">
          {t(locale, 'account.save')}
        </Button>
        <p role="status" className={saved ? 'flex items-start gap-1.5 text-small font-semibold text-success' : 'sr-only'}>
          {saved && <Icon icon={CircleCheck} size={18} className="mt-0.5 shrink-0" />}
          {pending ? t(locale, 'account.saving') : saved ? t(locale, 'account.saved') : ''}
        </p>
      </div>
      {(failure || general.length > 0) && (
        <div key={attempt} role="alert" className="mt-4 flex items-start gap-2 border border-danger/25 bg-danger-bg px-3 py-2.5 text-small font-semibold text-danger">
          <Icon icon={CircleAlert} size={18} className="mt-0.5 shrink-0" />
          <div>
            {failure === 'failed' && <p>{t(locale, 'account.error.failed')}</p>}
            {failure === 'signedOut' && (
              <p>
                {t(locale, 'account.error.signedOut')}{' '}
                <Link href={`${localePath(locale, '/sign-in')}?returnTo=${localePath(locale, '/account')}`} className="underline underline-offset-4">
                  {t(locale, 'auth.signIn')}
                </Link>
              </p>
            )}
            {general.map((key) => (
              <p key={key}>{message(key)}</p>
            ))}
          </div>
        </div>
      )}
    </form>
  )
}
