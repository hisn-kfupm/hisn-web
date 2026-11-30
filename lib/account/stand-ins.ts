import type { CancelResult } from '@/lib/events/types'
import type { FieldErrors } from '@/lib/forms/types'
import type { Locale } from '@/lib/i18n/locale'

/*
  STAND-INS for the account page (dev-1 D1-16), until Abdullah's pull requests are on main:
  - saveProfile and ProfileInput: app/account/actions.ts and lib/profile/schema.ts (D2-6, #22)
  - useProfileGate: lib/profile/gate.tsx (D2-7, #24)
  - cancelAction: app/events/[id]/actions.ts (D2-11, #40)
  Each has the real one's signature. Once all three are on main, the account components import the
  real ones and this file is deleted. Its own file, not lib/events/actions-stub.ts or
  lib/profile/gate-stub.ts: D2-11 deletes those, and the account page must still build whichever
  pull request lands first.

  Nothing here saves anything: saveProfile and cancelAction answer as if they worked. useProfileGate
  never runs the action: the real one runs it once the profile step has saved a profile, and without
  that step nothing is ever saved (running it anyway would tell the person their details were saved).
*/

/** lib/profile/schema.ts's ProfileInput (D2-6), field for field */
export type ProfileInput = {
  full_name_ar: string
  major_code: string
  major_other?: string | null
  academic_level_code: string
  gender: 'male' | 'female'
  announcements_opt_in: boolean
  /** email language */
  locale: Locale
}

export const saveProfile: (input: ProfileInput) => Promise<{ ok: true } | { ok: false; errors: FieldErrors }> = async () => ({ ok: true })

export const cancelAction: (eventId: number) => Promise<CancelResult> = async () => 'cancelled'

export function useProfileGate(): (action: () => Promise<void>) => void {
  return () => {}
}
