import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UIMessage } from 'ai'

const messages: UIMessage[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'A topic' }] },
]

let chatsRoute: typeof import('./route')
let chatRoute: typeof import('./[id]/route')
let store: typeof import('../../../lib/history-store')
let getDb: typeof import('../../../lib/db').getDb

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.resetModules()
  chatsRoute = await import('./route')
  chatRoute = await import('./[id]/route')
  store = await import('../../../lib/history-store')
  getDb = (await import('../../../lib/db')).getDb
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const ctx = (id: string) => ({ params: Promise.resolve({ id }) })
const request = new Request('http://localhost/api/chats')

describe('GET /api/chats', () => {
  it('starts empty', async () => {
    const res = await chatsRoute.GET()
    expect(await res.json()).toEqual([])
  })

  it('lists saved conversations without message bodies', async () => {
    store.saveChat({ id: 'c1', messages })

    const res = await chatsRoute.GET()
    expect(await res.json()).toEqual([
      {
        id: 'c1',
        title: 'A topic',
        createdAt: expect.any(Number),
        updatedAt: expect.any(Number),
        messageCount: 1,
      },
    ])
  })

  it('skips a corrupt row', async () => {
    getDb()
      .prepare('INSERT INTO chats (id, title, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('corrupt', 'Bad', '{oops', 1, 2)
    store.saveChat({ id: 'c1', messages })

    const res = await chatsRoute.GET()
    expect(await res.json()).toHaveLength(1)
  })
})

describe('GET /api/chats/[id]', () => {
  it('returns the full conversation', async () => {
    store.saveChat({ id: 'c1', messages })

    const res = await chatRoute.GET(request, ctx('c1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ id: 'c1', title: 'A topic', messages })
  })

  it('returns 404 for an unknown id', async () => {
    const res = await chatRoute.GET(request, ctx('missing'))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Chat not found' })
  })

  it('returns 404 for a corrupt row', async () => {
    getDb()
      .prepare('INSERT INTO chats (id, title, messages, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run('corrupt', 'Bad', '{oops', 1, 2)

    const res = await chatRoute.GET(request, ctx('corrupt'))
    expect(res.status).toBe(404)
  })
})

describe('DELETE /api/chats/[id]', () => {
  it('deletes a conversation', async () => {
    store.saveChat({ id: 'c1', messages })

    const res = await chatRoute.DELETE(request, ctx('c1'))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })
    expect((await chatRoute.GET(request, ctx('c1'))).status).toBe(404)
  })

  it('returns 404 for an unknown id', async () => {
    const res = await chatRoute.DELETE(request, ctx('missing'))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Chat not found' })
  })
})
