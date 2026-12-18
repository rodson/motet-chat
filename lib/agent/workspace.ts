import type { FileUIPart } from 'ai'
import { getDb } from '../db'
import { MAX_FILE_BYTES, MAX_FILES } from '../attachments'
import { parseChatId } from '../history'

export interface WorkspaceFile {
  path: string
  content: string
  mediaType: string
  version: number
  updatedAt: number
}

export interface WorkspaceSummary {
  path: string
  mediaType: string
  size: number
  version: number
}

/** Same order of magnitude as the composer's attachment limits. */
export const MAX_WORKSPACE_FILE_BYTES = MAX_FILE_BYTES
export const MAX_WORKSPACE_FILES = MAX_FILES * 10
/** Local-dev-sized total envelope for one chat's files and its snapshots. */
export const MAX_WORKSPACE_BYTES = 64 * 1024 * 1024
export const MAX_SNAPSHOTS = 5
export const MAX_SNAPSHOT_BYTES = 8 * 1024 * 1024
/** Base64 expands binary bytes by 4/3 plus padding, so stored content needs its own ceiling. */
const MAX_BINARY_CONTENT_BYTES = 4 * Math.ceil(MAX_FILE_BYTES / 3)
const MAX_PATH_LENGTH = 1024
const MAX_SEGMENT_LENGTH = 255
const ATTACHMENTS_DIR = 'attachments'
const DEFAULT_GREP_LIMIT = 20
const MAX_GREP_LIMIT = 100
const MAX_GREP_LINE_LENGTH = 200
const FILE_COLUMNS = 'chat_id, path, content, media_type, version, updated_at'

interface FileRow {
  chat_id: string
  path: string
  content: string
  media_type: string
  version: number
  updated_at: number
}

interface TotalsRow {
  count: number
  total: number
}

function requireChatId(chatId: string): string {
  const id = parseChatId(chatId)
  if (!id) throw new Error('Invalid chat id')
  return id
}

/** Only workspace-relative paths: no traversal, absolute paths, empty segments or reserved prefixes. */
export function normalizeWorkspacePath(input: string): string {
  if (typeof input !== 'string') throw new Error('Invalid workspace path')
  const trimmed = input.trim()
  if (
    !trimmed ||
    trimmed.length > MAX_PATH_LENGTH ||
    trimmed.startsWith('/') ||
    /^[A-Za-z]:/.test(trimmed) ||
    /[\\\u0000-\u001f\u007f]/.test(trimmed)
  ) {
    throw new Error('Invalid workspace path')
  }
  let path = trimmed
  while (path.startsWith('./')) path = path.slice(2)
  const segments = path.split('/')
  if (
    segments.some(
      (segment) =>
        !segment ||
        segment === '.' ||
        segment === '..' ||
        segment.length > MAX_SEGMENT_LENGTH ||
        segment.toLowerCase() === '.motet',
    )
  ) {
    throw new Error('Invalid workspace path')
  }
  return segments.join('/')
}

function toWorkspaceFile(row: FileRow): WorkspaceFile {
  return {
    path: row.path,
    content: row.content,
    mediaType: row.media_type,
    version: row.version,
    updatedAt: row.updated_at,
  }
}

function isTextMediaType(mediaType: string): boolean {
  return (
    mediaType === 'text' ||
    mediaType.startsWith('text/') ||
    mediaType === 'application/json' ||
    mediaType === 'application/xml' ||
    mediaType === 'application/javascript' ||
    mediaType === 'application/yaml' ||
    mediaType === 'application/x-yaml' ||
    mediaType.endsWith('+json') ||
    mediaType.endsWith('+xml')
  )
}

function contentBytes(content: string): number {
  return Buffer.byteLength(content, 'utf8')
}

/** Text is capped at the raw byte limit; binary content is capped as base64. */
function maxContentBytes(mediaType: string): number {
  return isTextMediaType(mediaType) ? MAX_WORKSPACE_FILE_BYTES : MAX_BINARY_CONTENT_BYTES
}

/** Filenames are flattened into a single safe path segment. */
function cleanFilename(filename: string | undefined): string {
  const base = (filename ?? '').split(/[\\/]/).pop() ?? ''
  const clean = base
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/[^A-Za-z0-9._-]/g, '_')
    .replace(/^\.+/, '')
    .slice(0, MAX_SEGMENT_LENGTH - 1)
  return clean || 'attachment'
}

function totals(db: ReturnType<typeof getDb>, chatId: string): TotalsRow {
  return db
    .prepare(
      'SELECT COUNT(*) AS count, COALESCE(SUM(LENGTH(CAST(content AS BLOB))), 0) AS total FROM workspace_files WHERE chat_id = ?',
    )
    .get(chatId) as unknown as TotalsRow
}

