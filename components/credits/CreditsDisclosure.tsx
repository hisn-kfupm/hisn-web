'use client'

import { useEffect, useRef, type ReactNode } from 'react'

/**
 * One small closed line that shows its content when it is clicked: a native <details>, so the keyboard and screen readers
 * work without more code. An address that ends in its #id (the old /credits page redirects to one) opens it.
 */
export function CreditsDisclosure({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null)
  useEffect(() => {
    const openFromAddress = () => {
      const details = ref.current
      if (!details || window.location.hash !== `#${id}`) return
      details.open = true
      // the browser scrolled while it was still closed, which left the line at the bottom of the screen
      details.scrollIntoView()
    }
    openFromAddress()
    window.addEventListener('hashchange', openFromAddress)
    return () => window.removeEventListener('hashchange', openFromAddress)
  }, [id])
  return (
    <details ref={ref} id={id} className="scroll-mt-[calc(var(--header-h)+1.5rem)] border-t border-line pt-4 text-small text-muted">
      <summary className="w-fit cursor-pointer py-3 hover:text-teal">{label}</summary>
      {children}
    </details>
  )
}
