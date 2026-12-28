// A-11, HR-8: the talent form can't open without final consent text in both languages.
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))

const files = vi.hoisted(() => ({ ar: '', en: '' }))
vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  const read = (path: unknown, ...rest: unknown[]) => {
    const consent = /content[\\/]talent-consent[\\/]v1\.(ar|en)\.md$/.exec(String(path))
    if (consent) return files[consent[1] as 'ar' | 'en']
    return (fs.readFileSync as (...args: unknown[]) => unknown)(path, ...rest)
  }
  return { ...fs, readFileSync: read, default: { ...fs, readFileSync: read } }
})

const real = await vi.importActual<typeof import('node:fs')>('node:fs')
const text = (path: string) => real.readFileSync(join(process.cwd(), path), 'utf8')
const FINAL = { ar: text('tests/fixtures/talent-consent-final.ar.md'), en: text('tests/fixtures/talent-consent-final.en.md') }
const DRAFT = { ar: 'نص «مؤقت»\n', en: 'Text «مؤقت»\n' }

/** the modules, loaded afresh with this environment and these consent files */
async function load(flag: string | undefined, consent: { ar: string; en: string }) {
  vi.resetModules()
  vi.stubEnv('TALENT_FORM_OPEN', flag)
  Object.assign(files, consent)
  const { TALENT_FORM_OPEN } = await import('@/lib/config/flags')
  return { TALENT_FORM_OPEN, ...(await import('@/lib/talent/consent')) }
}

afterEach(() => vi.unstubAllEnvs())

describe('TALENT_FORM_OPEN', () => {
  it.each([
    ['both files are drafts', DRAFT, false],
    ['only the Arabic is final', { ...DRAFT, ar: FINAL.ar }, false],
    ['only the English is final', { ...DRAFT, en: FINAL.en }, false],
    ['a file is empty', { ...FINAL, ar: ' \n' }, false],
    ['both files are final', FINAL, true],
  ])("with 'true' and %s", async (_case, consent, open) => {
    const loaded = await load('true', consent)
    expect(loaded.TALENT_FORM_OPEN).toBe(open)
    expect(loaded.consentIsFinal).toBe(open)
  })

  it.each([undefined, '', 'false', 'TRUE', '1'])('with %s and final files, closed', async (flag) => {
    expect((await load(flag, FINAL)).TALENT_FORM_OPEN).toBe(false)
  })
})

describe('consentHtml', () => {
  it("returns that language's paragraphs", async () => {
    const { consentHtml } = await load('true', FINAL)
    for (const locale of ['ar', 'en'] as const) {
      const paragraphs = FINAL[locale].trim().split('\n\n')
      expect(paragraphs.length).toBeGreaterThan(1)
      expect(consentHtml(locale)).toBe(paragraphs.map((p) => `<p>${p}</p>`).join(''))
    }
  })

  it('escapes HTML, and splits on blank lines with Windows line endings too', async () => {
    const { consentHtml } = await load('true', { ...FINAL, en: 'a <b> & "c"\r\nd\r\n \r\n<script>\r\n' })
    expect(consentHtml('en')).toBe('<p>a &lt;b&gt; &amp; &quot;c&quot;\nd</p><p>&lt;script&gt;</p>')
  })
})

it('the English consent in the repo says that the Arabic prevails', () => {
  // read past the mock
  expect(text('content/talent-consent/v1.en.md')).toContain('the Arabic text prevails')
  expect(text('content/talent-consent/v1.ar.md')).not.toBe('')
})
