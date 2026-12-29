import Link from 'next/link'
import { connection } from 'next/server'
import { LogIn } from 'lucide-react'
import { AccountMenu } from '@/components/AccountMenu'
import { Icon } from '@/components/ui/Icon'
import { buttonClass } from '@/components/ui/button'
import { requestSession } from '@/lib/auth/request-session'
import type { Locale } from '@/lib/i18n/locale'
import { localePath } from '@/lib/i18n/paths'
import { t } from '@/lib/i18n/t'

/*
  The header's sign-in / account entry (dev-1 D1-5, spec §6.3). It stays on one line, and below
  22.5rem the sign-in button becomes its icon, with its label kept for screen readers.
*/

/** signed out: the sign-in button */
export function SignInLink({ locale }: { locale: Locale }) {
  return (
    <Link href={localePath(locale, '/sign-in')} className={buttonClass({ variant: 'secondary', tone: 'dark', size: 'sm', className: 'whitespace-nowrap max-[22.5rem]:size-[44px] max-[22.5rem]:min-h-0 max-[22.5rem]:p-0' })}>
      <Icon icon={LogIn} size={18} mirror className="hidden max-[22.5rem]:block" />
      <span className="max-[22.5rem]:sr-only">{t(locale, 'auth.signIn')}</span>
    </Link>
  )
}

/** the entry for a known session: the account menu when signed in, else the sign-in button */
export function SessionEntry({ locale, session }: { locale: Locale; session: { email: string } | null }) {
  if (!session) return <SignInLink locale={locale} />
  return <AccountMenu locale={locale} email={session.email} labels={{ account: t(locale, 'auth.account'), menu: t(locale, 'auth.accountMenu'), signOut: t(locale, 'auth.signOut') }} />
}

/**
 * The visitor's own entry, from their session (D2-4). It belongs to the request, so the header
 * renders it inside <Suspense> with the sign-in button as the fallback: the prerendered page shows
 * sign-in, and a signed-in visitor's account menu streams in. connection() first, so a prerender
 * (CI's build has no server settings) never reaches the session client.
 */
export async function AuthEntry({ locale }: { locale: Locale }) {
  await connection()
  return <SessionEntry locale={locale} session={await requestSession()} />
}
