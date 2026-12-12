import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MotetChatMark } from './motet-chat-mark'

const html = renderToStaticMarkup(createElement(MotetChatMark, { size: 20 }))

describe('MotetChatMark', () => {
  it('draws the bubble and the four folded-ribbon panels on the favicon grid', () => {
    expect(html).toContain('viewBox="0 0 32 32"')
    expect(html).toContain('width="20"')
    expect(html).toContain('height="20"')
    expect(html).toContain('d="M8 3h16')
    expect(html.match(/<path[^>]*d="M(4|10|16|22) /g)).toHaveLength(4)
  })

  it('stays monochrome and theme-aware, like motet-ui marks', () => {
    expect(html).toContain('fill="currentColor"')
    expect(html).toContain('fill="var(--mt-bg-canvas)"')
    expect(html).toContain('fill-opacity="0.4"')
    expect(html).toContain('fill-opacity="0.7"')
    expect(html).toContain('aria-hidden="true"')
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(/)
  })
})
