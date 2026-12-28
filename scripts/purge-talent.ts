/**
 * Deletes people's data from قاعدة المواهب, for the owner only (A-13, spec §9.5): talent rows, CV files and log rows.
 * It also marks their "your talent form is open" email (A-27) as handled in hisn-prod, so the site never sends it.
 *
 *   npx tsx scripts/purge-talent.ts --user <email> [--apply]   one person, on request
 *   npx tsx scripts/purge-talent.ts --orphans [--apply]        CVs uploaded over 24 hours ago and never submitted
 *   npx tsx scripts/purge-talent.ts --expired [--apply]        everyone past TALENT_RETENTION_MONTHS
 *
 * Without --apply it only counts. It prints counts, never personal data. How to run it: docs/runbooks/A-13-talent-purge.md.
 */
import path from 'node:path'
import { parseArgs } from 'node:util'
import type { SupabaseClient } from '@supabase/supabase-js'
import type pg from 'pg'
import { TALENT_RETENTION_MONTHS } from '@/lib/config/retention'
import { normalizeEmail } from '@/lib/email/normalize'
import { checkBucket, connectProd, connectTalent, CV_BUCKET, talentFiles } from './lib/connect'

const FILES_PER_REQUEST = 100
const USAGE = 'usage: npx tsx scripts/purge-talent.ts (--user <email> | --orphans | --expired) [--apply]'

type Purged = { people: number; rows: number; files: number }

/** People whose latest row, a withdrawal too, is older than the period. */
export async function purgeExpired(t: pg.Client, p: pg.Client, f: SupabaseClient, opts: { months: number; apply: boolean }): Promise<Purged> {
  if (!Number.isInteger(opts.months) || opts.months < 1) throw new Error('the period must be a whole number of months, 1 or more')
  const { rows } = await t.query<{ user_id: string }>(
    `select user_id from public.talent_entries group by user_id having max(created_at) < now() - make_interval(months => $1)`, [opts.months])
  return purgePeople(t, p, f, rows.map((row) => row.user_id), opts.apply)
}

/** Everyone with that address: on any submission, or on the account now (which may have uploads and no submission). */
export async function purgeUser(t: pg.Client, p: pg.Client, f: SupabaseClient, opts: { email: string; apply: boolean }): Promise<Purged> {
  const email = normalizeEmail(opts.email)
  if (!email.includes('@')) throw new Error('--user needs an email address')
  const submitted = await t.query<{ id: string }>('select distinct user_id as id from public.talent_entries where lower(trim(email)) = $1', [email])
  // the profile keeps the address it was saved with; the account's own can be newer
  const accounts = await p.query<{ id: string }>(
    `select id from auth.users where lower(trim(email)) = $1 union select id from public.profiles where lower(trim(email)) = $1`, [email])
  return purgePeople(t, p, f, [...new Set([...submitted.rows, ...accounts.rows].map((row) => row.id))], opts.apply)
}

/** Uploads older than 24 hours that no submission, of any age, refers to. */
export async function purgeOrphans(t: pg.Client, f: SupabaseClient, opts: { apply: boolean }): Promise<{ files: number }> {
  await checkBucket(f)
  const { rows } = await t.query<{ name: string }>(
    `select o.name from storage.objects o
      where o.bucket_id = $1 and o.created_at < now() - interval '24 hours'
        and not exists (select 1 from public.talent_entries e where e.cv_path = o.name)`, [CV_BUCKET])
  if (opts.apply) await deleteFiles(t, f, rows.map((row) => row.name))
  return { files: rows.length }
}

/**
 * Files, then log rows, then talent rows: the talent rows are what finds a person, so they go last, and after a failure
 * at any point a second run finds everyone again. Only the rows counted at the start are deleted: someone who sends new
 * answers meanwhile keeps them.
 */
async function purgePeople(t: pg.Client, p: pg.Client, f: SupabaseClient, people: string[], apply: boolean): Promise<Purged> {
  await checkBucket(f)
  const { rows } = await t.query<{ id: string; user_id: string; email: string | null }>('select id, user_id, email from public.talent_entries where user_id = any($1::uuid[])', [people])
  const { rows: files } = await t.query<{ name: string; user_id: string }>(
    `select name, split_part(name, '/', 1) as user_id from storage.objects where bucket_id = $1 and split_part(name, '/', 1) = any($2::text[])`,
    [CV_BUCKET, people])

  if (apply) {
    await deleteFiles(t, f, files.map((file) => file.name))
    await transaction(t, async () => {
      await t.query('delete from public.talent_entries where id = any($1::bigint[])', [rows.map((row) => row.id)])
      const back = await t.query<{ user_id: string }>('select distinct user_id from public.talent_entries where user_id = any($1::uuid[])', [people])
      const stayed = new Set(back.rows.map((row) => row.user_id))
      // committed inside: if it fails, the talent rows come back
      await transaction(p, async () => {
        const gone = people.filter((id) => !stayed.has(id))
        await suppressTalentEmail(p, gone, rows.filter((row) => row.email !== null && !stayed.has(row.user_id)))
        await p.query('delete from public.talent_submission_log where user_id = any($1::uuid[])', [gone])
      })
    })
  }
  return { people: new Set([...rows, ...files].map((row) => row.user_id)).size, rows: rows.length, files: files.length }
}

