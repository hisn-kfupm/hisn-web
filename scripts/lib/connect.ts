/*
  Connections for the owner's scripts (A-12, A-13), which run on the owner's machine only. The settings are in
  .env.owner.local (git-ignored). They can read and delete everything in قاعدة المواهب (HR-1): never put them in Vercel,
  GitHub or lib/, and never print one. The errors below name a setting, never its value.
*/
import { existsSync, readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import pg from 'pg'

const FILE = '.env.owner.local'

/** from the environment (tests), otherwise from the file in the current folder */
function setting(name: string): string {
  const override = process.env[name]
  if (override) return override
  if (!existsSync(FILE)) throw new Error(`missing ${FILE}`)
  // some Windows editors start the file with a byte order mark, which would become part of the first name
  const value = parseEnv(readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''))[name]
  if (!value) throw new Error(`${name} is not in ${FILE}`)
  return value
}

const isLocal = (url: URL) => ['127.0.0.1', 'localhost'].includes(url.hostname)

/** Without sslmode, pg sends everything unencrypted; so anything but this machine needs TLS that checks the server (P-1). */
async function connect(name: string): Promise<pg.Client> {
  const connectionString = setting(name)
  if (!URL.canParse(connectionString)) throw new Error(`${name} is not a connection string (special characters in the password must be percent-encoded)`)
  const url = new URL(connectionString)
  if (!isLocal(url) && !(url.searchParams.get('sslmode') === 'verify-full' && url.searchParams.get('sslrootcert'))) {
    throw new Error(`${name} must end with ?sslmode=verify-full&sslrootcert=<path of the Supabase certificate>`)
  }
  const client = new pg.Client({ connectionString })
  await client.connect()
  return client
}

export const connectTalent = (): Promise<pg.Client> => connect('TALENT_DB_URL')
export const connectProd = (): Promise<pg.Client> => connect('PROD_DB_URL')

/** Reads and deletes the CV files, in the talent-cvs bucket. */
export function talentFiles(): SupabaseClient {
  const url = setting('TALENT_SUPABASE_URL')
  const key = setting('TALENT_SERVICE_ROLE_KEY')
  if (!URL.canParse(url) || (new URL(url).protocol !== 'https:' && !isLocal(new URL(url)))) throw new Error('TALENT_SUPABASE_URL must start with https://')
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
}
