import type { ReactNode } from 'react'
import { Body, Container, Head, Html, Preview } from '@react-email/components'
import { Frame, styles } from '../parts'

/**
 * The Arabic emails' layout (dev-2 D2-3): right to left, with the header and footer every email
 * has (Frame). The direction is repeated on the container because some clients (Gmail) drop <html> and <body>.
 */
export default function Layout({ preview, children }: { preview: string; children: ReactNode }) {
  return (
    <Html lang="ar" dir="rtl">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={styles.body} dir="rtl">
        <Container style={styles.container} lang="ar" dir="rtl">
          <Frame locale="ar">{children}</Frame>
        </Container>
      </Body>
    </Html>
  )
}
