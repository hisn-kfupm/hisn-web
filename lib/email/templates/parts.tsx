import type { CSSProperties, ReactNode } from 'react'
import { Button, Container, Heading, Hr, Img, Link, Section, Text } from '@react-email/components'
import { CONTACT_EMAIL } from '@/lib/config/contact'
import { siteUrl } from '@/lib/config/site-url'
import type {
  AnnouncementProps,
  CancelConfirmationProps,
  CheckInEmail,
  ConfirmationProps,
  EventCancelledProps,
  EventChangedProps,
  EventEmailData,
  TalentOpenProps,
  WaitlistJoinedProps,
} from '@/lib/email/types'
import { dirFor, type Locale } from '@/lib/i18n/locale'
import { arabicDigits, fmtNum, isArabicText } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'
import { formatRiyadh, formatRiyadhTimeRange } from '@/lib/time/riyadh'

/*
  What the email templates share (dev-2 D2-3): the styles, the header and footer, the event's details and the body of
  each kind. The colours and square corners are the site's (app/globals.css); the sign-in code email looks the same
  (supabase/templates/otp.html), so change both together.
  Every template in ar/ and en/ wraps a body in its own language's Layout and passes its own locale, so all
  text comes from that language's string file. Names, links and the event come in as props; D2-8 builds them
  in the delivery's language. Email clients need inline styles, and these have no left or right: the
  direction comes from each layout's dir. Blocks with a background are tables whose padding is on the cell (Box):
  Outlook ignores it anywhere else.
*/

export const FONT = "'IBM Plex Sans Arabic', Tahoma, Arial, sans-serif"
const DEEP = '#022C33'
const TEAL = '#03606D'
const MINT = '#5FD4AA'
const PAGE = '#F7FAF9'
const PALE = '#EDF4F2'
const LINE = '#DCE1E2'
const MUTED = '#416166'

export const styles = {
  body: { backgroundColor: PAGE, fontFamily: FONT, margin: '0', padding: '24px 0' },
  container: { backgroundColor: '#FFFFFF', fontFamily: FONT, maxWidth: '560px', margin: '0 auto', border: `1px solid ${LINE}` },
  // on each side of the card's cell: a space with no size
  side: { fontSize: '0', lineHeight: '0' },
  // no padding: the picture covers the band, and a dark mode recolours whatever it doesn't cover
  band: { backgroundColor: DEEP, borderBottom: `4px solid ${MINT}`, padding: '0' },
  // the colour and the font are for when images are off: the name takes them, in white on the band
  header: { color: '#FFFFFF', display: 'block', fontFamily: FONT, fontSize: '24px', fontWeight: 700, height: 'auto', lineHeight: '104px', textIndent: '28px', width: '100%' },
  // a long link or name breaks anywhere, or it would make the whole email wider than a phone
  content: { padding: '32px 28px', wordBreak: 'break-word' },
  footer: { backgroundColor: PAGE, borderTop: `1px solid ${LINE}`, padding: '16px 28px' },
  heading: { color: DEEP, fontSize: '22px', lineHeight: '1.4', margin: '0 0 16px' },
  text: { color: DEEP, fontSize: '16px', lineHeight: '1.7', margin: '0 0 16px' },
  card: { backgroundColor: PALE, borderTop: `3px solid ${MINT}`, padding: '16px 20px' },
  title: { color: TEAL, fontSize: '18px', lineHeight: '1.5', margin: '0 0 12px' },
  fact: { color: DEEP, fontSize: '15px', lineHeight: '1.6', margin: '0 0 6px' },
  position: { color: TEAL, fontSize: '18px', fontWeight: 700, lineHeight: '1.5', margin: '0 0 16px' },
  link: { color: TEAL, textDecoration: 'underline' },
  button: { backgroundColor: TEAL, color: '#FFFFFF', fontWeight: 700, padding: '14px 24px', textDecoration: 'none' },
  rule: { borderColor: LINE, margin: '24px 0 16px' },
  // shown when images are off: the alt text takes these colours
  qr: { backgroundColor: '#FFFFFF', color: DEEP, display: 'block', margin: '0 0 16px' },
  small: { color: MUTED, fontSize: '13px', lineHeight: '1.6', margin: '0' },
} satisfies Record<string, CSSProperties>

