// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react'
import type { PreviewFile } from 'motet-ui'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MAX_PDF_PAGES, MAX_PDF_PIXELS, fitPageScale } from '@/lib/pdf-preview'

const { getDocument, viewportScales, renderCalls, cancelCalls } = vi.hoisted(() => ({
  getDocument: vi.fn(),
  viewportScales: [] as number[],
  renderCalls: [] as number[],
  cancelCalls: [] as number[],
}))

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument,
}))

import { PdfPreviewBody } from './pdf-preview'

let resize: (width: number) => void = () => {}
let intersect: (index: number) => Promise<void> = async () => {}

const file = (url: string): PreviewFile => ({
  id: url,
  name: 'carton.pdf',
  mediaType: 'application/pdf',
  url,
})

function fakeDocument(numPages: number, unit = 1) {
  return {
    numPages,
    getPage: async (number: number) => ({
      view: [0, 0, 600, 800],
      getViewport: ({ scale }: { scale: number }) => {
        viewportScales.push(scale)
        return { width: 600 * unit * scale, height: 800 * unit * scale }
      },
      render: () => {
        renderCalls.push(number)
        return { promise: Promise.resolve(), cancel: () => cancelCalls.push(number) }
      },
    }),
    destroy: vi.fn(async () => {}),
  }
}

beforeEach(() => {
  getDocument.mockReset()
  viewportScales.length = 0
  renderCalls.length = 0
  cancelCalls.length = 0
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({}) as never)
  Element.prototype.getBoundingClientRect = vi.fn(() => ({ width: 600, height: 800 }) as DOMRect)
  const observers: { callback: IntersectionObserverCallback }[] = []
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) {
      resize = (width: number) => { callback([{ contentRect: { width, height: 800 } }] as unknown as ResizeObserverEntry[], {} as ResizeObserver) }
    }
    observe() {}
    disconnect() {}
  })
  vi.stubGlobal('IntersectionObserver', class {
    constructor(callback: IntersectionObserverCallback) { observers.push({ callback }) }
    observe() {}
    disconnect() {}
  })
  intersect = async (index: number) => {
    await waitFor(() => expect(observers.length).toBeGreaterThan(index))
    observers[index].callback([{ isIntersecting: true }] as unknown as IntersectionObserverEntry[], {} as IntersectionObserver)
  }
})

afterEach(() => vi.unstubAllGlobals())

describe('PdfPreviewBody', () => {
  it('shows a loading status while the document opens', async () => {
    let finish: (doc: unknown) => void = () => {}
    getDocument.mockReturnValue({ promise: new Promise((resolve) => { finish = resolve }) })
    render(<PdfPreviewBody file={file('data:application/pdf;base64,bG9hZGluZw==')} />)
    expect(screen.getByRole('status')).toHaveTextContent('Loading preview…')
    finish(fakeDocument(1))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(getDocument).toHaveBeenCalledTimes(1)
  })

  it('renders each page at the fitted scale and follows a pane resize', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve(fakeDocument(2)) })
    const { container } = render(<PdfPreviewBody file={file('data:application/pdf;base64,dHdv')} />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(2))
    await intersect(0)
    await intersect(1)
    await waitFor(() => expect(renderCalls.length).toBe(2))
    expect(viewportScales).toContain(fitPageScale({ width: 600, height: 800 }, 600))

    resize(300)
    await waitFor(() => expect(viewportScales).toContain(fitPageScale({ width: 600, height: 800 }, 300)))
    expect(container.querySelector('canvas')).toHaveAttribute('width', '300')
  })

  it('cancels the previous render task when the pane width changes', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve(fakeDocument(1)) })
    render(<PdfPreviewBody file={file('data:application/pdf;base64,Y2FuY2Vs')} />)
    await intersect(0)
    await waitFor(() => expect(renderCalls).toEqual([1]))
    resize(300)
    await waitFor(() => expect(cancelCalls).toContain(1))
  })

  it('bounds canvas pixels when pdf.js applies /UserUnit', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve(fakeDocument(1, 10)) })
    const { container } = render(<PdfPreviewBody file={file('data:application/pdf;base64,dXNlcnVuaXQ=')} />)
    await intersect(0)
    await waitFor(() => expect(renderCalls).toEqual([1]))
    const canvas = container.querySelector('canvas') as HTMLCanvasElement
    expect(Number(canvas.width) * Number(canvas.height)).toBeLessThanOrEqual(MAX_PDF_PIXELS)
  })

  it('does not reopen a cached document on unmount and remount', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve(fakeDocument(1)) })
    const cached = file('data:application/pdf;base64,cmVtb3VudA==')
    const first = render(<PdfPreviewBody file={cached} />)
    await waitFor(() => expect(first.container.querySelectorAll('canvas')).toHaveLength(1))
    first.unmount()
    render(<PdfPreviewBody file={cached} />)
    await waitFor(() => expect(document.querySelectorAll('canvas')).toHaveLength(1))
    expect(getDocument).toHaveBeenCalledTimes(1)
  })

  it('shows a readable error when the document fails to open', async () => {
    getDocument.mockImplementation(() => { throw new Error('bad pdf') })
    render(<PdfPreviewBody file={file('data:application/pdf;base64,ZG9j')} />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not preview this file.')
  })

  it('shows a readable error when one page fails', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve({
      numPages: 1,
      getPage: () => { throw new Error('bad page') },
      destroy: vi.fn(),
    }) })
    render(<PdfPreviewBody file={file('data:application/pdf;base64,cGFnZQ==')} />)
    await intersect(0)
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not preview this page.')
  })

  it('never opens a remote PDF with pdfjs', async () => {
    render(<PdfPreviewBody file={file('https://example.com/a.pdf')} />)
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(getDocument).not.toHaveBeenCalled()
  })

  it('caps the page count and says the preview is truncated', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve(fakeDocument(MAX_PDF_PAGES + 3)) })
    const { container } = render(<PdfPreviewBody file={file('data:application/pdf;base64,bWFueQ==')} />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(MAX_PDF_PAGES))
    expect(screen.getByText('Preview truncated.')).toBeInTheDocument()
  })

  it('does not render pages before they scroll into view', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve(fakeDocument(3)) })
    const { container } = render(<PdfPreviewBody file={file('data:application/pdf;base64,bGF6eQ==')} />)
    await waitFor(() => expect(container.querySelectorAll('canvas')).toHaveLength(3))
    expect(renderCalls).toHaveLength(0)
    await intersect(0)
    await waitFor(() => expect(renderCalls).toEqual([1]))
  })
})
