import type { ReactNode } from 'react'
import { BellOff, Users, type LucideIcon } from 'lucide-react'
import type { ChangedField } from '@/app/admin/actions'
import { buttonClass } from '@/components/ui/button'
import { Icon } from '@/components/ui/Icon'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

type Props = {
  /** from saveEvent: fewer seats than people registered */
  capacityWarning?: { registered: number; capacity: number }
  /** from saveEvent: what changed that people registered should hear about */
  changed?: ChangedField[]
  /** how many people are registered now */
  registered: number
}

function Banner({ icon, action, children }: { icon: LucideIcon; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border border-warning/25 bg-warning-bg px-4 py-3.5 text-small font-semibold text-warning">
      <p className="flex min-w-0 flex-1 basis-64 items-start gap-2">
        <Icon icon={icon} size={18} className="mt-0.5 shrink-0" />
        {children}
      </p>
      {action}
    </div>
  )
}

/**
 * The edit page's two warnings after a save (dev-1 D1-15; spec §7.11): more people registered than
 * the new capacity (nobody is removed), and a change of time, place, format or meeting link that
 * people registered haven't been told about. Its notify link goes to the edit page's notices (D2-15),
 * where the change notice is previewed, confirmed and sent.
 */
export function WarningBanners({ capacityWarning, changed, registered }: Props) {
  if (!capacityWarning && !changed?.length) return null
  return (
    <div className="grid gap-3">
      {capacityWarning && (
        <Banner icon={Users}>
          {t('ar', 'admin.capacityWarning', { registered: fmtNum(capacityWarning.registered, 'ar'), capacity: fmtNum(capacityWarning.capacity, 'ar') })}
        </Banner>
      )}
      {changed?.length ? (
        <Banner
          icon={BellOff}
          action={
            <a href="#admin-notices" className={buttonClass({ size: 'sm', variant: 'secondary' })}>
              {t('ar', 'admin.notify')}
            </a>
          }
        >
          {t('ar', 'admin.notNotified', { n: fmtNum(registered, 'ar') })}
        </Banner>
      ) : null}
    </div>
  )
}