/** a block with a background and padding, which every mail app draws, and `after` px below it */
function Box({ style, after = 0, children }: { style: CSSProperties; after?: number; children: ReactNode }) {
  return (
    <table role="presentation" width="100%" border={0} cellPadding="0" cellSpacing="0" style={{ margin: `0 0 ${after}px` }}>
      <tbody>
        <tr>
          <td style={style}>{children}</td>
        </tr>
      </tbody>
    </table>
  )
}

/** where an email's images come from: a mail app loads them from the open web, so never a relative address */
const PUBLIC_SITE = 'https://hisn-sa.org'

/** the card's width on a computer (also in styles.container); on a phone it is the screen's */
const WIDTH = 560

/** in every email's <head>: the design is for light only, so Apple Mail leaves its colours as they are in dark mode */
export function LightOnly() {
  return (
    <>
      <meta name="color-scheme" content="light" />
      <meta name="supported-color-schemes" content="light" />
    </>
  )
}

/**
 * The white card everything is on, as wide as the screen up to WIDTH. Outlook on Windows ignores max-width, so there the
 * width comes from the cell around the card, between two empty ones: a cell's width is only a wish, and it gives way on a
 * phone. Never put a width in pixels on a table instead: iPhones ignore a max-width in % on it, and cut the email off.
 * The language and direction are here because some clients (Gmail) drop <html> and <body>.
 */
export function Card({ locale, children }: { locale: Locale; children: ReactNode }) {
  const language = { lang: locale, dir: dirFor(locale) }
  return (
    <table role="presentation" {...language} width="100%" border={0} cellPadding="0" cellSpacing="0">
      <tbody>
        <tr>
          <td style={styles.side}>&nbsp;</td>
          <td width={WIDTH} align="center">
            <Container {...language} style={styles.container}>
              <Frame locale={locale}>{children}</Frame>
            </Container>
          </td>
          <td style={styles.side}>&nbsp;</td>
        </tr>
      </tbody>
    </table>
  )
}

/**
 * What every email has around its content: the band with the logo, and the contact address below. The band is one
 * picture per language (the logo is on the side the text starts), because dark modes recolour backgrounds, not pictures.
 */
function Frame({ locale, children }: { locale: Locale; children: ReactNode }) {
  return (
    <>
      <Box style={styles.band}>
        <Img src={new URL(`/email/header-${locale}.png`, siteUrl() ?? PUBLIC_SITE).href} width={WIDTH} height={130} alt={t(locale, 'brand.name')} style={styles.header} />
      </Box>
      <Box style={styles.content}>{children}</Box>
      <Box style={styles.footer}>
        <Text style={styles.small}>
          {t(locale, 'email.footer.contact')}{' '}
          <Link href={`mailto:${CONTACT_EMAIL}`} style={styles.link}>
            <bdi lang="en">{CONTACT_EMAIL}</bdi>
          </Link>
        </Text>
      </Box>
    </>
  )
}

/** the greeting, with the name isolated whatever its script */
function Greeting({ locale, name }: { locale: Locale; name: string }) {
  return (
    <Text style={styles.text}>
      {t(locale, 'email.greeting')} <bdi>{name}</bdi>
      {locale === 'ar' ? '،' : ','}
    </Text>
  )
}

function Paragraph({ children }: { children: ReactNode }) {
  return <Text style={styles.text}>{children}</Text>
}

/** one line of the details: its label, then the value */
function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Text style={styles.fact}>
      <strong>{label}:</strong> {children}
    </Text>
  )
}

/** a place or presenter as the site shows it (components/Place.tsx): Arabic in Eastern Arabic digits, Latin as English; isolated */
function Place({ text }: { text: string }) {
  return isArabicText(text) ? <bdi>{arabicDigits(text)}</bdi> : <bdi lang="en">{text}</bdi>
}

/** the weekday and date in Riyadh time, as the site writes them */
const weekdayDate = (iso: string, locale: Locale) =>
  t(locale, 'event.weekdayDate', { weekday: formatRiyadh(iso, 'weekday', locale), date: formatRiyadh(iso, 'date', locale) })

