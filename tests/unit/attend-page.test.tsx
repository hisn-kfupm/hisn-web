import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { PublicEvent } from '@/lib/events/types'
import type { Locale } from '@/lib/i18n/locale'
import { t } from '@/lib/i18n/t'
import { AFTER, BEFORE, DURING, ONLINE } from '@/tests/fixtures/online-event'

/* A-26: /[locale]/events/[id]/attend, where a person confirms after scanning, or types the code */
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ TOKEN_SECRET: 'unit-test-secret-0123456789abcdef', SITE_URL: 'https://hisn.example' }) }))
const mocks = vi.hoisted(() => ({
  session: null as { userId: string; email: string } | null,
  event: null as unknown,
  mine: { registered: true, attended: false },
  pass: undefined as string | undefined,
  confirm: vi.fn(),
}))
vi.mock('@/lib/auth/session', () => ({ getSession: async () => mocks.session }))
vi.mock('@/lib/events/queries', () => ({ getPublicEvent: async (id: number) => ((mocks.event as PublicEvent | null)?.id === id ? mocks.event : null) }))
vi.mock('@/lib/events/mine', () => ({ myAttendance: async () => mocks.mine }))
vi.mock('next/headers', () => ({ cookies: async () => ({ get: () => (mocks.pass === undefined ? undefined : { value: mocks.pass }) }) }))
vi.mock('next/server', async (original) => ({ ...(await original<typeof import('next/server')>()), connection: async () => {} }))
vi.mock('next/navigation', async (original) => ({
  ...(await original<typeof import('next/navigation')>()),
  notFound: () => {
    throw new Error('NEXT_NOT_FOUND')
  },
}))
vi.mock('@/app/events/[id]/attend-actions', () => ({ confirmAttendance: mocks.confirm }))

import AttendPage, { generateMetadata } from '@/app/[locale]/events/[id]/attend/page'
import { signToken } from '@/lib/tokens/sign'

const LOCALES = ['ar', 'en'] as const
const show = async (locale: Locale = 'ar', id = String(ONLINE.id)) => render(await AttendPage({ params: Promise.resolve({ locale, id }) }))
const scanned = (eventId = ONLINE.id) => signToken({ kind: 'attend_pass', sub: String(eventId), exp: Math.floor(Date.now() / 1000) + 900 })
const field = (locale: Locale = 'ar') => screen.queryByLabelText(t(locale, 'attend.code.label'))
const button = (locale: Locale = 'ar') => screen.queryByRole('button', { name: t(locale, 'attend.confirm.button') })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(DURING)
  mocks.session = { userId: 'u1', email: 'me@test.local' }
  mocks.event = ONLINE
  mocks.mine = { registered: true, attended: false }
  mocks.pass = undefined
  mocks.confirm.mockReset()
})
afterEach(() => {
  vi.useRealTimers()
})

describe.each(LOCALES)('the page in %s', (locale) => {
  it('signed out: a sign-in link that comes back here', async () => {
    mocks.session = null
    await show(locale)
    expect(screen.getByRole('link', { name: t(locale, 'auth.signIn') })).toHaveAttribute('href', `/${locale}/sign-in?returnTo=/${locale}/events/${ONLINE.id}/attend`)
    expect(field(locale)).toBeNull()
    expect(button(locale)).toBeNull()
  })

  it('not registered: says so and links to the event', async () => {
    mocks.mine = { registered: false, attended: false }
    await show(locale)
    expect(screen.getByText(t(locale, 'attend.notRegistered'))).toBeInTheDocument()
    expect(screen.getByRole('link', { name: t(locale, 'attend.toEvent') })).toHaveAttribute('href', `/${locale}/events/${ONLINE.id}`)
    expect(button(locale)).toBeNull()
  })

  it('no pass: the code field, with a numeric keypad', async () => {
    await show(locale)
    expect(field(locale)).toHaveAttribute('inputmode', 'numeric')
  })

  it('a valid pass: just the button', async () => {
    mocks.pass = scanned()
    await show(locale)
    expect(field(locale)).toBeNull()
    expect(button(locale)).toBeInTheDocument()
  })

  it('accepts Eastern Arabic digits and spaces, sends them as a plain code, and thanks the person', async () => {
    mocks.confirm.mockResolvedValue({ result: 'checked_in' })
    await show(locale)
    await userEvent.type(field(locale)!, '١٢٣٤ ٥٦٧٨')
    await userEvent.click(button(locale)!)
    expect(mocks.confirm).toHaveBeenCalledWith(ONLINE.id, '12345678')
    expect(await screen.findByText(t(locale, 'attend.done'))).toBeInTheDocument()
    expect(field(locale)).toBeNull()
  })

  it('a wrong code: the error sits beside the field and is tied to it', async () => {
    mocks.confirm.mockResolvedValue({ result: 'wrong_code' })
    await show(locale)
    await userEvent.type(field(locale)!, '00000000')
    await userEvent.click(button(locale)!)
    const alert = await screen.findByRole('alert')
    expect(alert).toHaveTextContent(t(locale, 'attend.error.wrongCode'))
    expect(field(locale)).toHaveAttribute('aria-invalid', 'true')
    expect(field(locale)!.getAttribute('aria-describedby')!.split(' ')).toContain(alert.id)
  })
})

