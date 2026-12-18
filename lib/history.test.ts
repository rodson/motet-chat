import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import {
  deriveTitle,
  finalizeMessages,
  groupChatsByDate,
  parseChatId,
  parseStoredMessages,
  toChatSummary,
  type ChatRow,
  type ChatSummary,
} from './history'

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

  it('drops an unfinished tool call when a web turn is stopped', () => {
    const messages: UIMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'Let me search', state: 'streaming' },
          {
            type: 'tool-webSearch', toolCallId: 'c1', state: 'input-available',
            input: { query: 'nba' }, output: undefined,
          } as never,
          { type: 'text', text: 'partial', state: 'streaming' },
        ],
      },
    ]

    expect(finalizeMessages(messages)[0].parts).toEqual([
      { type: 'reasoning', text: 'Let me search', state: 'done' },
      { type: 'text', text: 'partial', state: 'done' },
    ])
  })

  it('finalizeMessages still drops approval-requested parts', () => {
    const messages: UIMessage[] = [
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          { type: 'reasoning', text: 'Let me write', state: 'streaming' },
          {
            type: 'tool-writeFile', toolCallId: 'c1', state: 'approval-requested',
            input: { path: 'a.md', content: 'x' }, approval: { id: 'ap1' },
          } as never,
          {
            type: 'tool-writeFile', toolCallId: 'c2', state: 'approval-responded',
            input: { path: 'a.md', content: 'x' }, approval: { id: 'ap2', approved: true },
          } as never,
          { type: 'text', text: 'partial', state: 'streaming' },
        ],
      },
    ]

    // A suspended approval is not committed history: refresh resumes from the
    // last submitted state instead of replaying a half-approved tool call.
    expect(finalizeMessages(messages)[0].parts).toEqual([
      { type: 'reasoning', text: 'Let me write', state: 'done' },
      { type: 'text', text: 'partial', state: 'done' },
    ])
  })
})

describe('groupChatsByDate', () => {
  const now = new Date(2026, 11, 11, 15, 0).getTime()
  const at = (id: string, date: Date): ChatSummary => ({
    id,
    title: id,
    createdAt: 0,
    updatedAt: date.getTime(),
    messageCount: 1,
  })
  const labelOf = (date: Date) => groupChatsByDate([at('x', date)], now)[0].label

  it('puts local midnight in Today and the instant before in Previous 7 days', () => {
    expect(labelOf(new Date(2026, 11, 11, 0, 0))).toBe('Today')
    expect(labelOf(new Date(2026, 11, 10, 23, 59, 59, 999))).toBe('Previous 7 days')
  })

  it('splits Previous 7 days from Previous 30 days at midnight seven days ago', () => {
    expect(labelOf(new Date(2026, 11, 4, 0, 0))).toBe('Previous 7 days')
    expect(labelOf(new Date(2026, 11, 3, 23, 59))).toBe('Previous 30 days')
  })

  it('splits Previous 30 days from Older at midnight thirty days ago', () => {
    expect(labelOf(new Date(2026, 10, 11, 0, 0))).toBe('Previous 30 days')
    expect(labelOf(new Date(2026, 10, 10, 23, 59))).toBe('Older')
  })

  it('treats a future timestamp as Today', () => {
    expect(labelOf(new Date(2026, 11, 12, 9, 0))).toBe('Today')
  })

  it('keeps group order and input order, and omits empty groups', () => {
    const groups = groupChatsByDate(
      [
        at('t1', new Date(2026, 11, 11, 14)),
        at('t2', new Date(2026, 11, 11, 9)),
        at('o1', new Date(2020, 0, 1)),
      ],
      now,
    )
    expect(groups.map((g) => g.label)).toEqual(['Today', 'Older'])
    expect(groups[0].chats.map((c) => c.id)).toEqual(['t1', 't2'])
  })

  it('returns no groups for no chats', () => {
    expect(groupChatsByDate([], now)).toEqual([])
  })
})
