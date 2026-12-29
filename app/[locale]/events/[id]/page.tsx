import { Suspense } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { CalendarPlus } from 'lucide-react'
import { PageHead } from '@/components/brand/PageHead'
import { SectionHead } from '@/components/brand/SectionHead'
import { StatusBadge } from '@/components/calendar/StatusBadge'
import { EventFacts } from '@/components/event/EventFacts'
import { EventLedger } from '@/components/event/EventLedger'
import { RegisterBlock } from '@/components/event/RegisterBlock'
import { EventsTimetable } from '@/components/home/EventsTimetable'
import { TalentBand } from '@/components/home/TalentBand'
import { LinkButton } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { onlineState } from '@/lib/attendance/online'
import { getSession } from '@/lib/auth/session'
import { deptIcon } from '@/lib/data/dept-icons'
import { eventCover } from '@/lib/data/images'
import { registerAction, joinWaitlistAction, cancelAction } from '@/app/events/[id]/actions'
import { calendarStatus } from '@/lib/events/calendar-status'
import { eventIcs, icsHref } from '@/lib/events/ics'
import { isAlmostFull } from '@/lib/events/almost-full'
import { myStatus, myWaitlistPosition } from '@/lib/events/mine'
import { getPublicEvent, publicEventIds, upcomingEvents } from '@/lib/events/queries'
import { eventText } from '@/lib/events/text'
import { EventTitle } from '@/components/EventTitle'
import { registerLabels } from '@/lib/events/register-labels'
import { getSeatsLeft, seatsTaken } from '@/lib/events/seats'
import { eventButtonState } from '@/lib/events/state'
import type { PublicEvent } from '@/lib/events/types'
import { dirFor, type Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { arabicDigits, isArabicText } from '@/lib/i18n/number'
import { alternatesFor } from '@/lib/i18n/alternates'
import { localeOf, pageLocale } from '@/lib/i18n/page-locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { EVENT_ID } from '@/lib/routing/missing'

/*
  /events/[id], the event page (dev-1 D1-11). Seats and the visitor's own status are live, so the
  page renders per request: dev-1 asks for `dynamic = 'force-dynamic'`, which Cache Components
  replaces with reading the request (params) inside a Suspense boundary, after connection(). The
  meeting link is never read here (PublicEvent has none). The register actions are D2-11's
  (app/events/[id]/actions.ts).
*/

type Params = Promise<{ locale: string; id: string }>

async function load(id: string): Promise<PublicEvent | null> {
  if (!EVENT_ID.test(id)) return null
  return getPublicEvent(Number(id))
}

/*
  The published and cancelled events' ids at build time. Besides prebuilding their shells, this
  lets the shell's usePathname() (header, footer curtain) resolve during prerendering; without it
  every /events/[id] logs "usePathname() outside of <Suspense>". Other ids still render on demand
  (dynamicParams). With no database (CI's `next build`) there are none, and id 0, which no event
  has, stands in so the route still has one prerendered shell.
*/
export async function generateStaticParams(): Promise<{ id: string }[]> {
  const ids = await publicEventIds()
  return (ids.length > 0 ? ids : [0]).map((id) => ({ id: String(id) }))
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { id } = await params
  const locale = await localeOf(params)
  await connection()
  const event = await load(id)
  return event ? { title: eventText(event, locale).title, alternates: alternatesFor(`/events/${event.id}`, locale) } : {}
}

export default async function EventPage({ params }: { params: Params }) {
  // the fallback must not wait for the id, so it takes the locale from the root segment
  const locale = await pageLocale()
  return (
    <Suspense fallback={<PageHead locale={locale} kicker={t(locale, 'nav.events')} size="title" title={t(locale, 'nav.events')} />}>
      <EventView params={params} />
    </Suspense>
  )
}

async function EventView({ params }: { params: Params }) {
  const { id } = await params
  const locale = await localeOf(params)
  if (!EVENT_ID.test(id)) notFound()
  // live seats, the visitor's status and "now": never part of a prerender
  await connection()
  const event = await load(id)
  if (!event) notFound()

  const now = new Date()
  const [seatsLeft, session] = await Promise.all([getSeatsLeft(event.id), getSession()])
  const mine = session ? await myStatus(event.id) : null
  const position = mine === 'waitlisted' ? await myWaitlistPosition(event.id) : null
  const state = eventButtonState(event, seatsLeft, mine, now)
  const status = calendarStatus(event, seatsLeft, now.getTime())
  const dept = event.departmentCode

  const related = dept ? (await upcomingEvents({ limit: 4, departmentCode: dept })).filter((e) => e.id !== event.id).slice(0, 3) : []
  const taken = await seatsTaken(related.map((e) => e.id))

  const live = state !== 'cancelled' && state !== 'ended'
  // while an online event runs (A-26): for its registered people, and for anyone not signed in, who may be one
  const attend = onlineState(event, now) === 'open' && (session === null || mine === 'registered')
  const place = event.format === 'online' ? t(locale, 'event.format.online') : (event.location ?? t(locale, 'event.format.inPerson'))
  // English text where the admin wrote it, else the Arabic, marked as Arabic (dev-1 D1-8)
  const text = eventText(event, locale)
  const paragraphs = text.description.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const descriptionLang = text.descriptionLang === locale ? {} : { lang: text.descriptionLang, dir: dirFor(text.descriptionLang) }
  const coverImage = eventCover(event)
  const cover = { src: coverImage.src, blurDataURL: coverImage.remote ? undefined : coverImage.blurDataURL }

  return (
    <>
      <PageHead locale={locale}
        size="title"
        crumbs={[{ href: localePath(locale, '/'), label: t(locale, 'crumbs.home') }, { href: localePath(locale, '/events'), label: t(locale, 'nav.events') }, { label: text.title }]}
        backdrop={cover}
        kicker={
          dept ? (
            <span className="inline-flex items-center gap-2.5 text-[0.9375rem]">
              <Icon icon={deptIcon(dept)} size={20} className="text-mint" />
              {t(locale, `dept.${dept}.title` as StringKey)}
            </span>
          ) : (
            t(locale, 'nav.events')
          )
        }
        title={<EventTitle event={event} locale={locale} />}
      >
        {status !== 'open' && (
          <div className="mt-6">
            <StatusBadge locale={locale} status={status} />
          </div>
        )}
        <EventFacts locale={locale} event={event} />
        {attend && (
          <LinkButton href={localePath(locale, `/events/${event.id}/attend`)} tone="dark" arrow className="mt-8">
            {t(locale, 'attend.link')}
          </LinkButton>
        )}
      </PageHead>

      <section aria-labelledby="event-about" className="ev-body relative z-10 bg-page pt-14 lg:pt-0 lg:pb-28">
        <div className="wrap grid gap-x-12 lg:grid-cols-12 xl:gap-x-16">
          <div className="pb-16 lg:col-span-7 lg:pt-20 lg:pb-0">
            <SectionHead locale={locale} number={1} id="event-about" title={t(locale, 'event.about')} />
            <div {...descriptionLang} className="ev-prose max-w-[38rem] space-y-6 text-[1.125rem] leading-[1.95] text-deep lg:text-[1.1875rem]">
              {paragraphs.map((p, i) => (
                <p key={i}>{isArabicText(p) ? arabicDigits(p) : p}</p>
              ))}
            </div>
            <EventLedger locale={locale} event={event} />
            {live && (
              <div className="mt-4 lg:hidden">
                <IcsLink locale={locale} event={event} place={place} tone="light" />
              </div>
            )}
          </div>
          <div className="ev-aside lg:col-span-5">
            <RegisterBlock
              locale={locale}
              eventId={event.id}
              state={state}
              position={position}
              signedIn={session !== null}
              recordingUrl={event.recordingUrl}
              actions={{ register: registerAction, joinWaitlist: joinWaitlistAction, cancel: cancelAction }}
              labels={registerLabels(locale)}
              reopensAs={isAlmostFull(event.capacity, seatsLeft === null ? null : seatsLeft + (mine === 'registered' ? 1 : 0)) ? 'open_almost_full' : 'open'}
              capacity={event.capacity}
              seatsLeft={seatsLeft}
            >
              {live && <IcsLink locale={locale} event={event} place={place} tone="dark" />}
            </RegisterBlock>
          </div>
        </div>
      </section>

      {related.length > 0 && <EventsTimetable locale={locale} number={2} events={related} taken={taken} title={t(locale, 'event.more')} className="bg-box" />}
      <TalentBand locale={locale} />
    </>
  )
}

/** «أضفها إلى تقويمك»: the event as an .ics download (in the register block on desktop, under the ledger on phones) */
function IcsLink({ locale, event, place, tone }: { locale: Locale; event: PublicEvent; place: string; tone: 'light' | 'dark' }) {
  return (
    <a href={icsHref(eventIcs({ ...event, ...eventText(event, locale) }, place))} download={`hisn-event-${event.id}.ics`} className={`group inline-flex min-h-11 items-center gap-2 font-semibold no-underline ${tone === 'dark' ? 'text-white' : 'text-teal'}`}>
      <Icon icon={CalendarPlus} size={18} className={tone === 'dark' ? 'text-mint' : undefined} />
      <span className="draw-line pb-0.5">{t(locale, 'event.addToCalendar')}</span>
    </a>
  )
}
