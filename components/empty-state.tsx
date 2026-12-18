import { MotetChatMark } from './motet-chat-mark'

/** The welcome block shown for a new conversation. Purely visual: no state or actions. */
export function ChatWelcome() {
  return (
    <div className="motet-chat-welcome motet-animate-fade-in relative mx-auto flex w-full max-w-lg flex-col items-center px-4 text-center">
      <div className="flex items-center justify-center gap-3">
        <MotetChatMark size={44} className="shrink-0 text-[var(--mt-text-primary)]" />
        <h2 className="text-2xl font-semibold tracking-tight text-[var(--mt-text-primary)]">
          How can I help you today?
        </h2>
      </div>
      <p className="mt-3 max-w-md text-sm leading-relaxed text-[var(--mt-text-tertiary)]">
        Choose a model below to get started. Use Think for deeper reasoning, or Search for fresh
        answers from the web.
      </p>
    </div>
  )
}
