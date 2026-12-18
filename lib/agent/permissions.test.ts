import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Grant } from './run'
import type { ToolRegistration } from './tools'

const CHAT_A = '11111111-1111-4111-8111-111111111111'
const CHAT_B = '22222222-2222-4222-8222-222222222222'

let permissions: typeof import('./permissions')
let run: typeof import('./run')
let registrations: readonly ToolRegistration[]

type ApprovalConfig = NonNullable<ReturnType<typeof permissions.buildToolApproval>>

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.resetModules()
  permissions = await import('./permissions')
  run = await import('./run')
  registrations = (await import('./tools')).TOOL_REGISTRATIONS
})

afterEach(() => {
  vi.unstubAllEnvs()
})

function grant(tool: string, specifier: string, chatId = CHAT_A): Grant {
  return { chatId, tool, specifier, scope: 'session' }
}

function decide(overrides: Partial<Parameters<typeof permissions.decide>[0]> = {}) {
  return permissions.decide({ tool: 'readFile', kind: 'read', grants: [], ...overrides })
}

/** The generic toolApproval function; callers only ever get a `toolCall` object. */
async function approvalStatus(
  config: ApprovalConfig | undefined,
  toolName: string,
  input: unknown,
): Promise<unknown> {
  expect(typeof config).toBe('function')
  const generic = config as (options: { toolCall: { toolName: string; input: unknown } }) => unknown
  return await generic({ toolCall: { toolName, input } })
}

