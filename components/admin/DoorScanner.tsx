'use client'
import { useEffect, useRef, useState, useTransition } from 'react'
import { unstable_rethrow } from 'next/navigation'
import { CalendarX2, CameraOff, CircleCheck, CircleX, Clock, History, LoaderCircle, ScanLine, UserX, WifiOff, type LucideIcon } from 'lucide-react'
import { Bdi } from '@/components/Bdi'
import { Button, LinkButton } from '@/components/ui/Buttons'
import { Icon } from '@/components/ui/Icon'
import { decodeQr } from '@/lib/attendance/decode'
import type { CheckInAnswer } from '@/lib/attendance/mark'
import { cn } from '@/lib/cn'
import { t, type StringKey } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

/** the pause between two looks at the camera */
const LOOK_EVERY = 100
/** a code isn't sent again until it has been out of view this long */
const SAME_CODE_AFTER = 5000
/** no answer for this long counts as a failed request, so a bad connection never stops the queue */
const ANSWER_WITHIN = 15_000
/** the longest side of the square the decoder reads, in pixels: enough for a check-in code, light enough for a phone */
const FRAME = 720

type Camera = 'starting' | 'on' | 'refused' | 'unavailable'
/** the last code's state; `n` counts them, so the same answer twice is read out twice */
type Scan = { n: number; answer: CheckInAnswer | { result: 'checking' | 'failed'; name?: undefined; at?: undefined } }

type Look = { key: StringKey; icon: LucideIcon; box: string }

const GOOD = 'bg-success text-white'
const SEEN = 'bg-warning text-white'
const BAD = 'bg-danger text-white'
const QUIET = 'bg-box text-deep'

const ANSWER: Record<Scan['answer']['result'], Look> = {
  checking: { key: 'admin.checkin.checking', icon: LoaderCircle, box: QUIET },
  checked_in: { key: 'admin.checkin.result.checkedIn', icon: CircleCheck, box: GOOD },
  already: { key: 'admin.checkin.result.already', icon: History, box: SEEN },
  wrong_event: { key: 'admin.checkin.result.wrongEvent', icon: CalendarX2, box: BAD },
  not_registered: { key: 'admin.checkin.result.notRegistered', icon: UserX, box: BAD },
  not_open: { key: 'admin.checkin.result.notOpen', icon: Clock, box: BAD },
  not_found: { key: 'admin.checkin.result.notFound', icon: UserX, box: BAD },
  own: { key: 'admin.checkin.result.own', icon: UserX, box: BAD },
  invalid: { key: 'admin.checkin.result.invalid', icon: CircleX, box: BAD },
  failed: { key: 'admin.checkin.result.failed', icon: WifiOff, box: BAD },
}

const CAMERA: Record<Camera, Look> = {
  starting: { key: 'admin.checkin.starting', icon: LoaderCircle, box: QUIET },
  on: { key: 'admin.checkin.ready', icon: ScanLine, box: QUIET },
  refused: { key: 'admin.checkin.refused', icon: CameraOff, box: BAD },
  unavailable: { key: 'admin.checkin.unavailable', icon: CameraOff, box: BAD },
}

/** the middle square of what the camera sees now, or null while it has no picture */
function grab(video: HTMLVideoElement, canvas: HTMLCanvasElement): ImageData | null {
  const side = Math.min(video.videoWidth, video.videoHeight)
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context || side === 0 || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return null
  const size = Math.min(side, FRAME)
  if (canvas.width !== size) canvas.width = canvas.height = size
  context.drawImage(video, (video.videoWidth - side) / 2, (video.videoHeight - side) / 2, side, side, 0, 0, size, size)
  return context.getImageData(0, 0, size, size)
}

type Props = {
  eventId: number
  /** the admin's action or the door team's (spec §7.13): each checks its own caller */
  checkIn: (eventId: number, scanned: string) => Promise<CheckInAnswer>
  /** where to mark someone by name when a code can't be scanned */
  list: { href: string; label: string }
}

/**
 * The door scanner (A-24; spec §7.12): reads each attendee's QR with the phone's rear camera and shows the server's
 * answer, then goes on to the next. Frames are read on the phone; only a code's text is sent. The camera stops when
 * the page is left or hidden, and starts again when it is back.
 */
