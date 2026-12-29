// A-11: the talent questions, checked against the owner's list in docs/tasks/abdulaziz.md itself, and their validation.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import ar from '@/lib/i18n/ar.json'
import en from '@/lib/i18n/en.json'
import { profileErrors } from '@/lib/profile/schema'
import { CV_MAX_BYTES, cvProblem } from '@/lib/talent/cv'
import {
  answersForEditing, branchOf, BRANCH_FIELD, isAsked, sectionsFor, talentAnswersSchema, talentSections, type TalentField,
} from '@/lib/talent/fields'
import { graduateAnswers, graduateOnly, studentAnswers, studentOnly } from '@/tests/fixtures/talent-answers'

const AR: Record<string, string> = ar
const EN: Record<string, string> = en
const allFields = talentSections.flatMap((section) => section.fields)
const field = (key: string) => allFields.find((f) => f.key === key)!

/** the errors by field, or null when the answers are accepted */
function errorsOf(answers: unknown) {
  const result = talentAnswersSchema.safeParse(answers)
  return result.success ? null : profileErrors(result.error)
}
const student = (changes: Record<string, unknown> = {}) => ({ ...studentAnswers, ...changes })
const graduate = (changes: Record<string, unknown> = {}) => ({ ...graduateAnswers, ...changes })
const without = (answers: Record<string, unknown>, key: string) => Object.fromEntries(Object.entries(answers).filter(([k]) => k !== key))

describe("the owner's list (docs/tasks/abdulaziz.md, A-11)", () => {
  const doc = readFileSync(join(process.cwd(), 'docs/tasks/abdulaziz.md'), 'utf8')
  const list = doc.slice(doc.indexOf('### Talent form — exact field list'), doc.indexOf('## A-12 ·'))
  /** the body rows of the table whose header row starts with `header` */
  const table = (header: string) => {
    const lines = list.slice(list.indexOf(header)).split('\n')
    return lines.slice(2, lines.findIndex((line) => !line.startsWith('|'))).map((line) => line.split('|').slice(1, -1).map((cell) => cell.trim()))
  }
  const code = (cell: string) => cell.replaceAll('`', '')
  const questions = new Map(
    [...list.matchAll(/^(\d+[a-z]?)\. (.*?)( \*)? — (?:help: «(.*?)» — )?/gm)].map((m) => [m[1], { label: m[2], required: !!m[3], hint: m[4] }]),
  )

  it('has the same questions, in order: section, key, kind, required, header', () => {
    const rows = table('| No. | Section |').map(([, section, key, kind, required, , header]) => [code(section), code(key), kind, required, header])
    expect(rows).toHaveLength(38)
    const ours = talentSections.flatMap((s) => s.fields.map((f) => [s.key, f.key, f.kind, f.required ? 'yes' : 'no', f.exportHeader]))
    expect(ours).toEqual(rows)
  })

  it('has the same rules', () => {
    for (const [, , key, , , rules] of table('| No. | Section |')) {
      const f = field(code(key))
      expect([key, f.control === 'dropdown'], key).toEqual([key, rules.includes('dropdown')])
      expect(!!f.allowOther, key).toBe(rules.includes('allowOther'))
      const longest = /(?:≤ |–)(\d+)/.exec(rules.replace('8–15', ''))
      expect(f.rules?.maxLength, key).toBe(longest ? Number(longest[1]) : undefined)
      const most = /^max (\d)$/.exec(rules)
      expect(f.rules?.maxItems, key).toBe(most ? Number(most[1]) : undefined)
      const [when, ...codes] = [...(/asked only when (.*)$/.exec(rules)?.[1] ?? '').matchAll(/`(\w+)`/g)].map((m) => m[1])
      expect(f.onlyWhen, key).toEqual(when ? { field: when, codes } : undefined)
    }
  })

  it('has the same wording and help texts, and marks the same questions as required', () => {
    for (const [no, , key] of table('| No. | Section |')) {
      const f = field(code(key))
      const asked = questions.get(no)!
      expect({ label: AR[f.labelKey], hint: f.hintKey && AR[f.hintKey], required: f.required }, no).toEqual(asked)
    }
    const education = talentSections.find((s) => s.key === 'education')!
    expect(list).toContain(`Section help: «${AR[education.descriptionKey!]}»`)
  })

  it('has the same sections, titles and branches', () => {
    const rows = table('| Section | Title |').map(([key, title, branch]) => [code(key), title, branch === 'everyone' ? undefined : code(branch)])
    expect(talentSections.map((s) => [s.key, AR[s.titleKey], s.branch])).toEqual(rows)
  })

  it('has the same options, in order: code, Arabic wording, export label', () => {
    const years = [...Array.from({ length: 33 }, (_, i) => String(2032 - i)).map((y) => [y, y, y]), ['BEFORE_2000', 'قبل 2000', 'Before 2000']]
    const expected: Record<string, string[][]> = { graduation_year: years }
    for (const [key, option, label, exportLabel] of table('| `key` | Code |')) (expected[code(key)] ??= []).push([code(option), label, exportLabel])
    const ours = Object.fromEntries(allFields.flatMap((f) => (f.options ? [[f.key, f.options.map((o) => [o.code, AR[o.labelKey], o.exportLabel])]] : [])))
    expect(ours).toEqual(expected)
  })
})

