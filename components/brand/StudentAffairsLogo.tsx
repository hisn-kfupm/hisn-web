import Image from 'next/image'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/* the files are the supplied artwork without its empty margins, at 480 × 127 */
const FILE = { primary: 'color', reversed: 'white' } as const
const RATIO = 480 / 127

/**
 * The logo of KFUPM's Deanship of Student Affairs, which supervises Hisn. As supplied: never recolour or redraw it.
 * primary: colour, for light backgrounds · reversed: the deanship's white version, for dark ones. Served as is: the
 * files are already small, and the image optimiser would blur their edges.
 */
export function StudentAffairsLogo({ locale, tone = 'primary', height = 40, className }: { locale: Locale; tone?: 'primary' | 'reversed'; height?: number; className?: string }) {
  return (
    <Image
      src={`/images/brand/student-affairs-${FILE[tone]}.webp`}
      alt={t(locale, 'footer.supervision.logo')}
      width={Math.round(height * RATIO)}
      height={height}
      unoptimized
      className={className}
    />
  )
}
