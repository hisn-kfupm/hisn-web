import { LinkButton } from '@/components/ui/Buttons'
import { t } from '@/lib/i18n/t'

/** an admin page for an event that isn't there (dev-1 D1-14): Arabic, inside the admin's layout */
export default function AdminNotFound() {
  return (
    <div className="max-w-xl">
      <h1 className="text-h1 text-deep">{t('ar', 'admin.notFound.title')}</h1>
      <p className="mt-3 text-muted">{t('ar', 'admin.notFound.body')}</p>
      <LinkButton href="/admin" className="mt-8">
        {t('ar', 'admin.form.back')}
      </LinkButton>
    </div>
  )
}
