import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { connection } from 'next/server'
import { QrScreen } from '@/components/attendance/QrScreen'
import { PageHead } from '@/components/brand/PageHead'
import { EventTitle } from '@/components/EventTitle'
import { attendAddress } from '@/lib/attendance/online'
import { screenFor } from '@/lib/attendance/screen'
import { localeOf } from '@/lib/i18n/page-locale'
import { t } from '@/lib/i18n/t'

/*
  /[locale]/attend/screen?t=…: the private QR screen of an online event (A-26, spec §7.12), opened from the link the
  admin copies and shown on a shared screen. No sign-in: whoever has the link may show it. It names the event and
  nobody else, and is linked from nowhere.

  instant = false: everything here is read per request, so there is no static shell (as on /account). A bad link's real
  404 comes from proxy.ts (lib/routing/missing.ts); notFound() here is the fallback.
*/
export const instant = false

type Params = Promise<{ locale: string }>
type SearchParams = Promise<{ t?: string | string[] }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  // the address carries the token: strict-origin sends no path or query in any Referer
  return { title: t(await localeOf(params), 'attend.screen.title'), robots: { index: false, follow: false }, referrer: 'strict-origin' }
}

export default async function ScreenPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const locale = await localeOf(params)
  const { t: token } = await searchParams
  await connection()
  const found = typeof token === 'string' ? await screenFor(token, locale, new Date()) : null
  if (typeof token !== 'string' || !found) notFound()
  const { event, screen } = found
  return (
    <PageHead locale={locale} kicker={t(locale, 'attend.screen.title')} title={<EventTitle event={event} locale={locale} />}>
      <QrScreen key={token} locale={locale} token={token} initial={screen} address={attendAddress(event.id, locale)} />
    </PageHead>
  )
}
