// The footer's supervision line: the deanship's own logo, in the version made for dark backgrounds.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import { StudentAffairsLogo } from '@/components/brand/StudentAffairsLogo'
import { Footer } from '@/components/Footer'
import { t } from '@/lib/i18n/t'

const DIR = '/images/brand'

describe('Footer: the Deanship of Student Affairs', () => {
  it('says who supervises Hisn, beside the white logo with Arabic alt text', () => {
    render(<Footer locale="ar" />)
    expect(screen.getByText('بإشراف عمادة شؤون الطلاب')).toBeInTheDocument()
    const logo = screen.getByRole('img', { name: 'شعار عمادة شؤون الطلاب في جامعة الملك فهد للبترول والمعادن' })
    expect(logo).toHaveAttribute('src', `${DIR}/student-affairs-white.webp`)
    expect(logo).toHaveAttribute('loading', 'lazy')
  })

  it('has its English on /en', () => {
    render(<Footer locale="en" />)
    expect(screen.getByText(t('en', 'footer.supervision'))).toBeInTheDocument()
    expect(screen.getByRole('img', { name: t('en', 'footer.supervision.logo') })).toBeInTheDocument()
  })

  it('keeps the colour version for light backgrounds', () => {
    render(<StudentAffairsLogo locale="ar" tone="primary" />)
    expect(screen.getByRole('img')).toHaveAttribute('src', `${DIR}/student-affairs-color.webp`)
  })

  it.each(['white', 'color'])('the %s file is small, transparent and in the drawn proportions', async (version) => {
    const file = readFileSync(join(process.cwd(), 'public', DIR, `student-affairs-${version}.webp`))
    expect(file.length).toBeLessThan(20_000)
    const { width, height, hasAlpha } = await sharp(file).metadata()
    expect(hasAlpha).toBe(true)
    render(<StudentAffairsLogo locale="ar" tone={version === 'white' ? 'reversed' : 'primary'} />)
    const img = screen.getByRole('img')
    expect(Number(img.getAttribute('width')) / Number(img.getAttribute('height'))).toBeCloseTo(width / height, 1)
  })
})
