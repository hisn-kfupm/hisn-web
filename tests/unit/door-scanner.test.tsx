import QRCode from 'qrcode'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, render, screen } from '@testing-library/react'

/*
  A-24: the door scanner (spec §7.12). The camera, the decoder and the action are mocked here;
  tests/db/attendance-actions.test.ts and door.test.ts run the real ones, and the pages, against the database.
*/
vi.mock('@/lib/attendance/decode', async (original) => ({ ...(await original<typeof import('@/lib/attendance/decode')>()), decodeQr: vi.fn() }))

import { DoorScanner } from '@/components/admin/DoorScanner'
import { decodeQr } from '@/lib/attendance/decode'
import type { CheckInAnswer } from '@/lib/attendance/mark'
import { t, type StringKey } from '@/lib/i18n/t'
import { formatRiyadh } from '@/lib/time/riyadh'

type Answer = CheckInAnswer
const checkIn = vi.fn<(eventId: number, scanned: string) => Promise<Answer>>()
const scanner = (action = checkIn) => <DoorScanner eventId={7} checkIn={action} list={{ href: '/the/list', label: 'القائمة' }} />

/** a camera track that can be stopped by the page or ended by the phone */
class FakeTrack extends EventTarget {
  stop = vi.fn()
}
let tracks: FakeTrack[] = []
const getUserMedia = vi.fn()
const openCamera = async () => {
  const track = new FakeTrack()
  tracks.push(track)
  return { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream
}

let hidden = false
function setHidden(value: boolean) {
  hidden = value
  document.dispatchEvent(new Event('visibilitychange'))
}

/** what the camera sees from now on */
const show = (code: string | null) => vi.mocked(decodeQr).mockReturnValue(code)
/** lets the scanner run for `ms` */
const run = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
const status = () => screen.getByRole('status')
const live = () => tracks.filter((track) => track.stop.mock.calls.length === 0).length

async function open() {
  const view = render(scanner())
  await run(0)
  return view
}

beforeEach(() => {
  vi.useFakeTimers()
  tracks = []
  hidden = false
  getUserMedia.mockReset().mockImplementation(openCamera)
  checkIn.mockReset().mockResolvedValue({ result: 'checked_in', name: 'سارة أحمد', at: '2026-12-28T15:00:00Z' })
  show(null)
  vi.stubGlobal('navigator', Object.assign(Object.create(window.navigator), { mediaDevices: { getUserMedia } }))
  vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden)
  // jsdom has no media playback and no canvas
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue()
  vi.spyOn(HTMLVideoElement.prototype, 'videoWidth', 'get').mockReturnValue(1280)
  vi.spyOn(HTMLVideoElement.prototype, 'videoHeight', 'get').mockReturnValue(720)
  vi.spyOn(HTMLMediaElement.prototype, 'readyState', 'get').mockReturnValue(4)
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: vi.fn(),
    getImageData: () => ({ data: new Uint8ClampedArray(4), width: 1, height: 1 }),
  } as unknown as RenderingContext)
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the camera', () => {
  it('is the rear one, without sound, and plays inside the page (iPhone Safari opens full screen otherwise)', async () => {
    const { container } = await open()
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(getUserMedia).toHaveBeenCalledWith({ audio: false, video: expect.objectContaining({ facingMode: { ideal: 'environment' } }) })
    const video = container.querySelector('video')!
    expect(video).toHaveAttribute('playsinline')
    expect(video.muted).toBe(true)
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.ready'))
  })

  it('stops when the page is left', async () => {
    const { unmount } = await open()
    expect(live()).toBe(1)
    unmount()
    expect(live()).toBe(0)
    show('a')
    await run(1000)
    expect(checkIn).not.toHaveBeenCalled()
  })

  it('stops when the page is hidden, and starts again when it is back', async () => {
    await open()
    act(() => setHidden(true))
    expect(live()).toBe(0)
    show('a')
    await run(1000)
    expect(checkIn).not.toHaveBeenCalled()

    act(() => setHidden(false))
    await run(200)
    expect(live()).toBe(1)
    expect(checkIn).toHaveBeenCalledTimes(1)
  })

  it('stops when Safari puts the left page in its cache, and starts again when it is shown from there', async () => {
    await open()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(live()).toBe(0)
    act(() => void window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })))
    await run(0)
    expect(live()).toBe(1)
    expect(getUserMedia).toHaveBeenCalledTimes(2)
  })

  // a session refresh renders the page again, and the action arrives as a new function
  it('keeps running, with its answer, when the page renders again with a new action, which the next code goes to', async () => {
    const { rerender } = await open()
    show('a')
    await run(200)
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.result.checkedIn'))

    const next = vi.fn<typeof checkIn>().mockResolvedValue({ result: 'already', name: 'علي' })
    rerender(scanner(next))
    await run(1000)
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    expect(live()).toBe(1)
    expect(next).not.toHaveBeenCalled()
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.result.checkedIn'))

    show('b')
    await run(200)
    expect(next).toHaveBeenCalledExactlyOnceWith(7, 'b')
    expect(checkIn).toHaveBeenCalledTimes(1)
  })

  it('shows an answer that arrives after the page rendered again', async () => {
    let answer = (_: Answer) => {}
    checkIn.mockImplementation(() => new Promise((resolve) => (answer = resolve)))
    const { rerender } = await open()
    show('a')
    await run(200)
    rerender(scanner(vi.fn<typeof checkIn>()))
    await act(async () => answer({ result: 'checked_in', name: 'سارة أحمد' }))
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.result.checkedIn'))
  })

  it('is given back when the page is left before the camera has opened', async () => {
    let allow = () => {}
    getUserMedia.mockImplementation(() => new Promise((resolve) => (allow = () => resolve(openCamera()))))
    const { unmount } = render(scanner())
    unmount()
    allow()
    await run(0)
    expect(tracks).toHaveLength(1)
    expect(live()).toBe(0)
  })

  it.each<[string, () => void, StringKey]>([
    ['refused', () => getUserMedia.mockRejectedValue(new DOMException('no', 'NotAllowedError')), 'admin.checkin.refused'],
    ['missing', () => getUserMedia.mockRejectedValue(new DOMException('no', 'NotFoundError')), 'admin.checkin.unavailable'],
    ['not offered by the browser', () => vi.stubGlobal('navigator', {}), 'admin.checkin.unavailable'],
  ])('%s → says so and links to the list to mark from', async (_case, arrange, key) => {
    arrange()
    await open()
    expect(status()).toHaveTextContent(t('ar', key))
    expect(screen.getByRole('link', { name: 'القائمة' })).toHaveAttribute('href', '/the/list')
  })

  it('refused, then allowed: "try again" starts it', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('no', 'NotAllowedError'))
    await open()
    fireEvent.click(screen.getByRole('button', { name: t('ar', 'admin.checkin.retry') }))
    await run(0)
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.ready'))
    expect(screen.queryByRole('button', { name: t('ar', 'admin.checkin.retry') })).toBeNull()
  })

  it('taken by the phone (a call, another app) → says so and offers to start again', async () => {
    await open()
    act(() => void tracks[0].dispatchEvent(new Event('ended')))
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.unavailable'))
    fireEvent.click(screen.getByRole('button', { name: t('ar', 'admin.checkin.retry') }))
    await run(0)
    expect(live()).toBe(1)
  })
})

