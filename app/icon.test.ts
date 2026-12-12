import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { MotetChatMark } from '../components/motet-chat-mark'

const svg = readFileSync(new URL('./icon.svg', import.meta.url), 'utf8')

describe('app/icon.svg', () => {
  it('is a self-contained 32x32 SVG with a chat-bubble silhouette', () => {
    expect(svg).toContain('<svg')
    expect(svg).toContain('viewBox="0 0 32 32"')
    // Rounded bubble with a tail extending below the body.
    expect(svg).toMatch(/<path[^>]*d="M8 3h16[^>]*fill="#111111"/)
    expect(svg).toContain('xmlns="http://www.w3.org/2000/svg"')
    expect(svg).not.toMatch(/<image|<use|<script|href=/)
  })

  it('carries the four folded-ribbon panels of motet-ui MotetMark, in white', () => {
    const panels = svg.match(/<path[^>]*d="M(4|10|16|22) /g) ?? []
    expect(panels).toHaveLength(4)
    expect(svg).toContain('fill="#FFFFFF"')
    expect(svg).toContain('fill-opacity="0.4"')
    expect(svg).toContain('fill-opacity="0.7"')
  })

  it('shares its exact geometry with the mark used across the page', () => {
    const paths = (markup: string) =>
      [...markup.matchAll(/<path[^>]*d="([^"]+)"/g)].map((match) => match[1])
    expect(paths(svg)).toEqual(paths(renderToStaticMarkup(createElement(MotetChatMark))))
  })
})
