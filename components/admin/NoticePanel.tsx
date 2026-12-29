'use client'
import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CircleAlert, CircleCheck, Info } from 'lucide-react'
import {
  cancelAndNotifyAction,
  continueAction,
  notifyChangeAction,
  previewNotice,
  sendAnnouncementAction,
  type NoticeProgress,
} from '@/app/admin/actions'
import { Bdi } from '@/components/Bdi'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import type { NoticeKind } from '@/lib/email/announce'
import { siteLocales } from '@/lib/i18n/site-locales'
import { fmtNum } from '@/lib/i18n/number'
import { t, type StringKey } from '@/lib/i18n/t'

type Props = {
  eventId: number
  kind: NoticeKind
  /** where this notice stands (noticeProgress, read by the page): a send can be resumed after a reload */
  progress?: NoticeProgress | null
  /** whether a new notice of this kind can start here (preview, then send) */
  canStart: boolean
  /** the wait before trying again when a call sent nothing because another call holds the rows */
  pauseMs?: number
}

type Preview = Awaited<ReturnType<typeof previewNotice>>
type Message = { tone: 'ok' | 'danger' | 'info'; key: StringKey }

/** calls in a row that send nothing before the panel stops and says the sending is paused */
const IDLE_TRIES = 3

const REFUSAL: Record<string, StringKey> = {
  already_started: 'admin.notice.error.already_started',
  in_progress: 'admin.notice.error.in_progress',
  not_published: 'admin.notice.error.not_published',
}

const TONE = {
  ok: { className: 'text-success', icon: CircleCheck },
  danger: { className: 'text-danger', icon: CircleAlert },
  info: { className: 'text-muted', icon: Info },
}

/** the server's counts, or nothing for a notice that has no rows */
const shown = (progress: NoticeProgress | null | undefined) => (progress && progress.total > 0 ? progress : null)

/** the failed emails that can be sent again: not those that may have arrived, nor those that no longer hold */
const resendable = (progress: NoticeProgress) => progress.failed - (progress.unsure ?? 0) - (progress.outdated ?? 0)

/** the start action of each kind, as { total } or the refusal's name */
async function startNotice(eventId: number, kind: NoticeKind): Promise<{ total: number } | { refusal: string }> {
  if (kind === 'event_cancelled') {
    const answer = await cancelAndNotifyAction(eventId)
    return answer.ok ? { total: answer.total } : { refusal: answer.reason }
  }
  const answer = kind === 'announcement' ? await sendAnnouncementAction(eventId) : await notifyChangeAction(eventId)
  return 'error' in answer ? { refusal: answer.error } : answer
}

/**
 * Sending one notice from the admin (dev-2 D2-15, spec §7.11): the announcement, cancel & notify, or the change
 * notice. Preview (the email in Arabic and in English, as recipients get it in their own language, and how many it
 * reaches) → confirm → send in calls of up to 20 batches until nothing is left, showing «أُرسل N من M» from the
 * server's counts → resend to the failed only, offered while some can be; the others are counted with the reason. A notice already under way (a reload, another admin) shows its
 * progress and can be continued. Every button is disabled while a call runs. The sending is a plain async loop,
 * not a React transition, so the rest of the page (a save, a status change, its refresh) never waits on it. The
 * panel's own words are Arabic only, like the whole admin.
 */
