import type { Metadata } from 'next'
import { ScanLine, Search } from 'lucide-react'
import { EventMeta } from '@/components/door/EventMeta'
import { LinkButton } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { doorEvents } from '@/lib/door/events'
import { requireDoor } from '@/lib/door/require-door'
import { t } from '@/lib/i18n/t'

export const metadata: Metadata = { title: `${t('ar', 'admin.door.title')} · ${t('ar', 'admin.door.area')}` }

// as in the layout: the guard answers before anything renders
export const instant = false

/* /door (spec §7.13): today's events, each with its search and, when people come in person, its scanner. */
export default async function DoorPage() {
  await requireDoor()
  const events = await doorEvents()
  return (
    <>
      <h1 className="text-h1 text-deep">{t('ar', 'admin.door.title')}</h1>
      {events.length === 0 ? (
        <p className="mt-6 border border-line bg-white px-4 py-6 text-muted">{t('ar', 'admin.door.none')}</p>
      ) : (
        <ul className="mt-6 grid max-w-3xl gap-4">
          {events.map((event) => (
            <li key={event.id} className="border border-line bg-white p-5">
              <h2 className="text-h3 text-balance text-deep">{event.title}</h2>
              <EventMeta event={event} />
              <div className="mt-5 flex flex-wrap gap-3">
                {event.format === 'in_person' && (
                  <LinkButton href={`/door/events/${event.id}/check-in`}>
                    <Icon icon={ScanLine} size={18} />
                    {t('ar', 'admin.checkin.link')}
                  </LinkButton>
                )}
                <LinkButton href={`/door/events/${event.id}`} variant="secondary">
                  <Icon icon={Search} size={18} />
                  {t('ar', 'admin.door.search.label')}
                </LinkButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
