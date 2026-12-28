import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { RegistrationsTable } from '@/components/admin/RegistrationsTable'
import { Icon } from '@/components/ui/Icon'
import { attendanceOpen, readRegistrations } from '@/lib/admin/registrations'
import { requireAdmin } from '@/lib/admin/require-admin'
import { supabaseProdServer } from '@/lib/db/prod'
import { t } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/*
  Like the admin layout, this page reads the visitor's session before anything renders (requireAdmin)
  and so blocks on the server: Cache Components would otherwise report the read outside <Suspense>.
*/
export const instant = false

export const metadata: Metadata = { title: t('ar', 'admin.registrations.title') }

type Props = { params: Promise<{ id: string }> }

/*
  /admin/events/{id}/registrations (A-23; spec §7.11, §7.12): everyone registered, waiting or
  cancelled, in the CSV's order (A-14), with the attendance mark and its undo. Arabic only.
*/
export default async function RegistrationsPage({ params }: Props) {
  await requireAdmin()
  const { id } = await params
  if (!/^[1-9]\d{0,14}$/.test(id)) notFound()
  const eventId = Number(id)
  const db = await supabaseProdServer()
  const { data: event, error } = await db.from('events').select('title, status, starts_at').eq('id', eventId).maybeSingle()
  if (error) throw new Error(`registrations: could not read event ${eventId} (${error.message})`)
  if (!event) notFound()
  const rows = await readRegistrations(db, eventId)
  return (
    <>
      <Link href={`/admin/events/${eventId}`} className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-teal">
        {/* the admin is right to left only: back points right */}
        <Icon icon={ArrowRight} size={16} />
        <span className="draw-line pb-0.5">{t('ar', 'admin.registrations.back')}</span>
      </Link>
      <h1 className="mt-3 text-h1 text-balance text-deep">{t('ar', 'admin.registrations.title')}</h1>
      <p className="mt-2 text-muted">
        {event.title} · {formatRiyadh(event.starts_at, 'datetime', 'ar')}
      </p>
      <RegistrationsTable rows={rows} canMark={attendanceOpen({ status: event.status, startsAt: event.starts_at })} />
    </>
  )
}
