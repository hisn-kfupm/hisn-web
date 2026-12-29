import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { render, screen, within } from '@testing-library/react'
import PrivacyPage from '@/app/[locale]/privacy/page'
import { CreditsList } from '@/components/credits/CreditsList'
import { Footer } from '@/components/Footer'
import { CREDITS_FILE, parseCredits } from '@/lib/data/credits'
import { allImages } from '@/lib/data/images'
import { t } from '@/lib/i18n/t'
import { PRIVACY_SECTIONS } from '@/lib/privacy/text'

/** a page's props for one language */
const inLocale = (locale: 'ar' | 'en') => ({ params: Promise.resolve({ locale }) })

/* CC BY and CC BY-SA ask for the credit to stay with the site: public/images/stand-in/CREDITS.md
   is shown at the end of the privacy page while the stand-in photos are in use. */
const SAMPLE = `# Stand-in photographs

Some intro.

| File | Author | Source | Licence |
|---|---|---|---|
| \`hero-circuit-traces.jpg\` | Peter Shanks from Hobart, Australia | [Green circuit board II (2389301870).jpg](https://commons.wikimedia.org/wiki/File:Green_circuit_board_II_(2389301870).jpg) | [CC BY 2.0](https://creativecommons.org/licenses/by/2.0) |
| \`hero-satellite-cleanroom.jpg\` | NASA | [AIM in clean room.jpg](https://commons.wikimedia.org/wiki/File:AIM_in_clean_room.jpg) | Public domain (US government work) |
`

describe('parseCredits', () => {
  it('reads each row of the credits table, brackets inside a link included', () => {
    expect(parseCredits(SAMPLE)).toEqual([
      {
        file: 'hero-circuit-traces.jpg',
        author: 'Peter Shanks from Hobart, Australia',
        title: 'Green circuit board II (2389301870).jpg',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:Green_circuit_board_II_(2389301870).jpg',
        license: 'CC BY 2.0',
        licenseUrl: 'https://creativecommons.org/licenses/by/2.0',
      },
      {
        file: 'hero-satellite-cleanroom.jpg',
        author: 'NASA',
        title: 'AIM in clean room.jpg',
        sourceUrl: 'https://commons.wikimedia.org/wiki/File:AIM_in_clean_room.jpg',
        license: 'Public domain (US government work)',
        licenseUrl: null,
      },
    ])
  })
})

describe('the stand-in photo credits', () => {
  const credits = parseCredits(readFileSync(join(process.cwd(), CREDITS_FILE), 'utf8'))

  it('credit every photo the site shows', () => {
    const files = new Set(credits.map((c) => c.file))
    for (const image of allImages) expect(files.has(image.src.split('/').pop() as string)).toBe(true)
  })

  it('list each photo with its source, author and licence, the Latin text isolated', () => {
    const { container } = render(<CreditsList locale="ar" credits={credits} />)
    const rows = container.querySelectorAll<HTMLElement>('[data-credit]')
    expect(rows).toHaveLength(credits.length)
    credits.forEach((credit, i) => {
      expect(within(rows[i]).getByRole('link', { name: credit.title })).toHaveAttribute('href', credit.sourceUrl)
      expect([...rows[i].querySelectorAll('bdi[lang="en"]')].map((bdi) => bdi.textContent)).toContain(credit.author)
      // a licence with a deed links to it; public domain is the Arabic label, not the raw English cell
      if (credit.licenseUrl) {
        expect(within(rows[i]).getByRole('link', { name: credit.license })).toHaveAttribute('href', credit.licenseUrl)
      } else {
        expect(rows[i].textContent).toContain(t('ar', 'credits.publicDomain'))
        expect(rows[i].textContent).not.toContain(credit.license)
      }
    })
  })

  it('are small, plain text: no thumbnails', () => {
    const { container } = render(<CreditsList locale="ar" credits={credits} />)
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('ul')).toHaveClass('text-small')
  })
})

describe('the credits on the privacy page', () => {
  const credits = parseCredits(readFileSync(join(process.cwd(), CREDITS_FILE), 'utf8'))

  it('are its last section, «حقوق الصور», with the intro and every photo', async () => {
    const { container } = render(await PrivacyPage(inLocale('ar')))
    const last = [...container.querySelectorAll('section')].at(-1)!
    expect(last).toHaveAttribute('id', 'privacy-credits')
    expect(within(last).getByRole('heading', { level: 2 })).toHaveTextContent(/^حقوق الصور$/)
    expect(last).toHaveTextContent(t('ar', 'credits.intro'))
    expect(last.querySelectorAll('[data-credit]')).toHaveLength(credits.length)
    expect(container.querySelectorAll('[data-credit]')).toHaveLength(credits.length)
  })

  it.each(['ar', 'en'] as const)('are not in its contents menu (%s)', async (locale) => {
    render(await PrivacyPage(inLocale(locale)))
    const index = screen.getByRole('navigation', { name: t(locale, 'privacy.index') })
    expect(index.querySelectorAll('a')).toHaveLength(PRIVACY_SECTIONS.length)
    expect(index.querySelector('a[href="#privacy-credits"]')).toBeNull()
    expect(index).not.toHaveTextContent(t(locale, 'credits.title'))
  })
})

describe('Footer', () => {
  it.each(['ar', 'en'] as const)('has no link to the photo credits (%s)', (locale) => {
    const { container } = render(<Footer locale={locale} />)
    expect(container.querySelector('a[href*="credits"]')).toBeNull()
    expect(container).not.toHaveTextContent(t(locale, 'credits.title'))
  })
})
