import 'server-only'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locale } from '@/lib/i18n/locale'

/*
  The consent text (A-11, spec §7.7): the Arabic is binding, the English is its translation and says so. Read once, when
  the module loads. next.config.ts adds the files to the server's bundle; without them this throws, so nothing opens.
*/

/** stored with every submission; a changed text is a new version, in new files */
export const CONSENT_VERSION = 'v1'

const read = (file: string) => readFileSync(join(process.cwd(), 'content', 'talent-consent', file), 'utf8')
const texts: Record<Locale, string> = { ar: read('v1.ar.md'), en: read('v1.en.md') }

/** as in scripts/check-content.ts */
const DRAFT = /«\s*مؤقت\s*»/

/** false while EITHER file is a draft (carries «مؤقت») or empty: the talent form can't open (HR-8) */
export const consentIsFinal: boolean = Object.values(texts).every((text) => text.trim() !== '' && !DRAFT.test(text))

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }

/** that language's text as HTML: a <p> for each paragraph (split on blank lines), everything in it escaped */
export function consentHtml(locale: Locale): string {
  return texts[locale]
    .replace(/\r\n?/g, '\n')
    .split(/\n[^\S\n]*(?:\n[^\S\n]*)+/)
    .map((paragraph) => paragraph.trim())
    .filter(Boolean)
    .map((paragraph) => `<p>${paragraph.replace(/[&<>"']/g, (c) => ESCAPES[c])}</p>`)
    .join('')
}
