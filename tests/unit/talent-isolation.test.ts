// HR-1: talent data is write-only, and only app/talent/actions.ts may reach the talent client.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const insert = vi.fn()
const select = vi.fn()
const from = vi.fn(() => ({ insert, select }))
const createClient = vi.fn(() => ({ from }))

vi.mock('@supabase/supabase-js', () => ({ createClient }))

const THIS_FILE = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(THIS_FILE), '../..')
const TALENT_MODULE = join(ROOT, 'lib', 'db', 'talent')
const SKIP_DIRS = new Set(['node_modules', '.next', '.git', '.vercel', 'coverage'])
const CODE_FILE = /\.(ts|tsx|js|jsx|mjs|cjs)$/

function walk(dir: string, match: RegExp): string[] {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
  return entries.flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return SKIP_DIRS.has(entry.name) ? [] : walk(path, match)
    return match.test(entry.name) ? [path] : []
  })
}

const rel = (path: string) => relative(ROOT, path).split(sep).join('/')

// Every module specifier in a file: static imports, re-exports, side-effect imports, import(), require().
function specifiers(source: string): string[] {
  const patterns = [
    /\bfrom\s*['"]([^'"]+)['"]/g,
    /\bimport\s*['"]([^'"]+)['"]/g,
    /\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
    /\brequire\s*\(\s*['"]([^'"]+)['"]\s*\)/g,
  ]
  return patterns.flatMap((pattern) => [...source.matchAll(pattern)].map((m) => m[1]))
}

function resolvesToTalentModule(file: string, spec: string): boolean {
  let target: string
  if (spec.startsWith('@/')) target = join(ROOT, spec.slice(2))
  else if (spec.startsWith('.')) target = resolve(dirname(file), spec)
  else return false
  target = target.replace(/\.(ts|tsx|js|jsx|mjs|cjs)$/, '').replace(/[\\/]index$/, '')
  return target === TALENT_MODULE
}

describe('talent isolation (HR-1)', () => {
  it('only app/talent/actions.ts imports lib/db/talent', () => {
    const files = ['app', 'components', 'lib'].flatMap((d) => walk(join(ROOT, d), /\.(ts|tsx)$/))
    const importers = files
      .filter((file) => specifiers(readFileSync(file, 'utf8')).some((s) => resolvesToTalentModule(file, s)))
      .map(rel)
    expect(importers).toEqual(['app/talent/actions.ts'])
  })

  /** code files that contain `needle`, this one aside */
  const mentions = (needle: string) =>
    walk(ROOT, CODE_FILE)
      .filter((file) => file !== THIS_FILE && readFileSync(file, 'utf8').includes(needle))
      .map(rel)
      .sort()

  // The owner's scripts (A-12, A-13) run on the owner's machine only, with their own key; the site never holds it
  const OWNER_SCRIPTS = ['scripts/lib/connect.ts', 'tests/scripts/export.test.ts', 'tests/scripts/purge.test.ts']

  it('only lib/db/talent.ts and the owner scripts mention the talent env variables', () => {
    expect(mentions('TALENT_SUPABASE_')).toEqual(['lib/db/talent.ts', ...OWNER_SCRIPTS])
  })

  it('only the owner scripts mention the key and connection string that can read everyone', () => {
    expect(mentions('TALENT_SERVICE_ROLE_KEY')).toEqual(OWNER_SCRIPTS)
    expect(mentions('TALENT_DB_URL')).toEqual(OWNER_SCRIPTS)
  })

  it('nothing in the site imports a script', () => {
    const importers = ['app', 'components', 'lib']
      .flatMap((d) => walk(join(ROOT, d), CODE_FILE))
      .filter((file) => specifiers(readFileSync(file, 'utf8')).some((s) => /(^@|\.\.)\/scripts\//.test(s)))
      .map(rel)
    expect(importers).toEqual([])
  })

  it('lib/db/talent.ts selects nothing, and its only read is own_talent_entry', () => {
    const source = readFileSync(`${TALENT_MODULE}.ts`, 'utf8').replace(/\/\/.*$/gm, '')
    expect(source).not.toMatch(/\.select\b/)
    expect([...source.matchAll(/\.rpc\(\s*([^,)]*)/g)].map((m) => m[1])).toEqual(["'own_talent_entry'"])
    // storage: only the upload link, never download, list, createSignedUrl(s), getPublicUrl, move, copy, remove or update
    expect([...source.matchAll(/\.(\w*(?:[uU]rls?|download|list|move|copy|remove|update|upsert|delete))\(/g)].map((m) => m[1])).toEqual(['createSignedUploadUrl'])
  })

  describe('insertTalentEntry', () => {
    beforeEach(() => {
      insert.mockReset()
      select.mockReset()
      from.mockClear()
    })

    // A thenable that also exposes .select(), so chaining .select() would be recorded.
    function insertResult(result: { error: { message: string } | null }) {
      return { select, then: (ok: (v: unknown) => unknown, fail?: (e: unknown) => unknown) => Promise.resolve(result).then(ok, fail) }
    }

    it('inserts the row once into talent_entries and never selects', async () => {
      insert.mockReturnValue(insertResult({ error: null }))
      const { insertTalentEntry } = await import('@/lib/db/talent')
      const row = { user_id: 'u', kind: 'withdrawal' as const }

      await insertTalentEntry(row)

      expect(from).toHaveBeenCalledWith('talent_entries')
      expect(insert).toHaveBeenCalledTimes(1)
      expect(insert).toHaveBeenCalledWith(row)
      expect(select).not.toHaveBeenCalled()
    })

    it('rejects with the database error', async () => {
      insert.mockReturnValue(insertResult({ error: { message: 'denied' } }))
      const { insertTalentEntry } = await import('@/lib/db/talent')

      await expect(insertTalentEntry({ user_id: 'u', kind: 'withdrawal' })).rejects.toMatchObject({ message: 'denied' })
      expect(select).not.toHaveBeenCalled()
    })
  })
})
