'use client'
import { useState } from 'react'
import { CompleteProfile } from './CompleteProfile'
import { ProfileForm } from './ProfileForm'
import type { ProfileInput } from '@/lib/account/stand-ins'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

type Props = {
  locale: Locale
  /** profiles.email, or the session's when there is no profile yet */
  email: string
  /** the profile as saved, or null before the profile step */
  profile: ProfileInput | null
}

/**
 * The account's profile part (dev-1 D1-16): the form, or the profile step for someone who has no
 * profile yet. It stays mounted while the page refreshes after that step saves, so it can say the
 * details are saved (its status line is on the page before, so the change is read out), and the form
 * that takes the step's place moves focus to the name field rather than letting it drop to the page.
 * The page keys it by user, so the next person in the tab starts fresh.
 */
export function ProfileSection({ locale, email, profile }: Props) {
  const [completed, setCompleted] = useState(false)
  return (
    <>
      <p role="status" className="sr-only">
        {completed ? t(locale, 'account.saved') : ''}
      </p>
      {profile ? (
        <ProfileForm locale={locale} email={email} profile={profile} justCompleted={completed} />
      ) : (
        <CompleteProfile locale={locale} onSaved={() => setCompleted(true)} />
      )}
    </>
  )
}
