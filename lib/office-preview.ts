/**
 * Host-side Office preview helpers. The library owns the pane and its viewers;
 * the host only decides which files it takes over and how large they are.
 */

export type OfficeExtension = 'xls' | 'xlsx' | 'docx' | 'pptx'

/** The filename decides the takeover: uploads often carry an opaque media type. */
export function officeExtension(name: string): OfficeExtension | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  return ext === 'xls' || ext === 'xlsx' || ext === 'docx' || ext === 'pptx' ? ext : null
}

/** Byte length of a local base64 data URL, derived from the payload without decoding it. */
export function dataUrlSize(url: string): number | null {
  const match = /^data:[^,]*;base64,([A-Za-z0-9+/]*={0,2})$/.exec(url)
  if (!match) return null
  const payload = match[1]
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0
  return Math.floor(payload.length * 3 / 4) - padding
}

/** A short, human-readable size for the preview hint. */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}
