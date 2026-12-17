import type { ChatStatus } from 'ai'
import type { ComposerModes } from 'motet-ui'
import { parseChatId } from './history'

/** The active conversation lives in `?chat=<id>`; only client-generated UUIDs count. */
export function chatIdFromSearch(search: string): string | null {
  return parseChatId(new URLSearchParams(search).get('chat')) ?? null
}

/** Canonical URL for a conversation (or a new chat), keeping other query params. */
export function chatUrl(search: string, id: string | null, pathname = '/'): string {
  const params = new URLSearchParams(search)
  if (id) params.set('chat', id)
  else params.delete('chat')
  const query = params.toString()
  return query ? `${pathname}?${query}` : pathname
}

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

/** `null` availability means loading or a failed request: nothing is selectable. */
export function isModelEnabled(id: string, available: string[] | null): boolean {
  return available?.includes(id) ?? false
}

/** Stays on the current model when configured, else picks the first available one. */
export function selectModel(current: string, available: string[] | null): string {
  if (!available) return ''
  return isModelEnabled(current, available) ? current : (available[0] ?? '')
}

/** Web search cannot stay on without the Tavily key. */
export function clampWebMode(modes: ComposerModes, allowed: boolean): ComposerModes {
  return { ...modes, web: modes.web && allowed }
}
