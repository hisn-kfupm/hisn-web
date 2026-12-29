import { beforeEach, describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'

/* The door team's search (spec §7.13). The actions are mocked; tests/db/door.test.ts runs the real ones. */
vi.mock('@/app/door/actions', () => ({ searchPeople: vi.fn(), markAttended: vi.fn(), unmarkAttended: vi.fn() }))

import { markAttended, searchPeople, unmarkAttended } from '@/app/door/actions'
import { DoorSearch } from '@/components/door/DoorSearch'
import { fmtNum } from '@/lib/i18n/number'
import { t } from '@/lib/i18n/t'

const SARA = { id: 11, name: 'سارة أحمد', attended: false }
const ALI = { id: 12, name: 'علي سارة', attended: true }
const field = () => screen.getByRole('searchbox', { name: t('ar', 'admin.door.search.label') })
const person = (name: string) => screen.getByText(name).closest('li')!
const button = (key: 'markFor' | 'undoFor', name: string) => screen.queryByRole('button', { name: t('ar', `admin.registrations.${key}`, { name }) })

async function search(name = 'سارة') {
  const user = userEvent.setup()
  render(<DoorSearch eventId={7} />)
  await user.type(field(), `${name}{Enter}`)
  return user
}

beforeEach(() => {
  vi.mocked(searchPeople).mockReset().mockResolvedValue([SARA, ALI])
  vi.mocked(markAttended).mockReset().mockResolvedValue({ result: 'marked' })
  vi.mocked(unmarkAttended).mockReset().mockResolvedValue({ result: 'unmarked' })
})

describe('DoorSearch', () => {
  it('lists nobody until a name is searched, then names and who attended', async () => {
    render(<DoorSearch eventId={7} />)
    expect(screen.queryByRole('list')).toBeNull()
    expect(searchPeople).not.toHaveBeenCalled()
    await userEvent.setup().type(field(), 'سارة{Enter}')
    expect(await screen.findByText(SARA.name)).toBeInTheDocument()
    expect(searchPeople).toHaveBeenCalledWith(7, 'سارة')
    expect(screen.getByText(SARA.name).tagName).toBe('BDI')
    expect(within(person(ALI.name)).getByText(t('ar', 'admin.door.attended'))).toBeInTheDocument()
    expect(within(person(SARA.name)).queryByText(t('ar', 'admin.door.attended'))).toBeNull()
  })

  it('marks with one press, and says so', async () => {
    const user = await search()
    await waitFor(() => expect(button('markFor', SARA.name)).not.toBeNull())
    expect(button('markFor', ALI.name)).toBeNull()
    await user.click(button('markFor', SARA.name)!)
    expect(markAttended).toHaveBeenCalledWith(11)
    await waitFor(() => expect(button('undoFor', SARA.name)).not.toBeNull())
    expect(screen.getByText(t('ar', 'admin.registrations.result.marked'))).toBeInTheDocument()
  })

  it('undo asks first', async () => {
    const user = await search()
    await waitFor(() => expect(button('undoFor', ALI.name)).not.toBeNull())
    await user.click(button('undoFor', ALI.name)!)
    expect(unmarkAttended).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: t('ar', 'admin.registrations.undoYes') }))
    expect(unmarkAttended).toHaveBeenCalledWith(12)
    await waitFor(() => expect(button('markFor', ALI.name)).not.toBeNull())
  })

  it('a refused mark says why and marks nobody; a lost connection too', async () => {
    vi.mocked(markAttended).mockResolvedValueOnce({ result: 'not_open' }).mockRejectedValueOnce(new Error('offline'))
    const user = await search()
    await waitFor(() => expect(button('markFor', SARA.name)).not.toBeNull())
    await user.click(button('markFor', SARA.name)!)
    expect(await screen.findByText(t('ar', 'admin.registrations.result.notOpen'))).toBeInTheDocument()
    await user.click(button('markFor', SARA.name)!)
    expect(await screen.findByText(t('ar', 'admin.registrations.result.failed'))).toBeInTheDocument()
    expect(button('undoFor', SARA.name)).toBeNull()
  })

  it('their own registration: says someone else has to do it, and changes nothing', async () => {
    vi.mocked(markAttended).mockResolvedValue({ result: 'own' })
    const user = await search()
    await waitFor(() => expect(button('markFor', SARA.name)).not.toBeNull())
    await user.click(button('markFor', SARA.name)!)
    expect(await screen.findByText(t('ar', 'admin.registrations.result.own'))).toBeInTheDocument()
    expect(button('markFor', SARA.name)).not.toBeNull()
  })

  it('someone no longer registered leaves the list', async () => {
    vi.mocked(markAttended).mockResolvedValue({ result: 'not_registered' })
    const user = await search()
    await waitFor(() => expect(button('markFor', SARA.name)).not.toBeNull())
    await user.click(button('markFor', SARA.name)!)
    await waitFor(() => expect(screen.queryByText(SARA.name)).toBeNull())
    expect(screen.getByText(t('ar', 'admin.registrations.result.notRegistered'))).toBeInTheDocument()
  })

  it('one letter is not searched; nobody found, and a failed search, say so', async () => {
    const user = await search('س')
    expect(searchPeople).not.toHaveBeenCalled()
    expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'admin.door.search.short'))
    vi.mocked(searchPeople).mockResolvedValueOnce([])
    await user.type(field(), 'ا{Enter}')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'admin.registrations.noMatch')))
    vi.mocked(searchPeople).mockRejectedValueOnce(new Error('offline'))
    await user.type(field(), 'ر{Enter}')
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'admin.door.search.failed')))
  })

  it('twenty results: says there may be more', async () => {
    vi.mocked(searchPeople).mockResolvedValue(Array.from({ length: 20 }, (_, i) => ({ id: i + 1, name: `سارة ${i}`, attended: false })))
    await search()
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('ar', 'admin.door.search.more', { n: fmtNum(20, 'ar') })))
  })
})
