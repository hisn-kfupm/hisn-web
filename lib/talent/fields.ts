import { z } from 'zod'
import { latinDigits } from '@/lib/i18n/number'
import type { StringKey } from '@/lib/i18n/t'

/*
  The talent form's sections and questions (A-11, spec §7.7), in the form's order. This one list drives the form (A-28),
  the server's checks and the export's columns (A-12). The wording, options and codes come from the owner's list in
  docs/tasks/abdulaziz.md (A-11), and tests/unit/talent-fields.test.ts compares the two.

  Never add a question about what the profile holds: email, Arabic name, major, level or gender (HR-2). Also used in the
  browser: nothing server-only here.
*/

/** stored with every submission; change it whenever a question or an option changes */
export const FIELDS_VERSION = 'final-2'

export type Branch = 'student' | 'graduate' // graduate = graduates and employees
export type TalentOption = { code: string; labelKey: StringKey; exportLabel: string } // codes append-only after launch
export type TalentField = {
  key: string
  labelKey: StringKey
  hintKey?: StringKey
  exportHeader: string
  kind: 'text' | 'textarea' | 'number' | 'date' | 'url' | 'single' | 'multi' | 'scale'
  required: boolean
  options?: TalentOption[]
  /** single and multi: the option OTHER adds free text, stored under otherKey(key) */
  allowOther?: boolean
  /** asked, and required as `required` says, only when another question has one of these answers; otherwise dropped */
  onlyWhen?: { field: string; codes: string[] }
  /** single only; without it, radio buttons */
  control?: 'dropdown'
  rules?: {
    min?: number; max?: number; minLength?: number; maxLength?: number; minItems?: number; maxItems?: number; pattern?: RegExp
    /** the most allowed for each choice of another field; for a choice that isn't listed, this answer is dropped */
    maxByField?: { field: string; max: Record<string, number> }
  }
}
export type TalentSection = { key: string; titleKey: StringKey; descriptionKey?: StringKey; branch?: Branch; fields: TalentField[] }

export const OTHER_CODE = 'OTHER'

/** where an "other" answer's text is stored: `heard_from` → `heard_from_other` */
export const otherKey = (key: string) => `${key}_other`

const SHORT = 200
const LONG = 1500

/** [code, export label]; the strings are talent.option.<labels>.<code> */
const options = (labels: string, list: [string, string][]): TalentOption[] =>
  list.map(([code, exportLabel]) => ({ code, labelKey: `talent.option.${labels}.${code}` as StringKey, exportLabel }))

type Settings = Partial<Omit<TalentField, 'key' | 'labelKey' | 'exportHeader' | 'kind' | 'hintKey'>> & { hint?: true }

/** a required question, unless told otherwise; `hint` when talent.field.<key>.hint exists */
function field(kind: TalentField['kind'], key: string, exportHeader: string, { hint, ...settings }: Settings = {}): TalentField {
  return {
    key,
    labelKey: `talent.field.${key}.label` as StringKey,
    ...(hint && { hintKey: `talent.field.${key}.hint` as StringKey }),
    exportHeader,
    kind,
    required: true,
    ...settings,
  }
}

const short = { rules: { maxLength: SHORT } }
const long = { rules: { maxLength: LONG } }
const optional = { required: false }

const CITIES: [string, string][] = [
  ['RIYADH', 'Riyadh'], ['JEDDAH', 'Jeddah'], ['MAKKAH', 'Makkah'], ['MADINAH', 'Madinah'], ['DAMMAM', 'Dammam'], ['KHOBAR', 'Khobar'],
  ['DHAHRAN', 'Dhahran'], ['AL_AHSA', 'Al-Ahsa'], ['JUBAIL', 'Jubail'], ['QATIF', 'Qatif'], ['HAFAR_AL_BATIN', 'Hafar Al-Batin'],
  ['AL_KHARJ', 'Al-Kharj'], ['TAIF', 'Taif'], ['YANBU', 'Yanbu'], ['TABUK', 'Tabuk'], ['ABHA', 'Abha'],
  ['KHAMIS_MUSHAIT', 'Khamis Mushait'], ['QASSIM', 'Qassim'], ['HAIL', 'Hail'], ['JAZAN', 'Jazan'], ['NAJRAN', 'Najran'],
  ['AL_BAHA', 'Al-Baha'], ['AL_JOUF', 'Al-Jouf'], ['ARAR', 'Arar'],
]

