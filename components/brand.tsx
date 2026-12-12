import { MotetChatMark } from './motet-chat-mark'

/** The Motet Chat mark in the header. Decorative: the adjacent h1 names the app. */
export function BrandLogo() {
  return (
    <MotetChatMark size={20} className="shrink-0 text-[var(--mt-text-primary)]" />
  )
}
