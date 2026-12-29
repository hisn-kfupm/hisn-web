import { connection } from 'next/server'
import { TalentCtaLink, type Standing } from '@/components/home/TalentCtaLink'
import { loadTalentStanding } from '@/lib/account/queries'
import { requestSession } from '@/lib/auth/request-session'
import { TALENT_FORM_OPEN } from '@/lib/config/flags'
import type { Locale } from '@/lib/i18n/locale'
import { reportError } from '@/lib/monitoring/report'

/**
 * The same button for this visitor: "join now" once they attended and the form is open, "your file" once they joined.
 * It belongs to the request, so the page renders it inside <Suspense> with <TalentCtaLink> as the fallback: the page
 * stays prerendered and only this button streams in. Signed out, the database isn't asked. The label only points the
 * way: /talent and its actions check everything again.
 */
export async function TalentCta({ locale }: { locale: Locale }) {
  await connection()
  return <TalentCtaLink locale={locale} standing={await standingOf()} />
}

async function standingOf(): Promise<Standing> {
  try {
    const session = await requestSession()
    if (!session) return 'how'
    const { talent, attended } = await loadTalentStanding(session.userId)
    if (talent?.submitted_at && !talent.withdrawn_at) return 'joined'
    return attended && TALENT_FORM_OPEN ? 'open' : 'how'
  } catch (error) {
    reportError(error, { level: 'error', tags: { area: 'talent-cta' } })
    return 'how'
  }
}
