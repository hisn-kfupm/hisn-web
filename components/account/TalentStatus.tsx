import { ArrowLink } from '@/components/ui/ArrowLink'
import type { TalentLog } from '@/lib/account/queries'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { t } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/** the status line from the person's talent_submission_log row (dev-1 D1-16): withdrawn, else submitted, else none */
export function talentStatusText(locale: Locale, log: TalentLog | null): string {
  if (log?.withdrawn_at) return t(locale, 'talent.status.withdrawn', { date: formatRiyadh(log.withdrawn_at, 'date', locale) })
  if (log?.submitted_at) return t(locale, 'talent.status.submitted', { date: formatRiyadh(log.submitted_at, 'date', locale) })
  return t(locale, 'talent.status.none')
}

/**
 * The account's talent status (dev-1 D1-16, spec §7.8): only the dates in the submission log, never
 * the answers, which live in the talent database that this site never reads (HR-1). Resubmitting and
 * withdrawing happen on /talent (D1-17).
 */
export function TalentStatus({ locale, log }: { locale: Locale; log: TalentLog | null }) {
  return (
    <div className="max-w-2xl border-t-4 border-mint bg-white p-6 sm:p-8">
      <p className="text-[1.125rem] leading-[1.8] text-deep">{talentStatusText(locale, log)}</p>
      <ArrowLink href={localePath(locale, '/talent')} className="mt-4">
        {t(locale, 'account.talent.link')}
      </ArrowLink>
    </div>
  )
}
