import Link from 'next/link'
import { Logo } from '@/components/brand/Logo'
import { SectionMarks } from '@/components/brand/SectionMarks'
import { StudentAffairsLogo } from '@/components/brand/StudentAffairsLogo'
import { Bdi } from '@/components/Bdi'
import { primaryNav } from '@/components/nav-items'
import { CONTACT_EMAIL } from '@/lib/config/contact'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { t } from '@/lib/i18n/t'

/* enough merlons for a 2,700 px wide screen */
const MERLONS = 60

/* the closing line's own quotation marks, set in mint: «…» in Arabic, “…” in English */
const QUOTES = [
  ['«', '»'],
  ['“', '”'],
] as const

/**
 * Site footer (dev-1 D1-5, revision 04 §4.7): compact and in normal flow. Crenellations on its top
 * edge, the approved closing line (large, not giant), the links and the contact, then the logo,
 * the university and the deanship that supervises Hisn. D1-6 adds <NewsletterForm/> in its slot.
 */
export function Footer({ locale }: { locale: Locale }) {
  const closing = t(locale, 'brand.closing')
  const quotes = QUOTES.find(([open, close]) => closing.startsWith(open) && closing.endsWith(close))
  const link = 'inline-flex min-h-11 items-center font-semibold text-white no-underline'
  return (
    <footer data-band="dark" className="on-dark relative bg-deep-600 text-on-dark">
      {/* crenellations: deep merlons rising into the page colour */}
      <div aria-hidden="true" className="flex h-(--sq) gap-(--sq) overflow-hidden bg-page ps-[calc(var(--sq)/2)]">
        {Array.from({ length: MERLONS }, (_, i) => (
          <span key={i} className="size-(--sq) shrink-0 bg-deep-600" />
        ))}
      </div>
      <div className="wrap pt-12 pb-8 lg:pt-14">
        <div className="grid gap-x-12 gap-y-8 lg:grid-cols-12 lg:items-end">
          <p data-closing className="text-[clamp(1.5rem,1.05rem+1.7vw,2.375rem)] leading-[1.5] font-bold text-balance text-white lg:col-span-7">
            {quotes ? (
              <>
                <span className="text-mint">{quotes[0]}</span>
                {closing.slice(1, -1)}
                <span className="text-mint">{quotes[1]}</span>
              </>
            ) : (
              closing
            )}
          </p>
          <nav aria-label={t(locale, 'footer.nav')} className="lg:col-span-5">
            {/* D1-6: <NewsletterForm /> (the alert list) goes here, above the links */}
            <ul className="m-0 grid list-none grid-cols-2 gap-x-8 p-0">
              {primaryNav(locale).map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className={link}>
                    <span className="draw-line pb-0.5">{item.label}</span>
                  </Link>
                </li>
              ))}
              <li>
                <Link href={localePath(locale, '/privacy')} className={link}>
                  <span className="draw-line pb-0.5">{t(locale, 'footer.privacy')}</span>
                </Link>
              </li>
            </ul>
          </nav>
        </div>
        <div className="mt-10 flex flex-wrap items-center justify-between gap-x-10 gap-y-5 border-t border-teal-100/15 pt-7">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
            <Logo tone="reversed" height={44} idPrefix="footer" title={t(locale, 'brand.name')} />
            <p className="flex items-center gap-3 text-label">
              <SectionMarks />
              {t(locale, 'brand.university')}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="text-label">{t(locale, 'footer.supervision')}</p>
            <StudentAffairsLogo locale={locale} tone="reversed" height={38} />
          </div>
          <p className="flex min-h-11 flex-wrap items-center gap-x-2">
            <span>{t(locale, 'footer.contact')}</span>
            <a href={`mailto:${CONTACT_EMAIL.toLowerCase()}`} className="font-semibold text-mint no-underline">
              <span className="draw-line pb-0.5">
                <Bdi lang="en">{CONTACT_EMAIL.toLowerCase()}</Bdi>
              </span>
            </a>
          </p>
        </div>
        {/* the only link to /credits: the stand-in photos' licences ask for the credit to stay with the site */}
        <p className="mt-4 text-small">
          <Link href={localePath(locale, '/credits')} className="inline-flex min-h-6 items-center text-on-dark no-underline hover:underline">
            {t(locale, 'footer.credits')}
          </Link>
        </p>
      </div>
    </footer>
  )
}
