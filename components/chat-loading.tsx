import { Loader2 } from 'lucide-react'

/** Bare spinner + shimmer, matching the library's running-state header. Purely visual. */
export function ChatLoading() {
  return (
    <div
      role="status"
      aria-live="polite"
      className="inline-flex items-center gap-2 text-[13px] text-[var(--mt-text-secondary)]"
    >
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden="true" />
      <span className="motet-text-shimmer">Loading conversation…</span>
    </div>
  )
}
