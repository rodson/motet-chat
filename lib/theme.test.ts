import { describe, expect, it } from 'vitest'
import { STORAGE_KEY, nextTheme, parseTheme } from './theme'

describe('parseTheme', () => {
  it('accepts the two Motet themes', () => {
    expect(parseTheme('obsidian')).toBe('obsidian')
    expect(parseTheme('paper')).toBe('paper')
  })

  it('falls back to obsidian for anything else', () => {
    expect(parseTheme(null)).toBe('obsidian')
    expect(parseTheme('system')).toBe('obsidian')
    expect(parseTheme(42)).toBe('obsidian')
  })

  it('uses a namespaced storage key', () => {
    expect(STORAGE_KEY).toBe('motet-chat-theme')
  })
})

describe('nextTheme', () => {
  it('flips between the two Motet themes', () => {
    expect(nextTheme('obsidian')).toBe('paper')
    expect(nextTheme('paper')).toBe('obsidian')
  })
})
