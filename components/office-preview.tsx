'use client'

import type { PreviewFile, PreviewKind } from 'motet-ui'
import type { ReactNode } from 'react'
import { dataUrlSize, formatFileSize, officeExtension } from '@/lib/office-preview'
import { PdfPreviewBody } from './pdf-preview'

/**
 * A Quick Look-style "unsupported" hint for Office files: no lossy content
 * preview and no download action. Browsers cannot launch a native default app,
 * so a download button would only mislead (see the design doc's addendum).
 */
export function OfficeUnsupportedPreview({ file }: { file: PreviewFile }) {
  const size = dataUrlSize(file.url)
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="max-w-full truncate text-sm font-medium text-[var(--mt-text-primary)]" title={file.name}>
        {file.name}
      </p>
      <p className="text-sm text-[var(--mt-text-tertiary)]">
        {size !== null && <>{formatFileSize(size)} · </>}
        <span>Preview not supported.</span>
      </p>
    </div>
  )
}

/** PDFs and Office files are ours; the library keeps the built-in viewers. */
export function renderHostPreview(file: PreviewFile, kind: PreviewKind): ReactNode | null {
  if (kind === 'pdf') return <PdfPreviewBody key={file.id} file={file} />
  if (kind !== 'unsupported' || !officeExtension(file.name)) return null
  return <OfficeUnsupportedPreview key={file.id} file={file} />
}
