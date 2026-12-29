import type { EventStatus } from '@/app/admin/actions'
import { NoticePanel } from '@/components/admin/NoticePanel'
import { RegistrationEmails } from '@/components/admin/RegistrationEmails'
import { supabaseProdServer } from '@/lib/db/prod'
import { announcementProgress, cancellationRecipientCount } from '@/lib/email/announce'
import { failedEmails } from '@/lib/email/outbox'
import { t } from '@/lib/i18n/t'

/**
 * The edit page's emails (dev-2 D2-15, spec §7.11), under its status bar:
 * - the announcement, while the event is published and until it has gone, then its progress;
 * - cancel & notify, for a published event (again after an earlier cancellation was sent, when it was published
 *   again), or a cancelled one with people not yet told: nobody was told yet, or it was published again and
 *   cancelled a second time with people registered since (D2-14's cancellationRecipientCount); never while a
 *   cancellation is still being sent. Then its progress;
 * - the change notice, for a published event with people registered, and one under way or with failures. The
 *   form's warning after a save («لم يُبلَّغ المسجّلون») links here.
 * - the registration emails that failed, with the button to resend them, while there are any.
 * Each panel reads where its notice stands, so a send cut short (a closed tab) can be continued here. Call
 * requireAdmin() before this.
 */
export async function NoticesSection({ id, status, registered }: { id: number; status: EventStatus; registered: number }) {
  const db = await supabaseProdServer()
  const [event, announcement, cancellation, change, untold, emails] = await Promise.all([
    db.from('events').select('announcement_started_at').eq('id', id).maybeSingle(),
    announcementProgress(id, 'announcement'),
    announcementProgress(id, 'event_cancelled'),
    announcementProgress(id, 'event_changed'),
    status === 'cancelled' ? cancellationRecipientCount(id) : Promise.resolve(0),
    failedEmails(id),
  ])
  if (event.error) throw new Error(`NoticesSection: could not read event ${id} (${event.error.message})`)
  const announced = Boolean(event.data?.announcement_started_at)
  // a published event can always be cancelled & notified; a cancelled one while someone is still to be told
  const canCancel = cancellation.queued === 0 && (status === 'published' || (status === 'cancelled' && (cancellation.total === 0 || untold > 0)))

  const panels = [
    emails.failed + emails.unsure > 0 && <RegistrationEmails key="emails" eventId={id} failed={emails.failed} unsure={emails.unsure} />,
    (status === 'published' || announcement.total > 0) && (
      <NoticePanel key="announcement" eventId={id} kind="announcement" progress={announcement} canStart={status === 'published' && !announced} />
    ),
    (status !== 'draft' || cancellation.total > 0) && (
      <NoticePanel key="event_cancelled" eventId={id} kind="event_cancelled" progress={cancellation} canStart={canCancel} />
    ),
    ((status === 'published' && registered > 0) || change.queued + change.failed > 0) && (
      <NoticePanel key="event_changed" eventId={id} kind="event_changed" progress={change} canStart={status === 'published' && registered > 0 && change.queued === 0} />
    ),
  ].filter(Boolean)
  if (panels.length === 0) return null

  return (
    <section aria-labelledby="admin-notices" className="mt-6 max-w-4xl">
      <h2 id="admin-notices" className="mb-3 text-small font-semibold text-muted">
        {t('ar', 'admin.notice.section')}
      </h2>
      <div className="grid gap-4">{panels}</div>
    </section>
  )
}
