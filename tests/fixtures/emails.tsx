import type { ReactElement } from 'react'
import ArAnnouncement from '@/lib/email/templates/ar/Announcement'
import ArCancelConfirmation from '@/lib/email/templates/ar/CancelConfirmation'
import ArConfirmation from '@/lib/email/templates/ar/Confirmation'
import ArEventCancelled from '@/lib/email/templates/ar/EventCancelled'
import ArEventChanged from '@/lib/email/templates/ar/EventChanged'
import ArPromoted from '@/lib/email/templates/ar/Promoted'
import ArTalentOpen from '@/lib/email/templates/ar/TalentOpen'
import ArWaitlistJoined from '@/lib/email/templates/ar/WaitlistJoined'
import EnAnnouncement from '@/lib/email/templates/en/Announcement'
import EnCancelConfirmation from '@/lib/email/templates/en/CancelConfirmation'
import EnConfirmation from '@/lib/email/templates/en/Confirmation'
import EnEventCancelled from '@/lib/email/templates/en/EventCancelled'
import EnEventChanged from '@/lib/email/templates/en/EventChanged'
import EnPromoted from '@/lib/email/templates/en/Promoted'
import EnTalentOpen from '@/lib/email/templates/en/TalentOpen'
import EnWaitlistJoined from '@/lib/email/templates/en/WaitlistJoined'
import type { CheckInEmail, DeliveryKind, EventEmailData } from '@/lib/email/types'
import type { Locale } from '@/lib/i18n/locale'

/* Every site email with sample values, for the tests of what they say (tests/unit/templates.test.tsx) and how wide they are (tests/e2e/email-width.spec.ts). */

// Sample values: the task's (dev-2 D2-3), and for the rest values approved for these tests.
export const event: EventEmailData = {
  id: 7,
  title: 'ورشة الأمن السيبراني',
  startsAt: '2026-11-18T15:00:00Z',
  endsAt: '2026-11-18T17:00:00Z',
  format: 'in_person',
  location: 'قاعة 1',
  meetingUrl: null,
  presenter: 'علي أحمد',
  url: 'https://x.test/ar/events/7',
  titleLang: 'ar',
}
export const online = { format: 'online', location: null, meetingUrl: 'https://meet.example/abc' } as const
export const enEvent: EventEmailData = { ...event, title: 'Cyber workshop', url: 'https://x.test/en/events/7', titleLang: 'en' }
export const LINKS: Record<Locale, { event: EventEmailData; cancelUrl: string; unsubscribeUrl: string; talentUrl: string }> = {
  ar: { event, cancelUrl: 'https://x.test/ar/registrations/cancel?t=abc', unsubscribeUrl: 'https://x.test/ar/unsubscribe?t=abc', talentUrl: 'https://x.test/ar/talent' },
  en: { event: enEvent, cancelUrl: 'https://x.test/en/registrations/cancel?t=abc', unsubscribeUrl: 'https://x.test/en/unsubscribe?t=abc', talentUrl: 'https://x.test/en/talent' },
}
export const NAME = 'علي أحمد'

const TEMPLATES = {
  ar: {
    confirmation: ArConfirmation,
    promoted: ArPromoted,
    waitlist_joined: ArWaitlistJoined,
    cancel_confirmation: ArCancelConfirmation,
    event_cancelled: ArEventCancelled,
    event_changed: ArEventChanged,
    announcement: ArAnnouncement,
    talent_open: ArTalentOpen,
  },
  en: {
    confirmation: EnConfirmation,
    promoted: EnPromoted,
    waitlist_joined: EnWaitlistJoined,
    cancel_confirmation: EnCancelConfirmation,
    event_cancelled: EnEventCancelled,
    event_changed: EnEventChanged,
    announcement: EnAnnouncement,
    talent_open: EnTalentOpen,
  },
}

/** one email of each kind, with sample props, for any event */
export function email(kind: DeliveryKind, locale: Locale, e: EventEmailData = LINKS[locale].event, checkIn: CheckInEmail | null = null): ReactElement {
  const T = TEMPLATES[locale]
  const { cancelUrl, unsubscribeUrl, talentUrl } = LINKS[locale]
  switch (kind) {
    case 'confirmation':
      return <T.confirmation name={NAME} event={e} cancelUrl={cancelUrl} checkIn={checkIn} />
    case 'promoted':
      return <T.promoted name={NAME} event={e} cancelUrl={cancelUrl} checkIn={checkIn} />
    case 'waitlist_joined':
      return <T.waitlist_joined name={NAME} event={e} position={3} leaveUrl={cancelUrl} />
    case 'cancel_confirmation':
      return <T.cancel_confirmation name={NAME} event={e} wasWaitlisted={false} />
    case 'event_cancelled':
      return <T.event_cancelled name={NAME} event={e} />
    case 'event_changed':
      return <T.event_changed name={NAME} event={e} cancelUrl={cancelUrl} />
    case 'announcement':
      return <T.announcement event={e} unsubscribeUrl={unsubscribeUrl} />
    case 'talent_open':
      return <T.talent_open name={NAME} event={e} talentUrl={talentUrl} />
  }
}
