import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { cookies } from 'next/headers'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { AttendForm, SignInBack } from '@/components/attendance/AttendForm'
import { PageHead } from '@/components/brand/PageHead'
import { EventTitle } from '@/components/EventTitle'
import { ArrowLink } from '@/components/ui/ArrowLink'
import { eventIdOf, isPassFor, onlineState, PASS_COOKIE } from '@/lib/attendance/online'
import { getSession } from '@/lib/auth/session'
import { myAttendance } from '@/lib/events/mine'
import { getPublicEvent } from '@/lib/events/queries'
import type { PublicEvent } from '@/lib/events/types'
import type { Locale } from '@/lib/i18n/locale'
import { localeOf } from '@/lib/i18n/page-locale'
import { localePath } from '@/lib/i18n/paths'
import { t, type StringKey } from '@/lib/i18n/t'

/*
  /[locale]/events/[id]/attend: where a person confirms they are at an online event (A-26, spec §7.12), after scanning
  the screen's QR (GET /api/attend remembered it) or by typing its 8 digits. Opening the page records nothing (HR-5).

  Like /account, everything here is the visitor's own, so the page waits for the server (instant = false) and the form
  is keyed by person: someone else signing in on the same tab starts fresh. An in-person event has no such
  page: proxy.ts answers with the real 404 (lib/routing/missing.ts), and notFound() here is the fallback.
*/
export const instant = false

type Params = Promise<{ locale: string; id: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  return { title: t(await localeOf(params), 'attend.title'), robots: { index: false } }
}

export default async function AttendPage({ params }: { params: Params }) {
  const locale = await localeOf(params)
  const id = eventIdOf((await params).id)
  await connection()
  const event = id === null ? null : await getPublicEvent(id)
  if (!event || event.format !== 'online') notFound()
  return (
    <PageHead
      locale={locale}
      size="title"
      crumbs={[
        { href: localePath(locale, '/'), label: t(locale, 'crumbs.home') },
        { href: localePath(locale, '/events'), label: t(locale, 'nav.events') },
        { label: t(locale, 'attend.title') },
      ]}
      kicker={t(locale, 'attend.title')}
      title={<EventTitle event={event} locale={locale} />}
    >
      {await body(event, locale)}
    </PageHead>
  )
}

/** the one thing this visitor can do or needs to know now */
async function body(event: PublicEvent, locale: Locale): Promise<ReactNode> {
  const state = onlineState(event, new Date())
  if (state === null) return <Message locale={locale} event={event} text="register.cancelledEvent" />

  const session = await getSession()
  if (!session) {
    return (
      <div className="mt-8 max-w-[34rem]">
        <p className="text-[1.0625rem] leading-[1.8] text-on-dark">{t(locale, 'attend.signIn.body')}</p>
        <SignInBack locale={locale} eventId={event.id} />
      </div>
    )
  }

  const { registered, attended } = await myAttendance(event.id)
  if (!registered) return <Message locale={locale} event={event} text="attend.notRegistered" />

  const form = (start: 'confirm' | 'code' | 'already') => <AttendForm key={`${session.userId} ${event.id}`} locale={locale} eventId={event.id} start={start} />
  if (attended) return form('already')
  if (state === 'before') return <Message locale={locale} event={event} text="attend.before" />
  // a scan made during the event still counts just after it
  if (isPassFor(event.id, (await cookies()).get(PASS_COOKIE)?.value)) return form('confirm')
  return state === 'ended' ? <Message locale={locale} event={event} text="attend.over" /> : form('code')
}

function Message({ locale, event, text }: { locale: Locale; event: PublicEvent; text: StringKey }) {
  return (
    <div className="mt-8 max-w-[34rem]">
      <p className="text-[1.25rem] leading-[1.6] font-semibold text-white">{t(locale, text)}</p>
      <ArrowLink tone="dark" href={localePath(locale, `/events/${event.id}`)} className="mt-4">
        {t(locale, 'attend.toEvent')}
      </ArrowLink>
    </div>
  )
}
