import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect } from 'vitest'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/*
  What every Hisn email must be, the sign-in code (supabase/templates/otp.html) and the site's own (lib/email/templates):
  the logo and the colours, html that mail apps keep, and readable with images off.
*/
export const BRAND = { deep: '#022C33', teal: '#03606D', mint: '#5FD4AA', box: '#EDF4F2', page: '#F7FAF9' }

/** the logo's file: width and height in pixels, and whether it has no transparency (a dark mode would show through it) */
export function logoFile(): { width: number; height: number; opaque: boolean } {
  const png = readFileSync(join(process.cwd(), 'public/email/logo.png'))
  expect(png.subarray(1, 4).toString()).toBe('PNG')
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), opaque: png[25] === 2 || png[25] === 3 }
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

export function expectHisnLook(html: string, locale: Locale, site: string): void {
  const name = t(locale, 'brand.name')

  // the logo, from the site: at its file's proportions, and in its place the name in white on the deep band
  const logo = /<img[^>]*\/email\/logo\.png[^>]*>/.exec(html)?.[0] ?? ''
  expect(attribute(logo, 'src')).toBe(`${site}/email/logo.png`)
  expect(attribute(logo, 'alt')).toBe(name)
  expect(attribute(logo, 'style')).toMatch(/color:\s*#FFFFFF/i)
  const [width, height] = [Number(attribute(logo, 'width')), Number(attribute(logo, 'height'))]
  const file = logoFile()
  expect(width).toBeGreaterThanOrEqual(96) // the brand guide's smallest logo (components/brand/Logo.tsx)
  expect(width / height).toBeCloseTo(file.width / file.height, 1)
  // the last colour opened before the logo is the deep band's
  const before = html.slice(0, html.indexOf(logo))
  expect([...before.matchAll(/background-color:\s*(#[0-9a-f]{6})/gi)].at(-1)?.[1].toUpperCase()).toBe(BRAND.deep)
  for (const colour of Object.values(BRAND)) expect(html.toUpperCase(), colour).toContain(colour)

  // mail apps drop or break these
  expect(html).not.toMatch(/<(?:style|script|svg|form|iframe|video)\b|rel="stylesheet"/i)
  expect(html).not.toMatch(/background-image|url\(|display:\s*(?:flex|grid)|position:|class=/i)
  expect(html).not.toMatch(/src="(?!https?:|cid:)/i)

  // Gmail drops <html> and <body>, so the direction is on the outer table too
  const dir = locale === 'ar' ? 'rtl' : 'ltr'
  const outer = html.slice(html.indexOf('<body')).match(/<table[^>]*\sdir="[^"]*"[^>]*>/)?.[0] ?? ''
  expect(attribute(outer, 'dir')).toBe(dir)
  expect(attribute(outer, 'lang')).toBe(locale)

  // images off: all of the text is there, starting with the name
  const text = html.slice(html.indexOf('<body')).replace(/<img[^>]*alt="([^"]*)"[^>]*>/g, ' $1 ').replace(/<[^>]*>/g, ' ')
  expect(text).toContain(name)
}
