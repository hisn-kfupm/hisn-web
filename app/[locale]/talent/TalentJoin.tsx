'use client'
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { talentStatusText } from '@/components/account/TalentStatus'
import { Button } from '@/components/ui/Buttons'
import type { TalentLog } from '@/lib/account/queries'
import { getSession } from '@/lib/auth/session'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { t } from '@/lib/i18n/t'
// A-11's app/talent/actions.ts (withdrawTalent) and lib/talent/fields.ts (TalentField) once it is on main
import { withdrawTalent, type TalentField } from '@/lib/talent/stand-ins'
import { TalentForm, type Consent, type TalentProfile } from './TalentForm'

type Props = {
  locale: Locale
  fields: TalentField[]
  consent: Consent
  profile: TalentProfile | null
  /** the person's talent_submission_log row */
  log: TalentLog | null
}

/**
 * Joining قاعدة المواهب (dev-1 D1-17, spec §7.7). Someone who has sent the form and not withdrawn sees
 * the date they joined, with "send a new form" (an empty form) and "withdraw" (asked first in a
 * ConfirmDialog, then withdrawTalent). Anyone else, a withdrawn person included, gets the form. The
 * status follows the server's log row, so a change made in another tab shows once the page refreshes.
 */
export function TalentJoin({ locale, fields, consent, profile, log }: Props) {
  const joined = Boolean(log?.submitted_at) && !log?.withdrawn_at
  /** what a joined person sees; anyone else always gets the form */
  const [mode, setMode] = useState<'status' | 'form'>('status')
  const view = joined ? mode : 'form'
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<'done' | 'failed' | 'signedOut' | null>(null)
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const area = useRef<HTMLDivElement>(null)
  /** the form has just replaced the buttons: put focus in it, not on the page */
  const focusForm = useRef(false)

  useEffect(() => {
    if (!focusForm.current) return
    focusForm.current = false
    area.current?.querySelector<HTMLElement>('input:not([type="checkbox"]), textarea')?.focus()
  })

  // Hidden (another page in the tab; Next keeps this one alive): coming back shows the status again,
  // with no old notice and no open dialog.
  useLayoutEffect(
    () => () => {
      setMode('status')
      setNotice(null)
      setConfirming(false)
    },
    [],
  )

  const showForm = () => {
    setNotice(null)
    focusForm.current = true
    setMode('form')
  }

  const withdraw = () =>
    startTransition(async () => {
      let outcome: 'done' | 'failed' | 'signedOut' = 'failed'
      try {
        outcome = (await withdrawTalent()).ok ? 'done' : 'failed'
      } catch {
        // offline, the server failed, or the session ended (withdrawTalent needs one): ask which
        const signedIn = await getSession().then(
          (session) => session !== null,
          () => true,
        )
        outcome = signedIn ? 'failed' : 'signedOut'
      }
      startTransition(() => {
        setConfirming(false)
        setNotice(outcome)
        if (outcome === 'done') {
          focusForm.current = true
          setMode('form')
          router.refresh()
        }
      })
    })

  return (
    <div ref={area} className="grid gap-6">
      {log && (log.submitted_at || log.withdrawn_at) && <p className="max-w-3xl border-s-4 border-mint bg-white px-5 py-4 text-[1.125rem] leading-[1.8] text-deep">{talentStatusText(locale, log)}</p>}
      <p role="status" className={notice ? 'text-small font-semibold text-deep' : 'sr-only'}>
        {notice === 'done' && t(locale, 'talent.withdraw.done')}
        {notice === 'failed' && t(locale, 'talent.withdraw.failed')}
        {notice === 'signedOut' && (
          <>
            {t(locale, 'talent.error.signedOut')}{' '}
            <Link href={`${localePath(locale, '/sign-in')}?returnTo=${localePath(locale, '/talent')}`} className="underline underline-offset-4">
              {t(locale, 'auth.signIn')}
            </Link>
          </>
        )}
      </p>
      {view === 'status' ? (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            <Button onClick={showForm} arrow>
              {t(locale, 'talent.resubmit')}
            </Button>
            <Button variant="ghost" disabled={pending} onClick={() => setConfirming(true)}>
              {t(locale, 'talent.withdraw')}
            </Button>
          </div>
          <ConfirmDialog
            open={confirming}
            title={t(locale, 'talent.withdraw.title')}
            body={t(locale, 'talent.withdraw.body')}
            confirmLabel={t(locale, 'talent.withdraw.yes')}
            cancelLabel={t(locale, 'register.confirm.keep')}
            busy={pending}
            onConfirm={withdraw}
            onCancel={() => setConfirming(false)}
          />
        </>
      ) : (
        <TalentForm locale={locale} fields={fields} consent={consent} profile={profile} onSent={() => setNotice(null)} />
      )}
    </div>
  )
}
