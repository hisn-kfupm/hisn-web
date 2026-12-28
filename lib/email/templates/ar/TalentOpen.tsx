import type { TalentOpenProps } from '@/lib/email/types'
import { t } from '@/lib/i18n/t'
import { TalentOpenBody } from '../parts'
import Layout from './Layout'

/** Arabic (A-27, spec §10.7): the talent form is open to someone who attended an event, with the link to it. */
export default function TalentOpen(props: TalentOpenProps) {
  return (
    <Layout preview={t('ar', 'email.talent_open.heading')}>
      <TalentOpenBody locale="ar" {...props} />
    </Layout>
  )
}
