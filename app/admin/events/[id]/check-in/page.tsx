import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { checkIn } from '@/app/admin/attendance-actions'
import { DoorScanner } from '@/components/admin/DoorScanner'
import { Icon } from '@/components/ui/Icon'
import { requireAdmin } from '@/lib/admin/require-admin'
import { supabaseProdServer } from '@/lib/db/prod'
import { t } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/*
  Like the admin layout, this page reads the visitor's session before anything renders (requireAdmin)
  and so blocks on the server: Cache Components would otherwise report the read outside <Suspense>.
*/
export const instant = false

export const metadata: Metadata = { title: t('ar', 'admin.checkin.title') }

type Props = { params: Promise<{ id: string }> }

/*
  /admin/events/{id}/check-in (A-24; spec §7.12): the door scanner of an in-person event. An online
  event has no door codes, so it has no such page. Arabic only.
*/
export default async function CheckInPage({ params }: Props) {
  await requireAdmin()
  const { id } = await params
  if (!/^[1-9]\d{0,14}$/.test(id)) notFound()
  const eventId = Number(id)
  const db = await supabaseProdServer()
  const { data: event, error } = await db.from('events').select('title, format, starts_at').eq('id', eventId).maybeSingle()
  if (error) throw new Error(`check-in: could not read event ${eventId} (${error.message})`)
  if (!event || event.format !== 'in_person') notFound()
  return (
    <>
      <Link href={`/admin/events/${eventId}`} className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-teal">
        {/* the admin is right to left only: back points right */}
        <Icon icon={ArrowRight} size={16} />
        <span className="draw-line pb-0.5">{t('ar', 'admin.registrations.back')}</span>
      </Link>
      <h1 className="mt-3 text-h1 text-balance text-deep">{t('ar', 'admin.checkin.title')}</h1>
      <p className="mt-2 text-muted">
        {event.title} · {formatRiyadh(event.starts_at, 'datetime', 'ar')}
      </p>
      <DoorScanner eventId={eventId} checkIn={checkIn} list={{ href: `/admin/events/${eventId}/registrations`, label: t('ar', 'admin.checkin.list') }} />
    </>
  )
}
