'use client'
import type { JSX, ReactNode } from 'react'
import { useFormStatus } from 'react-dom'
import { Button } from '@/components/ui/Buttons'

type Props = {
  title: string
  body: ReactNode
  confirmLabel: string
  /** a server action; it ends by redirecting to the page's result */
  action: (formData: FormData) => Promise<void>
  /** posted with the form, e.g. the link's token */
  hidden: Record<string, string>
}

/**
 * The confirm step of a link from an email (dev-2 D2-12, shared with D2-13; spec §7.9, HR-5): opening the link
 * only shows this, and nothing changes until the one button posts the form. The button is disabled while the
 * action runs, so repeated taps on a slow connection post once. For the dark page head, under what it confirms.
 */
export function ConfirmPage({ title, body, confirmLabel, action, hidden }: Props): JSX.Element {
  return (
    <div className="mt-10 max-w-[38rem] border-t border-white/15 pt-8">
      <h2 className="text-[1.5rem] leading-[1.45] font-bold text-white">{title}</h2>
      <div className="mt-3 text-[1.0625rem] leading-[1.8] text-on-dark">{body}</div>
      <form action={action} className="mt-7">
        {Object.entries(hidden).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <Submit label={confirmLabel} />
      </form>
    </div>
  )
}

function Submit({ label }: { label: string }) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" tone="dark" size="lg" disabled={pending} aria-busy={pending || undefined} className="min-w-[14rem]">
      {label}
    </Button>
  )
}
