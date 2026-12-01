import { Bdi } from '@/components/Bdi'
import type { PublicEvent } from '@/lib/events/types'
import { eventText } from '@/lib/events/text'
import type { Locale } from '@/lib/i18n/locale'

/**
 * An event's title in the page's language (eventText, dev-1 D1-8). Arabic shown on an English page
 * (no English title yet) is isolated and marked: <bdi lang="ar" dir="rtl">.
 */
export function EventTitle({ event, locale }: { event: PublicEvent; locale: Locale }) {
  const { title, titleLang } = eventText(event, locale)
  return titleLang === locale ? <>{title}</> : <Bdi lang={titleLang}>{title}</Bdi>
}
