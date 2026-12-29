import type { ReactNode } from 'react'
import { Body, Head, Html, Preview } from '@react-email/components'
import { Card, LightOnly, styles } from '../parts'

/**
 * The English emails' layout (dev-2 D2-3): left to right, with the card, header and footer every
 * email has (Card).
 */
export default function Layout({ preview, children }: { preview: string; children: ReactNode }) {
  return (
    <Html lang="en" dir="ltr">
      <Head>
        <LightOnly />
      </Head>
      <Preview>{preview}</Preview>
      <Body style={styles.body} dir="ltr">
        <Card locale="en">{children}</Card>
      </Body>
    </Html>
  )
}
