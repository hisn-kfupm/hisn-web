import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/* The admin's «فريق الحضور» page (spec §7.13). The actions are mocked; tests/db/door.test.ts runs the real ones. */
const router = vi.hoisted(() => ({ refresh: vi.fn() }))
vi.mock('next/navigation', async (original) => ({ ...(await original<typeof import('next/navigation')>()), useRouter: () => router }))
vi.mock('@/app/admin/door-team/actions', () => ({ addVolunteer: vi.fn(), removeVolunteer: vi.fn() }))

import { addVolunteer, removeVolunteer } from '@/app/admin/door-team/actions'
import { DoorTeam } from '@/components/admin/DoorTeam'
import { t } from '@/lib/i18n/t'

const SARA = { id: 'u-1', name: 'سارة أحمد', email: 'sara@test.local' }
const email = () => screen.getByLabelText(t('ar', 'admin.doorTeam.email'))
const add = () => screen.getByRole('button', { name: t('ar', 'admin.doorTeam.add') })

beforeEach(() => {
  router.refresh.mockReset()
  vi.mocked(addVolunteer).mockReset()
  vi.mocked(removeVolunteer).mockReset()
})

describe('DoorTeam', () => {
  it('lists each volunteer by name and email, or says there are none', () => {
    const { rerender } = render(<DoorTeam volunteers={[]} />)
    expect(screen.getByText(t('ar', 'admin.doorTeam.none'))).toBeInTheDocument()
    rerender(<DoorTeam volunteers={[SARA]} />)
    expect(screen.getByText(SARA.name).tagName).toBe('BDI')
    expect(screen.getByText(SARA.email)).toHaveAttribute('dir', 'ltr')
  })

  it('adds by email: the field empties and the list is read again', async () => {
    vi.mocked(addVolunteer).mockResolvedValue({ result: 'added' })
    const user = userEvent.setup()
    render(<DoorTeam volunteers={[]} />)
    await user.type(email(), SARA.email)
    await user.click(add())
    expect(addVolunteer).toHaveBeenCalledWith(SARA.email)
    await waitFor(() => expect(router.refresh).toHaveBeenCalledTimes(1))
    expect(email()).toHaveValue('')
    expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'admin.doorTeam.result.added'))
  })

  it.each(['no_account', 'invalid', 'already'] as const)('%s: says so, and keeps what was typed', async (result) => {
    vi.mocked(addVolunteer).mockResolvedValue({ result })
    const user = userEvent.setup()
    render(<DoorTeam volunteers={[]} />)
    await user.type(email(), 'typo@test.local')
    await user.click(add())
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', `admin.doorTeam.result.${result}`)))
    expect(email()).toHaveValue('typo@test.local')
  })

  it('removing asks first', async () => {
    vi.mocked(removeVolunteer).mockResolvedValue({ result: 'removed' })
    const user = userEvent.setup()
    render(<DoorTeam volunteers={[SARA]} />)
    await user.click(screen.getByRole('button', { name: t('ar', 'admin.doorTeam.removeFor', { name: SARA.name }) }))
    expect(removeVolunteer).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: t('ar', 'admin.doorTeam.removeYes') }))
    expect(removeVolunteer).toHaveBeenCalledWith('u-1')
    await waitFor(() => expect(router.refresh).toHaveBeenCalled())
  })
})
