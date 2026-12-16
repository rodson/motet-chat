'use client'

import { MessageSquare, Moon, Plus, Sun, Trash2 } from 'lucide-react'
import { MotetChatMark } from './motet-chat-mark'
import { groupChatsByDate, type ChatSummary } from '../lib/history'
import type { MotetTheme } from '../lib/theme'

export interface ChatHistoryProps {
  chats: ChatSummary[]
  activeId: string | null
  loading?: boolean
  error?: string | null
  theme: MotetTheme
  onNew: () => void
  onSelect: (id: string) => void
  onDelete: (id: string) => void
  onToggleTheme: () => void
}

const CONTROL_STYLES =
  'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--mt-text-secondary)]'

/** The sidebar: new conversation, date-grouped history, and the theme footer. */
export function ChatHistory({
  chats,
  activeId,
  loading,
  error,
  theme,
  onNew,
  onSelect,
  onDelete,
  onToggleTheme,
}: ChatHistoryProps) {
  const toggleLabel = theme === 'obsidian' ? 'Switch to light theme' : 'Switch to dark theme'

  return (
    <aside className="flex h-full w-60 shrink-0 flex-col gap-3 border-r border-[var(--mt-border-subtle)] bg-[var(--mt-bg-sidebar)] p-3">
      <button
        type="button"
        onClick={onNew}
        className={`flex w-full items-center gap-2 rounded-full border border-[var(--mt-border-default)] bg-[var(--mt-bg-elevated)] px-4 py-2.5 text-sm font-medium text-[var(--mt-text-primary)] transition-colors hover:bg-[var(--mt-bg-hover)] ${CONTROL_STYLES}`}
      >
        <Plus size={16} aria-hidden="true" />
        New chat
      </button>

      {error && (
        <p role="alert" className="px-2 text-xs text-[var(--mt-status-danger)]">
          {error}
        </p>
      )}

      <nav aria-label="Conversation history" className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
        {loading ? (
          <p className="px-2 py-1 text-sm text-[var(--mt-text-tertiary)]">Loading…</p>
        ) : chats.length === 0 ? (
          <p className="px-2 py-1 text-sm text-[var(--mt-text-tertiary)]">No conversations yet</p>
        ) : (
          groupChatsByDate(chats, Date.now()).map((group) => (
            <section key={group.label} className="mt-5 first:mt-1">
              <h2 className="px-2.5 pb-1.5 text-[11px] font-medium uppercase tracking-wider text-[var(--mt-text-secondary)]">
                {group.label}
              </h2>
              <ul className="flex flex-col gap-0.5">
                {group.chats.map((chat) => {
                  const active = activeId === chat.id
                  return (
                    <li
                      key={chat.id}
                      className={`group relative flex items-center rounded-lg transition-colors hover:bg-[var(--mt-bg-hover)] ${
                        active ? 'bg-[var(--mt-bg-active)]' : ''
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onSelect(chat.id)}
                        aria-current={active ? 'true' : undefined}
                        className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-left group-hover:pr-9 group-has-[:focus-visible]:pr-9 [@media(hover:none)]:pr-9 ${CONTROL_STYLES}`}
                      >
                        <MessageSquare size={16} aria-hidden="true" className="shrink-0 text-[var(--mt-text-tertiary)]" />
                        <span
                          className={`truncate text-sm ${
                            active
                              ? 'text-[var(--mt-text-primary)]'
                              : 'text-[var(--mt-text-secondary)] group-hover:text-[var(--mt-text-primary)]'
                          }`}
                        >
                          {chat.title}
                        </span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${chat.title}`}
                        onClick={() => onDelete(chat.id)}
                        className={`absolute right-1 flex shrink-0 items-center justify-center rounded-md p-1.5 text-[var(--mt-text-tertiary)] opacity-0 transition-opacity hover:text-[var(--mt-status-danger)] group-hover:opacity-100 group-has-[:focus-visible]:opacity-100 [@media(hover:none)]:opacity-100 ${CONTROL_STYLES}`}
                      >
                        <Trash2 size={16} aria-hidden="true" />
                      </button>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))
        )}
      </nav>

      <div className="flex items-center gap-3 rounded-xl border border-[var(--mt-border-subtle)] bg-[var(--mt-bg-elevated)] p-2.5">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-[var(--mt-accent-solid)] text-[var(--mt-accent-solid-fg)]">
          <MotetChatMark size={16} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[var(--mt-text-primary)]">Motet Chat</p>
          <p className="truncate font-mono text-xs text-[var(--mt-text-secondary)]">Local history</p>
        </div>
        <button
          type="button"
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={onToggleTheme}
          className={`shrink-0 rounded-md p-1.5 text-[var(--mt-text-tertiary)] transition-colors hover:bg-[var(--mt-bg-hover)] hover:text-[var(--mt-text-primary)] ${CONTROL_STYLES}`}
        >
          {theme === 'obsidian' ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
        </button>
      </div>
    </aside>
  )
}
