import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Tool, ToolSet } from 'ai'
import type { PlanStep } from './run'

const { createWebSearchTool } = vi.hoisted(() => ({ createWebSearchTool: vi.fn() }))

vi.mock('../tavily', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../tavily')>()
  return {
    ...actual,
    createWebSearchTool: (apiKey: string) => {
      createWebSearchTool(apiKey)
      return actual.createWebSearchTool(apiKey)
    },
  }
})

const CHAT_A = '11111111-1111-4111-8111-111111111111'

let tools: typeof import('./tools')
let workspace: typeof import('./workspace')
let run: typeof import('./run')

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.stubEnv('TAVILY_API_KEY', undefined)
  vi.resetModules()
  vi.clearAllMocks()
  tools = await import('./tools')
  workspace = await import('./workspace')
  run = await import('./run')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

type ResolveInput = Parameters<typeof tools.resolveActiveTools>[0]

const resolve = (overrides: Partial<ResolveInput> = {}) =>
  tools.resolveActiveTools({
    model: 'deepseek-flash',
    modes: { think: true, web: false },
    env: { DEEPSEEK_API_KEY: 'sk-test' },
    chatId: CHAT_A,
    ...overrides,
  })

const webOn = {
  modes: { think: true, web: true },
  env: { DEEPSEEK_API_KEY: 'sk-test', TAVILY_API_KEY: 'tvly-test' },
}

interface Executable {
  execute?: (input: unknown, options: unknown) => unknown
}

async function callTool(
  map: ToolSet,
  id: string,
  input: unknown,
  abortSignal?: AbortSignal,
): Promise<unknown> {
  const entry = map[id] as Tool | undefined
  const execute = (entry as unknown as Executable | undefined)?.execute
  if (typeof execute !== 'function') throw new Error(`${id} has no execute`)
  return await execute(input, {
    toolCallId: `call-${id}`,
    messages: [],
    context: {},
    ...(abortSignal ? { abortSignal } : {}),
  })
}

interface WriteOutput {
  action: { type: 'write_file'; path: string }
  diff: { before: string; after: string }
  artifact: { id: string; name: string; mediaType: string; size: number }
}

