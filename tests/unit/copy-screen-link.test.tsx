import { afterEach, describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { t } from '@/lib/i18n/t'

/* A-26: «copy the QR screen link» on an online event's admin page */
vi.mock('server-only', () => ({}))
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ TOKEN_SECRET: 'unit-test-secret-0123456789abcdef', SITE_URL: 'https://hisn.example' }) }))
const mocks = vi.hoisted(() => ({ format: 'online' as 'online' | 'in_person' }))
vi.mock('@/lib/admin/require-admin', () => ({ requireAdmin: async () => {} }))
vi.mock('@/lib/admin/event-input', () => ({
  eventForEdit: async () => ({ input: { title: 'لقاء', format: mocks.format }, status: 'published', registered: 0 }),
}))
vi.mock('@/components/admin/EventForm', () => ({ EventForm: () => null }))
vi.mock('@/components/admin/NoticesSection', () => ({ NoticesSection: () => null }))
vi.mock('@/components/admin/StatusControls', () => ({ StatusControls: () => null }))

import AdminEventPage from '@/app/admin/events/[id]/page'
import { CopyScreenLink } from '@/components/admin/CopyScreenLink'
import { screenUrl } from '@/lib/attendance/online'

afterEach(() => vi.restoreAllMocks())

const copy = () => screen.queryByRole('button', { name: t('ar', 'admin.screen.copy') })

describe('on the event page', () => {
  it.each([
    ['online', true],
    ['in_person', false],
  ] as const)('%s → %s', async (format, shown) => {
    mocks.format = format
    render(await AdminEventPage({ params: Promise.resolve({ id: '41' }), searchParams: Promise.resolve({}) }))
    expect(copy() !== null).toBe(shown)
  })
})

describe('CopyScreenLink', () => {
  const url = 'https://hisn.example/ar/attend/screen?t=x.y'

  it('copies the link and says so', async () => {
    const user = userEvent.setup()
    render(<CopyScreenLink url={url} />)
    await user.click(copy()!)
    expect(await navigator.clipboard.readText()).toBe(url)
    expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'admin.screen.copied'))
  })

  it('shows the link to copy by hand when the browser refuses', async () => {
    const user = userEvent.setup()
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'))
    render(<CopyScreenLink url={url} />)
    await user.click(copy()!)
    expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'admin.screen.copyFailed'))
    expect(screen.getByRole('textbox')).toHaveValue(url)
  })

  it('the page gives it the signed link', () => {
    expect(screenUrl(41)).toMatch(/^https:\/\/hisn\.example\/ar\/attend\/screen\?t=[\w-]+\.[\w-]+$/)
  })
})
