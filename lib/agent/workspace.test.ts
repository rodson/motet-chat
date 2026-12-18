import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { FileUIPart } from 'ai'

const CHAT_A = '11111111-1111-4111-8111-111111111111'
const CHAT_B = '22222222-2222-4222-8222-222222222222'

let workspace: typeof import('./workspace')
let getDb: typeof import('../db').getDb

function textPart(filename: string, text: string): FileUIPart {
  return {
    type: 'file',
    mediaType: 'text/plain',
    filename,
    url: `data:text/plain;base64,${Buffer.from(text, 'utf8').toString('base64')}`,
  }
}

interface SnapshotRow {
  chat_id: string
  prompt_id: string
  files_json: string
  created_at: number
}

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.resetModules()
  workspace = await import('./workspace')
  getDb = (await import('../db')).getDb
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('agent workspace', () => {
  it('normalizes a relative path', () => {
    expect(workspace.normalizeWorkspacePath('  ./notes/todo.md  ')).toBe('notes/todo.md')
    expect(workspace.normalizeWorkspacePath('notes/todo.md')).toBe('notes/todo.md')
  })

  it('rejects paths outside the workspace root', () => {
    const invalid = [
      '',
      '   ',
      '.',
      '..',
      '../secret',
      'notes/../secret',
      '/etc/passwd',
      'C:/secret',
      'notes//todo.md',
      'notes/',
      'a/./b',
      '.motet/config.json',
      'notes\\secret',
      'x'.repeat(256),
    ]
    for (const path of invalid) {
      expect(() => workspace.normalizeWorkspacePath(path), path).toThrow('Invalid workspace path')
    }
    expect(() => workspace.writeWorkspaceFile(CHAT_A, {
      path: '../secret',
      content: 'nope',
      mediaType: 'text/plain',
    })).toThrow('Invalid workspace path')
    expect(() => workspace.writeWorkspaceFile('not-a-chat-id', {
      path: 'notes.md',
      content: 'nope',
      mediaType: 'text/plain',
    })).toThrow('Invalid chat id')
  })

  it('isolates files by chat id', () => {
    const first = workspace.writeWorkspaceFile(CHAT_A, {
      path: 'notes.md',
      content: 'alpha',
      mediaType: 'text/markdown',
    })

    expect(first).toEqual({
      path: 'notes.md',
      content: 'alpha',
      mediaType: 'text/markdown',
      version: 1,
      updatedAt: expect.any(Number),
    })
    expect(workspace.listWorkspaceFiles(CHAT_A)).toEqual([
      { path: 'notes.md', mediaType: 'text/markdown', size: 5, version: 1 },
    ])
    expect(workspace.listWorkspaceFiles(CHAT_B)).toEqual([])
    expect(workspace.readWorkspaceFile(CHAT_B, 'notes.md')).toBeUndefined()

    workspace.writeWorkspaceFile(CHAT_B, {
      path: 'notes.md',
      content: 'beta',
      mediaType: 'text/markdown',
    })
    const second = workspace.writeWorkspaceFile(CHAT_A, {
      path: 'notes.md',
      content: 'alpha two',
      mediaType: 'text/plain',
      expectedVersion: first.version,
    })

    expect(second.version).toBe(2)
    expect(workspace.readWorkspaceFile(CHAT_A, 'notes.md')).toEqual({
      path: 'notes.md',
      content: 'alpha two',
      mediaType: 'text/plain',
      version: 2,
      updatedAt: expect.any(Number),
    })
    expect(workspace.readWorkspaceFile(CHAT_B, 'notes.md')?.content).toBe('beta')
    expect(workspace.readWorkspaceFile(CHAT_A, 'missing.md')).toBeUndefined()
  })

  it('rejects a stale expectedVersion', () => {
    const first = workspace.writeWorkspaceFile(CHAT_A, {
      path: 'notes.md',
      content: 'v1',
      mediaType: 'text/plain',
    })
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'notes.md',
      content: 'v2',
      mediaType: 'text/plain',
      expectedVersion: first.version,
    })

    expect(() => workspace.writeWorkspaceFile(CHAT_A, {
      path: 'notes.md',
      content: 'v3',
      mediaType: 'text/plain',
      expectedVersion: first.version,
    })).toThrow('Workspace file changed')
    expect(() => workspace.writeWorkspaceFile(CHAT_A, {
      path: 'new.md',
      content: 'v1',
      mediaType: 'text/plain',
      expectedVersion: 1,
    })).toThrow('Workspace file changed')
    expect(workspace.readWorkspaceFile(CHAT_A, 'notes.md')?.content).toBe('v2')
    expect(workspace.listWorkspaceFiles(CHAT_A)).toHaveLength(1)
  })

  it('rejects oversized attachments', () => {
    expect(() => workspace.ingestAttachments(CHAT_A, [
      textPart('big.txt', 'x'.repeat(workspace.MAX_WORKSPACE_FILE_BYTES + 1)),
    ])).toThrow()
    expect(() => workspace.writeWorkspaceFile(CHAT_A, {
      path: 'big.txt',
      content: 'x'.repeat(workspace.MAX_WORKSPACE_FILE_BYTES + 1),
      mediaType: 'text/plain',
    })).toThrow()
    expect(workspace.listWorkspaceFiles(CHAT_A)).toEqual([])
  })

  it('bounds the number of workspace files', () => {
    for (let i = 0; i < workspace.MAX_WORKSPACE_FILES; i++) {
      workspace.writeWorkspaceFile(CHAT_A, {
        path: `f${i}.txt`,
        content: 'x',
        mediaType: 'text/plain',
      })
    }
    expect(workspace.listWorkspaceFiles(CHAT_A)).toHaveLength(workspace.MAX_WORKSPACE_FILES)
    expect(() => workspace.writeWorkspaceFile(CHAT_A, {
      path: 'one-too-many.txt',
      content: 'x',
      mediaType: 'text/plain',
    })).toThrow()
    expect(() => workspace.ingestAttachments(CHAT_A, [
      textPart('one-too-many.txt', 'x'),
    ])).toThrow()
  })

  it('keeps binary attachments as base64 with mediaType', () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    const base64 = bytes.toString('base64')
    const summaries = workspace.ingestAttachments(CHAT_A, [
      {
        type: 'file',
        mediaType: 'image/png',
        filename: '../pic.png',
        url: `data:image/png;base64,${base64}`,
      },
      textPart('notes.txt', 'hello world'),
    ])

    expect(summaries.map((file) => file.path)).toEqual([
      'attachments/pic.png',
      'attachments/notes.txt',
    ])
    expect(workspace.readWorkspaceFile(CHAT_A, 'attachments/pic.png')).toMatchObject({
      content: base64,
      mediaType: 'image/png',
      version: 1,
    })
    expect(workspace.readWorkspaceFile(CHAT_A, 'attachments/notes.txt')).toMatchObject({
      content: 'hello world',
      mediaType: 'text/plain',
      version: 1,
    })
    expect(workspace.listWorkspaceFiles(CHAT_A).find((file) => file.path === 'attachments/pic.png'))
      .toMatchObject({ size: Buffer.byteLength(base64, 'utf8'), mediaType: 'image/png' })

    expect(() => workspace.ingestAttachments(CHAT_A, [{
      type: 'file',
      mediaType: 'text/plain',
      filename: 'latin1.txt',
      url: 'data:text/plain;base64,/w==',
    }])).toThrow()
    expect(workspace.listWorkspaceFiles(CHAT_A)).toHaveLength(2)
  })

  it('writes a turn-start snapshot keyed by prompt id', () => {
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'a.md',
      content: 'v1',
      mediaType: 'text/markdown',
    })
    workspace.snapshotWorkspace(CHAT_A, 'prompt-1')
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'a.md',
      content: 'v2',
      mediaType: 'text/markdown',
    })
    workspace.snapshotWorkspace(CHAT_A, 'prompt-2')
    workspace.snapshotWorkspace(CHAT_B, 'prompt-1')

    const rows = getDb()
      .prepare('SELECT chat_id, prompt_id, files_json, created_at FROM workspace_snapshots WHERE chat_id = ? ORDER BY prompt_id')
      .all(CHAT_A) as unknown as SnapshotRow[]
    expect(rows).toHaveLength(2)
    expect(rows.map((row) => row.prompt_id)).toEqual(['prompt-1', 'prompt-2'])
    expect(rows.every((row) => typeof row.created_at === 'number')).toBe(true)
    expect(JSON.parse(rows[0].files_json)).toEqual([
      expect.objectContaining({ path: 'a.md', content: 'v1', version: 1 }),
    ])
    expect(JSON.parse(rows[1].files_json)).toEqual([
      expect.objectContaining({ path: 'a.md', content: 'v2', version: 2 }),
    ])

    for (let i = 0; i <= workspace.MAX_SNAPSHOTS; i++) {
      workspace.snapshotWorkspace(CHAT_A, `extra-${i}`)
    }
    const kept = getDb()
      .prepare('SELECT prompt_id FROM workspace_snapshots WHERE chat_id = ?')
      .all(CHAT_A) as Array<{ prompt_id: string }>
    expect(kept).toHaveLength(workspace.MAX_SNAPSHOTS)
    expect(kept.map((row) => row.prompt_id)).not.toContain('prompt-1')
    expect(kept.map((row) => row.prompt_id)).toContain(`extra-${workspace.MAX_SNAPSHOTS}`)
    expect(getDb()
      .prepare('SELECT prompt_id FROM workspace_snapshots WHERE chat_id = ?')
      .all(CHAT_B)).toEqual([{ prompt_id: 'prompt-1' }])
  })

  it('keeps a local-dev-sized envelope', () => {
    expect(workspace.MAX_WORKSPACE_FILE_BYTES).toBe(10 * 1024 * 1024)
    expect(workspace.MAX_WORKSPACE_BYTES).toBeLessThanOrEqual(64 * 1024 * 1024)
    expect(workspace.MAX_SNAPSHOTS).toBeLessThanOrEqual(5)
    expect(workspace.MAX_SNAPSHOT_BYTES).toBeLessThanOrEqual(64 * 1024 * 1024)
    expect(workspace.MAX_WORKSPACE_BYTES).toBeLessThan(
      workspace.MAX_WORKSPACE_FILE_BYTES * workspace.MAX_WORKSPACE_FILES,
    )
  })

  it('skips oversized snapshot payloads and evicts older ones to the byte cap', () => {
    workspace.snapshotWorkspace(CHAT_A, 'small')
    // The JSON payload is larger than the cap, so this turn simply has no snapshot.
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'big.csv',
      content: 'x'.repeat(workspace.MAX_SNAPSHOT_BYTES),
      mediaType: 'text/csv',
    })
    workspace.snapshotWorkspace(CHAT_A, 'oversized')
    const snapshots = () => getDb()
      .prepare('SELECT prompt_id, LENGTH(CAST(files_json AS BLOB)) AS size FROM workspace_snapshots WHERE chat_id = ?')
      .all(CHAT_A) as unknown as Array<{ prompt_id: string; size: number }>
    expect(snapshots().map((row) => row.prompt_id)).toEqual(['small'])

    // Repeated mid-sized snapshots stay within both the count and the byte cap.
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'big.csv',
      content: 'y'.repeat(Math.floor(workspace.MAX_SNAPSHOT_BYTES * 0.4)),
      mediaType: 'text/csv',
    })
    for (let i = 0; i < 4; i++) workspace.snapshotWorkspace(CHAT_A, `turn-${i}`)
    const kept = snapshots()
    expect(kept.length).toBeLessThanOrEqual(workspace.MAX_SNAPSHOTS)
    expect(kept.reduce((sum, row) => sum + row.size, 0)).toBeLessThanOrEqual(workspace.MAX_SNAPSHOT_BYTES)
    expect(kept.map((row) => row.prompt_id)).toContain('turn-3')
    expect(kept.map((row) => row.prompt_id)).not.toContain('turn-0')
  })

  it('accepts a near-limit binary attachment', () => {
    const bytes = Buffer.alloc(Math.floor(workspace.MAX_WORKSPACE_FILE_BYTES * 0.8))
    bytes[0] = 0x89
    const base64 = bytes.toString('base64')
    expect(Buffer.byteLength(base64, 'utf8')).toBeGreaterThan(workspace.MAX_WORKSPACE_FILE_BYTES)

    const summaries = workspace.ingestAttachments(CHAT_A, [{
      type: 'file',
      mediaType: 'image/png',
      filename: 'big.png',
      url: `data:image/png;base64,${base64}`,
    }])

    expect(summaries.map((file) => file.path)).toEqual(['attachments/big.png'])
    expect(workspace.readWorkspaceFile(CHAT_A, 'attachments/big.png')).toMatchObject({
      content: base64,
      mediaType: 'image/png',
      version: 1,
    })
  })

  it('rolls back a failing attachment batch', () => {
    getDb().exec(
      `CREATE TRIGGER reject_second BEFORE INSERT ON workspace_files
       WHEN NEW.path = 'attachments/two.txt' BEGIN SELECT RAISE(ABORT, 'blocked'); END`,
    )

    expect(() => workspace.ingestAttachments(CHAT_A, [
      textPart('one.txt', '1'),
      textPart('two.txt', '2'),
      textPart('three.txt', '3'),
    ])).toThrow()
    expect(workspace.listWorkspaceFiles(CHAT_A)).toEqual([])
  })

  it('bounds grep results', () => {
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'docs/a.txt',
      content: Array.from({ length: 30 }, (_, i) => `needle ${i}`).join('\n'),
      mediaType: 'text/plain',
    })
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'docs/b.txt',
      content: 'NEEDLE again',
      mediaType: 'text/plain',
    })
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'binary.png',
      content: 'needle',
      mediaType: 'image/png',
    })

    expect(workspace.grepWorkspaceFiles(CHAT_A, 'needle', 3)).toEqual([
      { path: 'docs/a.txt', line: 1, text: 'needle 0' },
      { path: 'docs/a.txt', line: 2, text: 'needle 1' },
      { path: 'docs/a.txt', line: 3, text: 'needle 2' },
    ])
    expect(workspace.grepWorkspaceFiles(CHAT_A, 'needle', 0)).toEqual([])
    const defaults = workspace.grepWorkspaceFiles(CHAT_A, 'needle')
    expect(defaults.length).toBeGreaterThan(0)
    expect(defaults.length).toBeLessThan(30)
    expect(workspace.grepWorkspaceFiles(CHAT_A, 'NEEDLE', 3)[0]).toEqual({
      path: 'docs/a.txt',
      line: 1,
      text: 'needle 0',
    })
    expect(workspace.grepWorkspaceFiles(CHAT_A, 'missing')).toEqual([])
    expect(workspace.grepWorkspaceFiles(CHAT_B, 'needle')).toEqual([])
  })
})
