import type { ChatStatus } from 'ai'
import type { ComposerModes } from 'motet-ui'
import { modelById } from './models'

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

/** The chat a delete-confirmation dialog may target, or null when it cannot be deleted. */
export function deleteTargetFor(id: string, activeId: string | null, busy: boolean): string | null {
  return canDeleteChat(id, activeId, busy) ? id : null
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

/** Web search belongs to the DeepSeek Responses API, so only its models can use it. */
export function webSearchAllowed(modelId: string, deepSeekConfigured: boolean): boolean {
  return deepSeekConfigured && modelById(modelId)?.provider === 'deepseek'
}

/** Web search cannot stay on without its key or on a non-DeepSeek model. */
export function clampWebMode(modes: ComposerModes, allowed: boolean): ComposerModes {
  return { ...modes, web: modes.web && allowed }
}
