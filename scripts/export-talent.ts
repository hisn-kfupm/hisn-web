/**
 * Everyone in قاعدة المواهب, for the owner only (A-12, spec §7.7, §8.9): talent.csv and one CV per person in cvs/.
 *
 *   npx tsx scripts/export-talent.ts [--out talent-export-YYYY-MM-DD]
 *
 * The folder stays on the owner's machine: a company gets only the files the owner prepares by hand (HR-3). It only
 * reads, and prints counts and row numbers, never personal data. How to run it: docs/runbooks/A-12-talent-export.md.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { toCsv } from '@/lib/csv/to-csv'
import { labelEn } from '@/lib/data/labels'
import { riyadhDateKey } from '@/lib/time/riyadh'
import { cvProblem } from '@/lib/talent/cv'
import { branchOf, OTHER_CODE, otherKey, sectionsFor, talentSections, type TalentField } from '@/lib/talent/fields'
import { connectProd, connectTalent, talentFiles } from './lib/connect'

const BUCKET = 'talent-cvs'
const FOLDER_START = 'talent-export-' // what .gitignore ignores

const PROFILE_HEADERS = ['Email', 'Name (Arabic)', 'Major', 'Academic level', 'Gender'] // then one per question
const LAST_HEADERS = ['CV file', 'Attended events', 'Can be contacted', 'Consent version', 'Consent language', 'Consented at (Riyadh)']

type Answers = Record<string, unknown>
type Entry = {
  user_id: string; email: string; full_name_ar: string; major_code: string; major_other: string | null
  academic_level_code: string; gender: 'male' | 'female'; answers: Answers; cv_path: string | null
  consent_version: string; consent_locale: 'ar' | 'en'; consented_at: string
}
type FromProd = { attended: string | null; contact: boolean }

/** The latest submission of everyone who hasn't withdrawn, oldest first. */
const ENTRIES = `
  select user_id, email, full_name_ar, major_code, major_other, academic_level_code, gender, answers, cv_path,
         consent_version, consent_locale, to_char(consented_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD HH24:MI') as consented_at
  from private.talent_export
  order by created_at, user_id`

/**
 * What the site knows now about each person ($1 ids, $2 the addresses in the export). An unsubscribe counts on either
 * address, the account's and the one in the export. Someone with no account any more gets no events and false.
 */
const FROM_PROD = `
  select x.id,
         (select string_agg(coalesce(nullif(trim(e.title_en), ''), e.title)
                            || ' (' || to_char(e.starts_at at time zone 'Asia/Riyadh', 'YYYY-MM-DD') || ')', '; ' order by e.starts_at, e.id)
            from public.registrations r join public.events e on e.id = r.event_id
           where r.user_id = x.id and r.attended_at is not null and e.status = 'published') as attended,
         coalesce(p.announcements_opt_in, false)
           and not exists (select 1 from public.email_unsubscribes u where u.email in (lower(trim(p.email)), lower(trim(x.email)))) as contact
  from unnest($1::uuid[], $2::text[]) as x(id, email)
  left join public.profiles p on p.id = x.id`

/** The database itself refuses to change anything while the script reads. */
async function readOnly<T extends pg.QueryResultRow>(db: pg.Client, sql: string, values?: unknown[]): Promise<T[]> {
  await db.query('begin read only')
  try {
    return (await db.query<T>(sql, values)).rows
  } finally {
    await db.query('rollback')
  }
}

/** One answer as a cell: labels for codes, the person's own text for "other". A code this version doesn't know stays as it is. */
function cell(field: TalentField, answers: Answers): string | number | null {
  const value = answers[field.key]
  if (value === undefined || value === null) return null
  if (typeof value === 'number') return value
  if (!field.options) return String(value)
  return [value].flat().map((code) => {
    const other = answers[otherKey(field.key)]
    if (field.allowOther && code === OTHER_CODE && typeof other === 'string') return other
    return field.options!.find((option) => option.code === code)?.exportLabel ?? String(code)
  }).join(', ')
}

/** The file, or why it can't be saved. Any failure but "not found" throws: an outage must not look like a missing CV. */
async function download(files: SupabaseClient, cvPath: string, row: number): Promise<Uint8Array | 'missing' | 'not a PDF'> {
  const { data, error } = await files.storage.from(BUCKET).download(cvPath)
  if (error) {
    if ('statusCode' in error && String(error.statusCode) === '404') return 'missing'
    throw new Error(`cannot download a CV (row ${row}): ${error.message}`)
  }
  const bytes = new Uint8Array(await data.arrayBuffer())
  // the declared type is the uploader's word, so only the content counts
  return cvProblem({ size: bytes.length, type: 'application/pdf' }, bytes) ? 'not a PDF' : bytes
}

