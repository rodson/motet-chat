import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ProcessStep } from 'motet-ui'
import { MarkdownBody, renderMarkdown, renderStepDetail } from './markdown'

// The linked library's icons load a second React copy under Node SSR; check the
// CodeBlock boundary without rendering its icons.
vi.mock('motet-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('motet-ui')>()),
  CodeBlock: ({ code, language, className }: { code: string; language: string; className?: string }) => (
    <div data-testid="code-block" data-language={language} className={className}>
      {code}
    </div>
  ),
}))

const html = (node: React.ReactNode) => renderToStaticMarkup(<>{node}</>)

describe('MarkdownBody', () => {
  it('renders headings, bold, a list and a GFM table', () => {
    const out = html(
      <MarkdownBody text={'## Title\n\n**bold** and - one\n- two\n\n| a | b |\n| - | - |\n| 1 | 2 |'} />,
    )
    expect(out).toContain('<h2')
    expect(out).toContain('<strong>bold</strong>')
    expect(out).toContain('<li')
    expect(out).toContain('<table>')
    expect(out).toContain('class="prose markdown"')
  })

  it('hands a fenced block to CodeBlock with its language', () => {
    const out = html(<MarkdownBody text={'```ts\nconst a = 1\n```'} />)
    expect(out).toContain('data-testid="code-block"')
    expect(out).toContain('data-language="ts"')
    expect(out).toContain('const a = 1')
    expect(out).toContain('not-prose')
    expect(out).not.toContain('language-ts')
  })

  it('leaves raw HTML as text', () => {
    const out = html(<MarkdownBody text={'<script>alert(1)</script>'} />)
    expect(out).not.toContain('<script>')
    expect(out).toContain('&lt;script&gt;')
  })

  it('opens links in a new tab, safely', () => {
    const out = html(<MarkdownBody text={'[docs](https://example.com/docs)'} />)
    expect(out).toContain('href="https://example.com/docs"')
    expect(out).toContain('target="_blank"')
    expect(out).toContain('rel="noreferrer noopener"')
  })

  it('keeps relative, mailto and uppercase-scheme links navigable', () => {
    for (const [text, href, external] of [
      ['[rel](/docs)', 'href="/docs"', false],
      ['[mail](mailto:a@example.com)', 'href="mailto:a@example.com"', false],
      ['[upper](HTTPS://EXAMPLE.COM)', 'href="HTTPS://EXAMPLE.COM"', true],
    ] as const) {
      const out = html(<MarkdownBody text={text} />)
      expect(out, text).toContain(href)
      expect(out.includes('target="_blank"'), text).toBe(external)
      expect(out.includes('rel="noreferrer noopener"'), text).toBe(external)
    }
  })

  it('leaves a neutralised javascript: link inert', () => {
    const out = html(<MarkdownBody text={'[bad](javascript:alert(1))'} />)
    expect(out).not.toContain('javascript:')
    expect(out).not.toContain('target="_blank"')
  })

  it('parses a partially streamed answer', () => {
    const out = html(<MarkdownBody text={'## Half\n\n```ts\nconst a ='} />)
    expect(out).toContain('<h2')
    expect(out).toContain('data-language="ts"')
    expect(out).toContain('const a =')
  })

  it('adds the step tone class', () => {
    expect(html(<MarkdownBody text="x" tone="step" />)).toContain('prose markdown markdown-step')
    expect(html(<MarkdownBody text="x" />)).not.toContain('markdown-step')
  })
})

describe('renderMarkdown', () => {
  it('renders a ChatMessage text part', () => {
    expect(html(renderMarkdown({ type: 'text', text: '# Answer' }))).toContain('<h1')
  })
})

describe('renderStepDetail', () => {
  it('renders a thinking body as step-toned Markdown', () => {
    const step: ProcessStep = { id: 'a', kind: 'thinking', label: 'Thought: x', detail: '- one\n- two' }
    const out = html(renderStepDetail(step))
    expect(out).toContain('markdown-step')
    expect(out).toContain('<li')
  })

  it('returns null for a step without detail', () => {
    expect(renderStepDetail({ id: 'b', kind: 'search', label: 'Searched the web: x' })).toBeNull()
  })

  it('returns null for a tool body, so its JSON stays verbatim', () => {
    const step: ProcessStep = { id: 'c', kind: 'tool', label: 'Ran lookup', detail: '{\n  "ok": true\n}' }
    expect(renderStepDetail(step)).toBeNull()
  })
})
