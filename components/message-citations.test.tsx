// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import type { UIMessage } from 'ai'
import { describe, expect, it } from 'vitest'
import { MessageCitations } from './message-citations'

const parts = (values: unknown[]): UIMessage['parts'] => values as unknown as UIMessage['parts']
const source = (sourceId: string, url: string, title?: string) => ({ type: 'source-url', sourceId, url, title })

describe('MessageCitations', () => {
  it('renders nothing when the turn has no sources', () => {
    const { container } = render(<MessageCitations parts={parts([])} />)
    expect(container).toBeEmptyDOMElement()
  })

  it('deduplicates by source id, falls back to the url as title and opens links safely', () => {
    render(
      <MessageCitations
        parts={parts([
          source('s1', 'https://example.com/a', 'A'),
          source('s1', 'https://example.com/a', 'A again'),
          source('s2', 'https://example.com/b'),
        ])}
      />,
    )
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.textContent)).toEqual(['A', 'https://example.com/b'])
    for (const link of links) {
      expect(link).toHaveAttribute('target', '_blank')
      expect(link).toHaveAttribute('rel', 'noreferrer noopener')
    }
    expect(screen.getByRole('region', { name: 'Sources' })).toBeInTheDocument()
  })

  it('falls back to the url when the source id is empty', () => {
    render(
      <MessageCitations
        parts={parts([
          source('', 'https://example.com/a', 'A'),
          source('', 'https://example.com/b', 'B'),
        ])}
      />,
    )
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['A', 'B'])
  })

  it('strips only the ws_call_id fragment and skips unsafe or relative urls', () => {
    render(
      <MessageCitations
        parts={parts([
          source('s1', 'https://x.test/p#ws_call_id=call_1', 'Page'),
          source('s2', 'https://x.test/q#top', 'Anchor'),
          source('s3', 'javascript:alert(1)', 'Bad'),
          source('s4', '/relative', 'Relative'),
        ])}
      />,
    )
    const links = screen.getAllByRole('link')
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['https://x.test/p', 'https://x.test/q#top'])
    expect(screen.queryByText('Bad')).toBeNull()
    expect(screen.queryByText('Relative')).toBeNull()
  })
})
