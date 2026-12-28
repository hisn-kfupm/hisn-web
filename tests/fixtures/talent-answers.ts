// Valid talent answers for tests (A-11), fake. Keys and codes are those of docs/tasks/abdulaziz.md A-11.
const shared = {
  full_name_en: 'Test Person',
  nationality: 'SAUDI',
  phone: '0551234567',
  city: 'DHAHRAN',
  heard_from: 'HISN_EVENT',
  university: 'KFUPM',
  major_exact: 'Electrical Engineering',
  graduation_year: '2028',
  gpa_scale: '4',
  gpa: 3.45,
  experience_years: 'NONE',
  defense_experience: 'NONE',
  skills: ['ELECTRONICS', 'EMBEDDED'],
  tools: 'MATLAB, Python',
  english_level: 'ADVANCED',
  english_test: 'NONE',
  experience_summary: 'خبرة تجريبية',
  opportunity_types: ['INTERNSHIP', 'COOP'],
  sector_interests: ['ELECTRONICS_RADAR'],
  employer_types: ['NATIONAL'],
  work_start: 'NOT_SEEKING',
  work_cities: ['RIYADH', 'DHAHRAN'],
  linkedin: 'https://www.linkedin.com/in/test-person',
}

export const studentOnly = { training_done: 'NO_SEEKING', training_start: 'SUMMER_2027' }
export const graduateOnly = { job_title: 'Systems Engineer', employer: 'Test Company', employer_sector: 'OTHER_COMPANY', career_level: 'MID' }

export const studentAnswers: Record<string, unknown> = { ...shared, status: 'STUDENT_UG', ...studentOnly }
export const graduateAnswers: Record<string, unknown> = { ...shared, status: 'EMPLOYED', ...graduateOnly }
