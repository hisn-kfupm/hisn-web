'use client'
import { useId, useState, useTransition } from 'react'
import { unstable_rethrow, useRouter } from 'next/navigation'
import { Ban, Check, CircleAlert, CircleCheck, PencilLine, Trash2 } from 'lucide-react'
import { deleteEvent, setStatus, type EventStatus } from '@/app/admin/actions'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { Tag } from '@/components/ui/Tag'
import { t, type StringKey } from '@/lib/i18n/t'

type Props = { id: number; status: EventStatus }

const LOOK: Record<EventStatus, { tone: 'muted' | 'ok' | 'danger'; icon: typeof Check }> = {
  draft: { tone: 'muted', icon: PencilLine },
  published: { tone: 'ok', icon: Check },
  cancelled: { tone: 'danger', icon: Ban },
}

type Message = { tone: 'ok' | 'danger'; key: StringKey }

/**
 * The edit page's status bar (dev-1 D1-15; spec §7.11): the event's status and what can happen next.
 * A draft can be published; a published event can go back to draft or be cancelled; a cancelled one
 * can be published again; any event can be deleted. The server decides (setStatus, deleteEvent) and
 * a refusal says why. Cancelling and deleting ask first. Cancel & notify is in the notices below (D2-15).
 */
export function StatusControls({ id, status }: Props) {
  const labelId = useId()
  const router = useRouter()
  const [confirm, setConfirm] = useState<'cancel' | 'delete' | null>(null)
  const [message, setMessage] = useState<Message | null>(null)
  const [pending, startTransition] = useTransition()

  function run(action: () => Promise<Message | null>) {
    setMessage(null)
    startTransition(async () => {
      try {
        setMessage(await action())
      } catch (error) {
        unstable_rethrow(error)
        setMessage({ tone: 'danger', key: 'admin.status.reason.failed' })
      }
      setConfirm(null)
    })
  }

  const change = (to: EventStatus) =>
    run(async () => {
      const result = await setStatus(id, to)
      if (!result.ok) {
        const key: StringKey =
          result.reason === 'missing_meeting_url'
            ? 'admin.status.reason.missingMeetingUrl'
            : result.reason === 'has_registrations'
              ? 'admin.status.reason.hasRegistrationsDraft'
              : 'admin.status.reason.failed'
        return { tone: 'danger', key }
      }
      router.refresh()
      return { tone: 'ok', key: 'admin.status.changed' }
    })

  const remove = () =>
    run(async () => {
      const result = await deleteEvent(id)
      if (!result.ok) {
        return { tone: 'danger', key: result.reason === 'has_registrations' ? 'admin.status.reason.hasRegistrationsDelete' : 'admin.status.reason.failed' }
      }
      router.push('/admin')
      return null
    })

  const look = LOOK[status]
  return (
    <section aria-labelledby={labelId} className="mt-6 max-w-4xl border border-line bg-white px-5 py-4 sm:px-8">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h2 id={labelId} className="text-small font-semibold text-muted">
          {t('ar', 'admin.status.label')}
        </h2>
        <Tag tone={look.tone} icon={look.icon}>
          {t('ar', `admin.status.${status}`)}
        </Tag>
        <div className="flex flex-wrap gap-3 sm:ms-auto">
          {status === 'draft' && (
            <Button size="sm" disabled={pending} onClick={() => change('published')}>
              {t('ar', 'admin.status.publish')}
            </Button>
          )}
          {status === 'published' && (
            <>
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => change('draft')}>
                {t('ar', 'admin.status.unpublish')}
              </Button>
              <Button size="sm" variant="secondary" disabled={pending} onClick={() => setConfirm('cancel')}>
                {t('ar', 'admin.status.cancel')}
              </Button>
            </>
          )}
          {status === 'cancelled' && (
            <Button size="sm" variant="secondary" disabled={pending} onClick={() => change('published')}>
              {t('ar', 'admin.status.republish')}
            </Button>
          )}
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => setConfirm('delete')} className="text-danger">
            <Icon icon={Trash2} size={16} />
            {t('ar', 'admin.status.delete')}
          </Button>
        </div>
      </div>
      <div aria-live="polite">
        {message && (
          <p className={`mt-3 flex items-start gap-1.5 text-small font-semibold ${message.tone === 'ok' ? 'text-success' : 'text-danger'}`}>
            <Icon icon={message.tone === 'ok' ? CircleCheck : CircleAlert} size={18} className="mt-0.5 shrink-0" />
            {t('ar', message.key)}
          </p>
        )}
      </div>
      <ConfirmDialog
        open={confirm === 'cancel'}
        title={t('ar', 'admin.status.cancelTitle')}
        body={t('ar', 'admin.status.cancelBody')}
        confirmLabel={t('ar', 'admin.status.cancelYes')}
        cancelLabel={t('ar', 'admin.status.keep')}
        onConfirm={() => change('cancelled')}
        onCancel={() => setConfirm(null)}
        busy={pending}
      />
      <ConfirmDialog
        open={confirm === 'delete'}
        title={t('ar', 'admin.status.deleteTitle')}
        body={t('ar', 'admin.status.deleteBody')}
        confirmLabel={t('ar', 'admin.status.deleteYes')}
        cancelLabel={t('ar', 'admin.status.keep')}
        onConfirm={remove}
        onCancel={() => setConfirm(null)}
        busy={pending}
      />
    </section>
  )
}
