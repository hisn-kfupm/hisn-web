import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Locale } from '@/lib/i18n/locale'

/* The sign-in code email, as Supabase fills it in. */

export const SITE = 'https://site.test'
export const source = readFileSync(join(process.cwd(), 'supabase/templates/otp.html'), 'utf8')

/** the email as Supabase sends it to a person with this email language; none is Arabic */
export function sent(locale: Locale | null): string {
  const parts = /^([\s\S]*)\{\{ if eq \.Data\.locale "en" \}\}([\s\S]*)\{\{ else \}\}([\s\S]*)\{\{ end \}\}\s*$/.exec(source)!
  const html = parts[1] + (locale === 'en' ? parts[2] : parts[3])
  return html.replaceAll('{{ .SiteURL }}', SITE).replaceAll('{{ .Token }}', '048213')
}
