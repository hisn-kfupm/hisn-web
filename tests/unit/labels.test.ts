import { describe, expect, it } from 'vitest'
import { hasDeptIcon } from '@/lib/data/dept-icons'
import { academicLevels, departments, label, labelEn, majorName, majors, needsMajorText } from '@/lib/data/labels'
import { t, type StringKey } from '@/lib/i18n/t'

/*
  The final departments, exactly as Abdullah sent them on 22 Nov 2026, and the final majors and
  degrees: the talent form's lists (A-31, spec revision 2.5). The database checks these codes
  (the check constraints copy them), so the data files must equal these lists; change both
  together, and only by appending after launch.
*/
const FINAL_DEPARTMENTS = [
  { code: 'SECTOR_AWARENESS', slug: 'sector-awareness', icon: 'Compass' },
  { code: 'CAREER_READINESS', slug: 'career-readiness', icon: 'Briefcase' },
  { code: 'SYSTEMS_INTEGRATION', slug: 'systems-integration', icon: 'Workflow' },
  { code: 'CYBERSECURITY', slug: 'cybersecurity', icon: 'ShieldCheck' },
  { code: 'MANUFACTURING_DESIGN', slug: 'manufacturing-design', icon: 'Factory' },
  { code: 'DATA_ANALYSIS', slug: 'data-analysis', icon: 'LineChart' },
]

const FINAL_DEPARTMENT_TITLES: Record<string, string> = {
  SECTOR_AWARENESS: 'التوعية بالقطاع',
  CAREER_READINESS: 'التأهيل المهني',
  SYSTEMS_INTEGRATION: 'الأنظمة والتكامل',
  CYBERSECURITY: 'الأمن السيبراني',
  MANUFACTURING_DESIGN: 'التصنيع والتصميم',
  DATA_ANALYSIS: 'البيانات والتحليل',
}

const FINAL_MAJORS = [
  { code: 'EE', ar: 'الهندسة الكهربائية والإلكترونية', en: 'Electrical and Electronics Engineering' },
  { code: 'TELE', ar: 'هندسة الاتصالات', en: 'Telecommunications Engineering' },
  { code: 'ME', ar: 'الهندسة الميكانيكية', en: 'Mechanical Engineering' },
  { code: 'AE', ar: 'هندسة الطيران والفضاء', en: 'Aerospace Engineering' },
  { code: 'CE', ar: 'هندسة الحاسب', en: 'Computer Engineering' },
  { code: 'CIE', ar: 'هندسة التحكم والأجهزة', en: 'Control and Instrumentation Engineering' },
  { code: 'IE', ar: 'الهندسة الصناعية وهندسة النظم', en: 'Industrial and Systems Engineering' },
  { code: 'CHE', ar: 'الهندسة الكيميائية', en: 'Chemical Engineering' },
  { code: 'MATE', ar: 'هندسة المواد', en: 'Materials Engineering' },
  { code: 'CIVE', ar: 'الهندسة المدنية', en: 'Civil Engineering' },
  { code: 'ARCH', ar: 'العمارة والتصميم الداخلي', en: 'Architecture and Interior Design' },
  { code: 'ENG_OTHER', ar: 'هندسة أخرى', en: 'Other Engineering' },
  { code: 'CS', ar: 'علوم الحاسب', en: 'Computer Science' },
  { code: 'SWE', ar: 'هندسة البرمجيات', en: 'Software Engineering' },
  { code: 'SEC', ar: 'الأمن السيبراني', en: 'Cybersecurity' },
  { code: 'AIDS', ar: 'الذكاء الاصطناعي وعلوم البيانات', en: 'Artificial Intelligence and Data Science' },
  { code: 'IS', ar: 'نظم وتقنية المعلومات', en: 'Information Systems and Technology' },
  { code: 'GIS', ar: 'الجغرافيا ونظم المعلومات الجغرافية', en: 'Geography and Geographic Information Systems' },
  { code: 'SCI', ar: 'العلوم (فيزياء، كيمياء، رياضيات، إحصاء)', en: 'Sciences (Physics, Chemistry, Mathematics, Statistics)' },
  { code: 'BA', ar: 'إدارة الأعمال', en: 'Business Administration' },
  { code: 'PM', ar: 'إدارة المشاريع', en: 'Project Management' },
  { code: 'SCM', ar: 'سلاسل الإمداد واللوجستيات', en: 'Supply Chain and Logistics' },
  { code: 'FIN', ar: 'المالية والمحاسبة', en: 'Finance and Accounting' },
  { code: 'HR', ar: 'الموارد البشرية', en: 'Human Resources' },
  { code: 'MKT', ar: 'التسويق والإعلام', en: 'Marketing and Media' },
  { code: 'LAW', ar: 'القانون', en: 'Law' },
  { code: 'TRANS', ar: 'اللغات والترجمة', en: 'Languages and Translation' },
  { code: 'MIL', ar: 'العلوم العسكرية والأمنية', en: 'Military and Security Sciences' },
  { code: 'OTHER', ar: 'أخرى', en: 'Other' },
]

