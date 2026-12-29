import { describe, expect, it } from 'vitest'
import { render, screen } from '@testing-library/react'
import PrivacyPage from '@/app/[locale]/privacy/page'
import { TALENT_RETENTION_MONTHS } from '@/lib/config/retention'
import { t } from '@/lib/i18n/t'
import { PRIVACY_SECTIONS, parsePrivacy } from '@/lib/privacy/text'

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

  it('gives the full Arabic policy: every section has text, none is a placeholder', async () => {
    const { container } = render(await PrivacyPage(inLocale('ar')))
    for (const s of PRIVACY_SECTIONS) expect(container.querySelector(`#privacy-${s}`)!.textContent!.length, s).toBeGreaterThan(150)
    expect(container.textContent).not.toContain('مؤقت')
    expect(container.textContent).not.toContain(t('ar', 'privacy.pending'))
  })

  it('says who sees talent data and what an organization gets (HR-3)', async () => {
    const { container } = render(await PrivacyPage(inLocale('ar')))
    const access = container.querySelector('#privacy-access')!.textContent
    expect(access).toContain('لا يطّلع على بيانات قاعدة المواهب إلا أعضاء حصن المخوّلون')
    expect(access).toContain('لا نشارك قاعدة المواهب كاملةً مع أي جهة')
  })

  it('invites questions about your data, with the address as a link, and names no authority or belief', async () => {
    const { container } = render(await PrivacyPage(inLocale('ar')))
    const rights = container.querySelector('#privacy-rights')!
    expect([...rights.querySelectorAll('h3')].at(-1)?.textContent).toBe('التواصل بخصوص بياناتك')
    expect(rights.textContent).toContain('إذا كان لديك أي استفسار أو ملاحظة بخصوص بياناتك، يسعدنا تواصلك معنا عبر hisn@kfupm.edu.sa، وسنعمل على معالجتها في أقرب وقت.')
    expect(rights.querySelector('bdi[lang="en"] a')).toHaveAttribute('href', 'mailto:hisn@kfupm.edu.sa')
    expect(container.textContent).not.toMatch(/سدايا|الهيئة السعودية للبيانات|شكوى|الشكاوى|الديني|المعتقد/)
  })
})

describe('parsePrivacy', () => {
  const all = PRIVACY_SECTIONS.map((s) => `## ${s}\n\nنص`).join('\n\n')

  it('reads paragraphs, subheadings and lists', () => {
    const text = all.replace('## use\n\nنص', '## use\n\n### عنوان\n\n- أول\n- ثانٍ\n\nنص')
    expect(parsePrivacy(text).use).toEqual([
      { kind: 'heading', text: 'عنوان' },
      { kind: 'list', items: ['أول', 'ثانٍ'] },
      { kind: 'paragraph', text: 'نص' },
    ])
  })

  it('refuses a missing, empty or unknown section', () => {
    expect(() => parsePrivacy(all.replace('## use\n\nنص\n\n', ''))).toThrow(/use/)
    expect(() => parsePrivacy(all.replace('## use\n\nنص', '## use'))).toThrow(/use/)
    expect(() => parsePrivacy(`${all}\n\n## extra\n\nنص`)).toThrow(/extra/)
  })
})
