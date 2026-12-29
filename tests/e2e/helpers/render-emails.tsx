import { render } from '@react-email/render'
import type { ReactElement } from 'react'
import { DELIVERY_KINDS } from '@/lib/email/types'
import { email, LINKS, online } from '@/tests/fixtures/emails'
import { sent } from '@/tests/fixtures/otp-email'

/*
  Prints every email as JSON, name → html, for email-width.spec.ts. It runs on its own, with tsx: Playwright compiles JSX
  its own way, so a spec can't import the templates.
*/
async function main() {
  const emails: Record<string, string> = {}
  const add = async (name: string, element: ReactElement) => void (emails[name] = await render(element))
  for (const locale of ['ar', 'en'] as const) {
    emails[`sign-in code, ${locale}`] = sent(locale)
    for (const kind of DELIVERY_KINDS) await add(`${kind}, ${locale}`, email(kind, locale))
    // the widest things an email carries: the check-in QR, and links and names with nowhere to break
    const checkIn = { qrSrc: 'cid:the-qr', accountUrl: `https://x.test/${locale}/account` }
    await add(`confirmation with the QR, ${locale}`, email('confirmation', locale, undefined, checkIn))
    const meetingUrl = `https://teams.microsoft.com/l/meetup-join/19%3ameeting_${'NjQ4YzQ5'.repeat(12)}%40thread.v2/0?context=%7b%22Tid%22%3a%22${'0a1b2c3d'.repeat(6)}%22%7d`
    const long = { ...LINKS[locale].event, ...online, meetingUrl, title: 'Cybersecurity'.repeat(6), presenter: 'someone.with.a.long.address@department.kfupm.edu.sa' }
    await add(`confirmation with a long link, ${locale}`, email('confirmation', locale, long))
  }
  process.stdout.write(JSON.stringify(emails))
}
void main()