describe('the fields', () => {
  it('every string is in both files, and an option reads in English as in the export', () => {
    const keys = talentSections.flatMap((s) => [
      s.titleKey, ...(s.descriptionKey ? [s.descriptionKey] : []),
      ...s.fields.flatMap((f) => [f.labelKey, ...(f.hintKey ? [f.hintKey] : []), ...(f.options ?? []).map((o) => o.labelKey)]),
    ])
    for (const key of keys) {
      expect(AR[key], key).toBeTruthy()
      expect(EN[key], key).toBeTruthy()
    }
    for (const option of allFields.flatMap((f) => f.options ?? [])) expect(EN[option.labelKey]).toBe(option.exportLabel)
  })

  it('never asks for what the profile holds (HR-2)', () => {
    const keys = allFields.map((f) => f.key)
    for (const key of ['email', 'full_name_ar', 'major', 'major_code', 'major_other', 'academic_level', 'academic_level_code', 'degree', 'gender', 'announcements_opt_in']) {
      expect(keys).not.toContain(key)
    }
  })

  it('no two fields share a key or an export header, and no two options of a field a code', () => {
    const unique = (values: string[]) => expect(new Set(values).size).toBe(values.length)
    unique(allFields.map((f) => f.key))
    unique(allFields.map((f) => f.exportHeader))
    for (const f of allFields) unique((f.options ?? []).map((o) => o.code))
  })
})

describe('branches', () => {
  it.each([
    ['STUDENT_UG', 'student'], ['STUDENT_PG', 'student'], ['GRAD_SEEKING', 'graduate'], ['EMPLOYED', 'graduate'],
    ['SELF_EMPLOYED', 'graduate'], ['RETIRED', 'graduate'], ['NOPE', null], [undefined, null], [['STUDENT_UG'], null],
  ])('%s → %s', (status, branch) => expect(branchOf({ [BRANCH_FIELD]: status })).toBe(branch))

  it('each branch sees its own section only', () => {
    const keys = (branch: Parameters<typeof sectionsFor>[0]) => sectionsFor(branch).map((s) => s.key)
    const shared = ['education', 'experience', 'interests', 'links']
    expect(keys('student')).toEqual(['personal', 'status', 'student', ...shared])
    expect(keys('graduate')).toEqual(['personal', 'status', 'graduate', ...shared])
    expect(keys(null)).toEqual(['personal', 'status', ...shared])
  })
})

