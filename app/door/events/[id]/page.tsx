import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowRight, ScanLine } from 'lucide-react'
import { DoorSearch } from '@/components/door/DoorSearch'
import { EventMeta } from '@/components/door/EventMeta'
import { LinkButton } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { doorEvent } from '@/lib/door/events'
import { requireDoor } from '@/lib/door/require-door'
import { t } from '@/lib/i18n/t'

// as in the layout: the guard answers before anything renders
export const instant = false

export const metadata: Metadata = { title: t('ar', 'admin.door.search.label') }

type Props = { params: Promise<{ id: string }> }

/* /door/events/{id} (spec §7.13): one of today's events, its people by name. Any other event is not found. */
export default async function DoorEventPage({ params }: Props) {
  await requireDoor()
  const event = await doorEvent((await params).id)
  if (!event) notFound()
  return (
    <>
      <Link href="/door" className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-teal">
        {/* right to left only: back points right */}
        <Icon icon={ArrowRight} size={16} />
        <span className="draw-line pb-0.5">{t('ar', 'admin.door.title')}</span>
      </Link>
      <h1 className="mt-3 text-h1 text-balance text-deep">{event.title}</h1>
      <EventMeta event={event} />
      {event.format === 'in_person' && (
        <LinkButton href={`/door/events/${event.id}/check-in`} className="mt-5">
          <Icon icon={ScanLine} size={18} />
          {t('ar', 'admin.checkin.link')}
        </LinkButton>
      )}
      <DoorSearch eventId={event.id} />
    </>
  )
}
