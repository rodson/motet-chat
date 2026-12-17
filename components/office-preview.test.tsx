// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import type { PreviewFile } from 'motet-ui'
import { describe, expect, it, vi } from 'vitest'

vi.mock('@/components/pdf-preview', () => ({
  PdfPreviewBody: () => <div data-testid="pdf-body" />,
}))

import { renderHostPreview } from './office-preview'

const file = (url: string, name = 'a.xlsx'): PreviewFile => ({
  id: url,
  name,
  mediaType: 'application/octet-stream',
  url,
})

const renderBody = (f: PreviewFile) => render(<>{renderHostPreview(f, 'unsupported')}</>)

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

  it('shows an unsupported-preview hint instead of offering a download', () => {
    renderBody(file('data:application/octet-stream;base64,YWJj', 'a.xlsx'))
    expect(screen.getByText('a.xlsx')).toBeInTheDocument()
    expect(screen.getByText('Preview not supported.')).toBeInTheDocument()
    expect(screen.getByText(/\d+ (B|KB|MB)/)).toBeInTheDocument()
    expect(screen.queryByRole('link')).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('table')).toBeNull()
  })

  it('names the file in the hint for every supported extension', () => {
    for (const name of ['成绩表.xls', 'notes.docx', 'deck.PPTX']) {
      const { unmount } = renderBody(file('data:application/octet-stream;base64,YWJj', name))
      expect(screen.getByText(name)).toBeInTheDocument()
      expect(screen.getByText('Preview not supported.')).toBeInTheDocument()
      unmount()
    }
  })
})
