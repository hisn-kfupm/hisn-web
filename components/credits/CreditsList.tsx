import { Bdi } from '@/components/Bdi'
import type { Credit } from '@/lib/data/credits'
import { t } from '@/lib/i18n/t'
import type { Locale } from '@/lib/i18n/locale'

/** links that read as links at rest, not only by colour (WCAG 1.4.1) */
const linkClass = 'text-teal underline decoration-1 underline-offset-4'

/**
 * The stand-in photos' credits, one plain line per photo: the Commons title linking to the source, the author and the
 * licence (its deed linked when it has one, «ملكية عامة» for public domain). Titles, authors and licence names are
 * English proper names, so each sits in a <bdi lang="en">.
 */
export function CreditsList({ locale, credits }: { locale: Locale; credits: Credit[] }) {
  return (
    <ul className="m-0 list-none space-y-2 p-0 text-small text-muted wrap-anywhere">
      {credits.map((credit) => (
        <li key={credit.file} data-credit={credit.file}>
          <a href={credit.sourceUrl} className={linkClass}>
            <Bdi lang="en">{credit.title}</Bdi>
          </a>
          {' · '}
          <Bdi lang="en">{credit.author}</Bdi>
          {' · '}
          {credit.licenseUrl ? (
            <a href={credit.licenseUrl} className={`${linkClass} whitespace-nowrap`}>
              <Bdi lang="en">{credit.license}</Bdi>
            </a>
          ) : (
            t(locale, 'credits.publicDomain')
          )}
        </li>
      ))}
    </ul>
  )
}
