import type { ChatStatus } from 'ai'

/** Refresh the sidebar exactly when a response settles (finished, stopped, or failed). */
export function shouldRefreshHistory(previous: ChatStatus, next: ChatStatus): boolean {
  return (
    (previous === 'submitted' || previous === 'streaming') &&
    (next === 'ready' || next === 'error')
  )
}

/** A streaming chat cannot be deleted: its onEnd would save it straight back. */
export function canDeleteChat(id: string, activeId: string | null, busy: boolean): boolean {
  return !(busy && id === activeId)
}

/** Re-fetching the active chat mid-stream would overwrite the stopped turn. */
export function shouldRestoreChat(id: string, activeId: string | null): boolean {
  return id !== activeId
}
