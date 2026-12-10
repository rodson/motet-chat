import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UIMessage } from 'ai'

const first: UIMessage[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'First topic' }] },
]
const second: UIMessage[] = [
  ...first,
  { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Answer' }] },
]

let store: typeof import('./history-store')
let getDb: typeof import('./db').getDb

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.resetModules()
  store = await import('./history-store')
  getDb = (await import('./db')).getDb
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('history store', () => {
  it('saves a conversation and lists it without message bodies', () => {
    store.saveChat({ id: 'c1', messages: first })

    expect(store.getChat('c1')).toEqual({ id: 'c1', title: 'First topic', messages: first })
    expect(store.listChats()).toEqual([
      {
        id: 'c1',
        title: 'First topic',
        createdAt: expect.any(Number),
        updatedAt: expect.any(Number),
        messageCount: 1,
      },
    ])
  })

  it('updates an existing conversation without changing createdAt or the title', () => {
    store.saveChat({ id: 'c1', messages: first })
    const createdAt = store.listChats()[0].createdAt

    store.saveChat({ id: 'c1', messages: second })

    expect(store.getChat('c1')?.messages).toEqual(second)
    expect(store.listChats()).toEqual([
      {
        id: 'c1',
        title: 'First topic',
        createdAt,
        updatedAt: expect.any(Number),
        messageCount: 2,
      },
    ])
  })

  it('deletes a conversation and reports unknown ids', () => {
    store.saveChat({ id: 'c1', messages: first })

    expect(store.deleteChat('missing')).toBe(false)
    expect(store.deleteChat('c1')).toBe(true)
    expect(store.getChat('c1')).toBeUndefined()
    expect(store.listChats()).toEqual([])
  })

  it('skips a corrupt row in the list and treats it as missing', () => {
    getDb()
      .prepare('INSERT INTO chats (id, title, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('corrupt', 'Bad', '{oops', 1, 2)
    store.saveChat({ id: 'c1', messages: first })

    expect(store.listChats().map((chat) => chat.id)).toEqual(['c1'])
    expect(store.getChat('corrupt')).toBeUndefined()
  })

  it('lists conversations newest first', () => {
    const insert = getDb().prepare(
      'INSERT INTO chats (id, title, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
    insert.run('older', 'Older', JSON.stringify(first), 1, 1)
    insert.run('newer', 'Newer', JSON.stringify(second), 2, 2)

    expect(store.listChats().map((chat) => chat.id)).toEqual(['newer', 'older'])
  })
})
