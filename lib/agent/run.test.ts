import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const CHAT_A = '11111111-1111-4111-8111-111111111111'
const CHAT_B = '22222222-2222-4222-8222-222222222222'

let run: typeof import('./run')
let getDb: typeof import('../db').getDb

const steps: import('./run').PlanStep[] = [
  { id: '1', label: 'Read the CSV', status: 'completed' },
  { id: '2', label: 'Write a report', status: 'in_progress' },
  { id: '3', label: 'Review', status: 'pending' },
]

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.resetModules()
  run = await import('./run')
  getDb = (await import('../db')).getDb
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('agent run state', () => {
  it('round-trips plan steps', () => {
    expect(run.readPlan(CHAT_A)).toEqual([])

    run.writePlan(CHAT_A, steps)
    expect(run.readPlan(CHAT_A)).toEqual(steps)
    expect(run.readPlan(CHAT_B)).toEqual([])

    run.writePlan(CHAT_A, [])
    expect(run.readPlan(CHAT_A)).toEqual([])

    getDb()
      .prepare('UPDATE agent_runs SET plan_json = ? WHERE chat_id = ?')
      .run('{oops', CHAT_A)
    expect(run.readPlan(CHAT_A)).toEqual([])
  })

  it('merges run patches', () => {
    expect(run.readRun(CHAT_A)).toEqual({ status: 'idle', stepCount: 0 })

    run.updateRun(CHAT_A, { status: 'streaming', stepCount: 3 })
    expect(run.readRun(CHAT_A)).toEqual({ status: 'streaming', stepCount: 3 })

    run.updateRun(CHAT_A, { status: 'done' })
    expect(run.readRun(CHAT_A)).toEqual({ status: 'done', stepCount: 3 })

    run.updateRun(CHAT_A, {})
    expect(run.readRun(CHAT_A)).toEqual({ status: 'done', stepCount: 3 })

    run.writePlan(CHAT_A, steps)
    expect(run.readRun(CHAT_A)).toEqual({ status: 'done', stepCount: 3 })
    expect(run.readPlan(CHAT_A)).toEqual(steps)
    expect(run.readRun(CHAT_B)).toEqual({ status: 'idle', stepCount: 0 })
  })

  it('records and lists session grants', () => {
    expect(run.listGrants(CHAT_A)).toEqual([])

    run.recordGrant(CHAT_A, 'writeFile', 'docs/a.md')
    run.recordGrant(CHAT_A, 'writeFile', 'docs/a.md')
    run.recordGrant(CHAT_A, 'grepFiles', 'needle')
    run.recordGrant(CHAT_B, 'writeFile', 'docs/b.md')

    expect(run.listGrants(CHAT_A)).toEqual([
      { chatId: CHAT_A, tool: 'writeFile', specifier: 'docs/a.md', scope: 'session' },
      { chatId: CHAT_A, tool: 'grepFiles', specifier: 'needle', scope: 'session' },
    ])
    expect(run.listGrants(CHAT_B)).toEqual([
      { chatId: CHAT_B, tool: 'writeFile', specifier: 'docs/b.md', scope: 'session' },
    ])
  })

  it('rejects an invalid chat id', () => {
    expect(() => run.writePlan('nope', steps)).toThrow('Invalid chat id')
    expect(() => run.updateRun('nope', { stepCount: 1 })).toThrow('Invalid chat id')
    expect(() => run.recordGrant('nope', 'writeFile', 'x')).toThrow('Invalid chat id')
    expect(run.readRun('nope')).toEqual({ status: 'idle', stepCount: 0 })
    expect(run.readPlan('nope')).toEqual([])
    expect(run.listGrants('nope')).toEqual([])
  })

  it('keeps a nullable compaction_json column for phase 2', () => {
    const columns = getDb().prepare('PRAGMA table_info(agent_runs)').all() as unknown as Array<{
      name: string
      type: string
      notnull: number
    }>
    expect(columns.find((column) => column.name === 'compaction_json')).toMatchObject({
      type: 'TEXT',
      notnull: 0,
    })
  })
})
