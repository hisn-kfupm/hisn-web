'use client'
import { useEffect, useId, useRef, useState, useTransition, type FormEvent, type ReactNode } from 'react'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { saveEvent, type ChangedField } from '@/app/admin/actions'
import { WarningBanners } from '@/components/admin/WarningBanners'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { eventErrors, eventSchema, type EventInput } from '@/lib/admin/event-schema'
import { departments } from '@/lib/data/labels'
import type { FieldErrors } from '@/lib/forms/types'
import { latinDigits } from '@/lib/i18n/number'
import { t, type StringKey } from '@/lib/i18n/t'

/*
  The admin's create/edit form for an event (dev-1 D1-14; spec §7.11). Arabic only, like all of
  /admin. It imports t() itself rather than taking labels from the server: the admin is a few people,
  and the server's errors come back as string keys.
  The form checks itself with eventSchema before the round trip, and saveEvent checks again. Inputs
  are uncontrolled, apart from the format (it decides whether the meeting link is asked for) and the
  meeting link (kept while the format goes back and forth).
*/

type Props = {
  /** the event as stored (edit), or emptyEvent() (create) */
  initial: EventInput
  /** this edit page was opened right after the event was created (?saved=1) */
  justSaved?: boolean
  /** people registered now (edit), for the warning after a change they should hear about (D1-15) */
  registered?: number
}

type Warnings = { capacityWarning?: { registered: number; capacity: number }; changed?: ChangedField[] }

const labelClass = 'mb-2 block text-small font-semibold text-deep'
const fieldClass =
  'block min-h-12 w-full border-[1.5px] border-field bg-white px-3.5 py-2.5 text-body text-text transition-colors hover:border-teal focus:border-teal aria-[invalid=true]:border-danger'
const hintClass = 'mt-2 text-small text-muted'

/** the input's own error, beside it: text and an icon, never colour alone */
function FieldError({ id, error }: { id: string; error?: StringKey }) {
  if (!error) return null
  return (
    <p id={id} className="mt-2 flex items-start gap-1.5 text-small font-semibold text-danger">
      <Icon icon={CircleAlert} size={16} className="mt-1 shrink-0" />
      {t('ar', error)}
    </p>
  )
}

function Section({ legend, hint, hintId, children }: { legend: StringKey; hint?: StringKey; hintId?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 border-t border-line pt-8 first:border-t-0 first:pt-0">
      <legend className="float-start mb-6 w-full">
        <span className="block text-h3 text-deep">{t('ar', legend)}</span>
        {hint && (
          <span id={hintId} className="mt-1 block text-small text-muted">
            {t('ar', hint)}
          </span>
        )}
      </legend>
      <div className="clear-both grid gap-6 sm:grid-cols-2">{children}</div>
    </fieldset>
  )
}

