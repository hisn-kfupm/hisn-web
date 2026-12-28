import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/*
  The privacy policy's text (A-30, spec §7.10). The Arabic is binding and lives in content/privacy/v1.ar.md: "## <section>"
  opens a section of the page, "### " is a subheading, "- " a list item, and a blank line ends a paragraph. Read once, when
  the module loads; next.config.ts adds the file to the server's bundle.
*/

export const PRIVACY_SECTIONS = ['collect', 'use', 'access', 'retention', 'rights', 'contact'] as const
export type PrivacySection = (typeof PRIVACY_SECTIONS)[number]

export type PrivacyBlock = { kind: 'heading' | 'paragraph'; text: string } | { kind: 'list'; items: string[] }

/** Each section's blocks. Throws when a section is missing, empty or unknown, so a slip in the file fails the build. */
export function parsePrivacy(markdown: string): Record<PrivacySection, PrivacyBlock[]> {
  const sections = new Map<string, PrivacyBlock[]>()
  let current: PrivacyBlock[] | undefined
  for (const chunk of markdown.replace(/\r\n?/g, '\n').split(/\n\s*\n/)) {
    const text = chunk.trim()
    if (text === '') continue
    if (text.startsWith('## ')) {
      current = []
      sections.set(text.slice(3).trim(), current)
    } else if (!current) {
      throw new Error('privacy text before the first "## " section')
    } else if (text.startsWith('### ')) {
      current.push({ kind: 'heading', text: text.slice(4).trim() })
    } else if (text.startsWith('- ')) {
      current.push({ kind: 'list', items: text.split(/\n(?=- )/).map((item) => item.slice(2).trim()) })
    } else {
      current.push({ kind: 'paragraph', text })
    }
  }
  const unknown = [...sections.keys()].filter((name) => !(PRIVACY_SECTIONS as readonly string[]).includes(name))
  const empty = PRIVACY_SECTIONS.filter((name) => !sections.get(name)?.length)
  if (unknown.length > 0 || empty.length > 0) throw new Error(`privacy text: unknown sections [${unknown}], missing or empty [${empty}]`)
  return Object.fromEntries(sections) as Record<PrivacySection, PrivacyBlock[]>
}

export const privacyArabic = parsePrivacy(readFileSync(join(process.cwd(), 'content', 'privacy', 'v1.ar.md'), 'utf8'))