/** 2032 down to 2000: each year is its own label */
const YEARS = Array.from({ length: 33 }, (_, i) => String(2032 - i)).map((year): [string, string] => [year, year])

export const talentSections: TalentSection[] = [
  {
    key: 'personal',
    titleKey: 'talent.section.personal.title',
    fields: [
      field('text', 'full_name_en', 'Full name (English)', { rules: { minLength: 2, maxLength: 100 } }),
      field('single', 'nationality', 'Nationality', { hint: true, options: options('nationality', [
        ['SAUDI', 'Saudi'], ['NON_SAUDI', 'Non-Saudi'],
      ]) }),
      // compared after Arabic digits are converted
      field('text', 'phone', 'Mobile', { hint: true, rules: { pattern: /^(?:05[0-9]{8}|\+[0-9]{8,15})$/ } }),
      field('single', 'city', 'City of residence', { control: 'dropdown', options: options('city', [
        ...CITIES,
        ['OTHER_KSA', 'Other city in Saudi Arabia'], ['ABROAD', 'Outside Saudi Arabia'],
      ]) }),
      field('text', 'city_other', 'City name (if other or abroad)', { onlyWhen: { field: 'city', codes: ['OTHER_KSA', 'ABROAD'] }, ...short }),
      field('single', 'heard_from', 'How they heard about the database', { allowOther: true, options: options('heard_from', [
        ['HISN_ACCOUNTS', "Hisn's accounts"], ['HISN_EVENT', 'At a Hisn event'], ['FRIEND', 'Friend or colleague'],
        ['UNI_OR_WORK', 'University or employer'], ['OTHER', 'Other'],
      ]) }),
    ],
  },
  {
    key: 'status',
    titleKey: 'talent.section.status.title',
    fields: [
      field('single', 'status', 'Current status', { options: options('status', [
        ['STUDENT_UG', "Diploma or bachelor's student"], ['STUDENT_PG', 'Postgraduate student'],
        ['GRAD_SEEKING', 'Graduate seeking an opportunity'], ['EMPLOYED', 'Employed'], ['SELF_EMPLOYED', 'Business owner or freelancer'],
        ['RETIRED', 'Retired'],
      ]) }),
    ],
  },
  {
    key: 'student',
    titleKey: 'talent.section.student.title',
    branch: 'student',
    fields: [
      field('single', 'training_done', 'Training completed', { options: options('training_done', [
        ['NO_SEEKING', 'No, seeking training'], ['DONE', 'Yes, completed'], ['NOT_IN_PLAN', 'Not part of my study plan'],
      ]) }),
      field('single', 'training_start', 'Training start', { control: 'dropdown', options: options('training_start', [
        ['SPRING_2027', 'Spring 2027'], ['SUMMER_2027', 'Summer 2027'], ['FALL_2027', 'Fall 2027'], ['SPRING_2028', 'Spring 2028'],
        ['SUMMER_2028', 'Summer 2028'], ['FALL_2028_PLUS', 'Fall 2028 or later'], ['NOT_SEEKING', 'Not seeking training'],
      ]) }),
    ],
  },
  {
    key: 'graduate',
    titleKey: 'talent.section.graduate.title',
    branch: 'graduate',
    fields: [
      field('text', 'job_title', 'Current or last job title', { hint: true, ...short }),
      field('text', 'employer', 'Current or last employer', { hint: true, ...short }),
      field('single', 'employer_sector', 'Employer sector', { options: options('employer_sector', [
        ['DEFENSE_COMPANY', 'Defense industry company'], ['MILITARY_SECURITY', 'Military or security body'],
        ['OTHER_GOV', 'Other government body'], ['OTHER_COMPANY', 'Company in another sector'],
        ['ACADEMIC_RESEARCH', 'Academic or research body'], ['NONE', 'None'],
      ]) }),
      field('single', 'career_level', 'Career level', { options: options('career_level', [
        ['FRESH', 'Fresh graduate'], ['JUNIOR', 'Junior'], ['MID', 'Mid-level'], ['SENIOR', 'Senior / Expert'], ['MANAGER', 'Manager or above'],
      ]) }),
    ],
  },
  {
    key: 'education',
    titleKey: 'talent.section.education.title',
    descriptionKey: 'talent.section.education.description',
    fields: [
      field('single', 'university', 'University', { control: 'dropdown', options: options('university', [
        ['KFUPM', 'King Fahd University of Petroleum and Minerals'], ['KSU', 'King Saud University'], ['KAU', 'King Abdulaziz University'],
        ['KAUST', 'King Abdullah University of Science and Technology'], ['IAU', 'Imam Abdulrahman Bin Faisal University'],
        ['IMSIU', 'Imam Mohammad Ibn Saud Islamic University'], ['PNU', 'Princess Nourah bint Abdulrahman University'],
        ['PSAU', 'Prince Sattam bin Abdulaziz University'], ['KFU', 'King Faisal University'], ['QU', 'Qassim University'],
        ['UQU', 'Umm Al-Qura University'], ['TAIBAH', 'Taibah University'], ['KKU', 'King Khalid University'], ['TAIF', 'Taif University'],
        ['UJ', 'University of Jeddah'], ['UT', 'University of Tabuk'], ['UOH', 'University of Hail'], ['JAZANU', 'Jazan University'],
        ['NU', 'Najran University'], ['BU', 'Al-Baha University'], ['JOUF', 'Jouf University'], ['NBU', 'Northern Border University'],
        ['UHB', 'University of Hafr Al Batin'], ['MU', 'Majmaah University'], ['SU', 'Shaqra University'], ['UB', 'University of Bisha'],
        ['SEU', 'Saudi Electronic University'], ['PSU', 'Prince Sultan University'], ['ALFAISAL', 'Alfaisal University'],
        ['PMU', 'Prince Mohammad Bin Fahd University'], ['EFFAT', 'Effat University'], ['DAH', 'Dar Al-Hekma University'],
        ['TVTC', 'Technical colleges and institutes'], ['RCJY', 'Royal Commission colleges in Jubail and Yanbu'],
        ['ABROAD', 'University outside Saudi Arabia'], ['OTHER', 'Other'],
      ]) }),
      field('text', 'university_other', 'University name (if other or abroad)', { onlyWhen: { field: 'university', codes: ['ABROAD', 'OTHER'] }, ...short }),
      field('text', 'major_exact', 'Exact major name', { hint: true, ...short }),
      field('single', 'graduation_year', 'Graduation year', { control: 'dropdown', options: options('graduation_year', [
        ...YEARS,
        ['BEFORE_2000', 'Before 2000'],
      ]) }),
      field('single', 'gpa_scale', 'GPA scale', { hint: true, options: options('gpa_scale', [
        ['4', '4'], ['5', '5'], ['100', '100'], ['NA', 'Not applicable'],
      ]) }),
      // NA is not in the list, so a GPA sent with it is dropped
      field('number', 'gpa', 'GPA', { hint: true, ...optional, rules: { min: 0, maxByField: { field: 'gpa_scale', max: { '4': 4, '5': 5, '100': 100 } } } }),
    ],
  },
  {
    key: 'experience',
    titleKey: 'talent.section.experience.title',
    fields: [
      field('single', 'experience_years', 'Years of experience', { hint: true, options: options('experience_years', [
        ['NONE', 'None'], ['LT_1', 'Less than 1 year'], ['Y1_3', '1 to 3 years'], ['Y3_5', '3 to 5 years'], ['Y5_10', '5 to 10 years'],
        ['GT_10', 'More than 10 years'],
      ]) }),
      field('single', 'defense_experience', 'Defense or military experience', { options: options('defense_experience', [
        ['NONE', 'None'], ['TRAINING', 'Training only'], ['WORK_LT_3', 'Work, less than 3 years'], ['WORK_3_PLUS', 'Work, 3 years or more'],
      ]) }),
      field('multi', 'skills', 'Strongest skills', { hint: true, rules: { maxItems: 5 }, options: options('skills', [
        ['ELECTRONICS', 'Circuit design and electronics'], ['EMBEDDED', 'Embedded systems'], ['RF_RADAR', 'Communications, RF and radar'],
        ['SENSING_DSP', 'Sensing and signal processing'], ['CONTROL', 'Control and automation'],
        ['MECH_DESIGN', 'Mechanical design and simulation'], ['MANUFACTURING', 'Manufacturing and quality'],
        ['AVIATION', 'Aviation and air systems'], ['MRO', 'Maintenance, repair and overhaul (MRO)'], ['MATERIALS', 'Materials and chemistry'],
        ['SOFTWARE', 'Programming and software development'], ['AI_DATA', 'AI and data analysis'], ['CYBER', 'Cybersecurity'],
        ['NETWORKS', 'Networks and IT infrastructure'], ['GIS', 'Geographic information systems'], ['SYSTEMS_ENG', 'Systems engineering'],
        ['PROJECT_MGMT', 'Project management'], ['SUPPLY', 'Supply chain and procurement'], ['FINANCE', 'Finance and accounting'],
        ['LEGAL', 'Legal affairs and contracts'], ['HR', 'Human resources'], ['MARKETING', 'Marketing and content creation'],
        ['TRANSLATION', 'Translation'],
      ]) }),
      field('text', 'tools', 'Software and tools', { hint: true, ...short }),
      field('text', 'certifications', 'Professional certifications', { hint: true, ...optional, ...short }),
      field('single', 'english_level', 'English level', { options: options('english_level', [
        ['BEGINNER', 'Beginner'], ['INTERMEDIATE', 'Intermediate'], ['ADVANCED', 'Advanced'], ['FLUENT', 'Fluent'],
      ]) }),
      field('single', 'english_test', 'English test', { options: options('english_test', [
        ['NONE', 'No test'], ['IELTS', 'IELTS'], ['TOEFL', 'TOEFL'], ['STEP', 'STEP'], ['OTHER', 'Other test'],
      ]) }),
      field('number', 'english_score', 'English test score', { hint: true, ...optional, rules: { min: 0 } }),
      field('text', 'other_languages', 'Other languages', { hint: true, ...optional, ...short }),
      field('textarea', 'experience_summary', 'Main experience', { hint: true, ...long }),
      field('textarea', 'top_project', 'Main project', { hint: true, ...optional, ...long }),
    ],
  },
  {
    key: 'interests',
    titleKey: 'talent.section.interests.title',
    fields: [
      field('multi', 'opportunity_types', 'Opportunities sought', { hint: true, allowOther: true, options: options('opportunity_types', [
        ['FULL_TIME', 'Full time'], ['PART_TIME', 'Part time'], ['INTERNSHIP', 'Internship'], ['COOP', 'Co-op'], ['RESEARCH', 'Research'],
        ['OTHER', 'Other'],
      ]) }),
      field('multi', 'sector_interests', 'Sector interests', { hint: true, rules: { maxItems: 3 }, options: options('sector_interests', [
        ['UNMANNED', 'Unmanned and autonomous systems'], ['ELECTRONICS_RADAR', 'Defense electronics and radar'], ['AEROSPACE', 'Aerospace'],
        ['LAND', 'Land systems'], ['NAVAL', 'Naval systems'], ['CYBER', 'Cybersecurity'], ['SOFTWARE_AI', 'Software and AI'],
        ['COMMS', 'Communications'], ['MRO', 'Maintenance, repair and overhaul'], ['SUPPLY', 'Logistics and supply chain'],
        ['MANUFACTURING', 'Manufacturing and materials'], ['BUSINESS', 'Business and management'], ['RND', 'Research and development'],
      ]) }),
      field('multi', 'employer_types', 'Preferred employers', { options: options('employer_types', [
        ['GOVERNMENT', 'Government bodies'], ['NATIONAL', 'National companies'], ['GLOBAL', 'Global companies'], ['STARTUP', 'Startups'],
        ['RESEARCH', 'Research and academic bodies'], ['NO_PREFERENCE', 'No preference'],
      ]) }),
      field('single', 'work_start', 'Can start work', { hint: true, options: options('work_start', [
        ['NOW', 'Immediately'], ['M1', 'Within a month'], ['M3', 'Within 3 months'], ['M6', 'Within 6 months'],
        ['GT_M6', 'After more than 6 months'], ['NOT_SEEKING', 'Not looking for a job now'],
      ]) }),
      field('multi', 'work_cities', 'Cities they accept', { hint: true, options: [
        ...options('work_cities', [['ANY', 'Any city in Saudi Arabia']]),
        ...options('city', CITIES),
      ] }),
      field('textarea', 'career_goal', 'Career goal', { hint: true, ...optional, ...long }),
    ],
  },
  {
    key: 'links',
    titleKey: 'talent.section.links.title',
    fields: [
      field('url', 'linkedin', 'LinkedIn', { hint: true, rules: { maxLength: SHORT, pattern: /^https:\/\/(?:[a-z0-9-]+\.)*linkedin\.com(?:[/?#]|$)/i } }),
      field('url', 'portfolio', 'Portfolio', { hint: true, ...optional, ...short }),
    ],
  },
]

/** the question that picks the branch */
export const BRANCH_FIELD: string = 'status'
const STUDENT_STATUSES = ['STUDENT_UG', 'STUDENT_PG']
const statusField = talentSections.flatMap((section) => section.fields).find((f) => f.key === BRANCH_FIELD)!

type Answers = Record<string, unknown>

const hasOption = (f: TalentField, code: unknown) => typeof code === 'string' && !!f.options?.some((option) => option.code === code)

/** the branch the answers chose; null while the question has no valid answer */
export function branchOf(answers: Answers): Branch | null {
  const status = answers[BRANCH_FIELD]
  if (typeof status !== 'string' || !hasOption(statusField, status)) return null
  return STUDENT_STATUSES.includes(status) ? 'student' : 'graduate'
}

/** the sections everyone answers and the branch's own, in the form's order */
export function sectionsFor(branch: Branch | null): TalentSection[] {
  return talentSections.filter((section) => !section.branch || section.branch === branch)
}

/** whether the form asks this question, given the other answers; its section is a separate matter (sectionsFor) */
export function isAsked(f: TalentField, answers: Answers): boolean {
  return !f.onlyWhen || f.onlyWhen.codes.some((code) => code === answers[f.onlyWhen!.field])
}

// Checking one answer ----------------------------------------------------------------------------------------------

/** a value to store, a problem to show, or neither: nothing was answered */
type Checked = { value: unknown } | { error: StringKey } | Record<string, never>

/** half of a surrogate pair (see lib/profile/schema.ts) or a NUL character: Postgres can't store either */
const UNSTORABLE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|\u0000/

const isBlank = (value: unknown) =>
  value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0)

function checkText(raw: unknown, { minLength = 0, maxLength = Infinity }: NonNullable<TalentField['rules']>): { value: string } | { error: StringKey } {
  if (typeof raw !== 'string' || UNSTORABLE.test(raw)) return { error: 'talent.error.invalid' }
  const value = raw.trim()
  const length = [...value].length // characters: an emoji is one
  if (length < minLength) return { error: 'talent.error.tooShort' }
  if (length > maxLength) return { error: 'talent.error.tooLong' }
  return { value }
}

function checkUrl(url: string): boolean {
  if (/\s/.test(url) || !/^https:\/\//i.test(url) || !URL.canParse(url)) return false
  const { hostname, username, password } = new URL(url)
  return hostname.includes('.') && !username && !password
}

/** what a person types: Arabic digits and decimal mark too, but no exponent or thousands mark */
function toNumber(raw: unknown): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null
  if (typeof raw !== 'string') return null
  const typed = latinDigits(raw.trim()).replace('٫', '.')
  const value = Number(typed)
  return /^-?[0-9]+(?:\.[0-9]+)?$/.test(typed) && Number.isFinite(value) ? value : null
}

function checkField(f: TalentField, answers: Answers): Checked {
  const raw = answers[f.key]
  const rules = f.rules ?? {}

  // dropped, whatever it is, when the other field's answer sets no limit for it (gpa with «لا ينطبق»)
  let max = rules.max ?? Infinity
  if (rules.maxByField) {
    const chosen = String(answers[rules.maxByField.field])
    if (!Object.hasOwn(rules.maxByField.max, chosen)) return {}
    max = rules.maxByField.max[chosen]
  }

  if (isBlank(raw)) return f.required ? { error: 'talent.error.required' } : {}

  switch (f.kind) {
    case 'text':
    case 'textarea': {
      const text = checkText(raw, rules)
      if ('error' in text || !rules.pattern) return text
      const value = latinDigits(text.value)
      return rules.pattern.test(value) ? { value } : { error: PATTERN_ERRORS[f.key] ?? 'talent.error.invalid' }
    }
    case 'url': {
      const text = checkText(raw, rules)
      if ('error' in text) return text
      if (checkUrl(text.value) && (!rules.pattern || rules.pattern.test(text.value))) return text
      return { error: PATTERN_ERRORS[f.key] ?? 'talent.error.url' }
    }
    case 'number': {
      const value = toNumber(raw)
      if (value === null) return { error: 'talent.error.number' }
      return value >= (rules.min ?? -Infinity) && value <= max ? { value } : { error: 'talent.error.range' }
    }
    case 'single':
      return hasOption(f, raw) ? { value: raw } : { error: 'talent.error.option' }
    case 'multi': {
      if (!Array.isArray(raw) || !raw.every((code) => hasOption(f, code))) return { error: 'talent.error.option' }
      const value = f.options!.map((option) => option.code).filter((code) => raw.includes(code)) // once each, in the form's order
      if (value.length < (rules.minItems ?? 0)) return { error: 'talent.error.required' }
      return value.length <= (rules.maxItems ?? Infinity) ? { value } : { error: 'talent.error.tooMany' }
    }
    // no question uses these yet: write the check together with the first one that does
    case 'date':
    case 'scale':
      throw new Error(`talent field ${f.key}: no check for kind ${f.kind}`)
  }
}

const PATTERN_ERRORS: Partial<Record<string, StringKey>> = { phone: 'talent.error.phone', linkedin: 'talent.error.linkedin' }

/** the answer includes OTHER, so it needs the free text under otherKey() */
export const choseOther = (f: TalentField, value: unknown) => !!f.allowOther && (value === OTHER_CODE || (Array.isArray(value) && value.includes(OTHER_CODE)))

const isAnswers = (value: unknown): value is Answers => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * The database refuses answers of 20,000 bytes or more. Arabic answers at their longest take about 13,000; only text
 * full of emoji or the like can pass the limits above and still be too big. Counted as JSON, with room to spare.
 */
const MAX_BYTES = 19_000
const LONGEST_FIELD = 'experience_summary'

/**
 * Checks the shared sections and the chosen branch's. Anything else is left out: unknown keys, the other branch's
 * answers, the text of an "other" that isn't chosen, a question that isn't asked (onlyWhen), and a GPA with «لا ينطبق». Every problem is reported at once,
 * each on its field, as a string key.
 */
export const talentAnswersSchema: z.ZodType<Record<string, unknown>> = z.unknown().transform((input, context) => {
  const fail = (message: StringKey, path: string[] = []) => context.addIssue({ code: 'custom', message, path })
  if (!isAnswers(input)) {
    fail('talent.error.invalid')
    return z.NEVER
  }

  const answers: Answers = {}
  for (const f of sectionsFor(branchOf(input)).flatMap((section) => section.fields)) {
    if (!isAsked(f, input)) continue
    const checked = checkField(f, input)
    if ('error' in checked) fail(checked.error, [f.key])
    if (!('value' in checked)) continue
    answers[f.key] = checked.value

    if (!choseOther(f, checked.value)) continue
    const key = otherKey(f.key)
    const text = isBlank(input[key]) ? { error: 'talent.error.other' as const } : checkText(input[key], { maxLength: SHORT })
    if ('error' in text) fail(text.error, [key])
    else answers[key] = text.value
  }

  if (context.issues.length === 0 && new TextEncoder().encode(JSON.stringify(answers)).length > MAX_BYTES) fail('talent.error.tooLong', [LONGEST_FIELD])
  return answers
})

/**
 * Old answers made ready for the form: unknown keys and options that no longer exist are dropped, the rest is kept.
 * Nothing is checked against today's rules here; saving does that.
 */
export function answersForEditing(stored: unknown): Record<string, unknown> {
  if (!isAnswers(stored)) return {}
  const answers: Answers = {}
  for (const f of talentSections.flatMap((section) => section.fields)) {
    const value = stored[f.key]
    const kept = isAsked(f, stored) ? keepForEditing(f, value) : undefined
    if (kept === undefined) continue
    answers[f.key] = kept
    const other = stored[otherKey(f.key)]
    if (choseOther(f, kept) && typeof other === 'string') answers[otherKey(f.key)] = other
  }
  return answers
}

function keepForEditing(f: TalentField, value: unknown): unknown {
  switch (f.kind) {
    case 'single':
      return hasOption(f, value) ? value : undefined
    case 'multi': {
      const codes = Array.isArray(value) ? value.filter((code) => hasOption(f, code)) : []
      return codes.length ? codes : undefined
    }
    case 'number':
    case 'scale':
      return typeof value === 'number' ? value : undefined
    default:
      return typeof value === 'string' ? value : undefined
  }
}