/**
 * The log row is what kept the site from sending "your talent form is open" to someone who had answered (spec §10.7).
 * In its place goes a talent_open row that is already `skipped`, for every address the person is known by: the site
 * sends that email once per address and per person, whatever became of the first. One still waiting is stopped; one
 * already sent, failed or skipped stays as it was.
 */
async function suppressTalentEmail(p: pg.Client, people: string[], submitted: { user_id: string; email: string | null }[]): Promise<void> {
  const why = 'talent data purged'
  await p.query(
    `update public.email_deliveries d set status = 'skipped', error = $2
       from public.registrations r
      where r.id = d.registration_id and r.user_id = any($1::uuid[]) and d.kind = 'talent_open' and d.status = 'queued'`, [people, why])
  // the registration, when there is one, still names the person after a change of address
  await p.query(
    `insert into public.email_deliveries (registration_id, kind, email, status, error)
     select min(r.id), 'talent_open', known.email, 'skipped', $4
       from (select user_id, lower(trim(email)) as email from unnest($2::uuid[], $3::text[]) as s(user_id, email)
             union select id, lower(trim(email)) from public.profiles where id = any($1::uuid[])
             union select id, lower(trim(email)) from auth.users where id = any($1::uuid[]) and email is not null) as known
       left join public.registrations r on r.user_id = known.user_id
      group by known.email
     on conflict ((lower(trim(email)))) where kind = 'talent_open'
     do update set status = excluded.status, error = excluded.error where email_deliveries.status = 'queued'`,
    [people, submitted.map((row) => row.user_id), submitted.map((row) => row.email), why])
}

/**
 * Through the storage API: deleting the rows of storage.objects would leave the files themselves behind. Storage also
 * answers "deleted" for files it doesn't have (another project's URL and key), so the list is read again after each request.
 */
async function deleteFiles(t: pg.Client, f: SupabaseClient, names: string[]): Promise<void> {
  for (let i = 0; i < names.length; i += FILES_PER_REQUEST) {
    const batch = names.slice(i, i + FILES_PER_REQUEST)
    const { error } = await f.storage.from(CV_BUCKET).remove(batch)
    if (error) throw new Error(`cannot delete the CV files, run it again: ${error.message}`)
    const { rows } = await t.query('select 1 from storage.objects where bucket_id = $1 and name = any($2::text[])', [CV_BUCKET, batch])
    if (rows.length > 0) throw new Error('the CV files are still there: check that the hisn-talent connection string and URL are the same project')
  }
}

async function transaction(db: pg.Client, run: () => Promise<unknown>): Promise<void> {
  await db.query('begin')
  try {
    await run()
    await db.query('commit')
  } catch (error) {
    await db.query('rollback').catch(() => {}) // a lost connection rolls back by itself; the first error is the one to show
    throw error
  }
}

async function main() {
  const { values } = parseArgs({
    options: { expired: { type: 'boolean' }, user: { type: 'string' }, orphans: { type: 'boolean' }, apply: { type: 'boolean', default: false } },
  })
  const { expired, user, orphans, apply } = values
  if ([expired, user !== undefined, orphans].filter(Boolean).length !== 1) throw new Error(USAGE)
  const months = TALENT_RETENTION_MONTHS
  if (expired && months === null) {
    console.log('retention not set')
    process.exitCode = 2
    return
  }

  const connections: pg.Client[] = []
  const open = async (connect: () => Promise<pg.Client>) => {
    const db = await connect()
    connections.push(db)
    return db
  }
  try {
    const files = talentFiles()
    const talent = await open(connectTalent)
    let result: Purged | { files: number }
    if (orphans) result = await purgeOrphans(talent, files, { apply })
    else {
      const prod = await open(connectProd)
      result = user !== undefined
        ? await purgeUser(talent, prod, files, { email: user, apply })
        : await purgeExpired(talent, prod, files, { months: months!, apply })
    }
    const counts = `${'people' in result ? `${result.people} people, ${result.rows} rows, ` : ''}${result.files} files`
    console.log(apply ? `deleted ${counts}` : `would delete ${counts} (dry run: add --apply to delete)`)
  } finally {
    await Promise.all(connections.map((db) => db.end()))
  }
}

// run only as a script, not when a test imports it
if (process.argv[1] && path.basename(process.argv[1]).startsWith('purge-talent')) {
  main().catch((error: unknown) => {
    // the message only: the full error can hold query values or connection settings
    console.error(error instanceof Error ? error.message : 'failed')
    process.exitCode = 1
  })
}
