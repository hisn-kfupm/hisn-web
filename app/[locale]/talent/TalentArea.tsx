import { connection } from 'next/server'
import { LinkButton } from '@/components/ui/Buttons'
import { loadProfileAndTalent } from '@/lib/account/queries'
import { getSession } from '@/lib/auth/session'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { t } from '@/lib/i18n/t'
import { consentHtml } from '@/lib/talent/consent'
import { TalentJoin } from './TalentJoin'

/**
 * The visitor's own part of /talent (A-28, spec §7.7), read through their own session. While the form is open: signed
 * out, a sign-in link that comes back here; signed in, the form, their status, or "opens after you attend an event".
 * While it is closed: nothing, except for someone who already sent it, who can still withdraw. The page renders it
 * inside <Suspense>, so the explanation above stays prerendered. Keyed by user: Next keeps pages alive in the tab, and
 * what one person typed must never show for the next (P-1).
 */
export async function TalentArea({ locale, open }: { locale: Locale; open: boolean }) {
  await connection()
  const session = await getSession()
  if (!session) {
    if (!open) return null
    return (
      <div className="max-w-2xl border-t-4 border-mint bg-white p-6 sm:p-8">
        <p className="text-[1.125rem] leading-[1.8] text-deep">{t(locale, 'talent.signIn.body')}</p>
        <LinkButton href={`${localePath(locale, '/sign-in')}?returnTo=${localePath(locale, '/talent')}`} arrow className="mt-6">
          {t(locale, 'talent.signIn')}
        </LinkButton>
      </div>
    )
  }

  const { profile, talent, attended } = await loadProfileAndTalent(session.userId)
  if (!open && !talent?.submitted_at) return null
  // on /en the English translation, then the binding Arabic text (spec §7.7)
  const consent = { text: consentHtml(locale), binding: locale === 'en' ? consentHtml('ar') : null }
  const shown = profile && {
    email: profile.email,
    full_name_ar: profile.full_name_ar,
    major_code: profile.major_code,
    major_other: profile.major_other,
    academic_level_code: profile.academic_level_code,
    gender: profile.gender,
    announcements_opt_in: profile.announcements_opt_in,
  }
  const join = <TalentJoin key={session.userId} locale={locale} open={open} attended={attended} consent={consent} profile={shown} log={talent} />
  if (open) return join
  // closed, it is not inside the joining section
  return (
    <div className="bg-page py-14 lg:py-20">
      <div className="wrap">{join}</div>
    </div>
  )
}