/** Writes the CSV and the CVs into `outDir`, a new folder, and prints each CV problem by its row in the sheet. */
export async function exportTalent(
  talent: pg.Client, prod: pg.Client, files: SupabaseClient, outDir: string,
): Promise<{ rows: number; cvs: number; problems: number }> {
  // An older export may hold the CV of someone who has withdrawn since
  if (existsSync(outDir)) throw new Error(`${path.basename(outDir)} already exists: delete it, or choose another name with --out`)
  // With a key that can't read the bucket every CV would look missing
  const { error } = await files.storage.getBucket(BUCKET)
  if (error) throw new Error(`cannot open ${BUCKET}, check the hisn-talent URL and service key: ${error.message}`)

  const entries = await readOnly<Entry>(talent, ENTRIES)
  const known = await readOnly<FromProd & { id: string }>(prod, FROM_PROD, [entries.map((e) => e.user_id), entries.map((e) => e.email)])
  const fromProd = new Map(known.map((person) => [person.id, person]))

  const fields = talentSections.flatMap((section) => section.fields)
  const people: Record<string, string | number | null>[] = []

  let cvs = 0
  let problems = 0
  const cvDir = path.join(outDir, 'cvs')
  mkdirSync(cvDir, { recursive: true, mode: 0o700 })
  try {
    for (const [i, entry] of entries.entries()) {
      const row = i + 2 // the header is row 1
      let cvFile = 'none'
      if (entry.cv_path) {
        const cv = await download(files, entry.cv_path, row)
        if (typeof cv === 'string') {
          cvFile = cv
          problems++
          console.log(`row ${row}: CV ${cv}`)
        } else {
          cvFile = `${entry.user_id}.pdf`
          writeFileSync(path.join(cvDir, cvFile), cv, { mode: 0o600 })
          cvs++
        }
      }

      const asked = new Set(sectionsFor(branchOf(entry.answers)).flatMap((section) => section.fields))
      const { attended, contact } = fromProd.get(entry.user_id)!
      people.push({
        'Email': entry.email,
        'Name (Arabic)': entry.full_name_ar,
        'Major': entry.major_code === OTHER_CODE ? entry.major_other : labelEn('majors', entry.major_code),
        'Academic level': labelEn('levels', entry.academic_level_code),
        'Gender': entry.gender === 'male' ? 'Male' : 'Female',
        ...Object.fromEntries(fields.map((field) => [field.exportHeader, asked.has(field) ? cell(field, entry.answers) : null])),
        'CV file': cvFile,
        'Attended events': attended,
        'Can be contacted': contact ? 'Yes' : 'No',
        'Consent version': entry.consent_version,
        'Consent language': entry.consent_locale === 'ar' ? 'Arabic' : 'English',
        'Consented at (Riyadh)': entry.consented_at,
      })
    }
    const headers = [...PROFILE_HEADERS, ...fields.map((field) => field.exportHeader), ...LAST_HEADERS]
    // with a byte order mark, and a ' in front of anything Excel would run as a formula
    writeFileSync(path.join(outDir, 'talent.csv'), toCsv(people, headers.map((header) => ({ key: header, header }))), { mode: 0o600 })
  } catch (error) {
    rmSync(outDir, { recursive: true, force: true }) // half an export would still be people's data
    throw error
  }
  return { rows: entries.length, cvs, problems }
}

async function main() {
  const { values } = parseArgs({ options: { out: { type: 'string', default: `${FOLDER_START}${riyadhDateKey(new Date().toISOString())}` } } })
  if (!path.basename(values.out).startsWith(FOLDER_START)) throw new Error(`the folder name must start with ${FOLDER_START}`)

  const connections: pg.Client[] = []
  try {
    const files = talentFiles()
    const talent = await connectTalent()
    connections.push(talent)
    const prod = await connectProd()
    connections.push(prod)
    const { rows, cvs, problems } = await exportTalent(talent, prod, files, values.out)
    console.log(`${rows} people, ${cvs} CVs saved, ${problems} CV problems → ${values.out}`)
  } finally {
    await Promise.all(connections.map((client) => client.end()))
  }
}

// run only as a script, not when a test imports it
if (process.argv[1] && path.basename(process.argv[1]).startsWith('export-talent')) {
  main().catch((error: unknown) => {
    // the message only: the full error can hold query values or connection settings
    console.error(error instanceof Error ? error.message : 'failed')
    process.exitCode = 1
  })
}
