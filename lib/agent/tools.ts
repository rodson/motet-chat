import { tool, type Tool, type ToolExecutionOptions, type ToolSet } from 'ai'
import { z } from 'zod'
import { modelById, type KeyEnv } from '../models'
import { createWebSearchTool } from '../tavily'
import { readPlan, writePlan } from './run'
import {
  grepWorkspaceFiles,
  listWorkspaceFiles,
  normalizeWorkspacePath,
  readWorkspaceFile,
  writeWorkspaceFile,
  type WorkspaceFile,
} from './workspace'

export type ToolKind = 'read' | 'write' | 'external' | 'state' | 'interaction'

export interface ToolContext {
  chatId: string
  env: Record<string, string | undefined>
}

export interface ToolRegistration {
  id: string
  description: string
  capability: string
  kind: ToolKind
  parallelSafe: boolean
  requires?: { keyEnv?: KeyEnv; mode?: 'web' }
  create: (ctx: ToolContext) => Tool
}

export interface ActiveTools {
  tools: ToolSet | undefined
  capabilities: string[]
  registrations: ToolRegistration[]
}

/** Results above this size only return a handle instead of entering the model context. */
export const MAX_TOOL_RESULT_CHARS = 4000
/** Maximum characters one ranged readFile call may request; a range stays inside the bound. */
export const MAX_READ_RANGE_CHARS = MAX_TOOL_RESULT_CHARS
/** Each side of a diff is clipped separately; diffs and plan steps are the deliberate exceptions. */
export const MAX_DIFF_CHARS = 1000

const MAX_PLAN_STEPS = 20
const MAX_HANDLE_DETAIL_CHARS = 200
const DEFAULT_GREP_LIMIT = 20
const DEFAULT_MEDIA_TYPE = 'text/plain'

/** The detailed, stable descriptions are shared by the registry and the tool definitions. */
const DESCRIPTIONS = {
  listFiles:
    'List the files in this chat workspace with workspace-relative paths, media types, sizes and versions. Use this before reading or editing files. Large lists return a handle instead of the whole list.',
  readFile:
    `Read one workspace-relative file, returning its UTF-8 text (or base64 for binary files), media type, version and character range. offset is a zero-based character position in content and limit is a character count (at most ${MAX_READ_RANGE_CHARS}); follow nextOffset to page through a large file. Large files return a handle; follow it with ranged reads or grepFiles.`,
  writeFile:
    'Create or fully replace one workspace-relative text file. Returns a bounded before/after diff and an artifact describing the file; paths outside the workspace are rejected.',
  editFile:
    'Replace the first occurrence of oldString with newString in one workspace-relative file. Pass the version returned by readFile as expectedVersion so a stale edit cannot overwrite newer content. Returns a bounded diff and artifact.',
  grepFiles:
    'Find literal, case-insensitive matches across text files in this chat workspace, returning workspace-relative paths, line numbers and clipped lines. Supports a bounded limit.',
  updatePlan:
    'Replace the visible plan for this session with an ordered list of steps (id, label and pending / in_progress / completed status). Use it to expose and update progress on multi-step tasks.',
  askUser:
    'Ask the user one question when a decision needs their input. The answer is collected on the client; this tool has no server-side execute.',
  webSearch:
    'Search the web for current information and return the sources that back the answer.',
} as const

function clip(text: string, limit: number): string {
  return text.slice(0, limit)
}

function assertNotAborted(options: ToolExecutionOptions<unknown>): void {
  if (options?.abortSignal?.aborted) throw new Error('Tool call aborted')
}

/** Bounded result, or a stable handle the model can follow up on with narrower input. */
function bounded(id: string, detail: string | undefined, result: object): object {
  if (JSON.stringify(result).length <= MAX_TOOL_RESULT_CHARS) return result
  return { handle: `workspace:${id}${detail ? `:${clip(detail, MAX_HANDLE_DETAIL_CHARS)}` : ''}` }
}

/** A character-range slice of one file, with the position needed for the next read. */
function rangeResult(file: WorkspaceFile, offset: number, end: number): object {
  return {
    path: file.path,
    content: file.content.slice(offset, end),
    mediaType: file.mediaType,
    version: file.version,
    offset,
    totalChars: file.content.length,
    ...(end < file.content.length ? { nextOffset: end } : {}),
  }
}

/** An in-flight external call settles with an error as soon as the run is aborted. */
async function abortable<OUTPUT>(
  work: () => OUTPUT | PromiseLike<OUTPUT>,
  options: ToolExecutionOptions<unknown>,
): Promise<OUTPUT> {
  assertNotAborted(options)
  const signal = options.abortSignal
  if (!signal) return await work()
  return await new Promise<OUTPUT>((resolve, reject) => {
    const onAbort = () => reject(new Error('Tool call aborted'))
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve()
      .then(work)
      .then(
        (value) => {
          signal.removeEventListener('abort', onAbort)
          resolve(value)
        },
        (error) => {
          signal.removeEventListener('abort', onAbort)
          reject(error)
        },
      )
  })
}

