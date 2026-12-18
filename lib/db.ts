import { mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

let db: DatabaseSync | undefined

/** Lazily opens the SQLite file so importing a route never touches the disk. */
export function getDb(): DatabaseSync {
  if (db) return db

  const path = process.env.CHAT_DB_PATH || 'data/chat.db'
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true })

  db = new DatabaseSync(path)
  db.exec(`
    CREATE TABLE IF NOT EXISTS chats (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      messages TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS chats_updated_at ON chats(updated_at DESC);
    CREATE TABLE IF NOT EXISTS workspace_files (
      chat_id TEXT NOT NULL,
      path TEXT NOT NULL,
      content TEXT NOT NULL,
      media_type TEXT NOT NULL,
      version INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (chat_id, path)
    );
    CREATE TABLE IF NOT EXISTS workspace_snapshots (
      chat_id TEXT NOT NULL,
      prompt_id TEXT NOT NULL,
      files_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (chat_id, prompt_id)
    );
    CREATE TABLE IF NOT EXISTS agent_runs (
      chat_id TEXT PRIMARY KEY,
      status TEXT NOT NULL,
      step_count INTEGER NOT NULL,
      plan_json TEXT NOT NULL,
      compaction_json TEXT,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS agent_grants (
      chat_id TEXT NOT NULL,
      tool TEXT NOT NULL,
      specifier TEXT NOT NULL,
      scope TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      PRIMARY KEY (chat_id, tool, specifier)
    );
  `)
  return db
}
