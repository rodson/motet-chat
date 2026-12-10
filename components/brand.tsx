import { MotetMark } from 'motet-ui'

/** The Motet logo in the header. Decorative: the adjacent h1 names the app. */
export function BrandLogo() {
  return (
    <MotetMark size={20} className="shrink-0 text-[var(--mt-text-primary)]" />
  )
}