describe('agent tool registry', () => {
  it('keeps inactive tool factories unconstructed', () => {
    const active = resolve()

    expect(createWebSearchTool).not.toHaveBeenCalled()
    expect(Object.keys(active.tools ?? {})).not.toContain('webSearch')
    expect(active.capabilities.some((line) => line.includes('webSearch'))).toBe(false)
    expect(Object.keys(active.tools ?? {})).toHaveLength(7)
  })

  it('returns undefined tools when nothing is active', () => {
    expect(resolve({ env: {} })).toEqual({ tools: undefined, capabilities: [], registrations: [] })
    expect(createWebSearchTool).not.toHaveBeenCalled()
  })

  it('activates webSearch with a Tavily key', () => {
    const active = resolve(webOn)

    expect(createWebSearchTool).toHaveBeenCalledWith('tvly-test')
    expect(Object.keys(active.tools ?? {})).toContain('webSearch')
    expect(Object.keys(active.tools ?? {})).not.toContain('openPage')
    expect(active.capabilities).toContain(
      '- webSearch(query): current web results with titles, URLs and snippets.',
    )
    expect(active.registrations.map((entry) => entry.id)).toContain('webSearch')
    expect(active.registrations.map((entry) => entry.id)).not.toContain('openPage')

    const off = resolve({ modes: { think: true, web: false }, env: webOn.env })
    expect(off.tools?.webSearch).toBeUndefined()
    expect(off.capabilities.some((line) => line.includes('webSearch'))).toBe(false)
  })

  it('keeps capabilities and tools keys identical', () => {
    const active = resolve(webOn)

    const ids = active.capabilities.map((line) => /^- ([A-Za-z]+)\(/.exec(line)?.[1])
    expect(ids).toEqual(Object.keys(active.tools ?? {}))
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('classifies kinds and parallelSafe flags', () => {
    const active = resolve(webOn)

    expect(active.registrations.map(({ id, kind, parallelSafe }) => ({ id, kind, parallelSafe }))).toEqual([
      { id: 'listFiles', kind: 'read', parallelSafe: true },
      { id: 'readFile', kind: 'read', parallelSafe: true },
      { id: 'writeFile', kind: 'write', parallelSafe: false },
      { id: 'editFile', kind: 'write', parallelSafe: false },
      { id: 'grepFiles', kind: 'read', parallelSafe: true },
      { id: 'updatePlan', kind: 'state', parallelSafe: false },
      { id: 'askUser', kind: 'interaction', parallelSafe: false },
      { id: 'webSearch', kind: 'external', parallelSafe: false },
    ])
    for (const entry of active.registrations) {
      expect(entry.description.length).toBeGreaterThan(20)
      expect(entry.capability.startsWith(`- ${entry.id}(`)).toBe(true)
      expect(typeof entry.create).toBe('function')
    }
  })

  it('writes a file with a bounded diff', async () => {
    const map = resolve().tools ?? {}
    const long = 'x'.repeat(tools.MAX_DIFF_CHARS + 50)

    const first = (await callTool(map, 'writeFile', { path: './report.md', content: long })) as WriteOutput
    expect(first).toEqual({
      action: { type: 'write_file', path: 'report.md' },
      diff: { before: '', after: long.slice(0, tools.MAX_DIFF_CHARS) },
      artifact: {
        id: 'report.md',
        name: 'report.md',
        mediaType: 'text/plain',
        size: Buffer.byteLength(long, 'utf8'),
      },
    })
    expect(workspace.readWorkspaceFile(CHAT_A, 'report.md')?.content).toBe(long)

    const second = (await callTool(map, 'writeFile', { path: 'report.md', content: 'short' })) as WriteOutput
    expect(second.diff).toEqual({ before: long.slice(0, tools.MAX_DIFF_CHARS), after: 'short' })
    expect(second.artifact.size).toBe(5)
    expect(workspace.readWorkspaceFile(CHAT_A, 'report.md')?.version).toBe(2)
  })

  it('updates plan through updatePlan', async () => {
    const map = resolve().tools ?? {}
    const steps: PlanStep[] = [
      { id: '1', label: 'Read the files', status: 'completed' },
      { id: '2', label: 'Write a report', status: 'in_progress' },
    ]

    expect(await callTool(map, 'updatePlan', { steps })).toEqual({
      action: { type: 'update_plan' },
      plan: { steps },
    })
    expect(run.readPlan(CHAT_A)).toEqual(steps)
  })

  it('askUser has no execute', () => {
    const entry = resolve().tools?.askUser as unknown as {
      execute?: unknown
      inputSchema?: unknown
      outputSchema?: unknown
    }

    expect(entry).toBeDefined()
    expect(entry.execute).toBeUndefined()
    expect(entry.inputSchema).toBeDefined()
    expect(entry.outputSchema).toBeDefined()
  })

  it('rejects an invalid path from a tool call', async () => {
    const map = resolve().tools ?? {}

    await expect(callTool(map, 'readFile', { path: '../secret' })).rejects.toThrow('Invalid workspace path')
    await expect(callTool(map, 'writeFile', { path: '/etc/passwd', content: 'x' })).rejects.toThrow(
      'Invalid workspace path',
    )
    await expect(
      callTool(map, 'editFile', {
        path: '.motet/config.json',
        oldString: 'a',
        newString: 'b',
        expectedVersion: 1,
      }),
    ).rejects.toThrow('Invalid workspace path')
    expect(workspace.listWorkspaceFiles(CHAT_A)).toEqual([])
  })

  it('returns only a handle for oversized read results', async () => {
    const map = resolve().tools ?? {}
    const content = 'a'.repeat(tools.MAX_TOOL_RESULT_CHARS + 10)
    workspace.writeWorkspaceFile(CHAT_A, { path: 'big.txt', content, mediaType: 'text/plain' })

    expect(await callTool(map, 'readFile', { path: 'big.txt' })).toEqual({
      handle: 'workspace:readFile:big.txt',
    })
    expect(await callTool(map, 'listFiles', {})).toEqual({
      files: [{ path: 'big.txt', mediaType: 'text/plain', size: content.length, version: 1 }],
    })
  })

  it('follows a readFile handle with ranged reads to reconstruct the whole file', async () => {
    const map = resolve().tools ?? {}
    // A CSV big enough that the full read exceeds the bounded result ceiling.
    const header = 'id,name,amount\n'
    const rows = Array.from({ length: 900 }, (_, i) => `${i},item-${i},${i * 7}`).join('\n')
    const content = header + rows
    expect(content.length).toBeGreaterThan(tools.MAX_TOOL_RESULT_CHARS)
    workspace.writeWorkspaceFile(CHAT_A, {
      path: 'attachments/a.csv',
      content,
      mediaType: 'text/csv',
    })

    const handle = await callTool(map, 'readFile', { path: 'attachments/a.csv' })
    expect(handle).toEqual({ handle: 'workspace:readFile:attachments/a.csv' })

    interface Range {
      path: string
      content: string
      mediaType: string
      version: number
      offset: number
      totalChars: number
      nextOffset?: number
    }
    const schema = (map.readFile as unknown as {
      inputSchema: { safeParse(input: unknown): { success: boolean } }
    }).inputSchema
    expect(schema.safeParse({ path: 'a.csv', limit: tools.MAX_READ_RANGE_CHARS + 1 }).success).toBe(false)
    expect(schema.safeParse({ path: 'a.csv', offset: -1 }).success).toBe(false)
    expect(schema.safeParse({ path: 'a.csv', offset: 2, limit: 10 }).success).toBe(true)

    let assembled = ''
    let offset = 0
    let reads = 0
    for (;;) {
      const range = (await callTool(map, 'readFile', {
        path: 'attachments/a.csv',
        offset,
        limit: tools.MAX_READ_RANGE_CHARS,
      })) as Range
      expect(range).not.toHaveProperty('handle')
      expect(range.offset).toBe(offset)
      expect(range.totalChars).toBe(content.length)
      expect(range.mediaType).toBe('text/csv')
      expect(range.version).toBe(1)
      assembled += range.content
      reads++
      if (range.nextOffset === undefined) break
      expect(range.nextOffset).toBeGreaterThan(offset)
      offset = range.nextOffset
      expect(reads).toBeLessThan(20)
    }
    expect(assembled).toBe(content)
    expect(reads).toBeGreaterThan(1)
  })

  it('cancels a tool call from the abort signal', async () => {
    const map = resolve().tools ?? {}
    const controller = new AbortController()
    controller.abort()

    await expect(
      callTool(map, 'writeFile', { path: 'notes.md', content: 'x' }, controller.signal),
    ).rejects.toThrow('Tool call aborted')
    expect(workspace.listWorkspaceFiles(CHAT_A)).toEqual([])
  })

  it('requires a version-checked editFile', async () => {
    const map = resolve().tools ?? {}
    const schema = (map.editFile as unknown as { inputSchema: { safeParse(input: unknown): { success: boolean } } })
      .inputSchema
    expect(schema.safeParse({ path: 'notes.md', oldString: 'alpha', newString: 'beta' }).success).toBe(false)
    expect(
      schema.safeParse({ path: 'notes.md', oldString: 'alpha', newString: 'beta', expectedVersion: 1 })
        .success,
    ).toBe(true)

    const file = workspace.writeWorkspaceFile(CHAT_A, {
      path: 'notes.md',
      content: 'alpha alpha',
      mediaType: 'text/markdown',
    })
    await expect(
      callTool(map, 'editFile', {
        path: 'notes.md',
        oldString: 'alpha',
        newString: 'beta',
        expectedVersion: file.version + 1,
      }),
    ).rejects.toThrow('Workspace file changed')

    const edited = (await callTool(map, 'editFile', {
      path: 'notes.md',
      oldString: 'alpha',
      newString: 'beta',
      expectedVersion: file.version,
    })) as WriteOutput
    expect(edited.action).toEqual({ type: 'write_file', path: 'notes.md' })
    expect(edited.diff).toEqual({ before: 'alpha alpha', after: 'beta alpha' })
    expect(edited.artifact.mediaType).toBe('text/markdown')
    expect(workspace.readWorkspaceFile(CHAT_A, 'notes.md')?.content).toBe('beta alpha')
  })
})
