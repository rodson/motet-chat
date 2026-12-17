// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import type { PreviewFile } from 'motet-ui'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { parseOfficeFile } = vi.hoisted(() => ({ parseOfficeFile: vi.fn() }))

vi.mock('@/components/pdf-preview', () => ({
  PdfPreviewBody: () => <div data-testid="pdf-body" />,
}))

vi.mock('@/lib/office-preview', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/office-preview')>(),
  parseOfficeFile,
}))

import { renderHostPreview } from './office-preview'

const file = (url: string, name = 'a.xlsx'): PreviewFile => ({
  id: url,
  name,
  mediaType: 'application/octet-stream',
  url,
})

const renderBody = (f: PreviewFile) => render(<>{renderHostPreview(f, 'unsupported')}</>)

beforeEach(() => parseOfficeFile.mockReset())

describe('renderHostPreview', () => {
  it('only takes over unsupported kinds with a supported Office extension', () => {
    expect(renderHostPreview(file('data:application/pdf;base64,AAAA', 'a.pdf'), 'pdf')).not.toBeNull()
    expect(renderHostPreview(file('data:application/pdf;base64,AAAA', 'a.xlsx'), 'pdf')).not.toBeNull()
    expect(renderHostPreview(file('data:application/octet-stream;base64,AAAA', 'a.ppt'), 'unsupported')).toBeNull()
    expect(renderHostPreview(file('data:application/octet-stream;base64,AAAA', 'a.doc'), 'unsupported')).toBeNull()
    expect(renderHostPreview(file('data:application/octet-stream;base64,BBBB', 'a.xlsx'), 'unsupported')).not.toBeNull()
    expect(renderHostPreview(file('data:image/png;base64,AAAA', 'a.png'), 'image')).toBeNull()
    expect(renderHostPreview(file('data:text/plain;base64,AAAA', 'a.txt'), 'text')).toBeNull()
  })
})

describe('OfficePreviewBody', () => {
  it('shows a loading status while parsing', async () => {
    let finish: (preview: unknown) => void = () => {}
    parseOfficeFile.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    renderBody(file('data:application/octet-stream;base64,bG9hZGluZw=='))
    expect(screen.getByRole('status')).toHaveTextContent('Loading preview…')
    finish({ type: 'text', sections: [], truncated: false })
    await waitFor(() => expect(parseOfficeFile).toHaveBeenCalledTimes(1))
  })

  it('renders every sheet as a table with a truncation note', async () => {
    parseOfficeFile.mockResolvedValue({
      type: 'sheets',
      sheets: [
        { name: 'Scores', rows: [['Name', 'Score'], ['Ada', '10']], truncated: false },
        { name: 'Wide', rows: [['C0']], truncated: true },
      ],
      truncated: true,
    })
    renderBody(file('data:application/octet-stream;base64,c2hlZXRz'))
    expect(await screen.findByText('Ada')).toBeInTheDocument()
    expect(screen.getByText('Scores')).toBeInTheDocument()
    expect(screen.getByText('Wide')).toBeInTheDocument()
    expect(screen.getAllByRole('table')).toHaveLength(2)
    expect(screen.getByText('Preview truncated.')).toBeInTheDocument()
  })

  it('renders labelled text sections', async () => {
    parseOfficeFile.mockResolvedValue({
      type: 'text',
      sections: [{ label: 'Slide 1', text: 'Hello from the deck' }],
      truncated: false,
    })
    renderBody(file('data:application/octet-stream;base64,dGV4dA==', 'deck.pptx'))
    expect(await screen.findByText('Hello from the deck')).toBeInTheDocument()
    expect(screen.getByText('Slide 1')).toBeInTheDocument()
  })

  it('shows a readable error when parsing fails', async () => {
    // `load()` turns a failed parse into null; resolving null here reaches the
    // same error branch without jsdom/Vitest reporting a handled rejection.
    parseOfficeFile.mockResolvedValue(null as never)
    renderBody(file('data:application/octet-stream;base64,ZXJyb3I='))
    await expect(screen.findByRole('alert')).resolves.toHaveTextContent('Could not preview this file.')
  })

  it('parses a data URL only once across re-renders and tab switches', async () => {
    parseOfficeFile.mockResolvedValue({
      type: 'text',
      sections: [{ label: 'Document', text: 'Cached content' }],
      truncated: false,
    })
    const cached = file('data:application/octet-stream;base64,Y2FjaGVk')
    const first = renderBody(cached)
    expect(await screen.findByText('Cached content')).toBeInTheDocument()
    first.unmount()
    renderBody(cached)
    await waitFor(() => expect(parseOfficeFile).toHaveBeenCalledTimes(1))
    expect(await screen.findByText('Cached content')).toBeInTheDocument()
  })

  it('does not re-parse during a streaming-style re-render', async () => {
    parseOfficeFile.mockResolvedValue({
      type: 'text',
      sections: [{ label: 'Document', text: 'Stable content' }],
      truncated: false,
    })
    const stable = file('data:application/octet-stream;base64,c3RyZWFt')
    const { rerender } = render(<>{renderHostPreview(stable, 'unsupported')}</>)
    expect(await screen.findByText('Stable content')).toBeInTheDocument()
    rerender(<>{renderHostPreview(stable, 'unsupported')}</>)
    expect(screen.getByText('Stable content')).toBeInTheDocument()
    expect(parseOfficeFile).toHaveBeenCalledTimes(1)
  })
})