/** One bounded write result: old content before, new content after, each clipped on its own. */
function writeResult(
  ctx: ToolContext,
  path: string,
  content: string,
  before: string,
  mediaType: string,
  expectedVersion?: number,
) {
  const file = writeWorkspaceFile(ctx.chatId, {
    path,
    content,
    mediaType,
    ...(expectedVersion !== undefined ? { expectedVersion } : {}),
  })
  return {
    action: { type: 'write_file' as const, path: file.path },
    diff: { before: clip(before, MAX_DIFF_CHARS), after: clip(file.content, MAX_DIFF_CHARS) },
    artifact: {
      id: file.path,
      name: file.path.split('/').pop() ?? file.path,
      mediaType: file.mediaType,
      size: Buffer.byteLength(file.content, 'utf8'),
    },
  }
}

/** The single source for tool ids, capabilities, kinds and permission/capability endpoints. */
export const TOOL_REGISTRATIONS: readonly ToolRegistration[] = [
  {
    id: 'listFiles',
    description: DESCRIPTIONS.listFiles,
    capability: '- listFiles(): workspace-relative paths, media types, sizes and versions.',
    kind: 'read',
    parallelSafe: true,
    create: (ctx) =>
      tool({
        description: DESCRIPTIONS.listFiles,
        inputSchema: z.object({}),
        execute: (_input, options) => {
          assertNotAborted(options)
          return bounded('listFiles', undefined, { files: listWorkspaceFiles(ctx.chatId) })
        },
      }),
  },
  {
    id: 'readFile',
    description: DESCRIPTIONS.readFile,
    capability: `- readFile(path, offset, limit): one workspace file's content, version and character range (offset is zero-based, limit is a character count), or a handle when it is large.`,
    kind: 'read',
    parallelSafe: true,
    create: (ctx) =>
      tool({
        description: DESCRIPTIONS.readFile,
        inputSchema: z.object({
          path: z.string().min(1).describe('Workspace-relative file path.'),
          offset: z
            .number()
            .int()
            .min(0)
            .optional()
            .describe('Zero-based character position in the file content to start at (default 0).'),
          limit: z
            .number()
            .int()
            .min(1)
            .max(MAX_READ_RANGE_CHARS)
            .optional()
            .describe(
              `Maximum characters to return from offset (default and maximum ${MAX_READ_RANGE_CHARS}). Use nextOffset to continue.`,
            ),
        }),
        execute: ({ path, offset, limit }, options) => {
          assertNotAborted(options)
          const safePath = normalizeWorkspacePath(path)
          const file = readWorkspaceFile(ctx.chatId, safePath)
          if (!file) return { path: safePath, found: false }
          // Without a range the whole file is attempted, so an oversized file
          // still yields the stable handle that ranged reads can follow.
          if (offset === undefined && limit === undefined) {
            return bounded('readFile', safePath, {
              path: file.path,
              content: file.content,
              mediaType: file.mediaType,
              version: file.version,
            })
          }
          const start = Math.min(offset ?? 0, file.content.length)
          let end = Math.min(file.content.length, start + (limit ?? MAX_READ_RANGE_CHARS))
          let result = rangeResult(file, start, end)
          // JSON escaping can inflate a slice; shrink it until the range reply
          // itself is resolvable instead of returning another inert handle.
          while (JSON.stringify(result).length > MAX_TOOL_RESULT_CHARS && end > start + 1) {
            end = start + Math.max(1, Math.floor((end - start) / 2))
            result = rangeResult(file, start, end)
          }
          return bounded('readFile', safePath, result)
        },
      }),
  },
  {
    id: 'writeFile',
    description: DESCRIPTIONS.writeFile,
    capability: '- writeFile(path, content, mediaType): create or replace a workspace file with a bounded diff and artifact.',
    kind: 'write',
    parallelSafe: false,
    create: (ctx) =>
      tool({
        description: DESCRIPTIONS.writeFile,
        inputSchema: z.object({
          path: z.string().min(1).describe('Workspace-relative file path.'),
          content: z.string().describe('UTF-8 text to store.'),
          mediaType: z.string().min(1).optional(),
        }),
        execute: ({ path, content, mediaType }, options) => {
          assertNotAborted(options)
          const safePath = normalizeWorkspacePath(path)
          const current = readWorkspaceFile(ctx.chatId, safePath)
          return writeResult(ctx, safePath, content, current?.content ?? '', mediaType ?? current?.mediaType ?? DEFAULT_MEDIA_TYPE)
        },
      }),
  },
  {
    id: 'editFile',
    description: DESCRIPTIONS.editFile,
    capability:
      '- editFile(path, oldString, newString, expectedVersion): replace text with a read-before-write version check.',
    kind: 'write',
    parallelSafe: false,
    create: (ctx) =>
      tool({
        description: DESCRIPTIONS.editFile,
        inputSchema: z.object({
          path: z.string().min(1).describe('Workspace-relative file path.'),
          oldString: z.string().min(1),
          newString: z.string(),
          expectedVersion: z.number().int().nonnegative().describe('Version from readFile.'),
        }),
        execute: ({ path, oldString, newString, expectedVersion }, options) => {
          assertNotAborted(options)
          const safePath = normalizeWorkspacePath(path)
          const current = readWorkspaceFile(ctx.chatId, safePath)
          if (!current) throw new Error('Workspace file not found')
          if (current.version !== expectedVersion) throw new Error('Workspace file changed')
          const index = current.content.indexOf(oldString)
          if (index === -1) throw new Error('Text not found in workspace file')
          const content =
            current.content.slice(0, index) + newString + current.content.slice(index + oldString.length)
          return writeResult(ctx, safePath, content, current.content, current.mediaType, expectedVersion)
        },
      }),
  },
  {
    id: 'grepFiles',
    description: DESCRIPTIONS.grepFiles,
    capability: '- grepFiles(query, limit): literal, case-insensitive matches with file paths and line numbers.',
    kind: 'read',
    parallelSafe: true,
    create: (ctx) =>
      tool({
        description: DESCRIPTIONS.grepFiles,
        inputSchema: z.object({
          query: z.string().min(1),
          limit: z.number().int().min(1).max(100).optional(),
        }),
        execute: ({ query, limit }, options) => {
          assertNotAborted(options)
          return bounded('grepFiles', query, {
            matches: grepWorkspaceFiles(ctx.chatId, query, limit ?? DEFAULT_GREP_LIMIT),
          })
        },
      }),
  },
  {
    id: 'updatePlan',
    description: DESCRIPTIONS.updatePlan,
    capability: '- updatePlan(steps): replace the visible plan steps for this session.',
    kind: 'state',
    parallelSafe: false,
    create: (ctx) =>
      tool({
        description: DESCRIPTIONS.updatePlan,
        inputSchema: z.object({
          steps: z
            .array(
              z.object({
                id: z.string().min(1),
                label: z.string().min(1),
                status: z.enum(['pending', 'in_progress', 'completed']),
              }),
            )
            .max(MAX_PLAN_STEPS),
        }),
        execute: ({ steps }, options) => {
          assertNotAborted(options)
          writePlan(ctx.chatId, steps)
          // Read back what was stored so the visible plan never claims a step that was rejected.
          return { action: { type: 'update_plan' } as const, plan: { steps: readPlan(ctx.chatId) } }
        },
      }),
  },
  {
    id: 'askUser',
    description: DESCRIPTIONS.askUser,
    capability: '- askUser(question): ask the user one question and wait for their answer.',
    kind: 'interaction',
    parallelSafe: false,
    create: () =>
      tool({
        description: DESCRIPTIONS.askUser,
        inputSchema: z.object({ question: z.string().min(1) }),
        outputSchema: z.object({ answer: z.string() }),
      }),
  },
  {
    id: 'webSearch',
    description: DESCRIPTIONS.webSearch,
    capability: '- webSearch(query): current web results with titles, URLs and snippets.',
    kind: 'external',
    parallelSafe: false,
    requires: { mode: 'web' },
    create: (ctx) => {
      const search = createWebSearchTool(ctx.env.TAVILY_API_KEY ?? '')
      if (typeof search.execute !== 'function') return search
      const execute = search.execute
      // `Tool` is a union (function/provider variants); this concrete value is
      // a function tool, so narrow the spread of `createWebSearchTool`'s type.
      return {
        ...search,
        description: DESCRIPTIONS.webSearch,
        execute: (input: unknown, options: ToolExecutionOptions<any>) =>
          abortable(() => execute(input as { query: string }, options), options),
      } as Tool
    },
  },
]

