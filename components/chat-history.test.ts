import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { ChatHistory, type ChatHistoryProps } from './chat-history'
import type { ChatSummary } from '../lib/history'

const chats: ChatSummary[] = [
  // Today
  { id: 'c1', title: 'First topic', createdAt: 1, updatedAt: Date.now(), messageCount: 2 },
  // Older
  { id: 'c2', title: 'Second topic', createdAt: 3, updatedAt: 4, messageCount: 1 },
]

const props: ChatHistoryProps = {
  chats,
  activeId: 'c1',
  theme: 'obsidian',
  onNew: () => {},
  onSelect: () => {},
  onDelete: () => {},
  onToggleTheme: () => {},
}
const html = renderToStaticMarkup(createElement(ChatHistory, props))

describe('ChatHistory', () => {
  it('renders the new-chat button and titles, without the old Recent heading or counts', () => {
    expect(html).toContain('New chat')
    expect(html).toContain('First topic')
    expect(html).toContain('Second topic')
    expect(html).not.toContain('Recent')
    expect(html).not.toContain('2 messages')
  })

  it('groups conversations under date labels in order, hiding empty groups', () => {
    expect(html).toContain('Today')
    expect(html.indexOf('Today')).toBeLessThan(html.indexOf('First topic'))
    expect(html.indexOf('First topic')).toBeLessThan(html.indexOf('Older'))
    expect(html.indexOf('Older')).toBeLessThan(html.indexOf('Second topic'))
    expect(html).not.toContain('Previous 7 days')
  })

  it('marks only the active conversation', () => {
    expect(html.match(/aria-current="true"/g)).toHaveLength(1)
  })

  it('gives each conversation a labelled delete button', () => {
    expect(html).toContain('aria-label="Delete First topic"')
    expect(html).toContain('aria-label="Delete Second topic"')
  })

  it('keeps delete reachable on hover, keyboard focus and touch screens', () => {
    expect(html).toContain('group-hover:opacity-100')
    expect(html).toContain('group-has-[:focus-visible]:opacity-100')
    expect(html).toContain('[@media(hover:none)]:opacity-100')
  })

  it('keeps delete in the tab order while giving titles the full row at rest', () => {
    const deleteTag = html.match(/<button[^>]*aria-label="Delete First topic"[^>]*>/)?.[0]
    expect(deleteTag).toMatch(/class="[^"]*\babsolute\b[^"]*"/)
    expect(deleteTag).toContain('opacity-0')
    expect(deleteTag).not.toMatch(/\bhidden\b/)
    const rowTag = html.match(/<li[^>]*>/)?.[0]
    expect(rowTag).toMatch(/\brelative\b/)
    const selectTag = html.match(/<button[^>]*aria-current="true"[^>]*>/)?.[0]
    expect(selectTag).toContain('group-hover:pr-9')
    expect(selectTag).toContain('group-has-[:focus-visible]:pr-9')
    expect(selectTag).toContain('[@media(hover:none)]:pr-9')
  })

  it('shows a visible focus ring on sidebar controls', () => {
    expect(html).not.toContain('outline-none')
    expect(html).toContain('focus-visible:outline-[var(--mt-text-secondary)]')
    expect(html.match(/focus-visible:outline-2/g)).toHaveLength(6)
  })

  it('shows the pointer cursor on every interactive sidebar control', () => {
    expect(html.match(/cursor-pointer/g)).toHaveLength(6)
  })

  it('uses an AA-contrast token for group labels and the footer subtitle', () => {
    const groupHeading = html.match(/<h2[^>]*>/)?.[0]
    expect(groupHeading).toContain('--mt-text-secondary')
    expect(groupHeading).not.toContain('--mt-text-tertiary')
    const subtitle = html.match(/<p[^>]*font-mono[^>]*>/)?.[0]
    expect(subtitle).toContain('--mt-text-secondary')
    expect(subtitle).not.toContain('--mt-text-tertiary')
  })

  it('truncates long titles on one line', () => {
    const long = '长'.repeat(200)
    const out = renderToStaticMarkup(
      createElement(ChatHistory, { ...props, chats: [{ ...chats[0], title: long }] }),
    )
    expect(out).toMatch(new RegExp(`class="[^"]*\\btruncate\\b[^"]*">${long}<`))
    const selectTag = out.match(/<button[^>]*aria-current="true"[^>]*>/)?.[0]
    expect(selectTag).toMatch(/\bmin-w-0\b/)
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

describe('ChatHistory footer', () => {
  it('shows the footer card with a theme toggle labelled for the next theme', () => {
    expect(html).toContain('Motet Chat')
    expect(html).toContain('Local history')
    expect(html).toContain('d="M8 3h16')
    expect(html).not.toContain('DeepSeek ·')
    expect(html).toContain('aria-label="Switch to light theme"')
    const paper = renderToStaticMarkup(createElement(ChatHistory, { ...props, theme: 'paper' }))
    expect(paper).toContain('aria-label="Switch to dark theme"')
  })

  it.each<[string, Partial<ChatHistoryProps>]>([
    ['loading', { loading: true }],
    ['empty', { chats: [] }],
    ['error', { error: 'Could not load history' }],
  ])('keeps the footer and theme toggle in the %s state', (_, extra) => {
    const out = renderToStaticMarkup(createElement(ChatHistory, { ...props, ...extra }))
    expect(out).toContain('Local history')
    expect(out).toContain('aria-label="Switch to light theme"')
  })
})

describe('ChatHistory active highlight', () => {
  it('visually highlights only the active conversation', () => {
    expect(html).toContain('--mt-bg-active')
    expect(html.match(/--mt-bg-active/g)).toHaveLength(1)
  })
})
