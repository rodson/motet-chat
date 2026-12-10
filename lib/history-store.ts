import type { UIMessage } from 'ai'
import { getDb } from './db'
import {
  deriveTitle,
  parseStoredMessages,
  toChatSummary,
  type ChatRow,
  type ChatSummary,
  type StoredChat,
} from './history'

const COLUMNS = 'id, title, messages, created_at, updated_at'

/** Newest first, without the message bodies. Corrupt rows are skipped. */
export function listChats(): ChatSummary[] {
  const rows = getDb()
    .prepare(`SELECT ${COLUMNS} FROM chats ORDER BY updated_at DESC`)
    .all() as unknown as ChatRow[]
  return rows
    .map((row) => toChatSummary(row))
    .filter((summary): summary is ChatSummary => summary !== undefined)
}

/** One conversation ready for setMessages, or undefined when absent/corrupt. */
export function getChat(id: string): StoredChat | undefined {
  const row = getDb()
    .prepare(`SELECT ${COLUMNS} FROM chats WHERE id = ?`)
    .get(id) as unknown as ChatRow | undefined
  if (!row) return undefined

  const messages = parseStoredMessages(row.messages)
  if (messages === undefined) return undefined
  return { id: row.id, title: row.title, messages }
}

/** Upserts the whole conversation; created_at survives later turns. */
export function saveChat(chat: { id: string; messages: UIMessage[] }): void {
  const now = Date.now()
  getDb()
    .prepare(
      `INSERT INTO chats (${COLUMNS}) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         messages = excluded.messages,
         updated_at = excluded.updated_at`,
    )
    .run(chat.id, deriveTitle(chat.messages), JSON.stringify(chat.messages), now, now)
}

export function deleteChat(id: string): boolean {
  return getDb().prepare('DELETE FROM chats WHERE id = ?').run(id).changes > 0
}
