import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { AreaDocument } from '@/components/admin/AreaDocument'
import { requireAdmin } from '@/lib/admin/require-admin'
import { t } from '@/lib/i18n/t'
import '../globals.css'

export const metadata: Metadata = {
  title: { default: t('ar', 'admin.area'), template: `%s · ${t('ar', 'admin.area')}` },
  robots: { index: false, follow: false },
}

/*
  The guard below reads the visitor's session, so the admin can't be a static shell, and it must
  answer before anything renders (a real redirect, no flash of the page). instant = false lets the
  admin block on the server; Cache Components would otherwise reject the request read outside
  <Suspense> (Next docs: Authentication with Cache Components).
*/
export const instant = false

/**
 * The admin's own root layout (dev-1 D1-1, D1-13): Arabic only, right to left, outside the locale
 * segment. requireAdmin() runs first; each page and server action calls it again, because a layout
 * doesn't run on navigation between its pages.
 */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requireAdmin()
  return (
    <AreaDocument home="/admin" homeLabel={t('ar', 'admin.home')} area={t('ar', 'admin.area')}>
      {children}
    </AreaDocument>
  )
}