describe('talentAnswersSchema', () => {
  it('accepts valid student and graduate answers unchanged', () => {
    expect(talentAnswersSchema.parse(studentAnswers)).toEqual(studentAnswers)
    expect(talentAnswersSchema.parse(graduateAnswers)).toEqual(graduateAnswers)
  })

  it.each([
    ['student', studentAnswers], ['graduate', graduateAnswers],
  ] as const)('refuses %s answers without any one of the required answers', (branch, answers) => {
    const required = sectionsFor(branch).flatMap((s) => s.fields).filter((f) => f.required && isAsked(f, answers))
    for (const f of required) {
      for (const missing of [without(answers, f.key), { ...answers, [f.key]: null }, { ...answers, [f.key]: f.kind === 'multi' ? [] : '  ' }]) {
        expect(errorsOf(missing)?.[f.key], f.key).toBe('talent.error.required')
      }
    }
  })

  it('accepts answers without the optional ones', () => {
    const optional = allFields.filter((f) => !f.required)
    expect(errorsOf(optional.reduce((left, f) => without(left, f.key), student()))).toBeNull()
    expect(errorsOf(student(Object.fromEntries(optional.map((f) => [f.key, '']))))).toBeNull()
  })

  it("strips the other branch's answers, valid or not", () => {
    expect(talentAnswersSchema.parse(student({ ...graduateOnly, career_level: 'NOPE' }))).toEqual(studentAnswers)
    expect(talentAnswersSchema.parse(graduate(studentOnly))).toEqual(graduateAnswers)
  })

  it('strips unknown keys', () => {
    expect(talentAnswersSchema.parse(student({ email: 'attacker@x.com', is_admin: true }))).toEqual(studentAnswers)
  })

  it('refuses an unknown option code, and a value of the wrong shape', () => {
    expect(errorsOf(student({ city: 'PARIS' }))).toEqual({ city: 'talent.error.option' })
    expect(errorsOf(student({ city: ['RIYADH'] }))).toEqual({ city: 'talent.error.option' })
    expect(errorsOf(student({ skills: ['ELECTRONICS', 'NOPE'] }))).toEqual({ skills: 'talent.error.option' })
    expect(errorsOf(student({ skills: 'ELECTRONICS' }))).toEqual({ skills: 'talent.error.option' })
    expect(errorsOf(student({ tools: { a: 1 } }))).toEqual({ tools: 'talent.error.invalid' })
    for (const input of [null, undefined, 'x', [], 5]) expect(errorsOf(input)).toEqual({ form: 'talent.error.invalid' })
  })

  it('reports every problem at once', () => {
    expect(errorsOf(student({ city: 'PARIS', phone: '123', training_start: '' }))).toEqual({
      city: 'talent.error.option', phone: 'talent.error.phone', training_start: 'talent.error.required',
    })
  })

  it('"other" needs its text, which is kept only with "other"', () => {
    for (const [key, chosen, plain] of [['heard_from', 'OTHER', 'FRIEND'], ['opportunity_types', ['COOP', 'OTHER'], ['COOP']]] as const) {
      const text = `${key}_other`
      expect(errorsOf(student({ [key]: chosen }))).toEqual({ [text]: 'talent.error.other' })
      expect(errorsOf(student({ [key]: chosen, [text]: '  ' }))).toEqual({ [text]: 'talent.error.other' })
      expect(errorsOf(student({ [key]: chosen, [text]: 'x'.repeat(201) }))).toEqual({ [text]: 'talent.error.tooLong' })
      expect(talentAnswersSchema.parse(student({ [key]: chosen, [text]: ' من معرض ' }))).toEqual(student({ [key]: chosen, [text]: 'من معرض' }))
      expect(talentAnswersSchema.parse(student({ [key]: plain, [text]: 'x' }))).toEqual(student({ [key]: plain }))
    }
  })

  it('the own city and the name of the university: required with the answers that ask for them, dropped with the rest', () => {
    for (const [key, text, asking, plain] of [
      ['city', 'city_other', ['OTHER_KSA', 'ABROAD'], 'RIYADH'],
      ['university', 'university_other', ['OTHER', 'ABROAD'], 'KFUPM'],
    ] as const) {
      for (const code of asking) {
        expect(errorsOf(student({ [key]: code })), code).toEqual({ [text]: 'talent.error.required' })
        expect(errorsOf(student({ [key]: code, [text]: '  ' })), code).toEqual({ [text]: 'talent.error.required' })
        expect(errorsOf(student({ [key]: code, [text]: 'x'.repeat(201) })), code).toEqual({ [text]: 'talent.error.tooLong' })
        expect(talentAnswersSchema.parse(student({ [key]: code, [text]: ' Muscat ' }))).toEqual(student({ [key]: code, [text]: 'Muscat' }))
      }
      expect(talentAnswersSchema.parse(student({ [key]: plain, [text]: 'left over' }))).toEqual(student({ [key]: plain }))
      expect(errorsOf(student({ [key]: '' }))).toEqual({ [key]: 'talent.error.required' })
      for (const f of field(key).options!) expect(isAsked(field(text), { [key]: f.code }), f.code).toBe((asking as readonly string[]).includes(f.code))
    }
  })

  it('checks the average against the chosen scale, and drops it for «لا ينطبق»', () => {
    const gpa = (scale: string, value: unknown) => errorsOf(student({ gpa_scale: scale, gpa: value }))
    expect(gpa('4', 4)).toBeNull()
    expect(gpa('4', 4.1)).toEqual({ gpa: 'talent.error.range' })
    expect(gpa('5', 4.1)).toBeNull()
    expect(gpa('100', 100)).toBeNull()
    expect(gpa('100', 101)).toEqual({ gpa: 'talent.error.range' })
    expect(gpa('4', -1)).toEqual({ gpa: 'talent.error.range' })
    for (const value of [3, 999, 'abc']) expect(talentAnswersSchema.parse(student({ gpa_scale: 'NA', gpa: value }))).not.toHaveProperty('gpa')
  })

  it('reads numbers as typed, in Arabic digits too, and stores numbers', () => {
    const parsed = (value: unknown) => talentAnswersSchema.parse(student({ gpa: value })).gpa
    expect([parsed('3.45'), parsed(' ٣٫٤٥ '), parsed('٣.٤٥')]).toEqual([3.45, 3.45, 3.45])
    for (const value of ['abc', '3,45', '1e0', '0x1', '3.', Number.NaN, Number.POSITIVE_INFINITY, true, '9'.repeat(400)]) {
      expect(errorsOf(student({ gpa: value })), String(value)).toEqual({ gpa: 'talent.error.number' })
    }
    expect(errorsOf(student({ english_score: -1 }))).toEqual({ english_score: 'talent.error.range' })
  })

  it('checks the mobile, in Arabic digits too', () => {
    const phone = (value: string) => talentAnswersSchema.parse(student({ phone: value })).phone
    expect([phone('٠٥٥١٢٣٤٥٦٧'), phone('+٩٦٦551234567'), phone('+12345678')]).toEqual(['0551234567', '+966551234567', '+12345678'])
    for (const value of ['055123456', '05512345678', '0651234567', '966551234567', '+1234567', '+1234567890123456', '05512345a7']) {
      expect(errorsOf(student({ phone: value })), value).toEqual({ phone: 'talent.error.phone' })
    }
  })

  it('at most 5 skills and 3 sector interests; a repeated choice counts once', () => {
    const codes = (key: string, n: number) => field(key).options!.slice(0, n).map((o) => o.code)
    expect(errorsOf(student({ skills: codes('skills', 5), sector_interests: codes('sector_interests', 3) }))).toBeNull()
    expect(errorsOf(student({ skills: codes('skills', 6), sector_interests: codes('sector_interests', 4) }))).toEqual({
      skills: 'talent.error.tooMany', sector_interests: 'talent.error.tooMany',
    })
    expect(talentAnswersSchema.parse(student({ skills: ['EMBEDDED', 'ELECTRONICS', 'EMBEDDED'] })).skills).toEqual(['ELECTRONICS', 'EMBEDDED'])
  })

  it('counts lengths in characters, trimmed', () => {
    expect(errorsOf(student({ full_name_en: ' A ' }))).toEqual({ full_name_en: 'talent.error.tooShort' })
    expect(errorsOf(student({ full_name_en: 'A'.repeat(101) }))).toEqual({ full_name_en: 'talent.error.tooLong' })
    expect(errorsOf(student({ tools: `  ${'😀'.repeat(200)}  ` }))).toBeNull()
    expect(errorsOf(student({ tools: 'x'.repeat(201), experience_summary: 'x'.repeat(1501) }))).toEqual({
      tools: 'talent.error.tooLong', experience_summary: 'talent.error.tooLong',
    })
  })

  it('refuses text Postgres cannot store', () => {
    for (const text of ['a\u0000b', 'a\ud800']) expect(errorsOf(student({ tools: text }))).toEqual({ tools: 'talent.error.invalid' })
  })

  it("keeps the answers under the database's 20,000 bytes, and accepts the longest Arabic ones", () => {
    const longest = (letter: string) =>
      graduate({
        city: 'ABROAD', university: 'OTHER',
        ...Object.fromEntries(allFields.filter((f) => f.kind === 'text' || f.kind === 'textarea').filter((f) => f.key !== 'phone').map((f) => [f.key, letter.repeat(f.rules!.maxLength!)])),
      })
    expect(errorsOf(longest('ع'))).toBeNull()
    expect(errorsOf(longest('😀'))).toEqual({ experience_summary: 'talent.error.tooLong' })
  })

  it('LinkedIn is https on linkedin.com; the portfolio any https address', () => {
    for (const url of ['https://linkedin.com/in/x', 'https://sa.linkedin.com/in/x', 'https://WWW.LinkedIn.com/in/x']) {
      expect(errorsOf(student({ linkedin: url })), url).toBeNull()
    }
    for (const url of ['http://www.linkedin.com/in/x', 'https://evil-linkedin.com/in/x', 'https://linkedin.com.evil.com/x', 'https://linkedin.com@evil.com', 'https://evil.com/linkedin.com', 'linkedin.com/in/x']) {
      expect(errorsOf(student({ linkedin: url })), url).toEqual({ linkedin: 'talent.error.linkedin' })
    }
    expect(errorsOf(student({ portfolio: 'https://github.com/x?a=1' }))).toBeNull()
    for (const url of ['http://github.com/x', 'javascript:alert(1)', 'https://', 'https://user:pw@github.com', 'https://git hub.com', 'github.com/x']) {
      expect(errorsOf(student({ portfolio: url })), url).toEqual({ portfolio: 'talent.error.url' })
    }
    expect(errorsOf(student({ portfolio: `https://github.com/${'x'.repeat(200)}` }))).toEqual({ portfolio: 'talent.error.tooLong' })
  })
})

