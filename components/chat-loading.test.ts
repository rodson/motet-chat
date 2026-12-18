import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatLoading } from './chat-loading'

const html = renderToStaticMarkup(createElement(ChatLoading))

describe('ChatLoading', () => {
  it('announces the loading state with a readable label', () => {
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('Loading conversation…')
  })

  it('uses the library spinner and thinking shimmer on a bare surface', () => {
    expect(html).not.toContain('rounded-full')
    expect(html).not.toContain('border-[var(--mt-border-subtle)]')
    expect(html).not.toContain('bg-[var(--mt-bg-subtle)]')
    expect(html).toContain('text-[13px]')
    expect(html).toContain('animate-spin')
    expect(html).toContain('motet-text-shimmer')
    expect(html).toContain('aria-hidden="true"')
    expect(html).not.toContain('animate-pulse')
    expect(html).not.toContain('width="28"')
  })

  it('is purely visual and uses theme tokens', () => {
    expect(html).not.toMatch(/<button|<a\s|onclick|onSelect/)
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|\b(white|black)\b/)
    expect(html).toContain('--mt-text-secondary')
  })
})
