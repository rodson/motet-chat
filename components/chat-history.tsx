'use client'

import type { ChatSummary } from '../lib/history'

export interface ChatHistoryProps {
  chats: ChatSummary[]
  activeId: string | null
  loading?: boolean
  error?: string | null
  onNew: () => void
  onSelect: (id: string) => void
  onDelete: (id: string) => void
}

/** The sidebar: new conversation, recent conversations, and delete action. */
export function ChatHistory({
  chats,
  activeId,
  loading,
  error,
  onNew,
  onSelect,
  onDelete,
}: ChatHistoryProps) {
  return (
    <aside className="flex h-full w-60 shrink-0 flex-col border-r border-[var(--mt-border-subtle)] bg-[var(--mt-bg-sidebar)]">
      <div className="p-3">
        <button
          type="button"
          onClick={onNew}
          className="w-full rounded-md border border-[var(--mt-border-default)] px-3 py-2 text-left text-sm font-medium text-[var(--mt-text-primary)] hover:bg-[var(--mt-bg-hover)]"
        >
          + New chat
        </button>
      </div>

      <p className="px-3 pb-2 text-xs font-medium uppercase tracking-wide text-[var(--mt-text-tertiary)]">
        Recent
      </p>

      {error && (
        <p role="alert" className="px-3 pb-2 text-xs text-[var(--mt-status-danger)]">
          {error}
        </p>
      )}

      {loading ? (
        <p className="px-3 text-sm text-[var(--mt-text-tertiary)]">Loading…</p>
      ) : chats.length === 0 ? (
        <p className="px-3 text-sm text-[var(--mt-text-tertiary)]">No conversations yet</p>
      ) : (
        <ul className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {chats.map((chat) => (
            <li
              key={chat.id}
              className={`flex items-center gap-1 rounded-md hover:bg-[var(--mt-bg-hover)] ${
                activeId === chat.id ? 'bg-[var(--mt-bg-active)]' : ''
              }`}
            >
              <button
                type="button"
                onClick={() => onSelect(chat.id)}
                aria-current={activeId === chat.id ? 'true' : undefined}
                className="min-w-0 flex-1 px-2 py-2 text-left"
              >
                <span className="block truncate text-sm text-[var(--mt-text-primary)]">
                  {chat.title}
                </span>
                <span className="block truncate text-xs text-[var(--mt-text-tertiary)]">
                  {new Date(chat.updatedAt).toLocaleDateString()} · {chat.messageCount} messages
                </span>
              </button>
              <button
                type="button"
                aria-label={`Delete ${chat.title}`}
                onClick={() => onDelete(chat.id)}
                className="shrink-0 rounded-md px-2 py-1 text-sm text-[var(--mt-text-tertiary)] hover:text-[var(--mt-status-danger)]"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  )
}
