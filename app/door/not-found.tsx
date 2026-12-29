import { LinkButton } from '@/components/ui/Buttons'
import { t } from '@/lib/i18n/t'

/** an event that isn't there, or isn't today's (spec §7.13): inside the door team's layout */
export default function DoorNotFound() {
  return (
    <div className="max-w-xl">
      <h1 className="text-h1 text-deep">{t('ar', 'admin.door.notFound')}</h1>
      <LinkButton href="/door" className="mt-8">
        {t('ar', 'admin.door.title')}
      </LinkButton>
    </div>
  )
}
