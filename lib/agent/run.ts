import { getDb } from '../db'
import { parseChatId } from '../history'

export interface PlanStep {
  id: string
  label: string
  status: 'pending' | 'in_progress' | 'completed'
}

export interface Grant {
  chatId: string
  tool: string
  specifier: string
  scope: 'session'
}

interface RunRow {
  chat_id: string
  status: string
  step_count: number
  plan_json: string
  updated_at: number
}

interface GrantRow {
  chat_id: string
  tool: string
  specifier: string
  scope: string
  created_at: number
}

const STATUSES = new Set<PlanStep['status']>(['pending', 'in_progress', 'completed'])

function requireChatId(chatId: string): string {
  const id = parseChatId(chatId)
  if (!id) throw new Error('Invalid chat id')
  return id
}

function isPlanStep(value: unknown): value is PlanStep {
  if (typeof value !== 'object' || value === null) return false
  const step = value as Record<string, unknown>
  return (
    typeof step.id === 'string' &&
    typeof step.label === 'string' &&
    STATUSES.has(step.status as PlanStep['status'])
  )
}

/** Reads run fields so a partial patch never resets the others. */
function saveRun(
  chatId: string,
  patch: { status?: string; stepCount?: number; planJson?: string },
): void {
  const id = requireChatId(chatId)
  const db = getDb()
  const current = db
    .prepare('SELECT status, step_count, plan_json FROM agent_runs WHERE chat_id = ?')
    .get(id) as unknown as Pick<RunRow, 'status' | 'step_count' | 'plan_json'> | undefined
  db.prepare(
    `INSERT INTO agent_runs (chat_id, status, step_count, plan_json, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(chat_id) DO UPDATE SET
       status = excluded.status,
       step_count = excluded.step_count,
       plan_json = excluded.plan_json,
       updated_at = excluded.updated_at`,
  ).run(
    id,
    patch.status ?? current?.status ?? 'idle',
    patch.stepCount ?? current?.step_count ?? 0,
    patch.planJson ?? current?.plan_json ?? '[]',
    Date.now(),
  )
}

export function readPlan(chatId: string): PlanStep[] {
  const id = parseChatId(chatId)
  if (!id) return []
  const row = getDb()
    .prepare('SELECT plan_json FROM agent_runs WHERE chat_id = ?')
    .get(id) as unknown as Pick<RunRow, 'plan_json'> | undefined
  if (!row) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(row.plan_json)
  } catch {
    return []
  }
  return Array.isArray(parsed) ? parsed.filter(isPlanStep) : []
}

export function writePlan(chatId: string, steps: PlanStep[]): void {
  saveRun(chatId, { planJson: JSON.stringify(steps.filter(isPlanStep)) })
}

export function updateRun(chatId: string, patch: { status?: string; stepCount?: number }): void {
  if (patch.status !== undefined && typeof patch.status !== 'string') {
    throw new Error('Invalid run status')
  }
  if (
    patch.stepCount !== undefined &&
    (!Number.isInteger(patch.stepCount) || patch.stepCount < 0)
  ) {
    throw new Error('Invalid step count')
  }
  saveRun(chatId, patch)
}

export function readRun(chatId: string): { status: string; stepCount: number } {
  const id = parseChatId(chatId)
  if (!id) return { status: 'idle', stepCount: 0 }
  const row = getDb()
    .prepare('SELECT status, step_count FROM agent_runs WHERE chat_id = ?')
    .get(id) as unknown as Pick<RunRow, 'status' | 'step_count'> | undefined
  return { status: row?.status ?? 'idle', stepCount: row?.step_count ?? 0 }
}

export function listGrants(chatId: string): Grant[] {
  const id = parseChatId(chatId)
  if (!id) return []
  const rows = getDb()
    .prepare(
      'SELECT chat_id, tool, specifier, scope, created_at FROM agent_grants WHERE chat_id = ? ORDER BY rowid',
    )
    .all(id) as unknown as GrantRow[]
  return rows
    .filter((row) => row.scope === 'session')
    .map((row) => ({
      chatId: row.chat_id,
      tool: row.tool,
      specifier: row.specifier,
      scope: 'session' as const,
    }))
}

/** "Always allow" grants are session-scoped and idempotent. */
export function recordGrant(chatId: string, tool: string, specifier: string): void {
  const id = requireChatId(chatId)
  if (!tool || !specifier) throw new Error('Invalid grant')
  getDb()
    .prepare(
      `INSERT INTO agent_grants (chat_id, tool, specifier, scope, created_at) VALUES (?, ?, ?, 'session', ?)
       ON CONFLICT(chat_id, tool, specifier) DO NOTHING`,
    )
    .run(id, tool, specifier, Date.now())
}
