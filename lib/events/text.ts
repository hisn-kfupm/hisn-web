import type { PublicEvent } from './types'
import type { Locale } from '@/lib/i18n/locale'

export type EventText = { title: string; description: string; titleLang: Locale; descriptionLang: Locale }

/**
 * An event's title and description in the page's language (dev-1 D1-8): Arabic on /ar; on /en the
 * English text where the admin wrote it, else the Arabic, each field on its own. The *Lang fields
 * say which was used, so the page can mark fallback Arabic with lang="ar" dir="rtl".
 */
export function eventText(event: PublicEvent, locale: Locale): EventText {
  const english = (text: string | null) => (locale === 'en' && text && text.trim() !== '' ? text : null)
  const title = english(event.titleEn)
  const description = english(event.descriptionEn)
  return {
    title: title ?? event.title,
    description: description ?? event.description,
    titleLang: title ? 'en' : 'ar',
    descriptionLang: description ? 'en' : 'ar',
  }
}