describe('the page', () => {
  it('a pass for another event still asks for the code', async () => {
    mocks.pass = scanned(ONLINE.id + 1)
    await show()
    expect(field()).toBeInTheDocument()
  })

  it('already confirmed: says so, with nothing to press', async () => {
    mocks.mine = { registered: true, attended: true }
    await show()
    expect(screen.getByText(t('ar', 'attend.already'))).toBeInTheDocument()
    expect(button()).toBeNull()
  })

  it('before the start and after the end: says so; a pass still confirms just after the end', async () => {
    vi.setSystemTime(BEFORE)
    const early = await show()
    expect(screen.getByText(t('ar', 'attend.before'))).toBeInTheDocument()
    expect(button()).toBeNull()
    early.unmount()

    vi.setSystemTime(AFTER)
    const late = await show()
    expect(screen.getByText(t('ar', 'attend.over'))).toBeInTheDocument()
    expect(button()).toBeNull()
    late.unmount()

    mocks.pass = scanned()
    await show()
    expect(button()).toBeInTheDocument()
  })

  it('a cancelled event says so; an in-person or unknown one, or a bad id, is not found', async () => {
    mocks.event = { ...ONLINE, status: 'cancelled' }
    const { unmount } = await show()
    expect(screen.getByText(t('ar', 'register.cancelledEvent'))).toBeInTheDocument()
    expect(button()).toBeNull()
    unmount()

    mocks.event = { ...ONLINE, format: 'in_person' }
    await expect(show()).rejects.toThrow('NEXT_NOT_FOUND')
    mocks.event = null
    await expect(show()).rejects.toThrow('NEXT_NOT_FOUND')
    await expect(show('ar', 'abc')).rejects.toThrow('NEXT_NOT_FOUND')
  })

  it('is not indexed', async () => {
    expect((await generateMetadata({ params: Promise.resolve({ locale: 'ar', id: '41' }) })).robots).toMatchObject({ index: false })
  })
})

describe('confirming', () => {
  it('a pass that ran out meanwhile: the code field takes over, with the reason', async () => {
    mocks.pass = scanned()
    mocks.confirm.mockResolvedValue({ result: 'wrong_code' })
    await show()
    await userEvent.click(button()!)
    expect(mocks.confirm).toHaveBeenCalledWith(ONLINE.id, null)
    expect(await screen.findByLabelText(t('ar', 'attend.code.label'))).toBeInTheDocument()
    expect(screen.getByRole('alert')).toHaveTextContent(t('ar', 'attend.error.wrongCode'))
  })

  it('a short code is not sent', async () => {
    await show()
    await userEvent.type(field()!, '1234')
    await userEvent.click(button()!)
    expect(mocks.confirm).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent(t('ar', 'attend.error.wrongCode'))
  })

  it.each([
    ['already', 'attend.already'],
    ['not_registered', 'attend.notRegistered'],
    ['not_open', 'attend.over'],
    ['signed_out', 'attend.signedOut'],
  ] as const)('%s has its own answer', async (result, key) => {
    mocks.confirm.mockResolvedValue({ result })
    await show()
    await userEvent.type(field()!, '12345678')
    await userEvent.click(button()!)
    expect(await screen.findByText(t('ar', key))).toBeInTheDocument()
    if (result === 'signed_out') expect(screen.getByRole('link', { name: t('ar', 'auth.signIn') })).toBeInTheDocument()
  })

  it('a failure says so and can be tried again; a second press while it runs sends nothing', async () => {
    let fail: (reason: Error) => void = () => {}
    mocks.confirm.mockImplementation(() => new Promise((_resolve, reject) => (fail = reject)))
    await show()
    await userEvent.type(field()!, '12345678')
    await userEvent.click(button()!)
    expect(button()).toBeDisabled()
    await userEvent.click(button()!)
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    fail(new Error('offline'))
    expect(await screen.findByRole('alert')).toHaveTextContent(t('ar', 'attend.error.failed'))
    await waitFor(() => expect(button()).toBeEnabled())
  })
})