const FINAL_LEVELS = [
  { code: 'DIPLOMA', ar: 'دبلوم', en: 'Diploma' },
  { code: 'BACHELOR', ar: 'بكالوريوس', en: "Bachelor's" },
  { code: 'MASTER', ar: 'ماجستير', en: "Master's" },
  { code: 'PHD', ar: 'دكتوراه', en: 'Doctorate' },
]

describe('the final departments, majors and degrees', () => {
  it('are the data files, exactly and in order', () => {
    expect(departments).toEqual(FINAL_DEPARTMENTS)
    expect(majors).toEqual(FINAL_MAJORS)
    expect(academicLevels).toEqual(FINAL_LEVELS)
  })
  it('give each department its final Arabic title in ar.json, without the draft marker', () => {
    for (const d of departments) expect(t('ar', `dept.${d.code}.title` as StringKey)).toBe(FINAL_DEPARTMENT_TITLES[d.code])
  })
  it('have an icon for every department', () => {
    for (const d of departments) expect(hasDeptIcon(d.icon)).toBe(true)
  })
})

describe('labels', () => {
  it('maps codes to Arabic and English', () => {
    expect(label('majors', 'OTHER', 'ar')).toBe('أخرى')
    expect(label('majors', 'OTHER', 'en')).toBe('Other')
    expect(label('levels', 'PHD', 'ar')).toBe('دكتوراه')
    expect(label('levels', 'PHD', 'en')).toBe('Doctorate')
    expect(labelEn('levels', 'BACHELOR')).toBe("Bachelor's")
  })
  it('the majors that ask for the person’s own words are «أخرى» and «هندسة أخرى»', () => {
    expect(majors.filter((m) => needsMajorText(m.code)).map((m) => m.ar)).toEqual(['هندسة أخرى', 'أخرى'])
    expect(majorName('ENG_OTHER', 'هندسة الطيران', 'ar')).toBe('هندسة الطيران')
    expect(majorName('OTHER', 'التصوير', 'en')).toBe('التصوير')
    // saved before «هندسة أخرى» asked for it
    expect(majorName('ENG_OTHER', null, 'en')).toBe('Other Engineering')
    expect(majorName('SWE', null, 'ar')).toBe(label('majors', 'SWE', 'ar'))
  })
  it('throws on unknown codes in both languages', () => {
    expect(() => label('majors', 'NOPE', 'ar')).toThrow('unknown code NOPE')
    expect(() => label('majors', 'NOPE', 'en')).toThrow('unknown code NOPE')
    expect(() => labelEn('majors', 'NOPE')).toThrow('unknown code NOPE')
  })
  it('has an English name for every major and level', () => {
    for (const item of [...majors, ...academicLevels]) expect(item.en.trim()).not.toBe('')
  })
  it('keeps OTHER last', () => {
    expect(majors[majors.length - 1].code).toBe('OTHER')
  })
  it('has unique uppercase major codes and Arabic names', () => {
    expect(new Set(majors.map((m) => m.code)).size).toBe(majors.length)
    for (const m of majors) {
      expect(m.code).toMatch(/^[A-Z]+(_[A-Z]+)*$/)
      expect(m.ar.trim()).not.toBe('')
    }
  })
  it('has unique department codes and clean slugs', () => {
    expect(new Set(departments.map((d) => d.code)).size).toBe(departments.length)
    for (const d of departments) expect(d.slug).toMatch(/^[a-z0-9-]+$/)
  })
})
