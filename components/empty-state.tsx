import { Kbd, MotetMark } from 'motet-ui'

/** The welcome block shown for a new conversation. Purely visual: no state or actions. */
export function ChatWelcome() {
  return (
    <div className="motet-chat-welcome relative mx-auto flex w-full max-w-lg flex-col items-center px-4 text-center">
      <div className="relative flex h-14 w-14 items-center justify-center rounded-full border border-[var(--mt-border-default)] bg-[var(--mt-bg-surface)] text-[var(--mt-text-primary)]">
        <MotetMark />
      </div>

      <h2 className="mt-6 text-2xl font-semibold tracking-tight text-[var(--mt-text-primary)]">
        How can I help you today?
      </h2>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--mt-text-tertiary)]">
        Chat with DeepSeek. Use Think for deeper reasoning, or Search for fresh answers from the
        web.
      </p>
    </div>
  )
}
