import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UIMessage } from 'ai'

const messages: UIMessage[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'A topic' }] },
]
const CHAT_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_CHAT_ID = '22222222-2222-4222-8222-222222222222'

let chatsRoute: typeof import('./route')
let chatRoute: typeof import('./[id]/route')
let filesRoute: typeof import('../workspaces/[chatId]/files/[...path]/route')
let store: typeof import('../../../lib/history-store')
let workspace: typeof import('../../../lib/agent/workspace')
let run: typeof import('../../../lib/agent/run')
let getDb: typeof import('../../../lib/db').getDb

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.resetModules()
  chatsRoute = await import('./route')
  chatRoute = await import('./[id]/route')
  filesRoute = await import('../workspaces/[chatId]/files/[...path]/route')
  store = await import('../../../lib/history-store')
  workspace = await import('../../../lib/agent/workspace')
  run = await import('../../../lib/agent/run')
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
    expect(await res.json()).toEqual({ id: 'c1', title: 'A topic', messages, workspace: [], plan: [] })
  })

  it('returns workspace summary and plan on restore', async () => {
    store.saveChat({ id: CHAT_ID, messages })
    workspace.writeWorkspaceFile(CHAT_ID, {
      path: 'notes/report.md',
      content: 'A report',
      mediaType: 'text/markdown',
    })
    run.writePlan(CHAT_ID, [{ id: 's1', label: 'Read the files', status: 'completed' }])

    const res = await chatRoute.GET(request, ctx(CHAT_ID))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      id: CHAT_ID,
      title: 'A topic',
      messages,
      workspace: [
        {
          path: 'notes/report.md',
          mediaType: 'text/markdown',
          size: Buffer.byteLength('A report', 'utf8'),
          version: 1,
        },
      ],
      plan: [{ id: 's1', label: 'Read the files', status: 'completed' }],
    })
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

  it('cascades agent rows for the deleted id and leaves the artifact route 404', async () => {
    store.saveChat({ id: CHAT_ID, messages })
    workspace.writeWorkspaceFile(CHAT_ID, {
      path: 'notes/report.md', content: 'A report', mediaType: 'text/markdown',
    })
    workspace.snapshotWorkspace(CHAT_ID, 'u1')
    run.writePlan(CHAT_ID, [{ id: 's1', label: 'Read the files', status: 'completed' }])
    run.recordGrant(CHAT_ID, 'writeFile', 'notes/report.md')
    workspace.writeWorkspaceFile(OTHER_CHAT_ID, {
      path: 'notes/report.md', content: 'Another report', mediaType: 'text/markdown',
    })
    run.recordGrant(OTHER_CHAT_ID, 'writeFile', 'notes/report.md')

    const res = await chatRoute.DELETE(request, ctx(CHAT_ID))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ ok: true })

    for (const table of ['workspace_files', 'workspace_snapshots', 'agent_runs', 'agent_grants']) {
      expect(getDb().prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE chat_id = ?`).get(CHAT_ID))
        .toEqual({ n: 0 })
    }
    const artifact = await filesRoute.GET(
      new Request(`http://localhost/api/workspaces/${CHAT_ID}/files/notes/report.md`),
      { params: Promise.resolve({ chatId: CHAT_ID, path: ['notes', 'report.md'] }) },
    )
    expect(artifact.status).toBe(404)
    expect(workspace.listWorkspaceFiles(OTHER_CHAT_ID)).toHaveLength(1)
    expect(run.listGrants(OTHER_CHAT_ID)).toEqual([
      { chatId: OTHER_CHAT_ID, tool: 'writeFile', specifier: 'notes/report.md', scope: 'session' },
    ])
  })

  it('returns 404 for an unknown id', async () => {
    const res = await chatRoute.DELETE(request, ctx('missing'))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'Chat not found' })
  })
})
