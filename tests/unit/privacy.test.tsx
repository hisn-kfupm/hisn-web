import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import PrivacyPage from '@/app/[locale]/privacy/page'
import { TALENT_RETENTION_MONTHS } from '@/lib/config/retention'
import { t } from '@/lib/i18n/t'

/** a page's props for one language */
const inLocale = (locale: 'ar' | 'en') => ({ params: Promise.resolve({ locale }) })

/* dev-1 D1-6 (the page part) */
describe('privacy page', () => {
  it.each([
    ['ar', 'نحتفظ ببيانات قاعدة المواهب ٢٤ شهرًا من آخر تحديث لها.'],
    ['en', 'We keep talent pool data for 24 months after your last update.'],
  ] as const)('shows the contact address and the retention period, two years from the last update (%s)', async (locale, sentence) => {
    const { container } = render(await PrivacyPage(inLocale(locale)))
    expect(container.textContent).toContain('hisn@kfupm.edu.sa')
    expect(TALENT_RETENTION_MONTHS).toBe(24)
    expect(container.textContent).toContain(sentence)
    expect(container.textContent).not.toContain(t(locale, 'privacy.retention.unset'))
  })

  it('isolates the Latin address inside the Arabic text', async () => {
    const { container } = render(await PrivacyPage(inLocale('ar')))
    const bdi = container.querySelector('bdi')
    expect(bdi?.textContent).toBe('hisn@kfupm.edu.sa')
    expect(bdi?.getAttribute('lang')).toBe('en')
  })

  it('has one h1 and an index of its sections', async () => {
    render(await PrivacyPage(inLocale('ar')))
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1)
    const index = screen.getByRole('navigation', { name: t('ar', 'privacy.index') })
    for (const a of index.querySelectorAll('a')) {
      const id = a.getAttribute('href')!.slice(1)
      expect(document.getElementById(id)).not.toBeNull()
    }
  })
})
