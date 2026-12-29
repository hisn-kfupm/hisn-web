import majorsData from '@/data/majors.json'
import levelsData from '@/data/academic-levels.json'
import departmentsData from '@/data/departments.json'
import type { Locale } from '@/lib/i18n/locale'

export type DataFile = 'majors' | 'levels' | 'departments'
type Labelled = { code: string; ar: string; en: string }

export const majors: Labelled[] = majorsData
export const academicLevels: Labelled[] = levelsData
export const departments: { code: string; slug: string; icon: string }[] = departmentsData

const lists: Record<'majors' | 'levels', Labelled[]> = { majors, levels: academicLevels }

function find(file: 'majors' | 'levels', code: string): Labelled {
  const hit = lists[file].find((item) => item.code === code)
  if (!hit) throw new Error(`unknown code ${code}`)
  return hit
}

/** The label for a code in the page's language. Throws `unknown code X` for codes not in the data file. */
export function label(file: 'majors' | 'levels', code: string, locale: Locale): string {
  return find(file, code)[locale]
}

/** English label for a code, whatever the page's language (A-12's CSV export). Same throw as `label`. */
export function labelEn(file: 'majors' | 'levels', code: string): string {
  return label(file, code, 'en')
}

/** «أخرى» and «هندسة أخرى»: the person writes the major in their own words, in profiles.major_other */
const OWN_WORDS = ['OTHER', 'ENG_OTHER']
export const needsMajorText = (code: string) => OWN_WORDS.includes(code)

/** A person's major: their own words when it has them, else the list's name (profiles saved before «هندسة أخرى» asked have none). */
export function majorName(code: string, own: string | null | undefined, locale: Locale): string {
  return (needsMajorText(code) && own) || label('majors', code, locale)
}