/** File metadata only — content stays in SQLite until a tool reads it. */
export function listWorkspaceFiles(chatId: string): WorkspaceSummary[] {
  const id = parseChatId(chatId)
  if (!id) return []
  const rows = getDb()
    .prepare(
      'SELECT path, media_type, LENGTH(CAST(content AS BLOB)) AS size, version FROM workspace_files WHERE chat_id = ? ORDER BY path',
    )
    .all(id) as unknown as Array<Omit<WorkspaceSummary, 'mediaType'> & { media_type: string }>
  return rows.map((row) => ({
    path: row.path,
    mediaType: row.media_type,
    size: row.size,
    version: row.version,
  }))
}

export function readWorkspaceFile(chatId: string, path: string): WorkspaceFile | undefined {
  const id = parseChatId(chatId)
  if (!id) return undefined
  const row = getDb()
    .prepare(`SELECT ${FILE_COLUMNS} FROM workspace_files WHERE chat_id = ? AND path = ?`)
    .get(id, normalizeWorkspacePath(path)) as unknown as FileRow | undefined
  return row ? toWorkspaceFile(row) : undefined
}

/** Upserts one file; expectedVersion gives tools a read-before-write staleness check. */
export function writeWorkspaceFile(
  chatId: string,
  input: { path: string; content: string; mediaType: string; expectedVersion?: number },
): WorkspaceFile {
  const id = requireChatId(chatId)
  const path = normalizeWorkspacePath(input.path)
  const { content } = input
  if (typeof content !== 'string') throw new Error('Invalid workspace file')
  const mediaType = input.mediaType || 'application/octet-stream'
  const size = contentBytes(content)
  if (size > maxContentBytes(mediaType)) throw new Error('Workspace file too large')

  const db = getDb()
  const current = db
    .prepare(`SELECT ${FILE_COLUMNS} FROM workspace_files WHERE chat_id = ? AND path = ?`)
    .get(id, path) as unknown as FileRow | undefined
  if (input.expectedVersion !== undefined && current?.version !== input.expectedVersion) {
    throw new Error('Workspace file changed')
  }
  const { count, total } = totals(db, id)
  if (!current && count >= MAX_WORKSPACE_FILES) throw new Error('Workspace file limit reached')
  const previousSize = current ? contentBytes(current.content) : 0
  if (total - previousSize + size > MAX_WORKSPACE_BYTES) {
    throw new Error('Workspace size limit reached')
  }

  const version = (current?.version ?? 0) + 1
  const updatedAt = Date.now()
  db.prepare(
    `INSERT INTO workspace_files (${FILE_COLUMNS}) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(chat_id, path) DO UPDATE SET
       content = excluded.content,
       media_type = excluded.media_type,
       version = excluded.version,
       updated_at = excluded.updated_at`,
  ).run(id, path, content, mediaType, version, updatedAt)
  return { path, content, mediaType, version, updatedAt }
}

/** Literal, case-insensitive matches over text files only, with bounded results. */
export function grepWorkspaceFiles(
  chatId: string,
  query: string,
  limit: number = DEFAULT_GREP_LIMIT,
): Array<{ path: string; line: number; text: string }> {
  const id = parseChatId(chatId)
  const cap = Math.min(Math.max(Math.trunc(limit) || 0, 0), MAX_GREP_LIMIT)
  if (!id || !query || cap === 0) return []
  const needle = query.toLowerCase()
  const rows = getDb()
    .prepare('SELECT path, content, media_type FROM workspace_files WHERE chat_id = ? ORDER BY path')
    .all(id) as unknown as Array<Pick<FileRow, 'path' | 'content' | 'media_type'>>
  const matches: Array<{ path: string; line: number; text: string }> = []
  for (const row of rows) {
    if (!isTextMediaType(row.media_type)) continue
    const lines = row.content.split('\n')
    for (let index = 0; index < lines.length; index++) {
      const line = lines[index].replace(/\r$/, '')
      if (!line.toLowerCase().includes(needle)) continue
      matches.push({ path: row.path, line: index + 1, text: line.slice(0, MAX_GREP_LINE_LENGTH) })
      if (matches.length >= cap) return matches
    }
  }
  return matches
}

/**
 * Captures a turn-start snapshot, keeping only the most recent ones for this chat.
 * Snapshots are phase-2 rewind inputs, so an oversized payload can be skipped
 * and older ones evicted without any restore semantics in phase 1.
 */