/**
 * The event: title, date and time (Riyadh), place, presenter; with `meeting`, the meeting link of an online
 * event that has one; with `page`, the link to its page. A title in another language than the email (the
 * Arabic fallback in an English email) keeps its own language and direction.
 */
function EventDetails({ locale, event, meeting = false, page = true }: { locale: Locale; event: EventEmailData; meeting?: boolean; page?: boolean }) {
  const titleLanguage = event.titleLang === locale ? {} : { lang: event.titleLang, dir: dirFor(event.titleLang) }
  const online = event.format === 'online'
  return (
    <Box style={styles.card} after={20}>
      <Heading as="h2" style={styles.title} {...titleLanguage}>
        {event.title}
      </Heading>
      <Fact label={t(locale, 'email.event.date')}>{weekdayDate(event.startsAt, locale)}</Fact>
      <Fact label={t(locale, 'email.event.time')}>
        {formatRiyadhTimeRange(event.startsAt, event.endsAt, locale)} {t(locale, 'email.event.riyadhTime')}
      </Fact>
      {online ? (
        <Fact label={t(locale, 'email.event.place')}>{t(locale, 'email.event.online')}</Fact>
      ) : (
        event.location && (
          <Fact label={t(locale, 'email.event.place')}>
            <Place text={event.location} />
          </Fact>
        )
      )}
      {event.presenter && (
        <Fact label={t(locale, 'email.event.presenter')}>
          <Place text={event.presenter} />
        </Fact>
      )}
      {meeting && online && event.meetingUrl && (
        <Fact label={t(locale, 'email.event.meetingLink')}>
          <Link href={event.meetingUrl} style={styles.link}>
            <bdi>{event.meetingUrl}</bdi>
          </Link>
        </Fact>
      )}
      {page && (
        <Text style={styles.fact}>
          <Link href={event.url} style={styles.link}>
            {t(locale, 'email.event.page')}
          </Link>
        </Text>
      )}
    </Box>
  )
}

/** a link on its own line, after the sentence that explains it */
function ActionLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Text style={styles.text}>
      <Link href={href} style={styles.link}>
        {children}
      </Link>
    </Text>
  )
}

function CancelLink({ locale, href }: { locale: Locale; href: string }) {
  return (
    <>
      <Paragraph>{t(locale, 'email.cancel.prompt')}</Paragraph>
      <ActionLink href={href}>{t(locale, 'email.cancel.link')}</ActionLink>
    </>
  )
}

/** the check-in QR, attached to the email as an inline image: many mail apps block data: images (A-25) */
function CheckIn({ locale, qrSrc, accountUrl }: CheckInEmail & { locale: Locale }) {
  return (
    <>
      <Paragraph>{t(locale, 'email.checkIn.body')}</Paragraph>
      <Img src={qrSrc} width={240} height={240} alt={t(locale, 'email.checkIn.alt')} style={styles.qr} />
      <ActionLink href={accountUrl}>{t(locale, 'email.checkIn.account')}</ActionLink>
    </>
  )
}

/** Confirmation and Promoted: the same content (spec §7.5), each with its own heading and first line */
export function RegisteredBody({ locale, kind, name, event, cancelUrl, checkIn }: ConfirmationProps & { locale: Locale; kind: 'confirmation' | 'promoted' }) {
  return (
    <>
      <Heading style={styles.heading}>{t(locale, `email.${kind}.heading`)}</Heading>
      <Greeting locale={locale} name={name} />
      <Paragraph>{t(locale, `email.${kind}.body`)}</Paragraph>
      <EventDetails locale={locale} event={event} meeting />
      {checkIn && <CheckIn locale={locale} {...checkIn} />}
      <Paragraph>{t(locale, 'email.calendar')}</Paragraph>
      <CancelLink locale={locale} href={cancelUrl} />
    </>
  )
}

