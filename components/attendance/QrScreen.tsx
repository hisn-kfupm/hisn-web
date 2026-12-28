'use client'
import { useEffect, useState } from 'react'
import { Bdi } from '@/components/Bdi'
import { codeInGroups, type ScreenState } from '@/lib/attendance/screen-state'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'

/** how often to look again before the event starts, after it ends, and once a link has stopped working */
const POLL_MS = { before: 15_000, ended: 60_000, gone: 60_000 } as const
const RETRY_MS = 5_000
const TIMEOUT_MS = 10_000
/** a code counts for its own minute and the next one */
const GRACE_MS = 60_000

type Props = {
  locale: Locale
  /** the link's own token */
  token: string
  initial: ScreenState
  /** the attendance page's address, for whoever types the code */
  address: string
}

/** ms until `nextAt` by the server's clock (the answer's Date header): this computer's own may be wrong */
function untilNext(nextAt: string, res: Response): number {
  const server = Date.parse(res.headers.get('date') ?? '')
  return Math.min(60_000, Math.max(1_000, Date.parse(nextAt) - (Number.isNaN(server) ? Date.now() : server)))
}

/**
 * An online event's QR and 8-digit code (A-26, spec §7.12), shown on a shared screen. It asks the server for the next
 * code each time one runs out, and again as soon as a sleeping or hidden tab is back. When the connection drops it says
 * so and tries again; the code stays up only while it still counts, so nobody scans a dead one.
 */
export function QrScreen({ locale, token, initial, address }: Props) {
  const [view, setView] = useState<ScreenState | { state: 'gone' } | null>(initial)
  const [offline, setOffline] = useState(false)

  useEffect(() => {
    const url = `/api/attend/screen?${new URLSearchParams({ t: token, l: locale })}`
    let timer: ReturnType<typeof setTimeout> | undefined
    /** counts requests, so only the latest one's answer is used */
    let latest = 0
    let staleAt = Date.now() + GRACE_MS

    const load = async () => {
      clearTimeout(timer)
      const mine = ++latest
      try {
        const res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(TIMEOUT_MS) })
        if (!res.ok && res.status !== 404) throw new Error(`screen: ${res.status}`)
        const next: ScreenState | { state: 'gone' } = res.ok ? await res.json() : { state: 'gone' }
        if (mine !== latest) return
        const wait = next.state === 'open' ? untilNext(next.nextAt, res) : POLL_MS[next.state]
        staleAt = Date.now() + wait + GRACE_MS
        setView(next)
        setOffline(false)
        timer = setTimeout(load, wait)
      } catch {
        if (mine !== latest) return
        setOffline(true)
        if (Date.now() >= staleAt) setView(null)
        timer = setTimeout(load, RETRY_MS)
      }
    }
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load()
    }

    void load()
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      latest = -1
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [token, locale])

  return (
    <div className="mt-8">
      {view?.state === 'open' ? (
        <div className="grid items-center gap-8 md:grid-cols-[auto_minmax(0,1fr)] lg:gap-14">
          {/* svg: lib/attendance/qr.ts's output, made on the server; its quiet margin is part of the image */}
          <div role="img" aria-label={t(locale, 'attend.screen.qr')} className="size-[min(26rem,80vw)] bg-white [&>svg]:block [&>svg]:size-full" dangerouslySetInnerHTML={{ __html: view.qr }} />
          <div>
            <p className="text-[1.5rem] leading-[1.5] font-bold text-white">{t(locale, 'attend.screen.scan')}</p>
            <p className="mt-6 text-[1.125rem] text-on-dark">{t(locale, 'attend.screen.type')}</p>
            <p className="mt-1 text-[1.125rem] font-semibold break-all text-white">
              <Bdi lang="en">{address}</Bdi>
            </p>
            <p dir="ltr" data-testid="attendance-code" className="mt-5 w-fit font-bold whitespace-nowrap text-mint tabular-nums text-[clamp(2.75rem,1.5rem+4.5vw,5.5rem)] leading-[1.1]">
              {codeInGroups(view.code)}
            </p>
            <p className="mt-4 text-small text-on-dark">{t(locale, 'attend.screen.changes')}</p>
          </div>
        </div>
      ) : (
        view && <p className="text-[1.375rem] leading-[1.6] font-semibold text-white">{t(locale, `attend.screen.${view.state}`)}</p>
      )}
      <p role="status" className={offline ? 'mt-6 font-semibold text-white' : 'sr-only'}>
        {offline ? t(locale, 'attend.screen.offline') : ''}
      </p>
    </div>
  )
}
