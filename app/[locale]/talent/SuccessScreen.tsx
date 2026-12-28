'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { Copy, Printer } from 'lucide-react'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/** one answered question, in the page's language */
export type Answer = { key: string; label: string; value: string }

/**
 * After a submission (#56, A-28, spec §7.7): the answers once, from what was typed in this browser,
 * never read back from the server, with copy and print. Focus moves to its heading, so the change is
 * read out and the person starts at the top.
 */
export function SuccessScreen({ locale, answers }: { locale: Locale; answers: Answer[] }) {
  const id = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    heading.current?.focus()
  }, [])

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(answers.map((answer) => `${answer.label}: ${answer.value}`).join('\n'))
      setCopied(true)
    } catch {
      // no clipboard (blocked, or an old browser): the answers stay on screen to select by hand
    }
  }

  return (
    <section aria-labelledby={`${id}-title`} className="max-w-3xl border-t-4 border-mint bg-white p-5 sm:p-8">
      <h3 ref={heading} id={`${id}-title`} tabIndex={-1} className="text-[1.5rem] leading-[1.4] font-bold text-deep outline-none">
        {t(locale, 'talent.success.title')}
      </h3>
      <p className="mt-2 text-muted">{t(locale, 'talent.success.body')}</p>
      <dl className="mt-6 grid gap-4">
        {answers.map((answer) => (
          <div key={answer.key} className="min-w-0 border-b border-line pb-3">
            <dt className="text-small text-muted">{answer.label}</dt>
            <dd dir="auto" className="mt-1 font-semibold break-words whitespace-pre-line text-deep">
              {answer.value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-6 flex flex-wrap items-center gap-3 print:hidden">
        <Button onClick={copy}>
          <Icon icon={Copy} size={18} />
          {t(locale, 'talent.success.copy')}
        </Button>
        <Button variant="secondary" onClick={() => window.print()}>
          <Icon icon={Printer} size={18} />
          {t(locale, 'talent.success.print')}
        </Button>
        <p role="status" className={copied ? 'text-small font-semibold text-success' : 'sr-only'}>
          {copied ? t(locale, 'talent.success.copied') : ''}
        </p>
      </div>
    </section>
  )
}