function isActive(registration: ToolRegistration, input: {
  modes: { think: boolean; web: boolean }
  env: Record<string, string | undefined>
}): boolean {
  const { requires } = registration
  if (requires?.keyEnv && !input.env[requires.keyEnv]) return false
  if (requires?.mode === 'web' && (!input.modes.web || !input.env.TAVILY_API_KEY)) return false
  return true
}

/**
 * Builds only the tools this turn can actually mount. A run without the selected
 * model's key has no tool surface at all; web mode additionally needs Tavily.
 * Inactive factories are never called, so no key or network client is created.
 */
export function resolveActiveTools(input: {
  model: string
  modes: { think: boolean; web: boolean }
  env: Record<string, string | undefined>
  chatId: string
}): ActiveTools {
  const empty: ActiveTools = { tools: undefined, capabilities: [], registrations: [] }
  const keyEnv = modelById(input.model)?.keyEnv
  if (!keyEnv || !input.env[keyEnv]) return empty

  const registrations = TOOL_REGISTRATIONS.filter((entry) => isActive(entry, input))
  if (registrations.length === 0) return empty

  const ctx: ToolContext = { chatId: input.chatId, env: input.env }
  const tools: ToolSet = {}
  for (const entry of registrations) tools[entry.id] = entry.create(ctx)
  return { tools, capabilities: registrations.map((entry) => entry.capability), registrations }
}
