'use client'

import type { PreviewFile } from 'motet-ui'
import { useEffect, useRef, useState } from 'react'
import { dataUrlBytes } from '@/lib/office-preview'
import { MAX_PDF_DIMENSION, MAX_PDF_DOCUMENTS, MAX_PDF_PAGES, MAX_PDF_PIXELS, fitPageScale } from '@/lib/pdf-preview'

/** The small slice of the pdf.js API the host renderer uses. */
type PdfPage = {
  view: [number, number, number, number]
  getViewport: (options: { scale: number }) => { width: number; height: number }
  render: (options: { canvasContext: unknown; viewport: unknown }) => { promise: Promise<void> }
  cleanup?: () => void
}
type PdfDocument = {
  numPages: number
  getPage: (number: number) => Promise<PdfPage>
  destroy: () => Promise<void>
}

/** Opened documents are keyed by the data URL (also the preview tab's id). */
const cache = new Map<string, Promise<PdfDocument>>()

async function pdfjsModule(): Promise<typeof import('pdfjs-dist')> {
  const pdfjs = await import('pdfjs-dist')
  // Turbopack turns this into a hashed static asset; the worker stays off the
  // initial bundle and never comes from an external CDN.
  pdfjs.GlobalWorkerOptions.workerSrc ||= new URL(
    '../node_modules/pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url,
  ).toString()
  return pdfjs
}

/** Opens one local `data:` PDF; failures are evicted so a retry can run. */
export function loadPdfDocument(file: PreviewFile): Promise<PdfDocument> {
  const cached = cache.get(file.url)
  if (cached) return cached
  const pending = Promise.resolve()
    .then(async () => {
      const bytes = dataUrlBytes(file.url)
      if (!bytes) throw new Error('This file cannot be previewed.')
      const pdfjs = await pdfjsModule()
      const task = pdfjs.getDocument({ data: bytes })
      return (await task.promise) as unknown as PdfDocument
    })
    .catch((error: unknown) => {
      cache.delete(file.url)
      throw error
    })
  cache.set(file.url, pending)
  while (cache.size > MAX_PDF_DOCUMENTS) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) break
    const evicted = cache.get(oldest)
    cache.delete(oldest)
    void evicted?.then((document) => document.destroy?.()).catch(() => {})
  }
  return pending
}

type State =
  | { status: 'loading' }
  | { status: 'ready'; document: PdfDocument }
  | { status: 'error' }

/** The custom PDF body handed to the library's `FilePreviewPane`. */
export function PdfPreviewBody({ file }: { file: PreviewFile }) {
  const [state, setState] = useState<State>({ status: 'loading' })
  const [width, setWidth] = useState(600)
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })
    loadPdfDocument(file).then(
      (document) => { if (active) setState({ status: 'ready', document }) },
      () => { if (active) setState({ status: 'error' }) },
    )
    return () => { active = false }
  }, [file.url])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    setWidth(element.getBoundingClientRect().width || 600)
    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.width
      if (next && next > 0) setWidth(next)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [state.status])

  if (state.status === 'loading') {
    return <p role="status" className="p-4 text-sm text-[var(--mt-text-tertiary)]">Loading preview…</p>
  }
  if (state.status === 'error') {
    return <p role="alert" className="p-4 text-sm text-[var(--mt-status-danger)]">Could not preview this file.</p>
  }

  const pages = Math.min(state.document.numPages, MAX_PDF_PAGES)
  return (
    <div ref={containerRef} className="flex flex-col items-center gap-4 p-4">
      {state.document.numPages > MAX_PDF_PAGES && (
        <p className="text-xs text-[var(--mt-text-tertiary)]">Preview truncated.</p>
      )}
      {Array.from({ length: pages }, (_, index) => (
        <PdfPageCanvas key={index} document={state.document} pageNumber={index + 1} width={width} />
      ))}
    </div>
  )
}

function PdfPageCanvas({ document, pageNumber, width }: {
  document: PdfDocument
  pageNumber: number
  width: number
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderTaskRef = useRef<{ cancel?: () => void } | null>(null)
  const pageRef = useRef<PdfPage | null>(null)
  const [visible, setVisible] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setVisible(true)
        observer.disconnect()
      }
    }, { rootMargin: '200px' })
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    if (!visible) return
    let cancelled = false
    const canvas = canvasRef.current
    if (!canvas) return
    void (async () => {
      try {
        const page = await document.getPage(pageNumber)
        if (cancelled || !canvasRef.current) return
        pageRef.current = page
        const dpr = window.devicePixelRatio || 1
        // The scale-1 viewport includes /UserUnit and rotation, so the pixel
        // budget is applied to the real canvas dimensions.
        const unit = page.getViewport({ scale: 1 })
        let scale = fitPageScale(unit, width, dpr)
        let viewport = page.getViewport({ scale })
        const ratio = Math.min(
          1,
          Math.sqrt(MAX_PDF_PIXELS / Math.max(1, viewport.width * viewport.height)),
          MAX_PDF_DIMENSION / Math.max(1, viewport.width, viewport.height),
        )
        if (ratio < 1) {
          scale *= ratio
          viewport = page.getViewport({ scale })
        }
        canvas.width = Math.round(viewport.width)
        canvas.height = Math.round(viewport.height)
        canvas.style.width = `${canvas.width / dpr}px`
        canvas.style.height = `${canvas.height / dpr}px`
        const context = canvas.getContext('2d')
        if (!context || cancelled) return
        // A resize starts a new render on the same canvas; stop the old task so
        // pdf.js does not reject its promise as an unhandled error.
        renderTaskRef.current?.cancel?.()
        const task = page.render({ canvasContext: context, viewport }) as { promise: Promise<void>; cancel?: () => void }
        renderTaskRef.current = task
        try {
          await task.promise
        } catch {
          // Cancelled or superseded render; the next effect run owns the canvas.
        }
      } catch {
        if (!cancelled) setFailed(true)
      }
    })()
    return () => {
      cancelled = true
      renderTaskRef.current?.cancel?.()
      renderTaskRef.current = null
      pageRef.current?.cleanup?.()
      pageRef.current = null
      // Release the canvas backing store when the tab closes or the page re-renders.
      const element = canvasRef.current
      if (element) { element.width = 0; element.height = 0 }
    }
  }, [document, pageNumber, width, visible])

  if (failed) {
    return <p role="alert" className="p-4 text-sm text-[var(--mt-status-danger)]">Could not preview this page.</p>
  }
  return (
    <canvas
      ref={canvasRef}
      aria-label={`Page ${pageNumber}`}
      className="max-w-full rounded-sm border border-[var(--mt-border-subtle)] bg-white shadow-[var(--mt-shadow-popover)]"
    />
  )
}
