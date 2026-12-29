import { LinkButton } from '@/components/ui/Buttons'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { t } from '@/lib/i18n/t'

export type Standing = 'how' | 'open' | 'joined'

const TARGET = { how: '#talent-how', open: '#talent-join', joined: '#talent-join' } as const

/** the talent band's button; without a standing, "how to join", which is right for a visitor we know nothing about */
export function TalentCtaLink({ locale, standing = 'how' }: { locale: Locale; standing?: Standing }) {
  const label = { how: t(locale, 'home.talent.cta'), open: t(locale, 'home.talent.cta.open'), joined: t(locale, 'home.talent.cta.joined') }[standing]
  return (
    <LinkButton href={`${localePath(locale, '/talent')}${TARGET[standing]}`} tone="dark" size="lg" arrow className="mt-7">
      {label}
    </LinkButton>
  )
}
