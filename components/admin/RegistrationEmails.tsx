'use client'
import { useState } from 'react'
import { resendRegistrationEmails } from '@/app/admin/actions'
import { Button } from '@/components/ui/Buttons'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

type Props = {
  eventId: number
  /** emails that failed and can be sent again */
  failed: number
  /** emails that may have arrived, too long ago to send again without risking a second one */
  unsure: number
}

/**
 * The event's confirmation, promotion, waitlist and cancellation emails that failed, and the button to resend them
 * (spec §11). Shown only when there are any; the cron tries each up to three times by itself. Arabic only, like the
 * whole admin.
 */
export function RegistrationEmails({ eventId, failed, unsure }: Props) {
  const [counts, setCounts] = useState({ failed, unsure })
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'done' | 'broke' | null>(null)

  // the page read again: take its counts (adjusted while rendering, as in NoticePanel)
  const fromPage = `${failed}:${unsure}`
  const [seen, setSeen] = useState(fromPage)
  if (fromPage !== seen) {
    setSeen(fromPage)
    if (!busy) setCounts({ failed, unsure })
  }

  async function resend() {
    setResult(null)
    setBusy(true)
    try {
      const left = await resendRegistrationEmails(eventId)
      setCounts(left)
      if (left.failed === 0) setResult('done')
    } catch {
      setResult('broke')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section id="admin-registration-emails" aria-labelledby="admin-registration-emails-title" className="border border-line bg-white px-5 py-5 sm:px-8">
      <h3 id="admin-registration-emails-title" className="text-body font-semibold text-deep">
        {t('ar', 'admin.emails.title')}
      </h3>
      <p className="mt-2 text-small text-muted">{t('ar', 'admin.emails.note')}</p>
      <div aria-live="polite" className="mt-3 text-small font-semibold">
        {counts.failed > 0 && <p className="text-danger">{t('ar', 'admin.notice.failed', { n: fmtNum(counts.failed, 'ar') })}</p>}
        {counts.unsure > 0 && <p className="mt-1 text-muted">{t('ar', 'admin.emails.unsure', { n: fmtNum(counts.unsure, 'ar') })}</p>}
        {result === 'done' && <p className="mt-1 text-success">{t('ar', 'admin.notice.done')}</p>}
        {result === 'broke' && <p className="mt-1 text-danger">{t('ar', 'admin.notice.error.failed')}</p>}
      </div>
      {counts.failed > 0 && (
        <Button size="sm" variant="secondary" disabled={busy} onClick={resend} className="mt-4">
          {t('ar', 'admin.notice.resend')}
        </Button>
      )}
    </section>
  )
}
