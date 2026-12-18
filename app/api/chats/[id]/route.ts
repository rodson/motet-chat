import { readPlan } from '../../../../lib/agent/run'
import { listWorkspaceFiles } from '../../../../lib/agent/workspace'
import { getDb } from '../../../../lib/db'
import { deleteChat, getChat } from '../../../../lib/history-store'

type Ctx = { params: Promise<{ id: string }> }

const notFound = () => Response.json({ error: 'Chat not found' }, { status: 404 })

export async function GET(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params
  const chat = getChat(id)
  if (!chat) return notFound()
  return Response.json({
    ...chat,
    workspace: listWorkspaceFiles(id),
    plan: readPlan(id),
  })
}

/** The workspace-side rows are keyed by chat id but have no foreign key, so cascade by hand. */
const AGENT_TABLES = [
  'workspace_files',
  'workspace_snapshots',
  'agent_runs',
  'agent_grants',
] as const

export async function DELETE(_req: Request, ctx: Ctx) {
  const { id } = await ctx.params
  // All statements share getDb()'s synchronous handle; no awaits between them.
  const db = getDb()
  db.exec('BEGIN')
  try {
    if (!deleteChat(id)) {
      db.exec('ROLLBACK')
      return notFound()
    }
    for (const table of AGENT_TABLES) {
      db.prepare(`DELETE FROM ${table} WHERE chat_id = ?`).run(id)
    }
    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // SQLite may already have ended the transaction; keep the original error.
    }
    throw error
  }
  return Response.json({ ok: true })
}
