import type { ReactNode } from 'react'
import { Body, Container, Head, Html, Preview } from '@react-email/components'
import { Frame, styles } from '../parts'

/**
 * The English emails' layout (dev-2 D2-3): left to right, with the header and footer every email
 * has (Frame). The direction is repeated on the container because some clients (Gmail) drop <html> and <body>.
 */
export default function Layout({ preview, children }: { preview: string; children: ReactNode }) {
  return (
    <Html lang="en" dir="ltr">
      <Head />
      <Preview>{preview}</Preview>
      <Body style={styles.body} dir="ltr">
        <Container style={styles.container} lang="en" dir="ltr">
          <Frame locale="en">{children}</Frame>
        </Container>
      </Body>
    </Html>
  )
}
