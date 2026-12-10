import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatWelcome } from './empty-state'

const html = renderToStaticMarkup(createElement(ChatWelcome))

describe('ChatWelcome', () => {
  it('renders the welcome heading, subtitle and hint with a mark', () => {
    expect(html).toContain('<h2')
    expect(html).toContain('How can I help you today?')
    expect(html).toContain(
      'Chat with DeepSeek. Use Think for deeper reasoning, or Search for fresh answers from the web.',
    )
  })

  it('is purely visual, with no interactive elements', () => {
    expect(html).not.toMatch(/<button|<a\s|onclick|onSelect/)
  })

  it('uses theme tokens rather than hardcoded colors', () => {
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|\b(white|black)\b/)
    expect(html).toContain('--mt-text-primary')
    expect(html).toContain('--mt-border-')
  })
})
