import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight } from 'lucide-react'
import { checkIn } from '@/app/door/actions'
import { DoorScanner } from '@/components/admin/DoorScanner'
import { EventMeta } from '@/components/door/EventMeta'
import { Icon } from '@/components/ui/Icon'
import { doorEvent } from '@/lib/door/events'
import { requireDoor } from '@/lib/door/require-door'
import { t } from '@/lib/i18n/t'

// as in the layout: the guard answers before anything renders
export const instant = false

export const metadata: Metadata = { title: t('ar', 'admin.checkin.title') }

type Props = { params: Promise<{ id: string }> }

/* /door/events/{id}/check-in (spec §7.13): the door scanner (A-24) of one of today's in-person events. */
export default async function DoorCheckInPage({ params }: Props) {
  await requireDoor()
  const event = await doorEvent((await params).id)
  if (!event || event.format !== 'in_person') notFound()
  return (
    <>
      <Link href="/door" className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-teal">
        {/* right to left only: back points right */}
        <Icon icon={ArrowRight} size={16} />
        <span className="draw-line pb-0.5">{t('ar', 'admin.door.title')}</span>
      </Link>
      <h1 className="mt-3 text-h1 text-balance text-deep">{event.title}</h1>
      <EventMeta event={event} />
      <DoorScanner eventId={event.id} checkIn={checkIn} list={{ href: `/door/events/${event.id}`, label: t('ar', 'admin.door.search.label') }} />
    </>
  )
}
