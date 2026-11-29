'use client'
import { useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Button } from '@/components/ui/Buttons'
import { useProfileGate } from '@/lib/account/stand-ins' // D2-7's useProfileGate (lib/profile/gate.tsx) once it is on main
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/**
 * The account page for someone signed in with no profile yet (dev-1 D1-16, spec §7.2: the account
 * is one of the actions that asks for it). It opens the profile step once as the page opens, and
 * once the profile is saved, reloads the page to show it. Closing the step leaves this note and a
 * button that opens it again.
 */
export function CompleteProfile({ locale, onSaved }: { locale: Locale; /** the profile step saved the profile */ onSaved?: () => void }) {
  const gate = useProfileGate()
  const router = useRouter()
  const asked = useRef(false)

  const ask = () =>
    gate(async () => {
      onSaved?.()
      router.refresh()
    })

  // once per visit to the page, not on every render: a re-render after the step closes must not reopen it
  useEffect(() => {
    if (asked.current) return
    asked.current = true
    ask()
  })

  return (
    <div className="max-w-2xl border-t-4 border-mint bg-white p-6 sm:p-8">
      <p className="text-[1.125rem] leading-[1.8] text-deep">{t(locale, 'account.noProfile')}</p>
      <Button onClick={ask} arrow className="mt-6">
        {t(locale, 'account.completeProfile')}
      </Button>
    </div>
  )
}
