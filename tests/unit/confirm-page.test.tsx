import { act } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfirmPage } from '@/components/ConfirmPage'
import { t } from '@/lib/i18n/t'

/* dev-2 D2-12: the confirm step of a signed link (spec §7.9, HR-5); approved copy, so no new wording */
const title = t('ar', 'register.confirm.cancel.title')
const body = t('ar', 'register.confirm.cancel.body')
const yes = t('ar', 'register.confirm.cancel.yes')

describe('ConfirmPage', () => {
  it('one form: the title, the body, the hidden fields and one submit button', () => {
    const { container } = render(<ConfirmPage title={title} body={<p>{body}</p>} confirmLabel={yes} action={vi.fn(async () => {})} hidden={{ t: 'a.b', locale: 'ar' }} />)
    expect(screen.getByRole('heading', { name: title })).toBeInTheDocument()
    expect(screen.getByText(body)).toBeInTheDocument()
    expect(container.querySelectorAll('form')).toHaveLength(1)
    const fields = [...container.querySelectorAll<HTMLInputElement>('form input')].map((i) => [i.type, i.name, i.value])
    expect(fields).toStrictEqual([
      ['hidden', 't', 'a.b'],
      ['hidden', 'locale', 'ar'],
    ])
    expect(screen.getAllByRole('button')).toHaveLength(1)
    expect(screen.getByRole('button', { name: yes })).toHaveAttribute('type', 'submit')
  })

  it('posts the hidden fields once; the button is disabled while the action runs', async () => {
    let finish!: () => void
    const action = vi.fn<(data: FormData) => Promise<void>>(() => new Promise<void>((resolve) => (finish = resolve)))
    render(<ConfirmPage title={title} body={body} confirmLabel={yes} action={action} hidden={{ t: 'a.b', locale: 'en' }} />)
    const button = screen.getByRole('button', { name: yes })
    await userEvent.click(button)
    await waitFor(() => expect(button).toBeDisabled())
    await userEvent.click(button)
    expect(action).toHaveBeenCalledTimes(1)
    const data = action.mock.calls[0][0]
    expect([...data.entries()]).toStrictEqual([
      ['t', 'a.b'],
      ['locale', 'en'],
    ])
    await act(async () => finish())
    await waitFor(() => expect(button).toBeEnabled())
  })
})
