import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PNG } from 'pngjs'
import { expect } from 'vitest'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/*
  What every Hisn email must be, the sign-in code (supabase/templates/otp.html) and the site's own (lib/email/templates):
  the band with the logo, the same in light and dark mode, and the colours; html that mail apps keep, and readable with images off.
*/
export const BRAND = { deep: '#022C33', teal: '#03606D', mint: '#5FD4AA', box: '#EDF4F2', page: '#F7FAF9' }

/** the emails' width on a computer, in CSS pixels: their card's and the band's */
const WIDTH = 560
/** the brand guide's smallest logo (components/brand/Logo.tsx) is 96 px wide with its margins; what is drawn is 369/417 of that */
const SMALLEST_LOGO = (96 * 369) / 417
/** the narrowest card on a phone: a 320 px screen, less the sign-in email's margins and the card's border */
const NARROWEST = 320 - 2 * 12 - 2

/**
 * The band at the top is one picture, the logo on the deep green from edge to edge: a dark mode recolours a background
 * (Gmail and Outlook made it pale around the logo), never a picture. One per language: the logo is on the side the text starts.
 */
export function bandFile(locale: Locale) {
  const file = readFileSync(join(process.cwd(), `public/email/header-${locale}.png`))
  const { width, height, data } = PNG.sync.read(file)
  const deep = [1, 3, 5].map((i) => parseInt(BRAND.deep.slice(i, i + 2), 16))
  let [left, right, top, bottom, opaque] = [width, -1, height, -1, true]
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const at = (y * width + x) * 4
      if (data[at + 3] !== 255) opaque = false
      if (deep.every((value, i) => data[at + i] === value)) continue
      ;[left, right, top, bottom] = [Math.min(left, x), Math.max(right, x), Math.min(top, y), Math.max(bottom, y)]
    }
  }
  // logo: the box around everything that isn't the deep green
  return { bytes: file.length, width, height, opaque, logo: { left, right: width - 1 - right, top, bottom: height - 1 - bottom, width: right - left + 1 } }
}

export function expectBandFile(locale: Locale): void {
  const { bytes, width, height, opaque, logo } = bandFile(locale)
  expect(opaque).toBe(true)
  expect(width).toBe(WIDTH * 3) // sharp on a phone
  expect(bytes).toBeLessThan(40_000)
  // deep green on every side of the logo, which is on the side the text starts
  expect(Math.min(...[logo.left, logo.right, logo.top, logo.bottom])).toBeGreaterThan(height / 10)
  const [start, end] = locale === 'ar' ? [logo.right, logo.left] : [logo.left, logo.right]
  expect(start).toBeLessThan(end / 4)
  // the band shrinks with the screen: never below the smallest logo allowed
  expect((logo.width * NARROWEST) / width).toBeGreaterThanOrEqual(SMALLEST_LOGO)
}

const attribute = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1]

export function expectHisnLook(html: string, locale: Locale, site: string): void {
  const name = t(locale, 'brand.name')

  // the band: a cell with nothing in it but its picture, from the site, and no room around it for a dark mode to recolour
  const [, cell, band] = /<td([^>]*)>\s*(<img[^>]*\/email\/[^>]*>)\s*<\/td>/.exec(html) ?? ['', '', '']
  expect(attribute(cell, 'style')).toMatch(/padding:\s*0(?:px)?\s*(?:;|$)/)
  expect(attribute(cell, 'style')).toMatch(new RegExp(`background-color:\\s*${BRAND.deep}`, 'i'))
  expect(attribute(band, 'src')).toBe(`${site}/email/header-${locale}.png`)
  // as wide as the card everywhere: Outlook on Windows reads the attributes, the rest the style
  const file = bandFile(locale)
  expect(attribute(band, 'width')).toBe(String(WIDTH))
  expect(Number(attribute(band, 'height'))).toBe((WIDTH * file.height) / file.width)
  expect(attribute(band, 'style')).toMatch(/(?:^|[\s;])width:\s*100%/)
  expect(attribute(band, 'style')).toMatch(/(?:^|[\s;])height:\s*auto/)
  // the card shrinks to any screen by itself (tests/e2e/email-width.spec.ts); Outlook on Windows, which ignores max-width,
  // gets its width from the cell around it. A table's own width in pixels makes iPhones cut the email off
  const [, around, card] = /<td([^>]*\swidth="\d+"[^>]*)>\s*(<table[^>]*>)/.exec(html) ?? ['', '', '']
  const sides = [.../padding:\s*\d+px (\d+)px/.exec(attribute(around, 'style') ?? '') ?? []].slice(1).map(Number)
  expect(Number(attribute(around, 'width')) - 2 * (sides[0] ?? 0)).toBe(WIDTH)
  expect(attribute(card, 'width')).toBe('100%')
  expect(attribute(card, 'style')).toMatch(new RegExp(`max-width:\\s*${WIDTH}px`))
  for (const table of html.match(/<table[^>]*>/g) ?? []) expect(table).not.toMatch(/\swidth="\d+"|[\s;"]width:\s*\d+px|table-layout/)
  // images off: the name in its place, white on the deep green
  expect(attribute(band, 'alt')).toBe(name)
  expect(attribute(band, 'style')).toMatch(/(?:^|[\s;])color:\s*#FFFFFF/i)
  // Apple Mail: the design is for light only, so it is left as it is
  for (const meta of ['color-scheme', 'supported-color-schemes']) expect(html).toMatch(new RegExp(`<meta (?=[^>]*name="${meta}")(?=[^>]*content="light")`))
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
