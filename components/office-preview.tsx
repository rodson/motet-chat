'use client'

import type { PreviewFile, PreviewKind } from 'motet-ui'
import { useEffect, useState, type ReactNode } from 'react'
import { officeExtension, parseOfficeFile, type OfficePreview } from '@/lib/office-preview'
import { PdfPreviewBody } from './pdf-preview'

/** Parsed content is keyed by the data URL (also the preview tab's id). */
const cache = new Map<string, Promise<OfficePreview | null>>()

/** Null means the file could not be parsed; failures are evicted so a retry can run. */
/** Exported for the failure-path test; the pane only uses it through the body. */
export function loadOfficePreview(file: PreviewFile): Promise<OfficePreview | null> {
  const cached = cache.get(file.url)
  if (cached) return cached
  const pending = Promise.resolve()
    .then(() => parseOfficeFile(file))
    .then(
      (preview) => preview,
      () => { cache.delete(file.url); return null },
    )
  cache.set(file.url, pending)
  return pending
}

type State =
  | { status: 'loading' }
  | { status: 'ready'; preview: OfficePreview }
  | { status: 'error' }

const note = <p className="text-xs text-[var(--mt-text-tertiary)]">Preview truncated.</p>

function Sheets({ preview }: { preview: Extract<OfficePreview, { type: 'sheets' }> }) {
  return (
    <div className="flex flex-col gap-6 p-4">
      {preview.truncated && note}
      {preview.sheets.map((sheet) => (
        <section key={sheet.name} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-[var(--mt-text-primary)]">{sheet.name}</h3>
          <div className="overflow-auto rounded-md border border-[var(--mt-border-subtle)]">
            <table className="w-full border-collapse text-left text-sm text-[var(--mt-text-primary)]">
              <tbody>
                {sheet.rows.map((row, rowIndex) => (
                  <tr key={rowIndex} className="border-b border-[var(--mt-border-subtle)] last:border-0">
                    {row.map((cell, cellIndex) => (
                      <td key={cellIndex} className="whitespace-nowrap px-3 py-1.5">{cell}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  )
}

function Text({ preview }: { preview: Extract<OfficePreview, { type: 'text' }> }) {
  return (
    <div className="flex flex-col gap-6 p-4">
      {preview.truncated && note}
      {preview.sections.map((section) => (
        <section key={section.label} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-[var(--mt-text-primary)]">{section.label}</h3>
          <pre className="whitespace-pre-wrap text-sm text-[var(--mt-text-primary)]">{section.text}</pre>
        </section>
      ))}
    </div>
  )
}

/** The custom body handed to the library's `FilePreviewPane`. */
export function OfficePreviewBody({ file }: { file: PreviewFile }) {
  const [state, setState] = useState<State>({ status: 'loading' })

  useEffect(() => {
    let active = true
    setState({ status: 'loading' })
    loadOfficePreview(file).then((preview) => {
      if (active) setState(preview ? { status: 'ready', preview } : { status: 'error' })
    })
    return () => { active = false }
  }, [file.url])

  if (state.status === 'loading') {
    return <p role="status" className="p-4 text-sm text-[var(--mt-text-tertiary)]">Loading preview…</p>
  }
  if (state.status === 'error') {
    return <p role="alert" className="p-4 text-sm text-[var(--mt-status-danger)]">Could not preview this file.</p>
  }
  return state.preview.type === 'sheets'
    ? <Sheets preview={state.preview} />
    : <Text preview={state.preview} />
}

/** PDFs and Office files are ours; the library keeps the built-in viewers. */
export function renderHostPreview(file: PreviewFile, kind: PreviewKind): ReactNode | null {
  if (kind === 'pdf') return <PdfPreviewBody key={file.id} file={file} />
  if (kind !== 'unsupported' || !officeExtension(file.name)) return null
  return <OfficePreviewBody key={file.id} file={file} />
}
