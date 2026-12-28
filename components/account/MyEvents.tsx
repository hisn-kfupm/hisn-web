'use client'
import { useEffect, useId, useLayoutEffect, useRef, useState, useTransition, type ReactNode } from 'react'
import Link from 'next/link'
import { Ban, Check, CircleDot, Hourglass } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { CheckInQr } from '@/components/account/CheckInQr'
import { Bdi } from '@/components/Bdi'
import { ConfirmDialog } from '@/components/ConfirmDialog'
import { ArrowLink } from '@/components/ui/ArrowLink'
import { Button } from '@/components/ui/Buttons'
import { Tag } from '@/components/ui/Tag'
import { cancelAction } from '@/app/events/[id]/actions'
import type { AccountEventView } from '@/lib/account/my-events'
import { cn } from '@/lib/cn'
import type { Locale } from '@/lib/i18n/locale'
import { fmtNum } from '@/lib/i18n/number'
import { localePath } from '@/lib/i18n/paths'
import { t, type StringKey } from '@/lib/i18n/t'

type Props = {
  locale: Locale
  /** soonest first: registered, waitlisted (with the place), under way, cancelled */
  upcoming: AccountEventView[]
  /** latest first: ended or cancelled */
  past: AccountEventView[]
}

/** after a cancel or leave: what the status line says */
type Notice = 'cancelled' | 'left' | 'gone' | 'started' | 'error'

const NOTICE: Record<Notice, StringKey> = {
  cancelled: 'account.events.cancelled',
  left: 'account.events.left',
  gone: 'account.events.gone',
  started: 'register.started',
  error: 'register.error',
}

/**
 * The person's events on the account page (dev-1 D1-16, spec §7.8): upcoming registrations and
 * waitlist places, with cancel and leave behind a confirm dialog (§7.5), then past events, with the
 * recording where there is one. A cancelled or vanished registration comes off the list at once,
 * until the server's next list says what is true (the real cancelAction revalidates /ar/account and
 * /en/account). Every button is disabled while one runs.
 */
