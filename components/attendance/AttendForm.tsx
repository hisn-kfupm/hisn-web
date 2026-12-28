'use client'
import { useId, useState, useTransition, type FormEvent } from 'react'
import { CircleAlert, CircleCheck } from 'lucide-react'
import { confirmAttendance } from '@/app/events/[id]/attend-actions'
import { ArrowLink } from '@/components/ui/ArrowLink'
import { Button, LinkButton } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import type { Locale } from '@/lib/i18n/locale'
import { latinDigits } from '@/lib/i18n/number'
import { localePath } from '@/lib/i18n/paths'
import { t, type StringKey } from '@/lib/i18n/t'

const CODE_LENGTH = 8

/** the code as Latin digits: an Arabic keypad types ٠–٩, and a pasted «1234 5678» keeps only its digits */
const cleanCode = (text: string) => latinDigits(text).replace(/\D/g, '').slice(0, CODE_LENGTH)

type Props = {
  locale: Locale
  eventId: number
  /** confirm: a scan is remembered, so one button; code: type the code first; already: nothing left to do */
  start: 'confirm' | 'code' | 'already'
}

type End = Exclude<Awaited<ReturnType<typeof confirmAttendance>>['result'], 'wrong_code'>
const END: Record<End, StringKey> = {
  checked_in: 'attend.done',
  already: 'attend.already',
  not_registered: 'attend.notRegistered',
  not_open: 'attend.over',
  signed_out: 'attend.signedOut',
}

/**
 * "Confirm attendance" (A-26, spec §7.12). After a scan it is one button; otherwise the 8 digits on the event's screen
 * come first. If the remembered scan has run out by the time the button is pressed, the code field takes its place. The
 * button is disabled while a request runs, so repeated taps send one.
 */
export function AttendForm({ locale, eventId, start }: Props) {
  const [scanned, setScanned] = useState(start === 'confirm')
  const [code, setCode] = useState('')
  const [error, setError] = useState<'wrongCode' | 'failed' | null>(null)
  /** one more on every try, so a repeated error is a new alert and is read out again */
  const [attempt, setAttempt] = useState(0)
  const [end, setEnd] = useState<End | null>(null)
  const [pending, startTransition] = useTransition()
  const id = useId()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (pending) return
    setAttempt((n) => n + 1)
    // a short code can't be right
    if (!scanned && code.length !== CODE_LENGTH) return setError('wrongCode')
    setError(null)
    startTransition(async () => {
      try {
        const { result } = await confirmAttendance(eventId, scanned ? null : code)
        startTransition(() => {
          if (result !== 'wrong_code') return setEnd(result)
          setScanned(false)
          setError('wrongCode')
        })
      } catch {
        startTransition(() => setError('failed'))
      }
    })
  }

  // the answer to the button outlives the page's own refresh, which by then says «already»
  const over = end ?? (start === 'already' ? 'already' : null)
  if (over) {
    const good = over === 'checked_in' || over === 'already'
    return (
      <div className="mt-8 max-w-[34rem]">
        <p role="status" className="flex items-start gap-3 text-[1.25rem] leading-[1.6] font-semibold text-white">
          <Icon icon={good ? CircleCheck : CircleAlert} size={24} className="mt-1 text-mint" />
          <span>{t(locale, END[over])}</span>
        </p>
        {over === 'signed_out' ? (
          <SignInBack locale={locale} eventId={eventId} />
        ) : (
          <ArrowLink tone="dark" href={localePath(locale, `/events/${eventId}`)} className="mt-4">
            {t(locale, 'attend.toEvent')}
          </ArrowLink>
        )}
      </div>
    )
  }

  const errorId = `${id}-error`
  return (
    <form onSubmit={submit} noValidate aria-busy={pending} className="mt-8 max-w-[29rem]">
      {scanned ? (
        <p className="text-[1.0625rem] leading-[1.8] text-on-dark">{t(locale, 'attend.confirm.body')}</p>
      ) : (
        <>
          <label htmlFor={`${id}-code`} className="mb-2.5 block text-label text-mint-200">
            {t(locale, 'attend.code.label')}
          </label>
          <input
            id={`${id}-code`}
            inputMode="numeric"
            autoComplete="off"
            dir="ltr"
            value={code}
            onChange={(event) => setCode(cleanCode(event.target.value))}
            aria-invalid={error === 'wrongCode' || undefined}
            aria-describedby={error ? `${errorId} ${id}-hint` : `${id}-hint`}
            className="h-14 w-full border-[1.5px] border-teal-300/45 bg-deep-800/85 px-4 text-[1.375rem] tracking-[0.2em] text-white transition-colors outline-none hover:border-teal-200/70 focus:border-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-mint"
          />
        </>
      )}
      {error && (
        <p key={attempt} id={errorId} role="alert" className="mt-3 flex items-start gap-2 border border-danger/25 bg-danger-bg px-3 py-2.5 text-small font-semibold text-danger">
          <Icon icon={CircleAlert} size={18} className="mt-0.5" />
          <span>{t(locale, `attend.error.${error}`)}</span>
        </p>
      )}
      {!scanned && (
        <p id={`${id}-hint`} className="mt-3 text-small text-on-dark">
          {t(locale, 'attend.code.hint')}
        </p>
      )}
      <Button type="submit" tone="dark" size="lg" disabled={pending} className="mt-6">
        {t(locale, 'attend.confirm.button')}
      </Button>
    </form>
  )
}

/** the way to sign in and come back to the attendance page */
export function SignInBack({ locale, eventId }: { locale: Locale; eventId: number }) {
  return (
    <LinkButton tone="dark" size="lg" arrow href={`${localePath(locale, '/sign-in')}?returnTo=${localePath(locale, `/events/${eventId}/attend`)}`} className="mt-6">
      {t(locale, 'auth.signIn')}
    </LinkButton>
  )
}
