import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { AreaDocument } from '@/components/admin/AreaDocument'
import { requireDoor } from '@/lib/door/require-door'
import { t } from '@/lib/i18n/t'
import '../globals.css'

export const metadata: Metadata = {
  title: { default: t('ar', 'admin.door.area'), template: `%s · ${t('ar', 'admin.door.area')}` },
  robots: { index: false, follow: false },
}

// as in the admin's layout: the guard answers before anything renders
export const instant = false

/**
 * The door team's own root layout (spec §7.13): Arabic only, outside the locale segment and outside the admin.
 * requireDoor() runs first; each page and server action calls it again.
 */
export default async function DoorLayout({ children }: { children: ReactNode }) {
  await requireDoor()
  return (
    <AreaDocument home="/door" homeLabel={t('ar', 'admin.door.home')} area={t('ar', 'admin.door.area')}>
      {children}
    </AreaDocument>
  )
}
