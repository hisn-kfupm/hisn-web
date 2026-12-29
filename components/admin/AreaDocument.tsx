import type { ReactNode } from 'react'
import Link from 'next/link'
import { plex } from '@/app/fonts'
import { Logo } from '@/components/brand/Logo'
import { SkipLink } from '@/components/ui/SkipLink'
import { t } from '@/lib/i18n/t'

type Props = {
  /** the area's first page, behind the logo */
  home: string
  homeLabel: string
  /** the area's name, beside the logo */
  area: string
  children: ReactNode
}

/** The document of an area outside the locale segment, Arabic only and right to left: the admin's and the door team's. */
export function AreaDocument({ home, homeLabel, area, children }: Props) {
  return (
    <html lang="ar" dir="rtl" className={plex.variable}>
      <body className="min-h-dvh bg-page text-text antialiased">
        <SkipLink locale="ar" />
        <header data-band="dark" className="on-dark bg-deep-600 text-on-dark">
          <div className="wrap flex h-16 items-center gap-4">
            <Link href={home} aria-label={homeLabel} className="shrink-0">
              <Logo tone="reversed" height={34} idPrefix="admin" />
            </Link>
            <span className="border-s border-white/20 ps-4 text-label text-mint">{area}</span>
            <Link href="/ar" className="ms-auto inline-flex min-h-11 items-center text-small font-semibold text-white">
              <span className="draw-line pb-0.5">{t('ar', 'admin.toSite')}</span>
            </Link>
          </div>
        </header>
        <main id="main" tabIndex={-1} className="wrap py-10 outline-none lg:py-14">
          {children}
        </main>
      </body>
    </html>
  )
}
