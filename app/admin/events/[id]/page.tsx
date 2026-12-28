import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, ScanLine, Users } from 'lucide-react'
import { CopyScreenLink } from '@/components/admin/CopyScreenLink'
import { EventForm } from '@/components/admin/EventForm'
import { NoticesSection } from '@/components/admin/NoticesSection'
import { StatusControls } from '@/components/admin/StatusControls'
import { LinkButton } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { eventForEdit } from '@/lib/admin/event-input'
import { emptyEvent, type EventInput } from '@/lib/admin/event-schema'
import { requireAdmin } from '@/lib/admin/require-admin'
import { screenUrl } from '@/lib/attendance/online'
import { t } from '@/lib/i18n/t'

/*
  Like the admin layout, this page reads the visitor's session before anything renders (requireAdmin)
  and so blocks on the server: Cache Components would otherwise report the read outside <Suspense>.
*/
export const instant = false

/*
  The notices' server actions (D2-15) run on this page: one call sends for up to about 30 seconds (D2-14), so the
  page allows 60 (the most on Vercel's Hobby plan), and a call is never cut off mid-batch.
*/
export const maxDuration = 60

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ saved?: string | string[] }> }

/** an event id as the list links to it; anything else is no event */
const eventId = (id: string) => (/^[1-9]\d{0,14}$/.test(id) ? Number(id) : null)

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params
  return { title: t('ar', id === 'new' ? 'admin.events.new' : 'admin.form.editTitle') }
}

/*
  /admin/events/new and /admin/events/{id} (dev-1 D1-14; spec §7.11): the create and edit form,
  Arabic only. The edit page has the status controls above the form (D1-15), then the announcement and the
  notices (D2-15); the form shows the warnings a save reports.
*/
export default async function AdminEventPage({ params, searchParams }: Props) {
  await requireAdmin()
  const { id } = await params
  if (id === 'new') return <Editor heading={t('ar', 'admin.events.new')} initial={emptyEvent()} />
  const number = eventId(id)
  const event = number === null ? null : await eventForEdit(number)
  if (number === null || !event) notFound()
  const { saved } = await searchParams
  return (
    <Editor
      heading={event.input.title}
      initial={event.input}
      justSaved={saved === '1'}
      registered={event.registered}
      controls={
        <>
          <p className="mt-4 flex flex-wrap gap-3">
            <LinkButton href={`/admin/events/${number}/registrations`} variant="secondary" size="sm">
              <Icon icon={Users} size={16} />
              {t('ar', 'admin.registrations.link')}
            </LinkButton>
            {event.input.format === 'in_person' && (
              <LinkButton href={`/admin/events/${number}/check-in`} variant="secondary" size="sm">
                <Icon icon={ScanLine} size={16} />
                {t('ar', 'admin.checkin.link')}
              </LinkButton>
            )}
          </p>
          {event.input.format === 'online' && <CopyScreenLink url={screenUrl(number)} />}
          <StatusControls id={number} status={event.status} />
          <NoticesSection id={number} status={event.status} registered={event.registered} />
        </>
      }
    />
  )
}

type EditorProps = { heading: string; initial: EventInput; justSaved?: boolean; registered?: number; controls?: ReactNode }

function Editor({ heading, initial, justSaved, registered, controls }: EditorProps) {
  return (
    <>
      <Link href="/admin" className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-teal">
        {/* the admin is right to left only: back points right */}
        <Icon icon={ArrowRight} size={16} />
        <span className="draw-line pb-0.5">{t('ar', 'admin.form.back')}</span>
      </Link>
      <h1 className="mt-3 text-h1 text-balance text-deep">{heading}</h1>
      {controls}
      <EventForm initial={initial} justSaved={justSaved} registered={registered} />
    </>
  )
}
