import type { streamText } from 'ai'
import { listGrants, type Grant } from './run'
import type { ToolKind, ToolRegistration } from './tools'
import { normalizeWorkspacePath } from './workspace'

export type PermissionDecision = 'approved' | 'user-approval' | 'denied'

type ToolApprovalConfiguration = NonNullable<Parameters<typeof streamText>[0]['toolApproval']>

/** The permission mode is a server constant; there is no composer/UI option. */
const MODE = 'default' as const

const ASK_KINDS: ReadonlySet<ToolKind> = new Set(['write', 'external'])

/** Only the SDK's toolCall.input carries a path; a present but non-string path is invalid, not absent. */
function pathFromInput(input: unknown): string | undefined {
  if (typeof input !== 'object' || input === null) return undefined
  const record = input as Record<string, unknown>
  if (!('path' in record)) return undefined
  return typeof record.path === 'string' ? record.path : ''
}

function isWorkspacePath(path: string): boolean {
  try {
    normalizeWorkspacePath(path)
    return true
  } catch {
    return false
  }
}

/**
 * Session grant key derived from the actual tool call input, never from a client string.
 * Path tools are scoped to one normalized workspace path; other tools to the tool id.
 * An unusable path stays unusable (deny wins before grant lookup) instead of collapsing
 * into a valid specifier.
 */
export function grantSpecifier(tool: string, input: unknown): string {
  const path = pathFromInput(input)
  if (path === undefined) return tool
  try {
    return normalizeWorkspacePath(path)
  } catch {
    return path
  }
}

/** deny → ask → allow, first match wins; a matching session grant downgrades ask to approved. */
export function decide(input: {
  tool: string
  kind: ToolKind
  path?: string
  grants: Grant[]
  mode?: 'default'
}): PermissionDecision {
  const { tool, kind, path, grants } = input
  // The one supported mode is server-side 'default'.
  if (input.mode !== undefined && input.mode !== MODE) return 'denied'
  // 1. deny: outside the virtual workspace root or a reserved prefix. AGENTS.md / MEMORY.md
  // are ordinary workspace files, so they are not denied.
  if (path !== undefined && !isWorkspacePath(path)) return 'denied'

  // 2. ask; 3. allow. A matching session grant downgrades the ask decision to approved.
  const decision: PermissionDecision = ASK_KINDS.has(kind) ? 'user-approval' : 'approved'
  if (decision === 'approved') return decision
  const specifier = grantSpecifier(tool, path === undefined ? undefined : { path })
  const granted = grants.some(
    (grant) => grant.scope === 'session' && grant.tool === tool && grant.specifier === specifier,
  )
  return granted ? 'approved' : decision
}

/**
 * Summarizes the registry into streamText's generic toolApproval function. kind comes from
 * the active registrations and path from the SDK tool call input, so neither can be supplied
 * by the client. Grants are read per decision so an "always allow" recorded by the server
 * after a signed approval takes effect on the next call.
 */
export function buildToolApproval(input: {
  registrations: ToolRegistration[]
  chatId: string
}): ToolApprovalConfiguration | undefined {
  const { registrations, chatId } = input
  if (registrations.length === 0) return undefined
  const byId = new Map(registrations.map((entry) => [entry.id, entry] as const))

  return ({ toolCall }) => {
    const registration = byId.get(toolCall.toolName)
    if (!registration) return 'denied'
    const path = pathFromInput(toolCall.input)
    return decide({
      tool: registration.id,
      kind: registration.kind,
      ...(path !== undefined ? { path } : {}),
      grants: listGrants(chatId),
      mode: MODE,
    })
  }
}