describe('deterministic permissions', () => {
  it('auto-approves read state and interaction kinds', () => {
    expect(decide({ tool: 'readFile', kind: 'read', path: 'notes/a.md' })).toBe('approved')
    expect(decide({ tool: 'listFiles', kind: 'read' })).toBe('approved')
    expect(decide({ tool: 'grepFiles', kind: 'read' })).toBe('approved')
    expect(decide({ tool: 'updatePlan', kind: 'state' })).toBe('approved')
    expect(decide({ tool: 'askUser', kind: 'interaction' })).toBe('approved')
    expect(decide({ mode: 'default' })).toBe('approved')
  })

  it('asks for write and external kinds', () => {
    expect(decide({ tool: 'writeFile', kind: 'write', path: 'notes/a.md' })).toBe('user-approval')
    expect(decide({ tool: 'editFile', kind: 'write', path: 'notes/a.md' })).toBe('user-approval')
    expect(decide({ tool: 'webSearch', kind: 'external' })).toBe('user-approval')
  })

  it('deny wins over ask and allow', () => {
    const outside = [
      '../secrets.env',
      'notes/../../etc/passwd',
      '/etc/passwd',
      'C:/Windows/system.ini',
      '.motet/config.json',
      'notes/.motet/config.json',
      '',
      'notes//a.md',
      'notes\\a.md',
    ]
    for (const path of outside) {
      // deny beats both the ask rule and a matching session grant
      expect(
        decide({ tool: 'writeFile', kind: 'write', path, grants: [grant('writeFile', path)] }),
      ).toBe('denied')
      // and beats the auto-allow rule for read tools
      expect(decide({ tool: 'readFile', kind: 'read', path, grants: [grant('readFile', path)] })).toBe(
        'denied',
      )
    }
  })

  it('a matching session grant downgrades ask to approved', () => {
    const specifier = permissions.grantSpecifier('writeFile', {
      path: './notes/a.md',
      content: 'first',
    })
    expect(specifier).toBe('notes/a.md')
    expect(
      decide({ tool: 'writeFile', kind: 'write', path: 'notes/a.md', grants: [grant('writeFile', specifier)] }),
    ).toBe('approved')
    // normalization is shared by the specifier and decide's path
    expect(
      decide({
        tool: 'writeFile',
        kind: 'write',
        path: './notes/a.md',
        grants: [grant('writeFile', 'notes/a.md')],
      }),
    ).toBe('approved')
    // a grant is scoped to its tool and specifier
    expect(
      decide({ tool: 'writeFile', kind: 'write', path: 'notes/b.md', grants: [grant('writeFile', specifier)] }),
    ).toBe('user-approval')
    expect(
      decide({ tool: 'editFile', kind: 'write', path: 'notes/a.md', grants: [grant('writeFile', specifier)] }),
    ).toBe('user-approval')
    // non-path tools get a tool-wide session grant
    expect(
      decide({ tool: 'webSearch', kind: 'external', grants: [grant('webSearch', 'webSearch')] }),
    ).toBe('approved')
  })

  it('does not deny AGENTS.md or MEMORY.md', () => {
    for (const path of ['AGENTS.md', 'MEMORY.md', 'notes/AGENTS.md', 'notes/MEMORY.md']) {
      expect(decide({ tool: 'readFile', kind: 'read', path })).toBe('approved')
      expect(decide({ tool: 'writeFile', kind: 'write', path })).toBe('user-approval')
      expect(
        decide({ tool: 'writeFile', kind: 'write', path, grants: [grant('writeFile', path)] }),
      ).toBe('approved')
    }
  })

  it('derives a stable specifier from tool input', () => {
    expect(
      permissions.grantSpecifier('writeFile', { path: './notes/a.md', content: 'one' }),
    ).toBe('notes/a.md')
    expect(
      permissions.grantSpecifier('writeFile', {
        content: 'two',
        path: 'notes/a.md',
        mediaType: 'text/markdown',
      }),
    ).toBe('notes/a.md')
    expect(permissions.grantSpecifier('readFile', { path: 'notes/b.md' })).toBe('notes/b.md')
    expect(permissions.grantSpecifier('webSearch', { query: 'latest news' })).toBe('webSearch')
    expect(permissions.grantSpecifier('webSearch', undefined)).toBe('webSearch')
    expect(permissions.grantSpecifier('updatePlan', { steps: [] })).toBe('updatePlan')
    // an unusable path never collapses into a valid one
    expect(permissions.grantSpecifier('readFile', { path: '../outside' })).not.toBe('outside')
  })

  it('buildToolApproval maps each active tool to a decision', async () => {
    const config = permissions.buildToolApproval({ registrations: [...registrations], chatId: CHAT_A })
    const expected: Record<string, string> = {
      listFiles: 'approved',
      readFile: 'approved',
      grepFiles: 'approved',
      updatePlan: 'approved',
      askUser: 'approved',
      writeFile: 'user-approval',
      editFile: 'user-approval',
      webSearch: 'user-approval',
    }
    expect(Object.keys(expected).sort()).toEqual(registrations.map((entry) => entry.id).sort())
    for (const [id, decision] of Object.entries(expected)) {
      const input = id === 'webSearch' ? { query: 'news' } : { path: 'AGENTS.md' }
      expect(await approvalStatus(config, id, input)).toBe(decision)
    }
  })

  it('buildToolApproval derives kind and path from the SDK tool call, not client strings', async () => {
    const config = permissions.buildToolApproval({ registrations: [...registrations], chatId: CHAT_A })
    // input claiming a benign kind or path cannot downgrade a write tool
    expect(
      await approvalStatus(config, 'writeFile', { kind: 'read', path: 'notes/a.md' }),
    ).toBe('user-approval')
    // a read tool with an invalid path is denied regardless of its kind
    expect(
      await approvalStatus(config, 'readFile', { path: '../secrets.env', kind: 'read' }),
    ).toBe('denied')
    expect(await approvalStatus(config, 'grepFiles', { path: '.motet/config.json' })).toBe('denied')
    // paths outside the virtual workspace root are denied for any active tool
    expect(await approvalStatus(config, 'editFile', { path: '/etc/passwd' })).toBe('denied')
    // unknown tools never fall through to the allow rules
    expect(await approvalStatus(config, 'unknownTool', { path: 'notes/a.md' })).toBe('denied')
  })

  it('buildToolApproval reads only its own chat session grants', async () => {
    run.recordGrant(CHAT_A, 'editFile', permissions.grantSpecifier('editFile', { path: 'AGENTS.md' }))
    run.recordGrant(CHAT_B, 'writeFile', permissions.grantSpecifier('writeFile', { path: 'AGENTS.md' }))
    run.recordGrant(CHAT_A, 'webSearch', permissions.grantSpecifier('webSearch', { query: 'news' }))

    const config = permissions.buildToolApproval({ registrations: [...registrations], chatId: CHAT_A })
    expect(await approvalStatus(config, 'editFile', { path: 'AGENTS.md' })).toBe('approved')
    expect(await approvalStatus(config, 'editFile', { path: 'MEMORY.md' })).toBe('user-approval')
    expect(await approvalStatus(config, 'writeFile', { path: 'AGENTS.md' })).toBe('user-approval')
    expect(await approvalStatus(config, 'webSearch', { query: 'other news' })).toBe('approved')
    // deny still wins over a grant for the same tool
    expect(await approvalStatus(config, 'editFile', { path: '../AGENTS.md' })).toBe('denied')
  })

  it('returns undefined when no tools are active', () => {
    expect(permissions.buildToolApproval({ registrations: [], chatId: CHAT_A })).toBeUndefined()
  })
})
