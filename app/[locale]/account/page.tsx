import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { connection } from 'next/server'
import { MyEvents } from '@/components/account/MyEvents'
import { ProfileSection } from '@/components/account/ProfileSection'
import { TalentStatus } from '@/components/account/TalentStatus'
import { PageHead } from '@/components/brand/PageHead'
import { SectionHead } from '@/components/brand/SectionHead'
import { accountEvents, accountEventView } from '@/lib/account/my-events'
import { loadAccount, withCheckInQrs, withWaitlistPositions, type AccountProfile } from '@/lib/account/queries'
import type { ProfileInput } from '@/lib/profile/schema'
import { getSession } from '@/lib/auth/session'
import { alternatesFor } from '@/lib/i18n/alternates'
import { localePath } from '@/lib/i18n/paths'
import { localeOf } from '@/lib/i18n/page-locale'
import { t } from '@/lib/i18n/t'

/*
  /account (dev-1 D1-16, spec §7.8): the person's events, profile and talent status, in Arabic and
  English. Everything here is the visitor's own, read per request, so there is no static shell:
  instant = false lets the page block on the server, which keeps the sign-in redirect a real one with
  nothing rendered first (the admin pages do the same; Next docs: Authentication with Cache
  Components).

  Next keeps recent pages alive in the tab, and a page that is shown again keeps its client state. So
  the parts that hold the person's own state (the form, the list's removed rows and notices) are keyed
  by user: if someone else signs in on the same tab, they start fresh instead of showing, or saving,
  what the last person typed (P-1; Next docs: Preserving UI state, "State and authentication").
*/
export const instant = false

type Params = Promise<{ locale: string }>

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const locale = await localeOf(params)
  return { title: t(locale, 'auth.account'), robots: { index: false }, alternates: alternatesFor('/account', locale) }
}

export default async function AccountPage({ params }: { params: Params }) {
  const locale = await localeOf(params)
  await connection()
  const session = await getSession()
  if (!session) redirect(`${localePath(locale, '/sign-in')}?returnTo=${localePath(locale, '/account')}`)

  const account = await loadAccount(session.userId)
  // "now" for this request (after connection(), so never part of a prerender)
  const now = new Date()
  const lists = accountEvents(account.registrations, now.getTime())
  const upcoming = (await withCheckInQrs(await withWaitlistPositions(lists.upcoming))).map((item) => accountEventView(item, locale))
  const past = lists.past.map((item) => accountEventView(item, locale))

  return (
    <>
      <PageHead locale={locale} crumbs={[{ href: localePath(locale, '/'), label: t(locale, 'crumbs.home') }, { label: t(locale, 'auth.account') }]} title={t(locale, 'auth.account')} />

      <section aria-labelledby="account-events" className="bg-page py-14 lg:py-20">
        <div className="wrap">
          <SectionHead locale={locale} number={1} id="account-events" title={t(locale, 'account.events.title')} />
          <MyEvents key={session.userId} locale={locale} upcoming={upcoming} past={past} />
        </div>
      </section>

      <section aria-labelledby="account-profile" className="bg-box py-14 lg:py-20">
        <div className="wrap">
          <SectionHead locale={locale} number={2} id="account-profile" title={t(locale, 'account.profile.title')} />
          <ProfileSection key={session.userId} locale={locale} email={account.profile?.email ?? session.email} profile={account.profile ? profileInput(account.profile) : null} />
        </div>
      </section>

      <section aria-labelledby="account-talent" className="bg-page py-14 lg:py-20">
        <div className="wrap">
          <SectionHead locale={locale} number={3} id="account-talent" title={t(locale, 'nav.talent')} />
          <TalentStatus locale={locale} log={account.talent} />
        </div>
      </section>
    </>
  )
}

/** the profile's editable fields, without the email (the form shows that apart, as text) */
function profileInput(profile: AccountProfile): ProfileInput {
  const { full_name_ar, major_code, major_other, academic_level_code, gender, announcements_opt_in, locale } = profile
  return { full_name_ar, major_code, major_other, academic_level_code, gender, announcements_opt_in, locale }
}
