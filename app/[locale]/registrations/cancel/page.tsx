import { Suspense } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { PageHead } from '@/components/brand/PageHead'
import { ConfirmPage } from '@/components/ConfirmPage'
import { confirmCancelForm, type CancelByTokenResult } from '@/app/registrations/cancel/actions'
import { supabaseProdService } from '@/lib/db/prod'
import { PUBLIC_EVENT_COLUMNS, toPublicEvent } from '@/lib/events/queries'
import type { PublicEvent } from '@/lib/events/types'
import type { Locale } from '@/lib/i18n/locale'
import { localeOf } from '@/lib/i18n/page-locale'
import { t, type StringKey } from '@/lib/i18n/t'
import { formatRiyadh, formatRiyadhTimeRange } from '@/lib/time/riyadh'
import { verifyTokenDetailed } from '@/lib/tokens/sign'

/*
  /[locale]/registrations/cancel?t=…, the cancel link in the confirmation, promotion and waitlist emails (dev-2
  D2-12, spec §7.5, §7.9). It says what will be cancelled and shows one confirm button; nothing changes until the
  button posts (HR-5): this page performs no writes, and the link's token is read only. The button's action
  (app/registrations/cancel/actions.ts) comes back here with ?result=…, which is shown only when the registration
  agrees with it. The email's language is the link's path; the token carries none.
*/

type Params = Promise<{ locale: string }>
type SearchParams = Promise<{ t?: string | string[]; result?: string | string[] }>

/** a message the page can end on: the link's state when opened, or the button's result */
type Message = 'cancel.invalid' | 'cancel.started' | `cancel.result.${CancelByTokenResult}` | 'register.note.cancelled'

type View =
  | { message: Message }
  | { token: string; waitlist: boolean; event: PublicEvent }

const RESULTS: readonly string[] = ['cancelled', 'already', 'started', 'invalid'] satisfies CancelByTokenResult[]

const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined)

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  // The address carries the token: strict-origin sends no path or query in any Referer. Not no-referrer: that
  // also turns a plain form post's Origin into "null", which Next refuses for a server action, and the confirm
  // form posts that way when it is tapped before the page's scripts load.
  return { title: t(await localeOf(params), 'register.cancel'), robots: { index: false }, referrer: 'strict-origin' }
}

export default async function CancelPage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const locale = await localeOf(params)
  return (
    // the token is known only at request time
    <Suspense fallback={<PageHead locale={locale} title={t(locale, 'register.cancel')} />}>
      <CancelView locale={locale} searchParams={searchParams} />
    </Suspense>
  )
}

async function CancelView({ locale, searchParams }: { locale: Locale; searchParams: SearchParams }) {
  const query = await searchParams
  // the registration and "now" are read per request, never while prerendering (as on the event page)
  await connection()
  const result = one(query.result)
  const view = await viewFor(one(query.t), result !== undefined && RESULTS.includes(result) ? (result as CancelByTokenResult) : null)

  if ('message' in view) {
    return <PageHead locale={locale} kicker={t(locale, 'register.cancel')} title={t(locale, view.message satisfies StringKey)} />
  }

  const { event, waitlist, token } = view
  const confirm = waitlist ? 'leave' : 'cancel'
  const title = locale === 'en' && event.titleEn !== null ? { text: event.titleEn, lang: 'en' } : { text: event.title, lang: 'ar' }
  return (
    <PageHead
      locale={locale}
      size="title"
      kicker={t(locale, waitlist ? 'cancel.waitlist' : 'cancel.registration')}
      // STUB until D1-8 (eventText) merges: English falls back to the Arabic title (title_en ?? title), marked as Arabic
      title={title.lang === locale ? title.text : <span lang="ar" dir="rtl">{title.text}</span>}
    >
      <p className="mt-5 text-[1.0625rem] text-on-dark">
        {t(locale, 'event.weekdayDate', { weekday: formatRiyadh(event.startsAt, 'weekday', locale), date: formatRiyadh(event.startsAt, 'date', locale) })}
        <span aria-hidden="true" className="mx-2 text-mint/60">■</span>
        {formatRiyadhTimeRange(event.startsAt, event.endsAt, locale)} {t(locale, 'event.riyadhTime')}
      </p>
      <ConfirmPage
        title={t(locale, `register.confirm.${confirm}.title`)}
        body={<p>{t(locale, `register.confirm.${confirm}.body`)}</p>}
        confirmLabel={t(locale, `register.confirm.${confirm}.yes`)}
        action={confirmCancelForm}
        hidden={{ t: token, locale }}
      />
    </PageHead>
  )
}

/**
 * A message for the link's state: the button's result when the address carries the one that matches it (after
 * the button), otherwise the state itself (the link as opened).
 * - done: the registration is no longer active.
 * - stale: it is active again, registered anew after this link's email; the link can't touch it (the button
 *   would answer 'already'), so the page says the link no longer works and where to cancel instead.
 * - eventCancelled: the event itself is cancelled; the event page offers no cancel button then, nor does this.
 */
function ended(state: 'invalid' | 'started' | 'done' | 'stale' | 'eventCancelled', result: CancelByTokenResult | null): View {
  switch (state) {
    case 'invalid':
      return { message: result === 'invalid' ? 'cancel.result.invalid' : 'cancel.invalid' }
    case 'started':
      return { message: result === 'started' ? 'cancel.result.started' : 'cancel.started' }
    case 'done':
      return { message: result === 'cancelled' ? 'cancel.result.cancelled' : 'cancel.result.already' }
    case 'stale':
      return { message: 'cancel.invalid' }
    case 'eventCancelled':
      return { message: 'register.note.cancelled' }
  }
}

const ACTIVE = new Set(['registered', 'waitlisted'])

/**
 * What the link shows, read with the service key and never written. The confirm step while the registration it
 * names is active at the link's version and its event is neither cancelled nor started; otherwise the message for
 * what the button would answer (confirmCancelByToken), so a result in the address is shown only when it agrees.
 */
async function viewFor(token: string | undefined, result: CancelByTokenResult | null): Promise<View> {
  const verified = token ? verifyTokenDetailed(token, 'cancel') : null
  if (!token || !verified || (!verified.ok && verified.reason === 'invalid')) return ended('invalid', result)
  if (!verified.ok) return ended('started', result)
  // a cancel token's sub is a registration id
  const id = /^[1-9]\d*$/.test(verified.sub) ? Number(verified.sub) : NaN
  if (!Number.isSafeInteger(id)) return ended('invalid', result)

  const { data: row, error } = await supabaseProdService()
    .from('registrations')
    .select(`status, registration_version, events(${PUBLIC_EVENT_COLUMNS},title_en,description_en)`)
    .eq('id', id)
    .maybeSingle()
  if (error) throw error
  if (row === null || !ACTIVE.has(row.status)) return ended('done', result)
  if (row.registration_version !== verified.ver) return ended('stale', result)

  // one event per registration (a many-to-one embed); the untyped client calls it an array
  const event = toPublicEvent(row.events as unknown as Record<string, unknown>)
  if (event.status === 'cancelled') return ended('eventCancelled', result)
  if (Date.parse(event.startsAt) <= Date.now()) return ended('started', result)
  return { token, waitlist: row.status === 'waitlisted', event }
}
