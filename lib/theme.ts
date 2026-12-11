export type MotetTheme = 'obsidian' | 'paper'

export const STORAGE_KEY = 'motet-chat-theme'

/** Only the two Motet themes are valid in storage; anything else is Obsidian. */
export function parseTheme(value: unknown): MotetTheme {
  return value === 'paper' ? 'paper' : 'obsidian'
}

/** The theme the toggle switches to. */
export function nextTheme(theme: MotetTheme): MotetTheme {
  return theme === 'obsidian' ? 'paper' : 'obsidian'
}
