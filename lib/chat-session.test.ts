import { describe, expect, it } from 'vitest'
import { canDeleteChat, chatIdFromSearch, chatUrl, clampWebMode, isModelEnabled, selectModel, shouldRefreshHistory, shouldRestoreChat } from './chat-session'

const uuid = '11111111-1111-4111-8111-111111111111'

describe('chat URL state', () => {
  it('reads only a client-generated UUID v4 chat id', () => {
    expect(chatIdFromSearch(`?chat=${uuid}`)).toBe(uuid)
    expect(chatIdFromSearch('?chat=c1')).toBeNull()
    expect(chatIdFromSearch('?chat=not-a-uuid')).toBeNull()
    expect(chatIdFromSearch('')).toBeNull()
    expect(chatIdFromSearch('?foo=bar')).toBeNull()
  })

  it('builds a canonical URL that keeps other params', () => {
    expect(chatUrl('?foo=bar', uuid, '/app')).toBe(`/app?foo=bar&chat=${uuid}`)
    expect(chatUrl(`?chat=${uuid}&foo=bar`, null, '/app')).toBe('/app?foo=bar')
    expect(chatUrl(`?chat=${uuid}`, null)).toBe('/')
    expect(chatUrl('', uuid)).toBe(`/?chat=${uuid}`)
  })
})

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

  it('turns web search off without the Tavily key', () => {
    expect(clampWebMode({ think: true, web: true }, false)).toEqual({ think: true, web: false })
    expect(clampWebMode({ think: false, web: true }, true)).toEqual({ think: false, web: true })
  })
})

describe('fail-closed on a failed availability request', () => {
  it('disables everything, clears the selection and blocks web search', () => {
    expect(isModelEnabled('deepseek-flash', null)).toBe(false)
    expect(selectModel('deepseek-flash', null)).toBe('')
    expect(clampWebMode({ think: true, web: true }, false).web).toBe(false)
  })
})
