'use client'

import { Button, Modal } from 'motet-ui'

export interface DeleteChatDialogProps {
  open: boolean
  title: string
  onCancel: () => void
  onConfirm: () => void
}

/** A motet-ui Modal standing in for the browser's confirm() on chat deletion. */
export function DeleteChatDialog({ open, title, onCancel, onConfirm }: DeleteChatDialogProps) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title="Delete conversation?"
      description={`"${title}" will be permanently deleted.`}
      size="sm"
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button variant="danger" size="sm" onClick={onConfirm}>
            Delete
          </Button>
        </>
      }
    >
      <p className="text-sm text-[var(--mt-text-secondary)]">This cannot be undone.</p>
    </Modal>
  )
}
