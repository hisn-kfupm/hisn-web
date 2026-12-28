'use client'
import { useState } from 'react'
import { Copy } from 'lucide-react'
import { Button } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { t } from '@/lib/i18n/t'

/**
 * Copies the private link to an online event's QR screen (A-26, spec §7.12). If the browser refuses the clipboard, the
 * link is shown to copy by hand. Arabic only, like the rest of the admin.
 */
export function CopyScreenLink({ url }: { url: string }) {
  const [result, setResult] = useState<'copied' | 'copyFailed' | null>(null)
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setResult('copied')
    } catch {
      setResult('copyFailed')
    }
  }
  return (
    <div className="mt-4">
      <Button variant="secondary" size="sm" onClick={copy}>
        <Icon icon={Copy} size={16} />
        {t('ar', 'admin.screen.copy')}
      </Button>
      <p className="mt-2 max-w-[40rem] text-small text-muted">{t('ar', 'admin.screen.note')}</p>
      <p role="status" className={result ? 'mt-2 text-small font-semibold text-deep' : 'sr-only'}>
        {result ? t('ar', `admin.screen.${result}`) : ''}
      </p>
      {result === 'copyFailed' && (
        <input readOnly dir="ltr" value={url} aria-label={t('ar', 'admin.screen.link')} onFocus={(event) => event.target.select()} className="mt-2 h-12 w-full max-w-[40rem] border border-line bg-white px-3 text-small" />
      )}
    </div>
  )
}