describe('the answers', () => {
  it.each<[Answer, StringKey]>([
    [{ result: 'checked_in', name: 'سارة أحمد', at: '2026-12-28T15:00:00Z' }, 'admin.checkin.result.checkedIn'],
    [{ result: 'already', name: 'سارة أحمد', at: '2026-12-28T15:00:00Z' }, 'admin.checkin.result.already'],
    [{ result: 'wrong_event' }, 'admin.checkin.result.wrongEvent'],
    [{ result: 'not_registered' }, 'admin.checkin.result.notRegistered'],
    [{ result: 'not_open' }, 'admin.checkin.result.notOpen'],
    [{ result: 'own' }, 'admin.checkin.result.own'],
    [{ result: 'not_found' }, 'admin.checkin.result.notFound'],
    [{ result: 'invalid' }, 'admin.checkin.result.invalid'],
  ])('$result: in words and an icon, inside the live region', async (answer, key) => {
    checkIn.mockResolvedValue(answer)
    await open()
    show('code')
    await run(200)
    expect(checkIn).toHaveBeenCalledWith(7, 'code')
    expect(status()).toHaveTextContent(t('ar', key))
    expect(status().querySelector('svg')).not.toBeNull()
    if (answer.name) expect(screen.getByText(answer.name).tagName).toBe('BDI')
    else expect(status().querySelector('bdi')).toBeNull()
  })

  it('already: says when', async () => {
    checkIn.mockResolvedValue({ result: 'already', name: 'سارة أحمد', at: '2026-12-28T15:00:00Z' })
    await open()
    show('code')
    await run(200)
    expect(status()).toHaveTextContent(formatRiyadh('2026-12-28T15:00:00Z', 'datetime', 'ar'))
  })

  it('a request that fails → says so, and the same code is tried again after 5 seconds', async () => {
    checkIn.mockRejectedValueOnce(new Error('offline'))
    await open()
    show('code')
    await run(1000)
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.result.failed'))
    expect(checkIn).toHaveBeenCalledTimes(1)
    await run(5000)
    expect(checkIn).toHaveBeenCalledTimes(2)
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.result.checkedIn'))
  })

  it('a request that never answers does not stop the scanner', async () => {
    checkIn.mockReturnValueOnce(new Promise(() => {}))
    await open()
    show('a')
    await run(200)
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.checking'))
    show('b')
    await run(20_000)
    expect(checkIn).toHaveBeenLastCalledWith(7, 'b')
    expect(status()).toHaveTextContent(t('ar', 'admin.checkin.result.checkedIn'))
  })
})

