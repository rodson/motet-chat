import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { BrandLogo } from './brand'

const html = renderToStaticMarkup(createElement(BrandLogo))

describe('BrandLogo', () => {
  it('renders the Motet Chat mark as a decorative, sized logo', () => {
    expect(html).toContain('d="M8 3h16')
    expect(html).toContain('viewBox="0 0 32 32"')
    expect(html).toContain('<svg')
    expect(html).toContain('width="20"')
    expect(html).toContain('height="20"')
    expect(html).toContain('aria-hidden="true"')
  })

  it('uses the theme text color with no border frame or interactive elements', () => {
    expect(html).toContain('--mt-text-primary')
    expect(html).not.toContain('--mt-border-')
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|\b(white|black)\b/)
    expect(html).not.toMatch(/<button|<a\s|role="button"|tabindex/)
  })
})
