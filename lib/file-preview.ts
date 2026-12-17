import type { PreviewFile } from 'motet-ui'

/** The library owns the pane and its viewers; the host owns these tab operations. */
export type { PreviewFile }

/** Opens a file once and makes its tab active. */
export function openTab(
  tabs: PreviewFile[],
  file: PreviewFile,
): { tabs: PreviewFile[]; activeId: string } {
  return {
    tabs: tabs.some((tab) => tab.id === file.id) ? tabs : [...tabs, file],
    activeId: file.id,
  }
}

/** Closing the active tab selects the next one, or the previous one at the end. */
export function closeTab(
  tabs: PreviewFile[],
  activeId: string | null,
  id: string,
): { tabs: PreviewFile[]; activeId: string | null } {
  const index = tabs.findIndex((tab) => tab.id === id)
  if (index < 0) return { tabs, activeId }
  const next = tabs.filter((tab) => tab.id !== id)
  return {
    tabs: next,
    activeId: activeId === id ? (next[Math.min(index, next.length - 1)]?.id ?? null) : activeId,
  }
}

/** The pane is a percentage of the content row, with room for the chat on the left. */
export const MIN_PREVIEW_WIDTH = 25
export const MAX_PREVIEW_WIDTH = 70
export const DEFAULT_PREVIEW_WIDTH = 45

/** Applies a drag or keyboard delta, clamped to the usable range. */
export function clampPreviewWidth(current: number, delta: number): number {
  return Math.min(MAX_PREVIEW_WIDTH, Math.max(MIN_PREVIEW_WIDTH, current + delta))
}
