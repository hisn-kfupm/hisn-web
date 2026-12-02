import { z } from 'zod'
import type { Locale } from '@/lib/i18n/locale'
import type { StringKey } from '@/lib/i18n/t'

/*
  Test data for D1-17 (dev-1): A-11's field and consent interfaces with the provisional fields of
  spec §7.7, for tests only, as docs/tasks/dev-1.md says ("Stub until A-11 merges"). Never imported by
  app code. The tests also use it in place of the real lib/talent/fields.ts once A-11 is on main, so
  the form is tested against a field list the tests control.
*/

export const FIELDS_VERSION = 'provisional-1'

export type TalentField = {
  key: string
  labelKey: StringKey
  exportHeader: string
  kind: 'text' | 'textarea' | 'year' | 'url' | 'tags'
  required: boolean
  rules?: { min?: number; max?: number; minItems?: number; maxItems?: number; itemMax?: number; host?: 'github.com' }
}

export const talentFields: TalentField[] = [
  { key: 'full_name_en', labelKey: 'talent.field.full_name_en', exportHeader: 'Name (English)', kind: 'text', required: true, rules: { min: 2, max: 100 } },
  { key: 'graduation_year', labelKey: 'talent.field.graduation_year', exportHeader: 'Graduation year', kind: 'year', required: true, rules: { min: 1980, max: 2035 } },
  { key: 'project_title', labelKey: 'talent.field.project_title', exportHeader: 'Project title', kind: 'text', required: true, rules: { min: 3, max: 120 } },
  { key: 'project_description', labelKey: 'talent.field.project_description', exportHeader: 'Project description', kind: 'textarea', required: true, rules: { min: 20, max: 1500 } },
  { key: 'skills', labelKey: 'talent.field.skills', exportHeader: 'Skills', kind: 'tags', required: true, rules: { minItems: 1, maxItems: 20, itemMax: 40 } },
  { key: 'cv_url', labelKey: 'talent.field.cv_url', exportHeader: 'CV / portfolio', kind: 'url', required: true },
  { key: 'github_url', labelKey: 'talent.field.github_url', exportHeader: 'GitHub', kind: 'url', required: false, rules: { host: 'github.com' } },
]

const error = (key: string) => ({ error: `talent.error.${key}` })
const https = (value: string) => URL.canParse(value) && new URL(value).protocol === 'https:'
const blankToUndefined = (value: unknown) => (value === '' || value === null ? undefined : value)

/** the provisional rules of spec §7.7; unknown keys are stripped */
export const talentAnswersSchema = z.object({
  full_name_en: z.string(error('full_name_en')).trim().min(2, error('full_name_en')).max(100, error('full_name_en')),
  graduation_year: z.coerce.number(error('graduation_year')).int(error('graduation_year')).min(1980, error('graduation_year')).max(2035, error('graduation_year')),
  project_title: z.string(error('project_title')).trim().min(3, error('project_title')).max(120, error('project_title')),
  project_description: z.string(error('project_description')).trim().min(20, error('project_description')).max(1500, error('project_description')),
  skills: z.array(z.string().trim().min(1, error('skills')).max(40, error('skills')), error('skills')).min(1, error('skills')).max(20, error('skills')),
  cv_url: z.string(error('cv_url')).trim().refine(https, error('cv_url')),
  github_url: z.preprocess(blankToUndefined, z.string().trim().refine((value) => https(value) && new URL(value).hostname === 'github.com', error('github_url')).optional()),
})

export const CONSENT_VERSION = 'v1'
export const consentIsFinal = true

/** stand-in text: each language's marker, in a paragraph */
export function consentHtml(locale: Locale): string {
  return `<p>${locale === 'ar' ? 'AR-CONSENT' : 'EN-CONSENT'}</p>`
}
