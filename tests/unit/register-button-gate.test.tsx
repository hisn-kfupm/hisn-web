import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The real profile gate (D2-7) around the register button, as the [locale] layout puts it; the overlay's server
// actions are mocked.
const actions = vi.hoisted(() => ({ saveProfile: vi.fn() }))
vi.mock('@/app/account/actions', () => actions)
vi.mock('@/lib/auth/session', () => ({ getSession: vi.fn(async () => ({ userId: 'u1', email: 'a@x.com' })) }))
vi.mock('next/navigation', () => ({ usePathname: () => '/ar/events/7' }))

import { RegisterButton } from '@/components/RegisterButton'
import { registerLabels } from '@/lib/events/register-labels'
import type { RegisterResult } from '@/lib/events/types'
import ar from '@/lib/i18n/ar.json'
import { ProfileGateProvider } from '@/lib/profile/gate'

const flush = () => act(async () => {})

beforeEach(() => {
  vi.clearAllMocks()
  actions.saveProfile.mockResolvedValue({ ok: true })
})

/* dev-2 D2-11: the real actions answer { needsProfile: true } to someone without a profile */
describe('RegisterButton with the real profile gate', () => {
  it('opens the profile step once instead of retrying, then registers after the save', async () => {
    // Like the real action: needsProfile until the profile is saved. Capped at 3 answers, so a stand-in gate that
    // retries at once (the bug this guards against) ends its loop instead of hanging the test run.
    let saved = false
    let calls = 0
    const register = vi.fn(async (): Promise<RegisterResult> => (!saved && ++calls <= 3 ? { needsProfile: true } : 'registered'))
    actions.saveProfile.mockImplementation(async () => {
      saved = true
      return { ok: true }
    })
    render(
      <ProfileGateProvider locale="ar">
        <RegisterButton
          locale="ar"
          eventId={7}
          state="open"
          position={null}
          signedIn
          recordingUrl={null}
          actions={{ register, joinWaitlist: vi.fn(), cancel: vi.fn() }}
          labels={registerLabels('ar')}
        />
      </ProfileGateProvider>,
    )

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: ar['register.open'] })))
    await flush()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(register).toHaveBeenCalledTimes(1)

    fireEvent.change(screen.getByLabelText(ar['profile.name']), { target: { value: 'سارة أحمد' } })
    fireEvent.change(screen.getByLabelText(ar['profile.major']), { target: { value: 'SWE' } })
    fireEvent.change(screen.getByLabelText(ar['profile.level']), { target: { value: 'BACHELOR' } })
    fireEvent.click(screen.getByRole('radio', { name: ar['profile.gender.female'] }))
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: ar['profile.save'] })))

    await waitFor(() => expect(register).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).toBeNull()
    await waitFor(() => expect(screen.getByText(ar['register.registered'])).toBeInTheDocument())
  })
})
