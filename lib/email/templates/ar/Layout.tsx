import type { ReactNode } from 'react'
import { Body, Head, Html, Preview } from '@react-email/components'
import { Card, LightOnly, styles } from '../parts'

/**
 * The Arabic emails' layout (dev-2 D2-3): right to left, with the card, header and footer every
 * email has (Card).
 */
export default function Layout({ preview, children }: { preview: string; children: ReactNode }) {
  return (
    <Html lang="ar" dir="rtl">
      <Head>
        <LightOnly />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={styles.body} dir="rtl">
        <Card locale="ar">{children}</Card>
      </Body>
    </Html>
  )
}
