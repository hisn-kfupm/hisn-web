'use client'
import { useEffect, useLayoutEffect, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { CircleAlert } from 'lucide-react'
import { loadOwnTalent, withdrawTalent } from '@/app/talent/actions'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { talentStatusText } from '@/components/account/TalentStatus'
import { Button, LinkButton } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import type { TalentLog } from '@/lib/account/queries'
import { getSession } from '@/lib/auth/session'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { t, type StringKey } from '@/lib/i18n/t'
import { useProfileGate } from '@/lib/profile/gate'
import { SignedOut, TalentForm, type Consent, type TalentProfile } from './TalentForm'

type Props = {
  locale: Locale
  /** TALENT_FORM_OPEN: closed, only the status and withdrawing are left */
  open: boolean
  /** marked as attended at an event (HR-9); the actions check it again */
  attended: boolean
  consent: Consent
  profile: TalentProfile | null
  /** the person's talent_submission_log row */
  log: TalentLog | null
}

type LoadProblem = 'closed' | 'not_attended' | 'failed' | 'signedOut'
const LOAD_PROBLEMS: Record<Exclude<LoadProblem, 'signedOut'>, StringKey> = {
  closed: 'talent.error.closed',
  not_attended: 'talent.error.notAttended',
  failed: 'talent.edit.failed',
}

/** the server failed or the session ended (the actions need one, and production hides which): asks which */
async function failedOrSignedOut(): Promise<'failed' | 'signedOut'> {
  const signedIn = await getSession().then(
    (session) => session !== null,
    () => true,
  )
  return signedIn ? 'failed' : 'signedOut'
}

/**
 * Joining قاعدة المواهب (A-28, spec §7.7). Someone who has sent the form and not withdrawn sees the date, with "edit"
 * and "withdraw", whatever their attendance; editing needs the form open and an attendance mark. Their old answers are
 * asked for only when they press edit, and never kept once the page is hidden. Anyone else gets the form, or "opens
 * after you attend an event". The status follows the server's log row, so a change made in another tab shows once the
 * page refreshes.
 */
export function TalentJoin({ locale, open, attended, consent, profile, log }: Props) {
  const joined = Boolean(log?.submitted_at) && !log?.withdrawn_at
  const canFill = open && attended
  /** what a joined person sees; anyone else never sees the status buttons */
  const [mode, setMode] = useState<'status' | 'form'>('status')
  /** the old answers, while editing */
  const [old, setOld] = useState<{ answers: Record<string, unknown>; hasCv: boolean } | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadProblem, setLoadProblem] = useState<LoadProblem | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState<'done' | 'failed' | 'signedOut' | null>(null)
  const [pending, startTransition] = useTransition()
  const router = useRouter()
  const gate = useProfileGate()
  const area = useRef<HTMLDivElement>(null)
  /** the buttons have just been replaced: put focus on what took their place, not on the page */
  const moveFocus = useRef(false)
  /** one more for every load, and when the page is hidden: an answer to an earlier one is ignored */
  const load = useRef(0)

  useEffect(() => {
    if (!moveFocus.current) return
    moveFocus.current = false
    const target = area.current?.querySelector<HTMLElement>('[data-step-heading]') ?? area.current?.querySelector<HTMLElement>('[data-notice]')
    target?.focus()
  })

  // Hidden (another page in the tab; Next keeps this one alive): coming back shows the status again, with no old
  // notice, no open dialog and no old answers.
  useLayoutEffect(
    () => () => {
      load.current++
      setMode('status')
      setOld(null)
      setLoading(false)
      setLoadProblem(null)
      setNotice(null)
      setConfirming(false)
    },
    [],
  )

  const edit = async () => {
    const turn = ++load.current
    setNotice(null)
    setLoadProblem(null)
    setLoading(true)
    const result = await loadOwnTalent().catch(async () => ({ ok: false as const, reason: await failedOrSignedOut() }))
    if (turn !== load.current) return
    setLoading(false)
    if (result.ok) {
      // null: withdrawn, though the log missed it. Joining again starts empty.
      moveFocus.current = true
      setOld(result.entry)
      setMode('form')
    } else if (result.reason === 'needs_profile') gate(edit)
    else setLoadProblem(result.reason === 'invalid' ? 'failed' : result.reason)
  }

  const withdraw = () =>
    startTransition(async () => {
      const outcome = await withdrawTalent().then(
        ({ ok }) => (ok ? 'done' : 'failed'),
        () => failedOrSignedOut(),
      )
      startTransition(() => {
        setConfirming(false)
        setLoadProblem(null)
        setNotice(outcome)
        if (outcome === 'done') {
          moveFocus.current = true
          setOld(null)
          setMode('form')
          router.refresh()
        }
      })
    })

  return (
    <div ref={area} className="grid gap-6">
      {log && (log.submitted_at || log.withdrawn_at) && <p className="max-w-3xl border-s-4 border-mint bg-white px-5 py-4 text-[1.125rem] leading-[1.8] text-deep">{talentStatusText(locale, log)}</p>}
      <div role="status" data-notice tabIndex={-1} className={notice ? 'text-small font-semibold text-deep outline-none' : 'sr-only'}>
        {notice === 'done' && t(locale, 'talent.withdraw.done')}
        {notice === 'failed' && t(locale, 'talent.withdraw.failed')}
        {notice === 'signedOut' && <SignedOut locale={locale} />}
      </div>
      {joined && mode === 'status' ? (
        <>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
            {canFill && (
              <Button onClick={edit} disabled={loading || pending} arrow>
                {t(locale, loadProblem ? 'talent.edit.retry' : 'talent.edit')}
              </Button>
            )}
            <Button variant="ghost" disabled={loading || pending} onClick={() => setConfirming(true)}>
              {t(locale, 'talent.withdraw')}
            </Button>
            <p role="status" className={loading ? 'text-small font-semibold text-deep' : 'sr-only'}>
              {loading ? t(locale, 'talent.edit.loading') : ''}
            </p>
          </div>
          {loadProblem && (
            <div role="alert" className="flex max-w-3xl items-start gap-2 border border-danger/25 bg-danger-bg px-3 py-2.5 text-small font-semibold text-danger">
              <Icon icon={CircleAlert} size={18} className="mt-0.5 shrink-0" />
              {loadProblem === 'signedOut' ? <SignedOut locale={locale} /> : <p>{t(locale, LOAD_PROBLEMS[loadProblem])}</p>}
            </div>
          )}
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
      ) : canFill ? (
        <TalentForm
          locale={locale}
          consent={consent}
          profile={profile}
          initial={old?.answers}
          hasCv={old?.hasCv}
          // The page refreshes with the new log row as the answer arrives: without this, a first submission's success
          // screen would be replaced by the status buttons.
          onSending={() => setMode('form')}
          onSent={() => setNotice(null)}
        />
      ) : (
        open && (
          <div className="max-w-2xl border-t-4 border-mint bg-white p-6 sm:p-8">
            <h3 className="text-h3 text-deep">{t(locale, 'talent.notAttended.title')}</h3>
            <p className="mt-2 text-[1.125rem] leading-[1.8] text-deep">{t(locale, 'talent.notAttended.body')}</p>
            <LinkButton href={localePath(locale, '/events')} arrow className="mt-6">
              {t(locale, 'talent.opensSoon.cta')}
            </LinkButton>
          </div>
        )
      )}
    </div>
  )
}
