import { Activity } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { render, screen } from '@testing-library/react'
import { ConfirmDialog } from '@/components/ConfirmDialog'

/*
  dev-1 D1-11's ConfirmDialog under Cache Components: Next keeps recent pages alive in a hidden
  <Activity>. A modal <dialog> left open in a hidden page would still make the page on show inert.
*/
function dialog(open: boolean) {
  return <ConfirmDialog open={open} title="T" body="B" confirmLabel="Yes" cancelLabel="Keep" onConfirm={vi.fn()} onCancel={vi.fn()} />
}

describe('ConfirmDialog', () => {
  it('closes its modal when the page is hidden, and opens it again when the page is back', () => {
    const page = (mode: 'visible' | 'hidden') => <Activity mode={mode}>{dialog(true)}</Activity>
    const { rerender } = render(page('visible'))
    const box = document.querySelector('dialog')!
    expect(box).toHaveAttribute('open')
    rerender(page('hidden'))
    expect(box).not.toHaveAttribute('open')
    rerender(page('visible'))
    expect(box).toHaveAttribute('open')
  })

  it('closes its modal when it unmounts', () => {
    const { container, unmount } = render(dialog(true))
    const box = container.querySelector('dialog')!
    expect(box).toHaveAttribute('open')
    unmount()
    expect(box).not.toHaveAttribute('open')
  })

  it('opens and closes with its prop', () => {
    const { rerender } = render(dialog(false))
    expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open')
    rerender(dialog(true))
    expect(screen.getByRole('dialog')).toHaveAttribute('open')
    rerender(dialog(false))
    expect(screen.getByRole('dialog', { hidden: true })).not.toHaveAttribute('open')
  })
})
