import type { Metadata } from 'next'
import Link from 'next/link'
import { ArrowRight } from 'lucide-react'
import { Bdi } from '@/components/Bdi'
import { DoorTeam } from '@/components/admin/DoorTeam'
import { Icon } from '@/components/ui/Icon'
import { requireAdmin } from '@/lib/admin/require-admin'
import { site } from '@/lib/attendance/online'
import { supabaseProdServer } from '@/lib/db/prod'
import { t } from '@/lib/i18n/t'

// as in the admin layout: the guard answers before anything renders
export const instant = false

export const metadata: Metadata = { title: t('ar', 'admin.doorTeam.title') }

type Row = { user_id: string; profiles: { full_name_ar: string; email: string } }

/* /admin/door-team, «فريق الحضور» (spec §7.13): the volunteers, adding one by email, removing one, and the link they open. */
export default async function DoorTeamPage() {
  await requireAdmin()
  const db = await supabaseProdServer()
  const { data, error } = await db
    .from('door_team')
    .select('user_id, profiles(full_name_ar, email)')
    .order('created_at')
    .overrideTypes<Row[], { merge: false }>()
  if (error) throw new Error(`door team: could not read it (${error.message})`)
  const link = `${site()}/door`
  return (
    <>
      <Link href="/admin" className="inline-flex min-h-11 items-center gap-2 text-small font-semibold text-teal">
        {/* the admin is right to left only: back points right */}
        <Icon icon={ArrowRight} size={16} />
        <span className="draw-line pb-0.5">{t('ar', 'admin.form.back')}</span>
      </Link>
      <h1 className="mt-3 text-h1 text-deep">{t('ar', 'admin.doorTeam.title')}</h1>
      <p className="mt-2 max-w-[40rem] text-muted">{t('ar', 'admin.doorTeam.about')}</p>
      <p className="mt-2 text-muted">
        {t('ar', 'admin.doorTeam.link')} <Bdi lang="en">{link}</Bdi>
      </p>
      <DoorTeam volunteers={data.map((row) => ({ id: row.user_id, name: row.profiles.full_name_ar, email: row.profiles.email }))} />
    </>
  )
}