export function MyEvents({ locale, upcoming, past }: Props) {
  /** ids taken off `list`; they hold only for that list, so a fresher one from the server wins */
  const [removed, setRemoved] = useState<{ list: AccountEventView[]; ids: ReadonlySet<number> }>({ list: upcoming, ids: new Set() })
  const [confirming, setConfirming] = useState<AccountEventView | null>(null)
  const [notice, setNotice] = useState<Notice | null>(null)
  const [pending, startTransition] = useTransition()
  const heading = useRef<HTMLHeadingElement>(null)
  const focusHeading = useRef(false)
  const id = useId()

  // after an answer the row or its button may be gone: put focus on the list's heading, not the page's top
  useEffect(() => {
    if (!focusHeading.current) return
    focusHeading.current = false
    heading.current?.focus()
  })

  // Next keeps this page alive in the tab while the person is elsewhere (Cache Components): when it is
  // hidden, drop the status line and any open dialog, so coming back shows neither out of date
  useLayoutEffect(
    () => () => {
      setNotice(null)
      setConfirming(null)
    },
    [],
  )

  const run = (item: AccountEventView) => {
    setNotice(null)
    startTransition(async () => {
      let next: Notice
      let gone = false
      try {
        const result = await cancelAction(item.id)
        gone = result !== 'started'
        next = result === 'started' ? 'started' : result === 'not_found' ? 'gone' : item.state === 'waitlisted' ? 'left' : 'cancelled'
      } catch {
        next = 'error'
      }
      startTransition(() => {
        setNotice(next)
        setConfirming(null)
        if (gone) setRemoved((now) => ({ list: upcoming, ids: new Set(now.list === upcoming ? now.ids : []).add(item.id) }))
        // a failure keeps the row and its button, where the dialog puts focus back
        if (next !== 'error') focusHeading.current = true
      })
    })
  }

  const taken = removed.list === upcoming ? removed.ids : null
  const shown = taken ? upcoming.filter((item) => !taken.has(item.id)) : upcoming
  const leaving = confirming?.state === 'waitlisted'
  const confirm = leaving ? 'leave' : 'cancel'

  return (
    <div aria-busy={pending || undefined}>
      <h3 ref={heading} tabIndex={-1} className="text-h3 text-deep outline-none">
        {t(locale, 'account.events.upcoming')}
      </h3>
      {shown.length > 0 ? (
        <ul className="mt-4 list-none border-t-2 border-deep p-0">
          {shown.map((item) => (
            <Row key={item.id} locale={locale} item={item} titleId={`${id}-${item.id}`}>
              {(item.state === 'registered' || item.state === 'waitlisted') && (
                <Button variant="ghost" disabled={pending} onClick={() => setConfirming(item)} aria-describedby={`${id}-${item.id}`}>
                  {t(locale, item.state === 'waitlisted' ? 'waitlist.leave' : 'register.cancel')}
                </Button>
              )}
              {item.attend && (
                <ArrowLink href={localePath(locale, `/events/${item.id}/attend`)} aria-describedby={`${id}-${item.id}`}>
                  {t(locale, 'attend.link')}
                </ArrowLink>
              )}
            </Row>
          ))}
        </ul>
      ) : (
        <div className="mt-4 border-t-2 border-deep pt-6">
          <p className="text-muted">{t(locale, 'account.events.none')}</p>
          <ArrowLink href={localePath(locale, '/events')} className="mt-2">
            {t(locale, 'account.events.browse')}
          </ArrowLink>
        </div>
      )}
      <p role="status" className={notice ? 'mt-4 text-small font-semibold text-deep' : 'sr-only'}>
        {notice ? t(locale, NOTICE[notice]) : pending ? t(locale, 'register.pending') : ''}
      </p>

      {past.length > 0 && (
        <>
          <h3 className="mt-12 text-h3 text-deep">{t(locale, 'account.events.past')}</h3>
          <ul className="mt-4 list-none border-t-2 border-deep p-0">
            {past.map((item) => (
              <Row key={item.id} locale={locale} item={item} titleId={`${id}-past-${item.id}`} quiet>
                {item.state === 'ended' && item.recording && (
                  <ArrowLink href={localePath(locale, `/library#recording-${item.id}`)}>{t(locale, 'event.watchRecording')}</ArrowLink>
                )}
              </Row>
            ))}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={confirming !== null}
        title={t(locale, `register.confirm.${confirm}.title`)}
        body={t(locale, `register.confirm.${confirm}.body`)}
        confirmLabel={t(locale, `register.confirm.${confirm}.yes`)}
        cancelLabel={t(locale, 'register.confirm.keep')}
        busy={pending}
        onConfirm={() => confirming && run(confirming)}
        onCancel={() => setConfirming(null)}
      />
    </div>
  )
}

/** one event: a date brick, the title (to the event page) and its time, then its state and what can be done */
function Row({ locale, item, titleId, quiet = false, children }: { locale: Locale; item: AccountEventView; titleId: string; quiet?: boolean; children?: ReactNode }) {
  return (
    // positioned, so the title link's ::after covers the whole row (a large target, like every event card)
    <li className="relative grid grid-cols-[4.5rem_minmax(0,1fr)] gap-x-4 gap-y-3 border-b border-line py-5 sm:grid-cols-[4.5rem_minmax(0,1fr)_auto] sm:items-center sm:gap-x-6">
      <time dateTime={item.startsAt} className={cn('row-span-2 flex flex-col items-center self-start py-2 text-center sm:row-span-1 sm:self-center', quiet ? 'bg-box text-muted' : 'bg-deep text-white')}>
        <span className="text-[1.75rem] leading-[1.1] font-bold">{item.day}</span>
        {/* 4.5rem: room for the longest month, «September» */}
        <span className="text-label font-normal whitespace-nowrap">{item.month}</span>
      </time>
      <div className="min-w-0">
        <h4 id={titleId} className="text-[1.125rem] leading-[1.5] font-bold">
          <Link href={localePath(locale, `/events/${item.id}`)} className={cn('no-underline after:absolute after:inset-0 hover:underline', quiet ? 'text-muted' : 'text-deep')}>
            {item.titleLang === locale ? item.title : <Bdi lang={item.titleLang}>{item.title}</Bdi>}
          </Link>
        </h4>
        <p className="mt-1 text-small text-muted">
          {item.date} · {item.time}
        </p>
      </div>
      {/* above the title link's ::after, so its buttons and links stay their own targets */}
      <div className="relative z-10 col-start-2 flex flex-wrap items-center gap-x-5 gap-y-2 sm:col-start-3 sm:justify-end">
        <State locale={locale} item={item} />
        {children}
      </div>
      {/* its own row, across the whole width, so 256 px fits a phone; above the title link too, so a tap on it stays here */}
      {item.qr && (
        <div className="relative z-10 col-span-full mt-2 sm:col-start-2 sm:col-end-[-1]">
          <CheckInQr locale={locale} svg={item.qr} describedBy={titleId} />
        </div>
      )}
    </li>
  )
}

const STATES: Record<AccountEventView['state'], { tone: 'ok' | 'muted' | 'danger' | 'warning'; icon: LucideIcon }> = {
  registered: { tone: 'ok', icon: Check },
  waitlisted: { tone: 'warning', icon: Hourglass },
  under_way: { tone: 'ok', icon: CircleDot },
  cancelled: { tone: 'danger', icon: Ban },
  ended: { tone: 'muted', icon: Check },
}

/** the state as a tag: text and an icon, never colour alone */
function State({ locale, item }: { locale: Locale; item: AccountEventView }) {
  const { tone, icon } = STATES[item.state]
  const text = {
    registered: () => t(locale, 'account.events.registered'),
    waitlisted: () => (item.position === null ? t(locale, 'waitlist.on') : t(locale, 'waitlist.position', { n: fmtNum(item.position, locale) })),
    under_way: () => t(locale, 'account.events.underWay'),
    cancelled: () => t(locale, 'register.cancelledEvent'),
    ended: () => t(locale, 'register.ended'),
  }[item.state]()
  return (
    <Tag tone={tone} icon={icon}>
      {text}
    </Tag>
  )
}
