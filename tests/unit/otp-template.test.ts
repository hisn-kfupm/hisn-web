// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { CONTACT_EMAIL } from '@/lib/config/contact'
import type { Locale } from '@/lib/i18n/locale'
import { expectBandFile, expectHisnLook } from '@/tests/fixtures/email-look'

/*
  The sign-in code email. Local Supabase reads supabase/templates/otp.html; for hisn-dev and hisn-prod it is pasted into
  the dashboard, so the file must stand on its own.
*/
const SITE = 'https://site.test'
const source = readFileSync(join(process.cwd(), 'supabase/templates/otp.html'), 'utf8')

/** the email as Supabase sends it to a person with this email language; none is Arabic */
function sent(locale: Locale | null): string {
  const parts = /^([\s\S]*)\{\{ if eq \.Data\.locale "en" \}\}([\s\S]*)\{\{ else \}\}([\s\S]*)\{\{ end \}\}\s*$/.exec(source)!
  const html = parts[1] + (locale === 'en' ? parts[2] : parts[3])
  return html.replaceAll('{{ .SiteURL }}', SITE).replaceAll('{{ .Token }}', '048213')
}
const COPY = {
  ar: ['رمز الدخول إلى حصن', 'استخدم هذا الرمز لتسجيل الدخول:', 'الرمز صالح لمدة 10 دقائق.', 'إذا لم تطلب هذا الرمز فتجاهل هذه الرسالة.', 'للاستفسار:'],
  en: ['Your Hisn sign-in code', 'Use this code to sign in:', 'The code is valid for 10 minutes.', "If you didn't request this code, ignore this email.", 'Questions:'],
}

describe('the sign-in code email', () => {
  it.each(['ar', 'en'] as const)('looks like Hisn, and reads with images off (%s)', (locale) => expectHisnLook(sent(locale), locale, SITE))

  it.each(['ar', 'en'] as const)('says what it always said, in its language only (%s)', (locale) => {
    const html = sent(locale)
    for (const line of COPY[locale]) expect(html).toContain(line)
    for (const line of COPY[locale === 'ar' ? 'en' : 'ar']) expect(html).not.toContain(line)
    expect(html).toContain(`<bdi>${CONTACT_EMAIL}</bdi>`)
  })

  it('is in Arabic for a person with no email language yet', () => expect(sent(null)).toBe(sent('ar')))

  it('shows the code once, as text, left to right, and has no link to press', () => {
    for (const locale of ['ar', 'en'] as const) {
      const html = sent(locale)
      expect(html.split('048213')).toHaveLength(2)
      expect(html).toMatch(/dir="ltr"[^>]*>\s*<bdi>048213<\/bdi>/)
      expect(html).not.toMatch(/<a\b|href=|ConfirmationURL|TokenHash/)
    }
    // nothing else for Supabase to fill in: a typo here would break every sign-in email
    expect(new Set(source.match(/\{\{[^}]*\}\}/g))).toEqual(new Set(['{{ if eq .Data.locale "en" }}', '{{ else }}', '{{ end }}', '{{ .Token }}', '{{ .SiteURL }}']))
  })
})

it.each(['ar', 'en'] as const)('the band is one solid picture, sharp on a phone, and small (%s)', (locale) => expectBandFile(locale))

// emails sent before the band was a picture still load it
it('the old logo file stays', () => expect(existsSync(join(process.cwd(), 'public/email/logo.png'))).toBe(true))