export function NoticePanel({ eventId, kind, progress = null, canStart, pauseMs = 5000 }: Props) {
  const headingId = useId()
  const router = useRouter()
  const [counts, setCounts] = useState<NoticeProgress | null>(shown(progress))
  const [startable, setStartable] = useState(canStart)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  const [busy, setBusy] = useState(false)

  // The page read again (a refresh after a save or a status change): take the server's word, unless this panel is
  // sending (its own counts are newer). Adjusted while rendering, when the page's numbers change.
  const fromPage = `${progress?.total}:${progress?.sent}:${progress?.failed}:${progress?.queued}:${progress?.unsure}:${progress?.outdated}:${canStart}`
  const [seen, setSeen] = useState(fromPage)
  if (fromPage !== seen) {
    setSeen(fromPage)
    if (!busy) {
      setCounts(shown(progress))
      setStartable(canStart)
    }
  }

  async function run(work: () => Promise<void>) {
    setMessage(null)
    setBusy(true)
    try {
      await work()
    } catch {
      setMessage({ tone: 'danger', key: 'admin.notice.error.failed' })
    } finally {
      setBusy(false)
    }
  }

  /** continueAction until nothing is left; a call that sends nothing waits, and after three the panel stops */
  async function sendAll(failedOnly: boolean) {
    let first = failedOnly
    let idle = 0
    for (;;) {
      const call = await continueAction(eventId, kind, first)
      first = false
      setCounts(call.progress)
      if (call.remaining === 0) {
        if (resendable(call.progress) === 0) setMessage({ tone: 'ok', key: 'admin.notice.done' })
        return
      }
      if (call.sent + call.failed > 0) {
        idle = 0
        continue
      }
      if (++idle >= IDLE_TRIES) {
        setMessage({ tone: 'info', key: 'admin.notice.waiting' })
        return
      }
      await new Promise((resolve) => setTimeout(resolve, pauseMs))
    }
  }

  const showPreview = () =>
    run(async () => {
      setPreview(await previewNotice(eventId, kind))
    })

  const start = () =>
    run(async () => {
      const answer = await startNotice(eventId, kind)
      setConfirming(false)
      if ('refusal' in answer) {
        setMessage({ tone: 'danger', key: REFUSAL[answer.refusal] ?? 'admin.notice.error.failed' })
        return
      }
      setStartable(false)
      setPreview(null)
      // cancel & notify changed the event's status, which the page shows: refresh it now, not after the sending
      if (kind === 'event_cancelled') router.refresh()
      if (answer.total === 0) {
        setMessage({ tone: 'info', key: 'admin.notice.nobody' })
        return
      }
      setCounts({ total: answer.total, sent: 0, failed: 0, queued: answer.total })
      await sendAll(false)
    })

  const go = (failedOnly: boolean) => () => run(() => sendAll(failedOnly))

  const digits = (n: number) => fmtNum(n, 'ar')
  const look = message && TONE[message.tone]
  return (
    <section id={`admin-notice-${kind}`} aria-labelledby={headingId} className="border border-line bg-white px-5 py-5 sm:px-8">
      <h3 id={headingId} className="text-body font-semibold text-deep">
        {t('ar', `admin.notice.heading.${kind}`)}
      </h3>

      {counts && (
        <div aria-live="polite" className="mt-3 text-small">
          <p className="font-semibold text-deep">{t('ar', 'admin.progress', { sent: digits(counts.sent), total: digits(counts.total) })}</p>
          {busy && <p className="mt-1 text-muted">{t('ar', 'admin.notice.sending')}</p>}
          {resendable(counts) > 0 && <p className="mt-1 font-semibold text-danger">{t('ar', 'admin.notice.failed', { n: digits(resendable(counts)) })}</p>}
          {Boolean(counts.unsure) && <p className="mt-1 font-semibold text-muted">{t('ar', 'admin.emails.unsure', { n: digits(counts.unsure!) })}</p>}
          {Boolean(counts.outdated) && <p className="mt-1 font-semibold text-muted">{t('ar', `admin.notice.outdated.${kind}`, { n: digits(counts.outdated!) })}</p>}
        </div>
      )}
      {/* started with nobody to send to: no rows, so no counts */}
      {!counts && !startable && !message && <p className="mt-3 text-small text-muted">{t('ar', 'admin.notice.nobody')}</p>}

      {preview && (
        <div className="mt-5">
          <p className="text-small font-semibold text-deep">{t('ar', 'admin.notice.recipients', { n: digits(preview.recipients) })}</p>
          <div className="mt-4 grid gap-5 lg:grid-cols-2">
            {siteLocales().map((locale) => (
              <figure key={locale} className="m-0 min-w-0">
                <figcaption className="mb-2 text-small text-muted">
                  <span className="block font-semibold text-deep">{t('ar', locale === 'ar' ? 'admin.notice.previewAr' : 'admin.notice.previewEn')}</span>
                  <span className="mt-1 block">
                    {t('ar', 'admin.notice.subject')} <Bdi lang={locale}>{preview.previews[locale].subject}</Bdi>
                  </span>
                </figcaption>
                {/* sandboxed with nothing allowed: the email's html runs no script and opens nothing */}
                <iframe
                  title={t('ar', locale === 'ar' ? 'admin.notice.previewAr' : 'admin.notice.previewEn')}
                  srcDoc={preview.previews[locale].html}
                  sandbox=""
                  className="h-[34rem] w-full border border-line bg-white"
                />
              </figure>
            ))}
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-3">
        {startable && !preview && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={showPreview}>
            {t('ar', 'admin.notice.preview')}
          </Button>
        )}
        {startable && preview && (
          <Button size="sm" disabled={busy} onClick={() => setConfirming(true)}>
            {t('ar', `admin.notice.send.${kind}`)}
          </Button>
        )}
        {counts && counts.queued > 0 && (
          <Button size="sm" disabled={busy} onClick={go(false)}>
            {t('ar', 'admin.notice.continue')}
          </Button>
        )}
        {counts && resendable(counts) > 0 && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={go(true)}>
            {t('ar', 'admin.notice.resend')}
          </Button>
        )}
      </div>

      <div aria-live="polite">
        {message && look && (
          <p className={`mt-3 flex items-start gap-1.5 text-small font-semibold ${look.className}`}>
            <Icon icon={look.icon} size={18} className="mt-0.5 shrink-0" />
            {t('ar', message.key)}
          </p>
        )}
      </div>

      <ConfirmDialog
        open={confirming}
        title={t('ar', `admin.notice.confirm.title.${kind}`)}
        body={t('ar', 'admin.notice.confirm.body', { n: digits(preview?.recipients ?? 0) })}
        confirmLabel={t('ar', 'admin.notice.confirm.yes')}
        cancelLabel={t('ar', 'admin.status.keep')}
        onConfirm={start}
        onCancel={() => setConfirming(false)}
        busy={busy}
      />
    </section>
  )
}