export function EventForm({ initial, justSaved = false, registered = 0 }: Props) {
  const base = useId()
  const router = useRouter()
  const form = useRef<HTMLFormElement>(null)
  const [format, setFormat] = useState(initial.format)
  const [meetingUrl, setMeetingUrl] = useState(initial.meetingUrl ?? '')
  const [errors, setErrors] = useState<FieldErrors>({})
  const [saved, setSaved] = useState(justSaved)
  const [warnings, setWarnings] = useState<Warnings | null>(null)
  const warningsRef = useRef<HTMLDivElement>(null)
  const [pending, startTransition] = useTransition()
  // after errors are shown, the first field that has one takes focus
  const [focusError, setFocusError] = useState(0)

  useEffect(() => {
    if (focusError) form.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
  }, [focusError])

  // a save with warnings takes the reader to them, at the top of the form
  useEffect(() => {
    if (warnings) warningsRef.current?.focus()
  }, [warnings])

  function show(next: FieldErrors) {
    setErrors(next)
    setFocusError((n) => n + 1)
  }

  /** the props that tie an input to its label, hint and error */
  const describe = (name: keyof EventInput, hintId?: string) => {
    const error = errors[name]
    const described = [hintId, error && `${base}-${name}-error`].filter(Boolean).join(' ')
    return {
      id: `${base}-${name}`,
      name,
      'aria-invalid': error ? true : undefined,
      'aria-describedby': described || undefined,
    }
  }
  const hint = (name: keyof EventInput) => `${base}-${name}-hint`
  const label = (name: keyof EventInput, key: StringKey) => (
    <label htmlFor={`${base}-${name}`} className={labelClass}>
      {t('ar', key)}
    </label>
  )
  const note = (name: keyof EventInput, key: StringKey) => (
    <p id={hint(name)} className={hintClass}>
      {t('ar', key)}
    </p>
  )
  const fieldError = (name: keyof EventInput) => <FieldError id={`${base}-${name}-error`} error={errors[name]} />

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setSaved(false)
    setWarnings(null)
    const input = readForm(new FormData(e.currentTarget), initial.id, format, meetingUrl)
    const checked = eventSchema.safeParse(input)
    if (!checked.success) return show(eventErrors(checked.error))
    setErrors({})
    startTransition(async () => {
      try {
        const result = await saveEvent(input)
        if (!result.ok) return show(result.errors)
        if (initial.id === undefined) {
          // the new event's own page, where it can be published (D1-15)
          router.replace(`/admin/events/${result.id}?saved=1`)
        } else {
          setSaved(true)
          if (result.capacityWarning || result.changedFieldsWithRegistrants) {
            setWarnings({ capacityWarning: result.capacityWarning, changed: result.changedFieldsWithRegistrants })
          }
          router.refresh()
        }
      } catch (error) {
        unstable_rethrow(error)
        setErrors({ form: 'admin.error.saveFailed' })
      }
    })
  }

  const fieldProblems = Object.keys(errors).some((name) => name !== 'form')
  const englishHint = `${base}-english-hint`

  return (
    <form ref={form} onSubmit={submit} noValidate aria-busy={pending} className="mt-10 max-w-4xl">
      {warnings && (
        <div ref={warningsRef} tabIndex={-1} className="mb-6 outline-none">
          <WarningBanners capacityWarning={warnings.capacityWarning} changed={warnings.changed} registered={registered} />
        </div>
      )}
      <div className="grid gap-10 border border-line bg-white p-5 sm:p-8">
        <Section legend="admin.form.section.about">
          <div className="sm:col-span-2">
            {label('title', 'admin.field.title')}
            <input type="text" defaultValue={initial.title} required className={fieldClass} {...describe('title')} />
            {fieldError('title')}
          </div>
          <div className="sm:col-span-2">
            {label('description', 'admin.field.description')}
            <textarea rows={6} defaultValue={initial.description} required className={fieldClass} {...describe('description')} />
            {fieldError('description')}
          </div>
          <div>
            {label('departmentCode', 'admin.field.department')}
            <select defaultValue={initial.departmentCode ?? ''} className={fieldClass} {...describe('departmentCode')}>
              <option value="">{t('ar', 'admin.field.departmentNone')}</option>
              {departments.map((d) => (
                <option key={d.code} value={d.code}>
                  {t('ar', `dept.${d.code}.title` as StringKey)}
                </option>
              ))}
            </select>
            {fieldError('departmentCode')}
          </div>
          <div>
            {label('presenter', 'admin.field.presenter')}
            <input type="text" defaultValue={initial.presenter ?? ''} className={fieldClass} {...describe('presenter', hint('presenter'))} />
            {note('presenter', 'admin.field.optional')}
            {fieldError('presenter')}
          </div>
        </Section>

        <Section legend="admin.form.section.time" hint="calendar.timezone" hintId={`${base}-time-hint`}>
          <div>
            {label('startsAtLocal', 'admin.field.startsAt')}
            <input type="datetime-local" step={60} defaultValue={initial.startsAtLocal} required className={fieldClass} {...describe('startsAtLocal', `${base}-time-hint`)} />
            {fieldError('startsAtLocal')}
          </div>
          <div>
            {label('endsAtLocal', 'admin.field.endsAt')}
            <input type="datetime-local" step={60} defaultValue={initial.endsAtLocal} required className={fieldClass} {...describe('endsAtLocal', `${base}-time-hint`)} />
            {fieldError('endsAtLocal')}
          </div>
          <div>
            {label('registrationClosesAtLocal', 'admin.field.closesAt')}
            <input
              type="datetime-local"
              step={60}
              defaultValue={initial.registrationClosesAtLocal ?? ''}
              className={fieldClass}
              {...describe('registrationClosesAtLocal', hint('registrationClosesAtLocal'))}
            />
            {note('registrationClosesAtLocal', 'admin.field.closesAtHint')}
            {fieldError('registrationClosesAtLocal')}
          </div>
        </Section>

        <Section legend="admin.form.section.place">
          <fieldset className="min-w-0 sm:col-span-2">
            <legend className={labelClass}>{t('ar', 'admin.field.format')}</legend>
            <div className="flex flex-wrap gap-3">
              {(['in_person', 'online'] as const).map((value) => (
                <label
                  key={value}
                  className="flex min-h-12 cursor-pointer items-center gap-2.5 border-[1.5px] border-field bg-white px-4 text-body font-semibold text-deep transition-colors hover:border-teal has-checked:border-teal has-checked:bg-teal-50"
                >
                  <input type="radio" name="format" value={value} checked={format === value} onChange={() => setFormat(value)} className="size-4 accent-teal" />
                  {t('ar', value === 'online' ? 'event.format.online' : 'event.format.inPerson')}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            {label('location', 'admin.field.location')}
            <input
              type="text"
              defaultValue={initial.location ?? ''}
              required={format === 'in_person'}
              className={fieldClass}
              {...describe('location', hint('location'))}
            />
            {note('location', 'admin.field.locationHint')}
            {fieldError('location')}
          </div>
          {format === 'online' && (
            <div>
              {label('meetingUrl', 'admin.field.meetingUrl')}
              <input
                type="url"
                dir="ltr"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
                required
                className={fieldClass}
                {...describe('meetingUrl', hint('meetingUrl'))}
              />
              {note('meetingUrl', 'admin.field.meetingUrlHint')}
              {fieldError('meetingUrl')}
            </div>
          )}
        </Section>

        <Section legend="admin.form.section.seats">
          <div>
            {label('capacity', 'admin.field.capacity')}
            <input
              type="text"
              inputMode="numeric"
              autoComplete="off"
              defaultValue={initial.capacity ?? ''}
              className={fieldClass}
              {...describe('capacity', hint('capacity'))}
            />
            {note('capacity', 'admin.field.capacityHint')}
            {fieldError('capacity')}
          </div>
        </Section>

        <Section legend="admin.form.section.english" hint="admin.form.section.englishHint" hintId={englishHint}>
          <div className="sm:col-span-2">
            {label('titleEn', 'admin.field.titleEn')}
            <input type="text" dir="ltr" lang="en" defaultValue={initial.titleEn ?? ''} className={fieldClass} {...describe('titleEn', englishHint)} />
            {fieldError('titleEn')}
          </div>
          <div className="sm:col-span-2">
            {label('descriptionEn', 'admin.field.descriptionEn')}
            <textarea rows={6} dir="ltr" lang="en" defaultValue={initial.descriptionEn ?? ''} className={fieldClass} {...describe('descriptionEn', englishHint)} />
            {fieldError('descriptionEn')}
          </div>
        </Section>

        <Section legend="admin.form.section.media">
          <div>
            {label('imageUrl', 'admin.field.imageUrl')}
            <input type="url" dir="ltr" defaultValue={initial.imageUrl ?? ''} className={fieldClass} {...describe('imageUrl', hint('imageUrl'))} />
            {note('imageUrl', 'admin.field.imageUrlHint')}
            {fieldError('imageUrl')}
          </div>
          <div>
            {label('recordingUrl', 'admin.field.recordingUrl')}
            <input type="url" dir="ltr" defaultValue={initial.recordingUrl ?? ''} className={fieldClass} {...describe('recordingUrl', hint('recordingUrl'))} />
            {note('recordingUrl', 'admin.field.recordingUrlHint')}
            {fieldError('recordingUrl')}
          </div>
        </Section>
      </div>

      {/* the save bar stays in reach on a long form */}
      <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-6 gap-y-3 border-x border-b border-line bg-page/95 px-5 py-4 backdrop-blur-sm sm:px-8">
        <Button type="submit" disabled={pending}>
          {t('ar', pending ? 'admin.form.saving' : 'admin.form.save')}
        </Button>
        <div aria-live="polite" className="min-w-0 flex-1 text-small font-semibold">
          {saved && (
            <p className="flex items-start gap-1.5 text-success">
              <Icon icon={CircleCheck} size={18} className="mt-0.5 shrink-0" />
              {t('ar', 'admin.form.saved')}
            </p>
          )}
          {!saved && initial.id === undefined && !fieldProblems && !errors.form && <p className="font-normal text-muted">{t('ar', 'admin.form.draftNote')}</p>}
        </div>
        {(fieldProblems || errors.form) && (
          <p role="alert" className="flex w-full items-start gap-1.5 text-small font-semibold text-danger">
            <Icon icon={CircleAlert} size={18} className="mt-0.5 shrink-0" />
            {t('ar', errors.form ?? 'admin.form.fixErrors')}
          </p>
        )}
      </div>
    </form>
  )
}

/** what was typed, as saveEvent's input: empty choices and numbers become null, text goes as typed */
function readForm(data: FormData, id: number | undefined, format: EventInput['format'], meetingUrl: string): EventInput {
  const text = (name: keyof EventInput) => String(data.get(name) ?? '')
  const capacity = latinDigits(text('capacity')).trim()
  return {
    ...(id === undefined ? {} : { id }),
    title: text('title'),
    description: text('description'),
    titleEn: text('titleEn'),
    descriptionEn: text('descriptionEn'),
    departmentCode: text('departmentCode') || null,
    startsAtLocal: text('startsAtLocal'),
    endsAtLocal: text('endsAtLocal'),
    format,
    location: text('location'),
    meetingUrl: format === 'online' ? meetingUrl : null,
    presenter: text('presenter'),
    // an Arabic keypad types ٤٠
    capacity: capacity === '' ? null : Number(capacity),
    registrationClosesAtLocal: text('registrationClosesAtLocal') || null,
    imageUrl: text('imageUrl'),
    recordingUrl: text('recordingUrl'),
  }
}
