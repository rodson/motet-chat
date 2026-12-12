// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { DeleteChatDialog } from './delete-chat-dialog'

const renderDialog = (open = true, onCancel = vi.fn(), onConfirm = vi.fn()) => {
  const view = render(
    <DeleteChatDialog open={open} title="First topic" onCancel={onCancel} onConfirm={onConfirm} />,
  )
  return { ...view, onCancel, onConfirm }
}

describe('DeleteChatDialog', () => {
  it('renders an accessible dialog with the conversation title', () => {
    renderDialog()

    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByText('Delete conversation?')).toBeInTheDocument()
    expect(screen.getByText(/First topic/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument()
  })

  it('calls onConfirm only from the Delete button', async () => {
    const user = userEvent.setup()
    const { onCancel, onConfirm } = renderDialog()

    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()

    await user.click(screen.getByRole('button', { name: 'Delete' }))
    expect(onConfirm).toHaveBeenCalledTimes(1)
  })

  it('closes on Escape and backdrop without confirming', async () => {
    const user = userEvent.setup()
    const { onCancel, onConfirm } = renderDialog()

    await user.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)

    onCancel.mockClear()
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement!)
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('renders nothing when closed', () => {
    renderDialog(false)

    expect(screen.queryByRole('dialog')).toBeNull()
  })
})
