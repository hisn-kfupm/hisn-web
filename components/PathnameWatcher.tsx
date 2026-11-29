'use client'
import { Suspense, useLayoutEffect } from 'react'
import { usePathname } from 'next/navigation'

function Watch({ onChange }: { onChange: (pathname: string) => void }) {
  const pathname = usePathname()
  // a layout effect, so the new address is known before any page's own effects run
  useLayoutEffect(() => onChange(pathname), [pathname, onChange])
  return null
}

/**
 * Calls onChange with the address (usePathname) on mount and after every navigation.
 *
 * usePathname() suspends while `next build` prerenders a route whose address it doesn't know yet,
 * such as /[locale]/[...rest]; outside a <Suspense> boundary that fails the build. A component that
 * only needs to react to the address keeps it here instead, in its own boundary. Both the fallback
 * and the watcher render nothing, so the page looks the same before and after the address is known
 * and nothing flickers.
 */
export function PathnameWatcher({ onChange }: { onChange: (pathname: string) => void }) {
  return (
    <Suspense fallback={null}>
      <Watch onChange={onChange} />
    </Suspense>
  )
}
