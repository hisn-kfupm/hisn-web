import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'

/* The admin's "resend to failed" for confirmation, promotion, waitlist and cancellation emails (spec §11), its action mocked */
const actions = vi.hoisted(() => ({ resendRegistrationEmails: vi.fn() }))
vi.mock('@/app/admin/actions', () => actions)

import { RegistrationEmails } from '@/components/admin/RegistrationEmails'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

const failedText = (n: number) => t('ar', 'admin.notice.failed', { n: fmtNum(n, 'ar') })
const unsureText = (n: number) => t('ar', 'admin.emails.unsure', { n: fmtNum(n, 'ar') })
const resend = () => screen.queryByRole('button', { name: t('ar', 'admin.notice.resend') })

beforeEach(() => vi.clearAllMocks())

describe('RegistrationEmails', () => {
  it('sends them once however often it is pressed, then says it is done', async () => {
    let answer!: (value: unknown) => void
    actions.resendRegistrationEmails.mockReturnValue(new Promise((resolve) => (answer = resolve)))
    render(<RegistrationEmails eventId={7} failed={2} unsure={0} />)
    expect(screen.getByText(failedText(2))).toBeInTheDocument()
    fireEvent.click(resend()!)
    await waitFor(() => expect(resend()).toBeDisabled())
    fireEvent.click(resend()!)
    expect(actions.resendRegistrationEmails).toHaveBeenCalledTimes(1)
    expect(actions.resendRegistrationEmails).toHaveBeenCalledWith(7)
    answer({ failed: 0, unsure: 0 })
    expect(await screen.findByText(t('ar', 'admin.notice.done'))).toBeInTheDocument()
    expect(resend()).toBeNull()
  })

  it('some fail again: the new count, and the button is there to press again', async () => {
    actions.resendRegistrationEmails.mockResolvedValue({ failed: 1, unsure: 0 })
    render(<RegistrationEmails eventId={7} failed={2} unsure={0} />)
    fireEvent.click(resend()!)
    expect(await screen.findByText(failedText(1))).toBeInTheDocument()
    await waitFor(() => expect(resend()).toBeEnabled())
    expect(screen.queryByText(t('ar', 'admin.notice.done'))).toBeNull()
  })

  it('a call that breaks says so, and keeps the count', async () => {
    actions.resendRegistrationEmails.mockRejectedValue(new Error('offline'))
    render(<RegistrationEmails eventId={7} failed={2} unsure={0} />)
    fireEvent.click(resend()!)
    expect(await screen.findByText(t('ar', 'admin.notice.error.failed'))).toBeInTheDocument()
    expect(screen.getByText(failedText(2))).toBeInTheDocument()
  })

  it('only emails that may have arrived: how many, and why there is no button', () => {
    render(<RegistrationEmails eventId={7} failed={0} unsure={1} />)
    expect(screen.getByText(unsureText(1))).toBeInTheDocument()
    expect(resend()).toBeNull()
  })
})
