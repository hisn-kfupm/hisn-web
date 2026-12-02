import { z } from 'zod'
import type { FieldErrors } from '@/lib/forms/types'
import type { Locale } from '@/lib/i18n/locale'
import type { StringKey } from '@/lib/i18n/t'

/*
  STAND-INS for A-11 (Abdulaziz) until it is on main. Same names and signatures as:
  - lib/talent/fields.ts: FIELDS_VERSION, TalentField, talentFields, talentAnswersSchema
  - lib/talent/consent.ts: CONSENT_VERSION, consentIsFinal, consentHtml
  - lib/config/flags.ts: TALENT_FORM_OPEN
  - app/talent/actions.ts: submitTalent, withdrawTalent
  Once A-11 is on main, the talent page imports the real ones and this file is deleted.

  While these are in use the form stays closed, exactly as before D1-17: the fields and the consent
  text are A-11's, so there are none here, consentIsFinal is false, and TALENT_FORM_OPEN is false
  (HR-8). The actions answer 'closed' and touch no talent data (HR-1: only app/talent/actions.ts
  imports lib/db/talent).
*/

export const FIELDS_VERSION = 'stand-in'

export type TalentField = {
  key: string
  labelKey: StringKey
  /** English column header for export-talent */
  exportHeader: string
  kind: 'text' | 'textarea' | 'year' | 'url' | 'tags'
  required: boolean
  rules?: { min?: number; max?: number; minItems?: number; maxItems?: number; itemMax?: number; host?: 'github.com' }
}

export const talentFields: TalentField[] = []

export const talentAnswersSchema: z.ZodType<Record<string, unknown>> = z.object({})

export const CONSENT_VERSION = 'v1'

/** no consent text yet: content/talent-consent/v1.ar.md and v1.en.md come with A-11 */
export const consentIsFinal: boolean = false

export const consentHtml: (locale: Locale) => string = () => ''

/** HR-8: the form never opens without the final consent text in both languages */
export const TALENT_FORM_OPEN: boolean = false

export type SubmitTalentResult = { ok: true } | { ok: false; reason: 'closed' | 'needs_profile' | 'invalid' | 'failed'; errors?: FieldErrors }

export const submitTalent: (answers: unknown, consent: boolean, locale: Locale) => Promise<SubmitTalentResult> = async () => ({ ok: false, reason: 'closed' })

export const withdrawTalent: () => Promise<{ ok: boolean }> = async () => ({ ok: false })