/** the place in the waitlist and the leave link; never the meeting link */
export function WaitlistJoinedBody({ locale, name, event, position, leaveUrl }: WaitlistJoinedProps & { locale: Locale }) {
  return (
    <>
      <Heading style={styles.heading}>{t(locale, 'email.waitlist_joined.heading')}</Heading>
      <Greeting locale={locale} name={name} />
      <Paragraph>{t(locale, 'email.waitlist_joined.body')}</Paragraph>
      <EventDetails locale={locale} event={event} />
      <Text style={styles.position}>{t(locale, 'email.waitlist_joined.position', { n: fmtNum(position, locale) })}</Text>
      <Paragraph>{t(locale, 'email.waitlist_joined.next')}</Paragraph>
      <Paragraph>{t(locale, 'email.waitlist_joined.leavePrompt')}</Paragraph>
      <ActionLink href={leaveUrl}>{t(locale, 'email.waitlist_joined.leave')}</ActionLink>
    </>
  )
}

/** a cancelled registration or waitlist place, and how to register again */
export function CancelConfirmationBody({ locale, name, event, wasWaitlisted }: CancelConfirmationProps & { locale: Locale }) {
  const what = wasWaitlisted ? 'waitlist' : 'registration'
  return (
    <>
      <Heading style={styles.heading}>{t(locale, `email.cancel_confirmation.heading.${what}`)}</Heading>
      <Greeting locale={locale} name={name} />
      <Paragraph>{t(locale, `email.cancel_confirmation.body.${what}`)}</Paragraph>
      <EventDetails locale={locale} event={event} />
      <Paragraph>{t(locale, 'email.cancel_confirmation.again')}</Paragraph>
    </>
  )
}

export function EventCancelledBody({ locale, name, event }: EventCancelledProps & { locale: Locale }) {
  return (
    <>
      <Heading style={styles.heading}>{t(locale, 'email.event_cancelled.heading')}</Heading>
      <Greeting locale={locale} name={name} />
      <Paragraph>{t(locale, 'email.event_cancelled.body')}</Paragraph>
      <EventDetails locale={locale} event={event} page={false} />
      <Paragraph>{t(locale, 'email.event_cancelled.nothing')}</Paragraph>
    </>
  )
}

/** the full updated details, with the meeting link of an online event, and the cancel link */
export function EventChangedBody({ locale, name, event, cancelUrl }: EventChangedProps & { locale: Locale }) {
  return (
    <>
      <Heading style={styles.heading}>{t(locale, 'email.event_changed.heading')}</Heading>
      <Greeting locale={locale} name={name} />
      <Paragraph>{t(locale, 'email.event_changed.body')}</Paragraph>
      <EventDetails locale={locale} event={event} meeting />
      <Paragraph>{t(locale, 'email.event_changed.calendar')}</Paragraph>
      <CancelLink locale={locale} href={cancelUrl} />
    </>
  )
}

/** thanks for the event they attended, and a button to the talent form (A-27, spec §10.7) */
export function TalentOpenBody({ locale, name, event, talentUrl }: TalentOpenProps & { locale: Locale }) {
  return (
    <>
      <Heading style={styles.heading}>{t(locale, 'email.talent_open.heading')}</Heading>
      <Greeting locale={locale} name={name} />
      <Paragraph>{t(locale, 'email.talent_open.body')}</Paragraph>
      <EventDetails locale={locale} event={event} page={false} />
      <Paragraph>{t(locale, 'email.talent_open.next')}</Paragraph>
      <Section style={{ margin: '0 0 8px' }}>
        <Button href={talentUrl} style={styles.button}>
          {t(locale, 'email.talent_open.open')}
        </Button>
      </Section>
    </>
  )
}

/** no name (the recipient may have no account): the event, a register button, and the unsubscribe link */
export function AnnouncementBody({ locale, event, unsubscribeUrl }: AnnouncementProps & { locale: Locale }) {
  return (
    <>
      <Heading style={styles.heading}>{t(locale, 'email.announcement.heading')}</Heading>
      <Paragraph>{t(locale, 'email.announcement.body')}</Paragraph>
      <EventDetails locale={locale} event={event} page={false} />
      <Section style={{ margin: '0 0 8px' }}>
        <Button href={event.url} style={styles.button}>
          {t(locale, 'email.announcement.register')}
        </Button>
      </Section>
      <Hr style={styles.rule} />
      <Text style={styles.small}>
        {t(locale, 'email.announcement.why')}{' '}
        <Link href={unsubscribeUrl} style={styles.link}>
          {t(locale, 'email.announcement.unsubscribe')}
        </Link>
      </Text>
    </>
  )
}
