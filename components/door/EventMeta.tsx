import { Place } from '@/components/Place'
import type { DoorEvent } from '@/lib/door/events'
import { t } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/** when and where, on one line */
export function EventMeta({ event }: { event: DoorEvent }) {
  return (
    <p className="mt-2 text-muted">
      {formatRiyadh(event.starts_at, 'datetime', 'ar')}
      {event.format === 'online' ? ` · ${t('ar', 'event.format.online')}` : event.location && <> · <Place locale="ar" text={event.location} /></>}
    </p>
  )
}
