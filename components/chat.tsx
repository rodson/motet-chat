'use client'

import { useChat } from '@ai-sdk/react'
import {
  ChatMessage,
  MotetProvider,
  PromptComposer,
  useStickyScroll,
  type ComposerModes,
} from 'motet-ui'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ChatWelcome } from '@/components/empty-state'
import { BrandLogo } from '@/components/brand'
import { ModelPicker } from './model-picker'
import { ModeChips } from './mode-chips'
import { MessageCitations } from './message-citations'
import { MotetChatMark } from './motet-chat-mark'
import { ChatHistory } from './chat-history'
import { DeleteChatDialog } from './delete-chat-dialog'
import { formatDoneLabel, readModelName, toMotetParts } from '@/lib/chat'
import { clampWebMode, deleteTargetFor, isModelEnabled, selectModel, shouldRefreshHistory, shouldRestoreChat, webSearchAllowed } from '@/lib/chat-session'
import type { ChatSummary, StoredChat } from '@/lib/history'
import { nextTheme, parseTheme, STORAGE_KEY, type MotetTheme } from '@/lib/theme'

export function Chat() {
  const { messages, sendMessage, setMessages, status, stop, clearError, error } = useChat()
  const [input, setInput] = useState('')
  const [model, setModel] = useState('')
  // null means the availability request is still loading; on failure it becomes
  // an empty list so nothing is selectable.
  const [availability, setAvailability] = useState<{ available: string[]; webSearch: boolean } | null>(null)
  const [modelsError, setModelsError] = useState<string | null>(null)
  // Server HTML is always Obsidian; read the stored theme after hydration so
  // React never patches an attribute mismatch.
  const [theme, setTheme] = useState<MotetTheme>('obsidian')
  const [modes, setModes] = useState<ComposerModes>({ think: true, web: false })
  const [chats, setChats] = useState<ChatSummary[]>([])
  const [activeId, setActiveId] = useState<string | null>(null)
  const [historyLoading, setHistoryLoading] = useState(true)
  const [historyError, setHistoryError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  // null means a new-conversation draft: the id appears on the first send.
  const chatIdRef = useRef<string | null>(null)
  const prevStatus = useRef(status)
  const { ref: thread, follow } = useStickyScroll<HTMLDivElement>()

  useEffect(() => {
    setTheme(parseTheme(localStorage.getItem(STORAGE_KEY)))
  }, [])

  // The mobile drawer overlays the chat; Escape and its backdrop close it.
  useEffect(() => {
    if (!sidebarOpen) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSidebarOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sidebarOpen])

  const changeTheme = (next: MotetTheme) => {
    localStorage.setItem(STORAGE_KEY, next)
    setTheme(next)
  }

  const refreshChats = useCallback(async () => {
    try {
      const res = await fetch('/api/chats')
      if (!res.ok) throw new Error('Could not load history')
      setChats((await res.json()) as ChatSummary[])
      setHistoryError(null)
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : 'Could not load history')
    } finally {
      setHistoryLoading(false)
    }
  }, [])

  useEffect(() => {
    void refreshChats()
  }, [refreshChats])

  // Keys live on the server; a static prerender must not bake availability in.
  useEffect(() => {
    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch('/api/models')
        if (!res.ok) throw new Error('Could not load model availability')
        const data = (await res.json()) as { available: string[]; webSearch: boolean }
        if (!cancelled) setAvailability(data)
      } catch {
        if (cancelled) return
        setAvailability({ available: [], webSearch: false })
        setModelsError('Could not load model availability. Reload the page to retry.')
      }
    }
    void load()
    return () => { cancelled = true }
  }, [])

  // Keep the selection and the web mode valid when availability arrives.
  useEffect(() => {
    const nextModel = selectModel(model, availability?.available ?? null)
    setModel(nextModel)
    setModes((current) => clampWebMode(current, webSearchAllowed(nextModel, availability?.webSearch ?? false)))
  }, [availability])

  // Covers a completed response, a Stop, and an error alike.
  useEffect(() => {
    if (shouldRefreshHistory(prevStatus.current, status)) void refreshChats()
    prevStatus.current = status
  }, [status, refreshChats])

  const busy = status === 'submitted' || status === 'streaming'
  const lastId = messages.at(-1)?.id

  // Only the thread scrolls, never the page; the reader scrolling up pauses following.
  useLayoutEffect(() => {
    follow()
  }, [messages, status, error, follow])

  const newChat = () => {
    stop()
    setMessages([])
    chatIdRef.current = null
    setActiveId(null)
    clearError()
    setSidebarOpen(false)
  }

  const selectChat = async (id: string) => {
    // Clicking the open chat only stops it; re-fetching could roll back the turn.
    if (!shouldRestoreChat(id, activeId)) {
      stop()
      setSidebarOpen(false)
      return
    }
    stop()
    try {
      const res = await fetch(`/api/chats/${id}`)
      if (!res.ok) throw new Error('Could not load conversation')
      const chat = (await res.json()) as StoredChat
      setMessages(chat.messages)
      chatIdRef.current = id
      setActiveId(id)
      clearError()
      setHistoryError(null)
      follow(true)
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : 'Could not load conversation')
    } finally {
      setSidebarOpen(false)
    }
  }

  const askDelete = (id: string) => {
    // Deleting a streaming chat lets its onEnd write the row straight back.
    const target = deleteTargetFor(id, activeId, busy)
    if (!target) {
      setHistoryError('Wait for the reply to finish before deleting this conversation.')
      return
    }
    setDeleteTarget(target)
  }

  const confirmDelete = async () => {
    const id = deleteTarget
    if (!id) return
    setDeleteTarget(null)
    try {
      const res = await fetch(`/api/chats/${id}`, { method: 'DELETE' })
      if (!res.ok) throw new Error('Could not delete conversation')
      if (chatIdRef.current === id) newChat()
      else {
        setSidebarOpen(false)
        await refreshChats()
      }
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : 'Could not delete conversation')
    }
  }

  const send = () => {
    const text = input.trim()
    if (!text || busy) return
    if (!model || !isModelEnabled(model, availability?.available ?? null)) return
    const chatId = chatIdRef.current ?? crypto.randomUUID()
    chatIdRef.current = chatId
    setActiveId(chatId)
    void sendMessage({ text }, { body: { chatId, model, think: modes.think, web: modes.web } })
    follow(true)
    setInput('')
  }

  const searchAllowed = webSearchAllowed(model, availability?.webSearch ?? false)
  const modelControl = (
    <ModelPicker
      available={availability?.available ?? null}
      value={model}
      onChange={(id) => {
        setModel(id)
        setModes((current) => clampWebMode(current, webSearchAllowed(id, availability?.webSearch ?? false)))
      }}
    />
  )

  return (
    <MotetProvider theme={theme} className="flex h-dvh flex-col bg-[var(--mt-bg-canvas)]">
      <DeleteChatDialog
        open={deleteTarget !== null}
        title={chats.find((chat) => chat.id === deleteTarget)?.title ?? deleteTarget ?? ''}
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
      />
      <div className="flex min-h-0 flex-1">
        {sidebarOpen && (
          <button
            type="button"
            aria-label="Close history"
            data-sidebar-backdrop
            onClick={() => setSidebarOpen(false)}
            className="fixed inset-0 z-40 cursor-pointer border-0 bg-[var(--mt-bg-canvas)]/70 md:hidden"
          />
        )}
        <div className={`${sidebarOpen ? 'fixed inset-y-0 left-0 z-50' : 'hidden'} md:static md:block`}>
          <ChatHistory
            chats={chats}
            activeId={activeId}
            loading={historyLoading}
            error={historyError}
            theme={theme}
            onNew={newChat}
            onSelect={(id) => void selectChat(id)}
            onDelete={askDelete}
            onToggleTheme={() => changeTheme(nextTheme(theme))}
          />
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center justify-between gap-3 border-b border-[var(--mt-border-subtle)] px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                aria-label="Toggle history"
                onClick={() => setSidebarOpen((open) => !open)}
                className="rounded-md px-2 py-1 text-sm text-[var(--mt-text-primary)] hover:bg-[var(--mt-bg-hover)] md:hidden"
              >
                ☰
              </button>
              <BrandLogo />
              <h1 className="text-sm font-semibold text-[var(--mt-text-primary)]">Motet Chat</h1>
            </div>
          </header>

          <div ref={thread} className="flex-1 overflow-y-auto">
            <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-6 px-4 py-8">
              {messages.length === 0 && (
                <div className="flex flex-1 items-center justify-center">
                  <ChatWelcome />
                </div>
              )}
              {messages.map((message) => (
                <div key={message.id} className="flex flex-col gap-3">
                  <ChatMessage
                    id={message.id}
                    role={message.role === 'user' ? 'user' : 'assistant'}
                    parts={toMotetParts(message, { streaming: busy && message.role === 'assistant' && message.id === lastId })}
                    modelName={message.role === 'assistant' ? readModelName(message.metadata) : undefined}
                    streaming={busy && message.role === 'assistant' && message.id === lastId}
                    avatar={message.role === 'assistant' ? <MotetChatMark size={18} /> : undefined}
                    processLabels={{ formatDone: formatDoneLabel }}
                  />
                  {message.role === 'assistant' && <MessageCitations parts={message.parts} />}
                </div>
              ))}
              {(modelsError || availability?.available.length === 0) && (
                <p role="alert" className="text-sm text-[var(--mt-status-danger)]">
                  {modelsError ?? '没有配置模型 API key。在 .env.local 中配置任一个 key 并重启服务。'}
                </p>
              )}
              {error && (
                <p role="alert" className="text-sm text-[var(--mt-status-danger)]">
                  {error.message}
                </p>
              )}
            </div>
          </div>

          <div className="mx-auto w-full max-w-2xl px-4 pb-4">
            <PromptComposer
              value={input}
              onChange={setInput}
              onSubmit={send}
              onStop={() => stop()}
              isStreaming={busy}
              toolbar={
                <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                  <ModeChips
                    modes={modes}
                    onModesChange={(next) => setModes(clampWebMode(next, searchAllowed))}
                    webAllowed={searchAllowed}
                  />
                  {modelControl}
                </div>
              }
              placeholder="Ask anything…"
              className="motet-chat-composer"
            />
          </div>
        </div>
      </div>
    </MotetProvider>
  )
}
