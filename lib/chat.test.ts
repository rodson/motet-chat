import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import { toMotetParts, resolveModel, MODELS } from './chat'

describe('toMotetParts', () => {
  it('maps text parts in order and ignores parts Motet cannot draw', () => {
    const message: UIMessage = {
      id: 'a1',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'First line' },
        { type: 'step-start' },
        { type: 'text', text: 'Second line', state: 'streaming' },
      ],
    }

    expect(toMotetParts(message)).toEqual([
      { type: 'text', text: 'First line' },
      { type: 'text', text: 'Second line' },
    ])
  })

  it('maps reasoning parts with their streaming state', () => {
    const message: UIMessage = {
      id: 'a2',
      role: 'assistant',
      parts: [
        { type: 'reasoning', text: 'Let me think', state: 'streaming' },
        { type: 'reasoning', text: 'Done thinking', state: 'done' },
      ],
    }

    expect(toMotetParts(message)).toEqual([
      { type: 'reasoning', status: 'thinking', text: 'Let me think' },
      { type: 'reasoning', status: 'done', text: 'Done thinking' },
    ])
  })

  it('maps a web search tool call to a search tool part', () => {
    const message: UIMessage = {
      id: 'a3',
      role: 'assistant',
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'webSearch',
          toolCallId: 'call-1',
          title: 'Searching the web',
          state: 'output-available',
          input: {},
          output: { status: 'completed' },
          providerExecuted: true,
        },
      ],
    }

    expect(toMotetParts(message)).toEqual([
      {
        type: 'tool',
        tool: {
          id: 'call-1',
          name: 'webSearch',
          description: 'Searching the web',
          kind: 'search',
          status: 'success',
          input: '{}',
          output: '{\n  "status": "completed"\n}',
        },
      },
    ])
  })

  it('gathers source-url parts into one sources part after the answer', () => {
    const message: UIMessage = {
      id: 'a4',
      role: 'assistant',
      parts: [
        { type: 'text', text: 'The answer' },
        { type: 'source-url', sourceId: 's1', url: 'https://example.com/a', title: 'A' },
        { type: 'source-url', sourceId: 's2', url: 'https://example.com/b' },
      ],
    }

    expect(toMotetParts(message)).toEqual([
      { type: 'text', text: 'The answer' },
      {
        type: 'sources',
        sources: [
          { id: 's1', title: 'A', url: 'https://example.com/a' },
          { id: 's2', title: 'https://example.com/b', url: 'https://example.com/b' },
        ],
      },
    ])
  })
})

describe('resolveModel', () => {
  it('accepts a model from the list', () => {
    expect(resolveModel('deepseek-flash')).toBe('deepseek-flash')
    expect(resolveModel('deepseek-v4-pro')).toBe('deepseek-v4-pro')
  })

  it('falls back to the first model for anything else', () => {
    expect(resolveModel('anything-else')).toBe(MODELS[0].id)
    expect(resolveModel(undefined)).toBe(MODELS[0].id)
  })
})