export function DoorScanner({ eventId, checkIn, list }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [camera, setCamera] = useState<Camera>('starting')
  const [scan, setScan] = useState<Scan | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [, startTransition] = useTransition()
  /** The action to call now. It arrives as a new function whenever the server renders the page again (a session refresh), and that must not restart the camera. */
  const action = useRef(checkIn)

  useEffect(() => {
    action.current = checkIn
  }, [checkIn])

  useEffect(() => {
    const video = videoRef.current
    if (!video) return
    const canvas = document.createElement('canvas')
    /** when each code was last in view */
    const seen = new Map<string, number>()
    /** codes whose request failed: sent again after the pause even if they never leave the view */
    const failed = new Set<string>()
    let waiting = false
    let left = false
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setTimeout> | undefined
    // The number of the current start, 0 when stopped: opening the camera takes a while (the browser asks first), and
    // the page may be hidden or left meanwhile.
    let starts = 0
    let current = 0

    async function send(code: string) {
      waiting = true
      let late: ReturnType<typeof setTimeout> | undefined
      setScan((last) => ({ n: (last?.n ?? 0) + 1, answer: { result: 'checking' } }))
      let answer: Scan['answer'] = { result: 'failed' }
      try {
        const noAnswer = new Promise<never>((_, reject) => {
          late = setTimeout(() => reject(new Error('no answer')), ANSWER_WITHIN)
        })
        answer = await Promise.race([action.current(eventId, code), noAnswer])
      } catch (error) {
        // signed out, or no longer allowed here: Next's redirect goes on from inside a transition
        if (!left) startTransition(() => unstable_rethrow(error))
      } finally {
        clearTimeout(late)
      }
      waiting = false
      if (left) return
      setScan((last) => ({ n: (last?.n ?? 0) + 1, answer }))
      if (answer.result === 'failed') failed.add(code)
    }

    function read(code: string) {
      const now = Date.now()
      for (const [other, at] of seen) if (now - at >= SAME_CODE_AFTER) seen.delete(other)
      if (seen.has(code)) {
        if (!failed.has(code)) seen.set(code, now)
      } else if (!waiting) {
        failed.delete(code)
        seen.set(code, now)
        void send(code)
      }
    }

    function look() {
      try {
        const frame = grab(video!, canvas)
        const code = frame && decodeQr(frame)
        if (code) read(code)
      } catch {
        // a frame the decoder can't handle: the next one is 100 ms away
      }
      timer = setTimeout(look, LOOK_EVERY)
    }

    function stop() {
      current = 0
      clearTimeout(timer)
      stream?.getTracks().forEach((track) => track.stop())
      stream = null
      video!.srcObject = null
    }

    async function start() {
      if (current) return
      const mine = (current = ++starts)
      const fail = (why: Camera) => {
        if (mine !== current) return
        stop()
        setCamera(why)
      }
      try {
        // undefined on an insecure address and in some in-app browsers: throws, and so counts as unavailable
        const opened = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
        })
        if (mine !== current) {
          opened.getTracks().forEach((track) => track.stop())
          return
        }
        stream = opened
        // a phone call or another app took the camera; our own stop() doesn't fire this
        opened.getVideoTracks()[0]?.addEventListener('ended', () => fail('unavailable'))
        // iPhone Safari plays only a muted, inline video without a tap
        video!.muted = true
        video!.srcObject = opened
        await video!.play()
        if (mine !== current) return
        setCamera('on')
        look()
      } catch (error) {
        fail(error instanceof DOMException && error.name === 'NotAllowedError' ? 'refused' : 'unavailable')
      }
    }

    const resume = () => {
      if (current) return
      setCamera('starting')
      void start()
    }
    const onVisibility = () => (document.hidden ? stop() : resume())
    // Safari keeps a left page in memory (back/forward cache) and shows it again without loading it
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) resume()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', stop)
    window.addEventListener('pageshow', onShow)
    if (!document.hidden) void start()

    return () => {
      left = true
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', stop)
      window.removeEventListener('pageshow', onShow)
      stop()
    }
  }, [eventId, attempt])

  const off = camera === 'refused' || camera === 'unavailable'
  const answer = off ? undefined : scan?.answer
  const look = answer ? ANSWER[answer.result] : CAMERA[camera]

  return (
    <div className="mt-6 max-w-xl">
      {/* above the camera, so the answer is on screen without scrolling */}
      <div role="status" aria-atomic="true" className={cn('flex min-h-32 items-center p-5', look.box)}>
        <div key={answer ? scan?.n : camera} className="flex items-center gap-4">
          <Icon icon={look.icon} size={48} className={cn(look.icon === LoaderCircle && 'motion-safe:animate-spin')} />
          <div>
            <p className={off ? 'text-h3' : 'text-h2'}>{t('ar', look.key)}</p>
            {answer?.name && (
              <p className="mt-1 text-h3">
                <Bdi>{answer.name}</Bdi>
              </p>
            )}
            {answer?.result === 'already' && answer.at && <p className="mt-1">{formatRiyadh(answer.at, 'datetime', 'ar')}</p>}
          </div>
        </div>
      </div>
      {off && (
        <Button
          className="mt-4"
          onClick={() => {
            setCamera('starting')
            setAttempt((n) => n + 1)
          }}
        >
          {t('ar', 'admin.checkin.retry')}
        </Button>
      )}
      <video
        ref={videoRef}
        muted
        playsInline
        aria-label={t('ar', 'admin.checkin.camera')}
        className={cn('mt-4 aspect-square max-h-[55dvh] w-full bg-deep object-cover', off && 'hidden')}
      />
      <p className="mt-4 text-small text-muted">{t('ar', 'admin.checkin.hint')}</p>
      <p className="mt-2">
        <LinkButton href={list.href} variant="ghost">
          {list.label}
        </LinkButton>
      </p>
    </div>
  )
}