describe('answersForEditing', () => {
  it('returns stored answers as they are', () => {
    const stored = student({ heard_from: 'OTHER', heard_from_other: 'من معرض' })
    expect(answersForEditing(stored)).toEqual(stored)
  })

  it('drops unknown keys and options that no longer exist, and keeps the rest', () => {
    const stored = student({ city: 'ATLANTIS', skills: ['EMBEDDED', 'ALCHEMY'], employer_types: ['GONE'], email: 'x@x.com', heard_from_other: 'x' })
    const expected = without(without(student({ skills: ['EMBEDDED'] }), 'city'), 'employer_types')
    expect(answersForEditing(stored)).toEqual(expected)
  })

  it('keeps the own city and the name of the university only with the answers that ask for them', () => {
    const asked = student({ city: 'ABROAD', city_other: 'Muscat', university: 'OTHER', university_other: 'X' })
    expect(answersForEditing(asked)).toEqual(asked)
    expect(answersForEditing(student({ city_other: 'Muscat', university_other: 'X' }))).toEqual(studentAnswers)
  })

  it('drops values of the wrong shape; anything but an object gives no answers', () => {
    expect(answersForEditing({ tools: 5, gpa: 'x', skills: 'EMBEDDED', city: ['RIYADH'], phone: '0551234567' })).toEqual({ phone: '0551234567' })
    for (const stored of [null, undefined, 'x', [], 5]) expect(answersForEditing(stored)).toEqual({})
  })
})