describe('scanning', () => {
  it('sends one request for a code held in view, however long', async () => {
    await open()
    show('a')
    await run(12_000)
    expect(checkIn).toHaveBeenCalledTimes(1)
  })

  it('sends the same code again only once it has been out of view for 5 seconds', async () => {
    await open()
    show('a')
    await run(200)
    show(null)
    await run(4000)
    show('a')
    await run(200)
    expect(checkIn).toHaveBeenCalledTimes(1)
    show(null)
    await run(5200)
    show('a')
    await run(200)
    expect(checkIn).toHaveBeenCalledTimes(2)
  })

  it('goes on to the next person at once, and back to the first within 5 seconds sends nothing', async () => {
    await open()
    for (const code of ['a', 'b', 'a', 'b']) {
      show(code)
      await run(300)
    }
    expect(checkIn.mock.calls.map(([, code]) => code)).toEqual(['a', 'b'])
  })

  it('sends one code at a time: a second one waits for the first answer', async () => {
    let answer: (value: Answer) => void = () => {}
    checkIn.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)))
    await open()
    show('a')
    await run(200)
    show('b')
    await run(500)
    expect(checkIn).toHaveBeenCalledTimes(1)
    answer({ result: 'invalid' })
    await run(200)
    expect(checkIn).toHaveBeenLastCalledWith(7, 'b')
  })
})

describe('decodeQr', () => {
  const real = async () => (await vi.importActual<typeof import('@/lib/attendance/decode')>('@/lib/attendance/decode')).decodeQr

  /** a QR as the camera's pixels: `scale` px a module, with the quiet margin */
  function frame(text: string, scale = 4): ImageData {
    const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' })
    const size = (modules.size + 8) * scale
    const data = new Uint8ClampedArray(size * size * 4).fill(255)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const [col, row] = [Math.floor(x / scale) - 4, Math.floor(y / scale) - 4]
        const inside = col >= 0 && row >= 0 && col < modules.size && row < modules.size
        if (inside && modules.get(row, col)) data.fill(0, (y * size + x) * 4, (y * size + x) * 4 + 3)
      }
    return { data, width: size, height: size, colorSpace: 'srgb' } as ImageData
  }

  it('reads a code, and gives null for a frame without one', async () => {
    const decode = await real()
    const token = `${'a'.repeat(54)}.${'b'.repeat(43)}`
    expect(decode(frame(token))).toBe(token)
    expect(decode({ data: new Uint8ClampedArray(64 * 64 * 4).fill(255), width: 64, height: 64, colorSpace: 'srgb' } as ImageData)).toBeNull()
  })
})
