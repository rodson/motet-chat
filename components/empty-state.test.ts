import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatWelcome } from './empty-state'

const html = renderToStaticMarkup(createElement(ChatWelcome))

describe('ChatWelcome', () => {
  it('fades in when a new conversation mounts', () => {
    expect(html).toContain('motet-animate-fade-in')
  })

  it('renders the welcome heading and subtitle', () => {
    expect(html).toContain('<h2')
    expect(html).toContain('How can I help you today?')
    expect(html).toContain(
      'Choose a model below to get started. Use Think for deeper reasoning, or Search for fresh answers from the web.',
    )
  })

  it('renders a larger logo mark on the same line as the heading', () => {
    expect(html).toContain('<svg')
    expect(html).toContain('d="M8 3h16')
    expect(html).toContain('width="44"')
    expect(html).toContain('height="44"')
    expect(html).toMatch(/<\/svg>\s*<h2/)
    expect(html).toContain('items-center justify-center gap-3')
    expect(html).not.toContain('--mt-border-')
  })

  it('is purely visual, with no interactive elements', () => {
    expect(html).not.toMatch(/<button|<a\s|onclick|onSelect/)
  })

  it('uses theme tokens rather than hardcoded colors', () => {
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|\b(white|black)\b/)
    expect(html).toContain('--mt-text-primary')
  })
})
