import { Suspense } from 'react'
import type { Metadata } from 'next'
import { connection } from 'next/server'
import { Bdi } from '@/components/Bdi'
import { PageHead } from '@/components/brand/PageHead'
import { ConfirmPage } from '@/components/ConfirmPage'
import { confirmUnsubscribeForm, type UnsubscribeResult } from '@/app/unsubscribe/actions'
import { supabaseProdService } from '@/lib/db/prod'
import { normalizeEmail } from '@/lib/email/normalize'
import type { Locale } from '@/lib/i18n/locale'
import { localeOf } from '@/lib/i18n/page-locale'
import { t } from '@/lib/i18n/t'
import { verifyTokenDetailed } from '@/lib/tokens/sign'

/*
  /[locale]/unsubscribe?t=…, the unsubscribe link in announcement emails (dev-2 D2-13, spec §7.9, §10.2); the
  one-click header address (/api/unsubscribe) sends a browser here too, in Arabic. It names the address and shows
  one confirm button; nothing changes until the button posts (HR-5): this page performs no writes. The button's
  action (app/unsubscribe/actions.ts) comes back here with ?result=…, shown only when email_unsubscribes agrees.
  The email's language is the link's path; the token carries none.
*/

type Params = Promise<{ locale: string }>
type SearchParams = Promise<{ t?: string | string[]; result?: string | string[] }>

type View = { message: 'unsub.invalid' | 'unsub.already' | 'unsub.result.done' } | { token: string; email: string }

const one = (value: string | string[] | undefined) => (typeof value === 'string' ? value : undefined)

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  // The address carries the token: strict-origin sends no path or query in any Referer, and keeps the form's Origin
  // (no-referrer would make a plain form post's Origin "null", which Next refuses for a server action).
  return { title: t(await localeOf(params), 'unsub.page'), robots: { index: false }, referrer: 'strict-origin' }
}

export default async function UnsubscribePage({ params, searchParams }: { params: Params; searchParams: SearchParams }) {
  const locale = await localeOf(params)
  return (
    // the token is known only at request time
    <Suspense fallback={<PageHead locale={locale} title={t(locale, 'unsub.page')} />}>
      <UnsubscribeView locale={locale} searchParams={searchParams} />
    </Suspense>
  )
}

async function UnsubscribeView({ locale, searchParams }: { locale: Locale; searchParams: SearchParams }) {
  const query = await searchParams
  // the database is read per request, never while prerendering (as on the event page)
  await connection()
  const view = await viewFor(one(query.t), one(query.result) === 'done' ? 'done' : null)

  if ('message' in view) return <PageHead locale={locale} kicker={t(locale, 'unsub.page')} title={t(locale, view.message)} />

  return (
    <PageHead locale={locale} title={t(locale, 'unsub.page')}>
      <p className="mt-5 text-[1.0625rem] text-on-dark wrap-anywhere">
        <Bdi lang="en">{view.email}</Bdi>
      </p>
      <ConfirmPage
        title={t(locale, 'unsub.title')}
        body={<p>{t(locale, 'unsub.body')}</p>}
        confirmLabel={t(locale, 'unsub.confirm')}
        action={confirmUnsubscribeForm}
        hidden={{ t: view.token, locale }}
      />
    </PageHead>
  )
}

/**
 * What the link shows, read with the service key and never written: the confirm step while the address is not
 * unsubscribed; otherwise "already" (the link opened again), or "done" when the button's result in the address
 * agrees.
 */
async function viewFor(token: string | undefined, result: Extract<UnsubscribeResult, 'done'> | null): Promise<View> {
  const verified = token ? verifyTokenDetailed(token, 'unsub') : null
  if (!token || !verified?.ok) return { message: 'unsub.invalid' }
  const email = normalizeEmail(verified.sub)

  const { data, error } = await supabaseProdService().from('email_unsubscribes').select('email').eq('email', email).maybeSingle()
  if (error) throw error
  if (data) return { message: result === 'done' ? 'unsub.result.done' : 'unsub.already' }
  return { token, email }
}
