'use client'

import { useChat } from '@ai-sdk/react'
import { PanelRightClose, PanelRightOpen } from 'lucide-react'
import {
  ChatMessage,
  FilePreviewPane,
  MotetProvider,
  PromptComposer,
  SlideOverDrawer,
  useStickyScroll,
  type ComposerModes,
} from 'motet-ui'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react'
import { ChatWelcome } from '@/components/empty-state'
import { ChatLoading } from '@/components/chat-loading'
import { BrandLogo } from '@/components/brand'
import { ChatHistory } from './chat-history'
import { DeleteChatDialog } from './delete-chat-dialog'
import { renderHostPreview } from './office-preview'
import { formatDoneLabel, MODELS, toMotetParts } from '@/lib/chat'
import { ACCEPT, addAttachments, type PendingAttachment } from '@/lib/attachments'
import { closeTab, DEFAULT_PREVIEW_WIDTH, MAX_PREVIEW_WIDTH, MIN_PREVIEW_WIDTH, clampPreviewWidth, openTab, type PreviewFile } from '@/lib/file-preview'
import { canDeleteChat, chatIdFromSearch, chatUrl, clampWebMode, isModelEnabled, selectModel, shouldRefreshHistory, shouldRestoreChat } from '@/lib/chat-session'
import type { ChatSummary, StoredChat } from '@/lib/history'
import { nextTheme, parseTheme, STORAGE_KEY, type MotetTheme } from '@/lib/theme'

