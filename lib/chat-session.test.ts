import { describe, expect, it } from 'vitest'
import { canDeleteChat, clampWebMode, deleteTargetFor, isModelEnabled, selectModel, shouldRefreshHistory, shouldRestoreChat, webSearchAllowed } from './chat-session'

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

describe('deleteTargetFor', () => {
  it('opens the delete dialog only for a deletable conversation', () => {
    expect(deleteTargetFor('c2', 'c1', false)).toBe('c2')
    expect(deleteTargetFor('c1', 'c1', true)).toBeNull()
    expect(deleteTargetFor('c1', 'c1', false)).toBe('c1')
  })
})

describe('webSearchAllowed', () => {
  it('allows web search only for DeepSeek models when its key is set', () => {
    expect(webSearchAllowed('deepseek-v4-pro', true)).toBe(true)
    expect(webSearchAllowed('deepseek-flash', true)).toBe(true)
    expect(webSearchAllowed('kimi-k3', true)).toBe(false)
    expect(webSearchAllowed('deepseek-v4-pro', false)).toBe(false)
    expect(webSearchAllowed('', true)).toBe(false)
  })
})

describe('model gating', () => {
  it('enables only configured models, failing closed while availability loads', () => {
    expect(isModelEnabled('kimi-k3', ['kimi-k3'])).toBe(true)
    expect(isModelEnabled('kimi-k3', ['qwen-plus'])).toBe(false)
    expect(isModelEnabled('kimi-k3', [])).toBe(false)
    expect(isModelEnabled('kimi-k3', null)).toBe(false)
  })

  it('selects the current model when available, else the first available one', () => {
    expect(selectModel('', null)).toBe('')
    expect(selectModel('deepseek-flash', null)).toBe('')
    expect(selectModel('gpt-5.6', ['kimi-k3'])).toBe('kimi-k3')
    expect(selectModel('kimi-k3', ['kimi-k3', 'qwen-plus'])).toBe('kimi-k3')
    expect(selectModel('x', [])).toBe('')
  })

  it('turns web search off when DeepSeek is not configured', () => {
    expect(clampWebMode({ deepSearch: false, think: true, web: true }, false)).toEqual({
      deepSearch: false, think: true, web: false,
    })
    expect(clampWebMode({ deepSearch: true, think: false, web: true }, true)).toEqual({
      deepSearch: true, think: false, web: true,
    })
  })
})

describe('fail-closed on a failed availability request', () => {
  it('disables everything, clears the selection and blocks web search', () => {
    expect(isModelEnabled('deepseek-flash', null)).toBe(false)
    expect(selectModel('deepseek-flash', null)).toBe('')
    expect(clampWebMode({ deepSearch: false, think: true, web: true }, false).web).toBe(false)
  })
})
