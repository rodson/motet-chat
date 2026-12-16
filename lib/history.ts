import { isToolUIPart, type UIMessage } from 'ai'

/** A row as stored in SQLite: messages is JSON.stringify(UIMessage[]). */
export interface ChatRow {
  id: string
  title: string
  messages: string
  created_at: number
  updated_at: number
}

/** What the history list needs — never the message bodies. */
export interface ChatSummary {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  messageCount: number
}

/** One conversation, loaded back into useChat via setMessages. */
export interface StoredChat {
  id: string
  title: string
  messages: UIMessage[]
}

const FALLBACK_TITLE = 'New chat'
const TITLE_LENGTH = 40
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

/** Only client-generated crypto.randomUUID() ids are valid chat ids. */
export function parseChatId(value: unknown): string | undefined {
  return typeof value === 'string' && UUID_V4.test(value) ? value : undefined
}

/** The sidebar label comes from the first user message's first text part. */
export function deriveTitle(messages: UIMessage[]): string {
  const firstUser = messages.find((message) => message.role === 'user')
  const text = firstUser?.parts.find(
    (part): part is { type: 'text'; text: string; state?: 'streaming' | 'done' } =>
      part.type === 'text' && typeof part.text === 'string',
  )?.text
  const clean = text?.trim().replace(/\s+/g, ' ') ?? ''
  if (!clean) return FALLBACK_TITLE
  const chars = Array.from(clean)
  return chars.length > TITLE_LENGTH ? chars.slice(0, TITLE_LENGTH).join('') + '…' : clean
}

function isUIMessage(value: unknown): value is UIMessage {
  if (typeof value !== 'object' || value === null) return false
  const message = value as Record<string, unknown>
  return (
    typeof message.id === 'string' &&
    (message.role === 'user' || message.role === 'assistant' || message.role === 'system') &&
    Array.isArray(message.parts)
  )
}

/** Parses stored JSON, dropping messages the AI SDK could not consume. */
export function parseStoredMessages(value: string): UIMessage[] | undefined {
  let parsed: unknown
  try {
    parsed = JSON.parse(value)
  } catch {
    return undefined
  }
  if (!Array.isArray(parsed)) return undefined
  const messages = parsed.filter(isUIMessage)
  if (parsed.length > 0 && messages.length === 0) return undefined
  return messages
}

/** Turns still-streaming parts into done ones so a saved Stop looks finished. */
export function finalizeMessages(messages: UIMessage[]): UIMessage[] {
  return messages.map((message) => ({
    ...message,
    parts: message.parts
      // A Stop mid-search leaves a tool call with no result; persisting it would
      // spin forever and turn the next request into a missing-tool-result error.
      .filter((part) => {
        if (!isToolUIPart(part)) return true
        return (
          part.state === 'output-denied' ||
          part.state === 'output-error' ||
          (part.state === 'output-available' && part.preliminary !== true)
        )
      })
      .map((part) =>
        'state' in part && part.state === 'streaming' ? { ...part, state: 'done' as const } : part,
      ),
  }))
}

/** Turns a raw row into the list item, or undefined when the row is corrupt. */
export function toChatSummary(row: ChatRow): ChatSummary | undefined {
  const messages = parseStoredMessages(row.messages)
  if (messages === undefined) return undefined
  return {
    id: row.id,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: messages.length,
  }
}

export type ChatGroupLabel = 'Today' | 'Previous 7 days' | 'Previous 30 days' | 'Older'

/** One date section of the sidebar list. */
export interface ChatGroup {
  label: ChatGroupLabel
  chats: ChatSummary[]
}

/** How many local calendar days back each section starts, newest first. */
const GROUP_STARTS: ReadonlyArray<readonly [ChatGroupLabel, number]> = [
  ['Today', 0],
  ['Previous 7 days', 7],
  ['Previous 30 days', 30],
]

/**
 * Buckets chats by updatedAt into local-calendar sections, keeping input
 * order inside each section and dropping empty ones. Future timestamps
 * (server/browser clock skew) count as Today.
 */
export function groupChatsByDate(chats: ChatSummary[], now: number): ChatGroup[] {
  const today = new Date(now)
  // Let Date do the day arithmetic so DST-length days stay correct.
  const starts = GROUP_STARTS.map(
    ([label, daysBack]) =>
      [
        label,
        new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysBack).getTime(),
      ] as const,
  )
  const buckets = new Map<ChatGroupLabel, ChatSummary[]>()
  for (const chat of chats) {
    const label = starts.find(([, start]) => chat.updatedAt >= start)?.[0] ?? 'Older'
    const bucket = buckets.get(label)
    if (bucket) bucket.push(chat)
    else buckets.set(label, [chat])
  }
  const order: ChatGroupLabel[] = ['Today', 'Previous 7 days', 'Previous 30 days', 'Older']
  return order.flatMap((label) => {
    const group = buckets.get(label)
    return group ? [{ label, chats: group }] : []
  })
}
