// @vitest-environment node
// A-30, HR-8: the approved consent, word for word (29 Dec 2026). The Arabic is binding; a change to it is a new version, in new files.
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { findPlaceholders } from '../../scripts/check-content'
import { consentHtml, consentIsFinal } from '@/lib/talent/consent'
import { t } from '@/lib/i18n/t'

vi.mock('server-only', () => ({}))

const AR =
  'تحتفظ حصن ببياناتك، ويتولّى فريقها فرزها وتحليلها، ولا يطّلع عليها إلا الأشخاص المخوَّلون. لا نشارك قاعدة المواهب كاملةً مع أي جهة، وإنما نشارك ملفك فقط عند ترشيحك لفرصة تناسبك في التدريب أو التوظيف أو البحث العلمي. ويشمل ملفك جميع ما أدخلته في هذا النموذج، وسيرتك الذاتية، والفعاليات التي حضرتها مع حصن. ويحقّ لك طلب حذف بياناتك في أي وقت.'
const EN =
  'Hisn keeps your data. Its team sorts and analyzes it, and only authorized people can access it. We never share the talent pool as a whole with any organization. We share only your file, and only when you are nominated for a suitable opportunity in training, employment or research. Your file includes everything you entered in this form, your CV, and the Hisn events you attended. You may request deletion of your data at any time.'

const FILES = { ar: 'content/talent-consent/v1.ar.md', en: 'content/talent-consent/v1.en.md' }

describe('the approved talent consent', () => {
  it('the Arabic file is the binding text and nothing else', () => {
    expect(readFileSync(FILES.ar, 'utf8')).toBe(`${AR}\n`)
    expect(consentHtml('ar')).toBe(`<p>${AR}</p>`)
  })

  it('the English file is its translation, then the notice that the Arabic prevails (HR-8)', () => {
    expect(readFileSync(FILES.en, 'utf8')).toBe(`${EN}\n\nThis is a translation; the Arabic text prevails.\n`)
  })

  it('neither file is a draft', () => {
    expect(findPlaceholders(Object.values(FILES))).toEqual([])
    expect(consentIsFinal).toBe(true)
  })

  it('the checkbox has the approved words in both languages', () => {
    expect(t('ar', 'talent.consent.agree')).toBe('أوافق على حفظ بياناتي في قاعدة مواهب حصن، وعلى مشاركة ملفي مع الجهات عند ترشيحي لفرصة تناسبني.')
    expect(t('en', 'talent.consent.agree')).toBe(
      'I agree to Hisn storing my data in the Hisn talent pool, and to sharing my file with organizations when I am nominated for a suitable opportunity.',
    )
  })
})
