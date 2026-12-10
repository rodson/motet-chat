import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import { deriveTitle, finalizeMessages, parseChatId, parseStoredMessages, toChatSummary, type ChatRow } from './history'

const user = (text: string): UIMessage => ({
  id: 'u1',
  role: 'user',
  parts: [{ type: 'text', text }],
})
const row = (messages: string): ChatRow => ({
  id: 'c1',
  title: 'T',
  messages,
  created_at: 1,
  updated_at: 2,
})

describe('deriveTitle', () => {
  it('uses the first user text part', () => {
    expect(deriveTitle([user('First topic')])).toBe('First topic')
  })

  it('collapses whitespace', () => {
    expect(deriveTitle([user('  Hello   world  ')])).toBe('Hello world')
  })

  it('truncates a long message to 40 characters plus an ellipsis', () => {
    expect(deriveTitle([user('x'.repeat(200))])).toBe('x'.repeat(40) + '…')
  })

  it('falls back when the text is blank', () => {
    expect(deriveTitle([user('   ')])).toBe('New chat')
  })

  it('falls back when the first user message has no text part', () => {
    const message: UIMessage = { id: 'u2', role: 'user', parts: [{ type: 'step-start' }] }
    expect(deriveTitle([message])).toBe('New chat')
  })

  it('skips assistant messages', () => {
    const assistant: UIMessage = {
      id: 'a1',
      role: 'assistant',
      parts: [{ type: 'text', text: 'Not the title' }],
    }
    expect(deriveTitle([assistant, user('Real question')])).toBe('Real question')
  })
})

describe('parseStoredMessages', () => {
  it('parses a valid message array', () => {
    expect(parseStoredMessages(JSON.stringify([user('Hi')]))).toEqual([user('Hi')])
  })

  it('rejects malformed JSON', () => {
    expect(parseStoredMessages('{oops')).toBeUndefined()
  })

  it('rejects a non-array value', () => {
    expect(parseStoredMessages('{"id":"u1"}')).toBeUndefined()
  })

  it('filters out malformed messages and rejects an all-invalid array', () => {
    const mixed = `[${JSON.stringify(user('Hi'))}, {"id":"bad","role":"user"}]`
    expect(parseStoredMessages(mixed)).toEqual([user('Hi')])
    expect(parseStoredMessages('[{"id":"bad","role":"user"}]')).toBeUndefined()
  })

  it('accepts an empty array', () => {
    expect(parseStoredMessages('[]')).toEqual([])
  })
})

describe('toChatSummary', () => {
  it('maps the row to camelCase fields with a message count', () => {
    expect(toChatSummary(row(JSON.stringify([user('A'), user('B')])))).toEqual({
      id: 'c1',
      title: 'T',
      createdAt: 1,
      updatedAt: 2,
      messageCount: 2,
    })
    expect(toChatSummary(row('[]'))).toEqual({
      id: 'c1',
      title: 'T',
      createdAt: 1,
      updatedAt: 2,
      messageCount: 0,
    })
  })

  it('returns undefined for a corrupt row', () => {
    expect(toChatSummary(row('{oops'))).toBeUndefined()
  })
})

describe('parseChatId', () => {
  it('accepts a v4 UUID', () => {
    const id = 'b8e5f3a2-1c4d-4f6a-9b0e-2d7c8a1f3e45'
    expect(parseChatId(id)).toBe(id)
  })

  it('rejects anything else', () => {
    expect(parseChatId(undefined)).toBeUndefined()
    expect(parseChatId('')).toBeUndefined()
    expect(parseChatId('not-an-id')).toBeUndefined()
    expect(parseChatId(123)).toBeUndefined()
    expect(parseChatId('b8e5f3a2-1c4d-1f6a-9b0e-2d7c8a1f3e45')).toBeUndefined()
  })
})

describe('finalizeMessages', () => {
  it('marks streaming text and reasoning parts done before saving', () => {
    const messages: UIMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'Let me think', state: 'streaming' },
          { type: 'text', text: 'partial answer', state: 'streaming' },
          { type: 'step-start' },
        ],
      },
    ]

    expect(finalizeMessages(messages)).toEqual([
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'Let me think', state: 'done' },
          { type: 'text', text: 'partial answer', state: 'done' },
          { type: 'step-start' },
        ],
      },
    ])
    expect(messages[0].parts[0]).toHaveProperty('state', 'streaming')
  })
})