export function snapshotWorkspace(chatId: string, promptId: string): void {
  const id = requireChatId(chatId)
  if (typeof promptId !== 'string' || !promptId.trim()) throw new Error('Invalid prompt id')
  const db = getDb()
  const rows = db
    .prepare(`SELECT ${FILE_COLUMNS} FROM workspace_files WHERE chat_id = ? ORDER BY path`)
    .all(id) as unknown as FileRow[]
  const filesJson = JSON.stringify(rows.map(toWorkspaceFile))
  const payloadBytes = contentBytes(filesJson)
  if (payloadBytes > MAX_SNAPSHOT_BYTES) return

  db.exec('BEGIN')
  try {
    db.prepare(
      `INSERT INTO workspace_snapshots (chat_id, prompt_id, files_json, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(chat_id, prompt_id) DO UPDATE SET
         files_json = excluded.files_json,
         created_at = excluded.created_at`,
    ).run(id, promptId, filesJson, Date.now())
    // Newest first: keep at most MAX_SNAPSHOTS rows whose payloads fit the byte cap.
    const kept = db
      .prepare(
        'SELECT prompt_id, LENGTH(CAST(files_json AS BLOB)) AS size FROM workspace_snapshots WHERE chat_id = ? ORDER BY created_at DESC, rowid DESC',
      )
      .all(id) as unknown as Array<{ prompt_id: string; size: number }>
    let total = 0
    const evict: string[] = []
    kept.forEach((row, index) => {
      if (index >= MAX_SNAPSHOTS || total + row.size > MAX_SNAPSHOT_BYTES) {
        evict.push(row.prompt_id)
        return
      }
      total += row.size
    })
    const remove = db.prepare('DELETE FROM workspace_snapshots WHERE chat_id = ? AND prompt_id = ?')
    for (const stale of evict) remove.run(id, stale)
    db.exec('COMMIT')
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // SQLite may already have ended the transaction; keep the original error.
    }
    throw error
  }
}

function toAttachmentFile(part: FileUIPart): { path: string; content: string; mediaType: string } {
  if (!part || part.type !== 'file') throw new Error('Invalid attachment')
  const match = /^data:([^,]*),([\s\S]*)$/.exec(part.url)
  if (!match) throw new Error('Invalid attachment')
  const [, metadata, payload] = match
  let bytes: Buffer
  try {
    bytes = metadata.includes(';base64')
      ? Buffer.from(payload, 'base64')
      : Buffer.from(decodeURIComponent(payload), 'utf8')
  } catch {
    throw new Error('Invalid attachment')
  }
  if (bytes.byteLength > MAX_FILE_BYTES) throw new Error('Attachment too large')
  const mediaType = part.mediaType || metadata.split(';')[0] || 'application/octet-stream'
  const text = isTextMediaType(mediaType) ? bytes.toString('utf8') : undefined
  if (text !== undefined && !Buffer.from(text, 'utf8').equals(bytes)) {
    throw new Error('Attachment is not UTF-8 text')
  }
  const content = text ?? bytes.toString('base64')
  if (contentBytes(content) > maxContentBytes(mediaType)) throw new Error('Attachment too large')
  return {
    path: normalizeWorkspacePath(`${ATTACHMENTS_DIR}/${cleanFilename(part.filename)}`),
    content,
    mediaType,
  }
}

/** Copies uploaded FileUIParts into the workspace so agent tools can read them. */
export function ingestAttachments(chatId: string, parts: FileUIPart[]): WorkspaceSummary[] {
  const id = requireChatId(chatId)
  if (parts.length > MAX_FILES) throw new Error('Too many attachments')
  const entries = parts.map(toAttachmentFile)
  const db = getDb()
  const existing = db
    .prepare('SELECT path, LENGTH(CAST(content AS BLOB)) AS size FROM workspace_files WHERE chat_id = ?')
    .all(id) as unknown as Array<{ path: string; size: number }>
  const existingPaths = new Set(existing.map((row) => row.path))
  const added = new Set(
    entries.map((entry) => entry.path).filter((path) => !existingPaths.has(path)),
  )
  if (existing.length + added.size > MAX_WORKSPACE_FILES) {
    throw new Error('Workspace file limit reached')
  }
  // Fold replacements into the current sizes so the batch is checked as one unit.
  const projected = new Map(existing.map((row) => [row.path, row.size] as const))
  for (const entry of entries) projected.set(entry.path, contentBytes(entry.content))
  const total = Array.from(projected.values()).reduce((sum, size) => sum + size, 0)
  if (total > MAX_WORKSPACE_BYTES) throw new Error('Workspace size limit reached')

  db.exec('BEGIN')
  try {
    const summaries = entries.map((entry) => {
      const file = writeWorkspaceFile(id, entry)
      return {
        path: file.path,
        mediaType: file.mediaType,
        size: contentBytes(file.content),
        version: file.version,
      }
    })
    db.exec('COMMIT')
    return summaries
  } catch (error) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // SQLite may already have ended the transaction; keep the original error.
    }
    throw error
  }
}