describe('cvProblem', () => {
  const pdf = { size: 1000, type: 'application/pdf' }
  const bytes = (text: string) => new TextEncoder().encode(text)

  it('allows up to 5 MB, and no empty file', () => {
    expect(CV_MAX_BYTES).toBe(5_242_880)
    expect(cvProblem({ ...pdf, size: CV_MAX_BYTES })).toBeNull()
    for (const size of [CV_MAX_BYTES + 1, 0, -1, Number.NaN]) expect(cvProblem({ ...pdf, size })).toBe('talent.error.cv.size')
  })

  it('allows PDFs only, by type and by first bytes', () => {
    expect(cvProblem({ ...pdf, type: 'image/png' })).toBe('talent.error.cv.type')
    expect(cvProblem(pdf, bytes('%PDF-1.7'))).toBeNull()
    for (const start of ['PK\u0003\u0004', '%PDF', '']) expect(cvProblem(pdf, bytes(start))).toBe('talent.error.cv.type')
  })

  it('its messages are in both files', () => {
    for (const key of ['talent.error.cv.size', 'talent.error.cv.type']) expect([AR[key], EN[key]].every(Boolean)).toBe(true)
  })
})

// only the type is used here: a field the form can render needs options exactly when it is a choice
it('choices have options, other fields have none', () => {
  const isChoice = (f: TalentField) => f.kind === 'single' || f.kind === 'multi'
  for (const f of allFields) expect(!!f.options?.length, f.key).toBe(isChoice(f))
})
