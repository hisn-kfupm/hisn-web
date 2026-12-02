'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { talentStatusText } from '@/components/account/TalentStatus'
import { Button } from '@/components/ui/Buttons'
import type { TalentLog } from '@/lib/account/queries'
import type { Locale } from '@/lib/i18n/locale'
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
 * status line comes from the server, so it follows each change once the page refreshes.
 */
export function TalentJoin({ locale, fields, consent, profile, log }: Props) {
  const joined = Boolean(log?.submitted_at) && !log?.withdrawn_at
  const [mode, setMode] = useState<'status' | 'form'>(joined ? 'status' : 'form')
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<'done' | 'failed' | null>(null)
  const [pending, startTransition] = useTransition()
  const router = useRouter()

  const withdraw = () =>
    startTransition(async () => {
      let ok = false
      try {
        ok = (await withdrawTalent()).ok
      } catch {
        // offline, or the server failed: nothing changed
      }
      startTransition(() => {
        setConfirming(false)
        setNotice(ok ? 'done' : 'failed')
        if (ok) {
          setMode('form')
          router.refresh()
        }
      })
    })

  return (
    <div className="grid gap-6">
      {log && (log.submitted_at || log.withdrawn_at) && <p className="max-w-3xl border-s-4 border-mint bg-white px-5 py-4 text-[1.125rem] leading-[1.8] text-deep">{talentStatusText(locale, log)}</p>}
      <p role="status" className={notice ? 'text-small font-semibold text-deep' : 'sr-only'}>
        {notice ? t(locale, notice === 'done' ? 'talent.withdraw.done' : 'talent.withdraw.failed') : ''}
      </p>
      {mode === 'status' ? (
        <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
          <Button onClick={() => setMode('form')} arrow>
            {t(locale, 'talent.resubmit')}
          </Button>
          <Button variant="ghost" disabled={pending} onClick={() => setConfirming(true)}>
            {t(locale, 'talent.withdraw')}
          </Button>
        </div>
      ) : (
        <TalentForm locale={locale} fields={fields} consent={consent} profile={profile} />
      )}
      {joined && (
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
      )}
    </div>
  )
}
