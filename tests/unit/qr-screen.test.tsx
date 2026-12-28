import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, render, screen } from '@testing-library/react'
import { QrScreen } from '@/components/attendance/QrScreen'
import { t } from '@/lib/i18n/t'

/* A-26: the screen keeps itself current: a new code each minute, and never an old one left up */

const NOW = Date.parse('2027-01-10T16:00:20.000Z')
const open = (code: string, nextAt: string) => ({ state: 'open' as const, code, qr: '<svg></svg>', nextAt })
const FIRST = open('11112222', '2027-01-10T16:01:00.000Z')
const SECOND = open('33334444', '2027-01-10T16:02:00.000Z')

const fetchMock = vi.fn()
/** an answer stamped with the server's clock, which may differ from this computer's */
const answer = (body: unknown, serverNow = Date.now(), status = 200) =>
  new Response(body === null ? null : JSON.stringify(body), { status, headers: { date: new Date(serverNow).toUTCString() } })

const show = () => render(<QrScreen locale="ar" token="tok.en" initial={FIRST} address="hisn.example/ar/events/41/attend" />)
const code = () => screen.queryByTestId('attendance-code')?.textContent ?? null
const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('QrScreen', () => {
  it('shows the first code at once and the next one when the minute turns', async () => {
    fetchMock.mockImplementation(async () => answer(Date.now() < Date.parse(FIRST.nextAt) ? FIRST : SECOND))
    show()
    expect(code()).toBe('1111 2222')
    await wait(0)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock.mock.calls[0][0]).toBe('/api/attend/screen?t=tok.en&l=ar')
    await wait(39_000)
    expect(code()).toBe('1111 2222')
    await wait(2_000)
    expect(code()).toBe('3333 4444')
  })

  it("goes by the server's clock: a computer five minutes fast neither floods the server nor lags", async () => {
    vi.setSystemTime(NOW + 300_000)
    fetchMock.mockImplementation(async () => {
      const server = Date.now() - 300_000
      return answer(server < Date.parse(FIRST.nextAt) ? FIRST : SECOND, server)
    })
    show()
    await wait(39_000)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await wait(2_000)
    expect(code()).toBe('3333 4444')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('offline: says so, keeps the code while it still counts, then takes it down, and recovers', async () => {
    fetchMock.mockImplementation(async () => answer(FIRST))
    show()
    await wait(0)
    fetchMock.mockRejectedValue(new TypeError('offline'))
    await wait(45_000)
    expect(screen.getByText(t('ar', 'attend.screen.offline'))).toBeInTheDocument()
    expect(code()).toBe('1111 2222')
    await wait(60_000)
    expect(code()).toBeNull()
    fetchMock.mockImplementation(async () => answer(SECOND))
    await wait(6_000)
    expect(code()).toBe('3333 4444')
    expect(screen.queryByText(t('ar', 'attend.screen.offline'))).toBeNull()
  })

  it('takes the code down when the event ends, and when the link stops working', async () => {
    fetchMock.mockImplementation(async () => answer({ state: 'ended' }))
    const { unmount } = show()
    await wait(0)
    expect(code()).toBeNull()
    expect(screen.getByText(t('ar', 'attend.screen.ended'))).toBeInTheDocument()
    unmount()

    fetchMock.mockImplementation(async () => answer(null, Date.now(), 404))
    show()
    await wait(0)
    expect(code()).toBeNull()
    expect(screen.getByText(t('ar', 'attend.screen.gone'))).toBeInTheDocument()
  })

  it('opens by itself when the event starts', async () => {
    fetchMock.mockImplementation(async () => answer({ state: 'before' }))
    render(<QrScreen locale="en" token="tok.en" initial={{ state: 'before' }} address="x" />)
    await wait(0)
    expect(screen.getByText(t('en', 'attend.screen.before'))).toBeInTheDocument()
    fetchMock.mockImplementation(async () => answer(FIRST))
    await wait(16_000)
    expect(code()).toBe('1111 2222')
  })

  it('asks again as soon as a hidden or sleeping tab is shown, and stops when it is gone', async () => {
    fetchMock.mockImplementation(async () => answer(FIRST))
    const { unmount } = show()
    await wait(0)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    unmount()
    await wait(300_000)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
