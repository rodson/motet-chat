import { MotetMark } from 'motet-ui'

/** The welcome block shown for a new conversation. Purely visual: no state or actions. */
export function ChatWelcome() {
  return (
    <div className="motet-chat-welcome relative mx-auto flex w-full max-w-lg flex-col items-center px-4 text-center">
      <MotetMark size={32} className="text-[var(--mt-text-primary)]" />

      <h2 className="mt-6 text-2xl font-semibold tracking-tight text-[var(--mt-text-primary)]">
        How can I help you today?
      </h2>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--mt-text-tertiary)]">
        Choose a model below to get started. Use Think for deeper reasoning, or Search for fresh
        answers from the web.
      </p>
    </div>
  )
}
