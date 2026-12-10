'use client'

import { useChat } from '@ai-sdk/react'
import {
  ChatMessage,
  ModelSelector,
  MotetProvider,
  PromptComposer,
  SegmentedControl,
  type ComposerModes,
} from 'motet-ui'
import { useEffect, useRef, useState } from 'react'
import { ChatWelcome } from '@/components/empty-state'
import { BrandLogo } from '@/components/brand'
import { MODELS, toMotetParts } from '@/lib/chat'
import { parseTheme, STORAGE_KEY, type MotetTheme } from '@/lib/theme'

export function Chat() {
  const { messages, sendMessage, status, stop, error } = useChat()
  const [input, setInput] = useState('')
  const [model, setModel] = useState(MODELS[0].id)
  // Server HTML is always Obsidian; read the stored theme after hydration so
  // React never patches an attribute mismatch.
  const [theme, setTheme] = useState<MotetTheme>('obsidian')
  const [modes, setModes] = useState<ComposerModes>({ deepSearch: false, think: true, web: false })
  const thread = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setTheme(parseTheme(localStorage.getItem(STORAGE_KEY)))
  }, [])

  const changeTheme = (next: MotetTheme) => {
    localStorage.setItem(STORAGE_KEY, next)
    setTheme(next)
  }

  const busy = status === 'submitted' || status === 'streaming'
  const lastId = messages.at(-1)?.id
  // Search mode uses V4 Pro on the Responses API (see the route), so show the
  // model that actually answered.
  const effectiveModel = modes.web ? 'deepseek-v4-pro' : model
  const modelName = MODELS.find((m) => m.id === effectiveModel)?.name

  // Only the thread scrolls, never the page.
  useEffect(() => {
    const el = thread.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  const send = () => {
    const text = input.trim()
    if (!text || busy) return
    void sendMessage({ text }, { body: { model, think: modes.think, web: modes.web } })
    setInput('')
  }

  return (
    <MotetProvider theme={theme} className="flex h-dvh flex-col bg-[var(--mt-bg-canvas)]">
      <header className="flex items-center justify-between gap-3 border-b border-[var(--mt-border-subtle)] px-4 py-2.5">
        <div className="flex items-center gap-2.5">
          <BrandLogo />
          <h1 className="text-sm font-semibold text-[var(--mt-text-primary)]">Motet Chat</h1>
          <SegmentedControl<MotetTheme>
            size="xs"
            aria-label="Theme"
            value={theme}
            onChange={changeTheme}
            options={[
              { value: 'obsidian', label: 'Dark' },
              { value: 'paper', label: 'Light' },
            ]}
          />
        </div>
        <ModelSelector models={MODELS} value={model} onChange={setModel} align="right" compact />
      </header>

      <div ref={thread} className="flex-1 overflow-y-auto">
        <div className="mx-auto flex min-h-full max-w-2xl flex-col gap-6 px-4 py-8">
          {messages.length === 0 && (
            <div className="flex flex-1 items-center justify-center">
              <ChatWelcome />
            </div>
          )}
          {messages.map((message) => (
            <ChatMessage
              key={message.id}
              id={message.id}
              role={message.role === 'user' ? 'user' : 'assistant'}
              parts={toMotetParts(message)}
              modelName={message.role === 'assistant' ? modelName : undefined}
              streaming={busy && message.role === 'assistant' && message.id === lastId}
            />
          ))}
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
          modes={modes}
          onModesChange={setModes}
          placeholder="Ask anything…"
          className="motet-chat-composer"
        />
      </div>
    </MotetProvider>
  )
}
