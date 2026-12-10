import { describe, expect, it } from 'vitest'
import { canDeleteChat, shouldRefreshHistory, shouldRestoreChat } from './chat-session'

describe('shouldRefreshHistory', () => {
  it('refreshes when a response settles, including an error', () => {
    expect(shouldRefreshHistory('submitted', 'ready')).toBe(true)
    expect(shouldRefreshHistory('streaming', 'ready')).toBe(true)
    expect(shouldRefreshHistory('streaming', 'error')).toBe(true)
  })

  it('ignores transitions that do not settle a response', () => {
    expect(shouldRefreshHistory('ready', 'submitted')).toBe(false)
    expect(shouldRefreshHistory('ready', 'ready')).toBe(false)
    expect(shouldRefreshHistory('error', 'ready')).toBe(false)
  })
})

describe('canDeleteChat', () => {
  it('blocks deleting the conversation that is currently streaming', () => {
    expect(canDeleteChat('c1', 'c1', true)).toBe(false)
  })

  it('allows other conversations and idle active conversations', () => {
    expect(canDeleteChat('c2', 'c1', true)).toBe(true)
    expect(canDeleteChat('c1', 'c1', false)).toBe(true)
    expect(canDeleteChat('c1', null, true)).toBe(true)
  })
})

describe('shouldRestoreChat', () => {
  it('does not reload the already active conversation', () => {
    expect(shouldRestoreChat('c1', 'c1')).toBe(false)
    expect(shouldRestoreChat('c2', 'c1')).toBe(true)
    expect(shouldRestoreChat('c1', null)).toBe(true)
  })
})
