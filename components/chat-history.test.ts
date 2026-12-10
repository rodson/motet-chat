import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatHistory, type ChatHistoryProps } from './chat-history'
import type { ChatSummary } from '../lib/history'

const chats: ChatSummary[] = [
  { id: 'c1', title: 'First topic', createdAt: 1, updatedAt: 2, messageCount: 2 },
  { id: 'c2', title: 'Second topic', createdAt: 3, updatedAt: 4, messageCount: 1 },
]

const props: ChatHistoryProps = {
  chats,
  activeId: 'c1',
  onNew: () => {},
  onSelect: () => {},
  onDelete: () => {},
}
const html = renderToStaticMarkup(createElement(ChatHistory, props))

describe('ChatHistory', () => {
  it('renders the new-chat button, heading, titles and message counts', () => {
    expect(html).toContain('New chat')
    expect(html).toContain('Recent')
    expect(html).toContain('First topic')
    expect(html).toContain('Second topic')
    expect(html).toContain('2 messages')
  })

  it('marks only the active conversation', () => {
    expect(html.match(/aria-current="true"/g)).toHaveLength(1)
  })

  it('gives each conversation a labelled delete button', () => {
    expect(html).toContain('aria-label="Delete First topic"')
    expect(html).toContain('aria-label="Delete Second topic"')
  })

  it('shows the empty, loading and error states', () => {
    expect(renderToStaticMarkup(createElement(ChatHistory, { ...props, chats: [] }))).toContain(
      'No conversations yet',
    )
    expect(renderToStaticMarkup(createElement(ChatHistory, { ...props, loading: true }))).toContain(
      'Loading…',
    )
    const errorHtml = renderToStaticMarkup(
      createElement(ChatHistory, { ...props, error: 'Could not load history' }),
    )
    expect(errorHtml).toContain('role="alert"')
    expect(errorHtml).toContain('Could not load history')
  })

  it('uses theme tokens rather than hardcoded colors', () => {
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|\b(white|black)\b/)
    expect(html).toContain('--mt-text-primary')
  })
})

describe('ChatHistory active highlight', () => {
  it('visually highlights only the active conversation', () => {
    expect(html).toContain('--mt-bg-active')
    expect(html.match(/--mt-bg-active/g)).toHaveLength(1)
  })
})