export function Chat() {
  const { messages, sendMessage, setMessages, status, stop, clearError, error } = useChat()
  const [input, setInput] = useState('')
  const [attachments, setAttachments] = useState<PendingAttachment[]>([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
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
  // The server prerenders a neutral placeholder: hydration decides whether to
  // show the welcome (new chat) or keep a loader while a chat id is restored.
  const [hydrated, setHydrated] = useState(false)
  // `restoring` is the first URL restore (loader replaces the empty thread);
  // `switching` keeps the current thread visible while another chat loads.
  const [restoring, setRestoring] = useState(false)
  const [switching, setSwitching] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [previewTabs, setPreviewTabs] = useState<PreviewFile[]>([])
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null)
  const [previewOpen, setPreviewOpen] = useState(true)
  const [previewWidth, setPreviewWidth] = useState(DEFAULT_PREVIEW_WIDTH)
  // null means a new-conversation draft: the id appears on the first send.
  const chatIdRef = useRef<string | null>(null)
  // FileReader is async, so keep the latest pending list in a ref and serialize
  // attach commits: overlapping selections then see each other's results and
  // the file cap is checked against the true count.
  const attachmentsRef = useRef<PendingAttachment[]>([])
  const attachQueue = useRef(Promise.resolve())
  const previewRowRef = useRef<HTMLDivElement>(null)
  const resizeDrag = useRef<{ startX: number; startWidth: number } | null>(null)
  const prevStatus = useRef(status)
  const { ref: thread, follow } = useStickyScroll<HTMLDivElement>({ deps: [messages, status, error] })

  useEffect(() => {
    setTheme(parseTheme(localStorage.getItem(STORAGE_KEY)))
  }, [])

  const changeTheme = (next: MotetTheme) => {
    localStorage.setItem(STORAGE_KEY, next)
    setTheme(next)
  }

  // Native history state keeps `/` prerendered (no useSearchParams/Suspense) and
  // still gives every conversation a shareable, refreshable URL.
  const syncUrl = (id: string | null, replace = false) => {
    const next = chatUrl(window.location.search, id, window.location.pathname)
    if (next === window.location.pathname + window.location.search) return
    if (replace) window.history.replaceState(null, '', next)
    else window.history.pushState(null, '', next)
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
    setModes((current) => clampWebMode(current, availability?.webSearch ?? false))
  }, [availability])

  // Covers a completed response, a Stop, and an error alike.
  useEffect(() => {
    if (shouldRefreshHistory(prevStatus.current, status)) void refreshChats()
    prevStatus.current = status
  }, [status, refreshChats])

  const busy = status === 'submitted' || status === 'streaming'
  const canSubmit = isModelEnabled(model, availability?.available ?? null)
  const lastId = messages.at(-1)?.id

  const newChat = () => {
    stop()
    setMessages([])
    chatIdRef.current = null
    setActiveId(null)
    syncUrl(null)
    attachmentsRef.current = []
    setAttachments([])
    setAttachmentError(null)
    clearError()
    setSidebarOpen(false)
  }

  const restore = async (id: string, fromUrl = false, showLoading = false) => {
    stop()
    // Only a refresh/first paint has no thread to keep while the fetch runs.
    if (showLoading) setRestoring(true)
    else setSwitching(true)
    try {
      const res = await fetch(`/api/chats/${id}`)
      if (!res.ok) throw new Error('Could not load conversation')
      const chat = (await res.json()) as StoredChat
      if (!Array.isArray(chat.messages)) throw new Error('Could not load conversation')
      setMessages(chat.messages)
      chatIdRef.current = id
      setActiveId(id)
      attachmentsRef.current = []
      setAttachments([])
      setAttachmentError(null)
      clearError()
      setHistoryError(null)
      follow(true)
    } catch (cause) {
      setHistoryError(cause instanceof Error ? cause.message : 'Could not load conversation')
      // A stale or deleted id in the address bar should not come back on refresh.
      if (fromUrl) syncUrl(null, true)
    } finally {
      if (showLoading) setRestoring(false)
      else setSwitching(false)
      setSidebarOpen(false)
    }
  }

  const selectChat = async (id: string) => {
    // Clicking the open chat only stops it; re-fetching could roll back the turn.
    if (!shouldRestoreChat(id, activeId)) {
      stop()
      setSidebarOpen(false)
      return
    }
    syncUrl(id)
    await restore(id, true)
  }

  const askDelete = (id: string) => {
    // Deleting a streaming chat lets its onEnd write the row straight back.
    if (!canDeleteChat(id, activeId, busy)) {
      setHistoryError('Wait for the reply to finish before deleting this conversation.')
      return
    }
    setDeleteTarget(id)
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

  const attach = (files: File[]) => {
    const run = async () => {
      try {
        const next = await addAttachments(attachmentsRef.current, files)
        attachmentsRef.current = next.attachments
        setAttachments(next.attachments)
        setAttachmentError(next.error)
      } catch (cause) {
        setAttachmentError(cause instanceof Error ? cause.message : 'Could not read the file.')
      }
    }
    attachQueue.current = attachQueue.current.then(run)
    return attachQueue.current
  }

  const removeAttachment = (id: string) => {
    const next = attachmentsRef.current.filter((item) => item.id !== id)
    attachmentsRef.current = next
    setAttachments(next)
    setAttachmentError(null)
  }

  const send = () => {
    const text = input.trim()
    if (!text || busy || !canSubmit) return
    const chatId = chatIdRef.current ?? crypto.randomUUID()
    chatIdRef.current = chatId
    setActiveId(chatId)
    syncUrl(chatId)
    const message = attachments.length > 0
      ? { text, files: attachments.map((item) => item.part) }
      : { text }
    void sendMessage(message, { body: { chatId, model, think: modes.think, web: modes.web } })
    follow(true)
    setInput('')
    attachmentsRef.current = []
    setAttachments([])
    setAttachmentError(null)
  }

  // On refresh and on back/forward the address bar drives which conversation is open.
  const urlSyncRef = useRef<() => void>(() => {})
  const firstUrlSync = useRef(true)
  urlSyncRef.current = () => {
    const id = chatIdFromSearch(window.location.search)
    const canonical = chatUrl(window.location.search, id, window.location.pathname)
    if (canonical !== window.location.pathname + window.location.search) {
      window.history.replaceState(null, '', canonical)
    }
    if (id === chatIdRef.current) return
    if (id) void restore(id, true, firstUrlSync.current)
    else newChat()
  }

  useEffect(() => {
    const onPopState = () => urlSyncRef.current()
    setHydrated(true)
    onPopState()
    firstUrlSync.current = false
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  const openPreview = (file: PreviewFile) => {
    if (!file.url.startsWith('data:')) return
    const next = openTab(previewTabs, file)
    setPreviewTabs(next.tabs)
    setActivePreviewId(next.activeId)
  }

  const closePreview = (id: string) => {
    const next = closeTab(previewTabs, activePreviewId, id)
    setPreviewTabs(next.tabs)
    setActivePreviewId(next.activeId)
  }

  const startResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault()
    resizeDrag.current = { startX: event.clientX, startWidth: previewWidth }
    event.currentTarget.setPointerCapture?.(event.pointerId)
  }

  const dragResize = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = resizeDrag.current
    if (!drag) return
    // jsdom has no layout; the fallback keeps the maths testable.
    const rowWidth = previewRowRef.current?.getBoundingClientRect().width || 1000
    setPreviewWidth(clampPreviewWidth(drag.startWidth, ((drag.startX - event.clientX) / rowWidth) * 100))
  }

  const endResize = () => { resizeDrag.current = null }

  const keyResize = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      setPreviewWidth((width) => clampPreviewWidth(width, 2))
    } else if (event.key === 'ArrowRight') {
      event.preventDefault()
      setPreviewWidth((width) => clampPreviewWidth(width, -2))
    }
  }

  const searchAllowed = availability?.webSearch ?? false
  const sidebar = (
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
        <div className="hidden md:block">{sidebar}</div>
        <SlideOverDrawer
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          title="Conversation history"
          side="left"
          hideHeader
          backdropClassName="md:hidden bg-[var(--mt-bg-canvas)]/70 backdrop-blur-none"
          className="md:hidden w-60 max-w-none border-r-0"
        >
          {sidebar}
        </SlideOverDrawer>

        <div ref={previewRowRef} className="relative flex min-w-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <header className="flex min-h-12 items-center justify-between gap-3 border-b border-[var(--mt-border-subtle)] px-4 py-2">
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
              {previewTabs.length > 0 && (
                <button
                  type="button"
                  aria-label={previewOpen ? 'Hide file preview' : 'Show file preview'}
                  onClick={() => setPreviewOpen((open) => !open)}
                  className="inline-flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-md text-[var(--mt-text-secondary)] hover:bg-[var(--mt-bg-hover)] hover:text-[var(--mt-text-primary)] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--mt-text-secondary)]"
                >
                  {previewOpen
                    ? <PanelRightClose size={16} aria-hidden="true" />
                    : <PanelRightOpen size={16} aria-hidden="true" />}
                </button>
              )}
            </header>

            <div ref={thread} className="flex-1 overflow-y-auto">
              <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-6 px-4 py-8">
                {!hydrated ? null : restoring ? (
                  <div className="flex flex-1 items-center justify-center">
                    <ChatLoading />
                  </div>
                ) : (
                  <>
                    {messages.length === 0 && !activeId && !switching && (
                      <div className="flex flex-1 items-center justify-center">
                        <ChatWelcome />
                      </div>
                    )}
                    {messages.map((message) => (
                      <div key={message.id} className="flex flex-col gap-3">
                        <ChatMessage
                          id={message.id}
                          role={message.role === 'user' ? 'user' : 'assistant'}
                          parts={toMotetParts(message)}
                          streaming={busy && message.role === 'assistant' && message.id === lastId}
                          processLabels={{ formatDone: formatDoneLabel }}
                          onOpenFile={(part) => {
                            if (!part.url) return
                            openPreview({
                              id: part.url,
                              name: part.filename ?? part.mediaType,
                              mediaType: part.mediaType,
                              url: part.url,
                            })
                          }}
                        />
                      </div>
                    ))}
                  </>
                )}
                {(modelsError || availability?.available.length === 0) && (
                  <p role="alert" className="text-sm text-[var(--mt-status-danger)]">
                    {modelsError ?? 'No model API key is configured. Add one to .env.local and restart the server.'}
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
              {attachmentError && (
                <p role="alert" className="text-sm text-[var(--mt-status-danger)]">{attachmentError}</p>
              )}
              <PromptComposer
                value={input}
                onChange={setInput}
                onSubmit={send}
                onStop={() => stop()}
                isStreaming={busy}
                canSubmit={canSubmit}
                modes={modes}
                onModesChange={(next) => setModes(clampWebMode(next, searchAllowed))}
                disabledModes={{ web: !searchAllowed }}
                models={availability?.available.length === 0 ? [] : MODELS.map((item) => ({
                  ...item,
                  disabled: !isModelEnabled(item.id, availability?.available ?? null),
                }))}
                model={model}
                onModelChange={setModel}
                attachments={attachments.map(({ id, name, mediaType, part }) => ({
                  id,
                  name,
                  mediaType,
                  url: part.url,
                }))}
                onAttach={(files) => void attach(files)}
                onRemoveAttachment={removeAttachment}
                onOpenAttachment={(id) => {
                  const item = attachmentsRef.current.find((pending) => pending.id === id)
                  if (item) openPreview({
                    id: item.part.url,
                    name: item.name,
                    mediaType: item.mediaType,
                    url: item.part.url,
                  })
                }}
                accept={ACCEPT}
                placeholder="Ask anything…"
                className="motet-chat-composer"
              />
            </div>
          </div>
          {previewTabs.length > 0 && previewOpen && (
            <FilePreviewPane
              tabs={previewTabs}
              activeId={activePreviewId}
              onSelect={setActivePreviewId}
              onClose={closePreview}
              renderPreview={renderHostPreview}
              style={{ '--preview-width': `${previewWidth}%` } as CSSProperties}
              className="fixed inset-y-0 right-0 z-30 w-full border-l border-[var(--mt-border-subtle)] shadow-[var(--mt-shadow-popover)] lg:static lg:z-auto lg:w-[var(--preview-width)] lg:shrink-0 lg:shadow-none"
            />
          )}
          {previewTabs.length > 0 && previewOpen && (
            <div
              role="separator"
              aria-orientation="vertical"
              aria-label="Resize file preview"
              aria-valuenow={Math.round(previewWidth)}
              aria-valuemin={MIN_PREVIEW_WIDTH}
              aria-valuemax={MAX_PREVIEW_WIDTH}
              tabIndex={0}
              onPointerDown={startResize}
              onPointerMove={dragResize}
              onPointerUp={endResize}
              onPointerCancel={endResize}
              onKeyDown={keyResize}
              style={{ right: `${previewWidth}%` }}
              className="absolute inset-y-0 z-10 hidden w-2 translate-x-1/2 cursor-col-resize touch-none items-center justify-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--mt-text-secondary)] lg:flex group"
            >
              <span
                aria-hidden="true"
                className="relative h-full w-px bg-[var(--mt-border-subtle)] transition-colors group-hover:bg-[var(--mt-border-strong)] group-focus-visible:bg-[var(--mt-border-strong)] group-active:bg-[var(--mt-border-strong)] [@media(hover:none)]:bg-[var(--mt-border-strong)]"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 top-1/2 h-8 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--mt-text-secondary)] opacity-0 transition-opacity group-hover:opacity-70 group-focus-visible:opacity-70 group-active:opacity-70 [@media(hover:none)]:opacity-70"
                />
              </span>
            </div>
          )}
        </div>
      </div>
    </MotetProvider>
  )
}
