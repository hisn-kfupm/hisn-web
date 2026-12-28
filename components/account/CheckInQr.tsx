import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/**
 * A registration's own check-in QR (A-25, spec §7.12), scanned at the door. `svg` is lib/attendance/qr.ts's output,
 * made on the server from a signed token, so it holds no text anyone typed. The quiet margin is part of the image.
 */
export function CheckInQr({ locale, svg, describedBy }: { locale: Locale; svg: string; describedBy: string }) {
  return (
    <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
      <div role="img" aria-label={t(locale, 'account.qr.label')} aria-describedby={describedBy} className="size-[256px] shrink-0 border border-line bg-white [&>svg]:block [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: svg }} />
      <div className="max-w-[20rem] min-w-0">
        <p className="font-semibold text-deep">{t(locale, 'account.qr.label')}</p>
        <p className="mt-1 text-small text-muted">{t(locale, 'account.qr.hint')}</p>
      </div>
    </div>
  )
}
