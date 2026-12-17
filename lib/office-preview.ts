/**
 * Host-side Office parsing for the preview pane. The library owns the pane and
 * its viewers; the host owns the file content, so these helpers turn a local
 * `data:` URL into bounded, plain-text data that can be rendered safely.
 */

export type OfficeExtension = 'xls' | 'xlsx' | 'docx' | 'pptx'

export type OfficeSheet = { name: string; rows: string[][]; truncated: boolean }
export type OfficeSection = { label: string; text: string }
export type OfficePreview =
  | { type: 'sheets'; sheets: OfficeSheet[]; truncated: boolean }
  | { type: 'text'; sections: OfficeSection[]; truncated: boolean }

/** Bounds keep a 10 MB attachment from producing an unbounded DOM. */
export const MAX_SHEETS = 20
export const MAX_ROWS = 200
export const MAX_COLS = 50
export const MAX_SLIDES = 100
export const MAX_TEXT_CHARS = 200_000
export const MAX_CELL_CHARS = 1_000
/** Only slide XML is inflated, with a per-file and aggregate byte budget. */
const MAX_SLIDE_XML_BYTES = 2 * 1024 * 1024
const MAX_ZIP_BYTES = 8 * 1024 * 1024

/** The filename decides the parser: uploads often carry an opaque media type. */
export function officeExtension(name: string): OfficeExtension | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1]
  return ext === 'xls' || ext === 'xlsx' || ext === 'docx' || ext === 'pptx' ? ext : null
}

/** Only local base64 data URLs carry attachment bytes. */
export function dataUrlBytes(url: string): Uint8Array | null {
  const match = /^data:[^,]*;base64,([\s\S]*)$/.exec(url)
  if (!match) return null
  try {
    const binary = atob(match[1])
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index)
    return bytes
  } catch {
    return null
  }
}

const SLIDE_PATH = /^ppt\/slides\/slide(\d+)\.xml$/

function slidePaths(files: Record<string, Uint8Array>): { path: string; number: number }[] {
  return Object.keys(files)
    .flatMap((path) => {
      const match = SLIDE_PATH.exec(path)
      return match ? [{ path, number: Number(match[1]) }] : []
    })
    .sort((a, b) => a.number - b.number)
}

/** Reads `<a:t>` text from each slide, in numeric slide order. */
export function slidesFromPptx(files: Record<string, Uint8Array>): OfficeSection[] {
  return pptxSections(files).sections
}

/** One text budget for the whole deck, not a per-slide one. */
function pptxSections(files: Record<string, Uint8Array>): { sections: OfficeSection[]; truncated: boolean } {
  const parser = new DOMParser()
  const decoder = new TextDecoder()
  const paths = slidePaths(files)
  let budget = MAX_TEXT_CHARS
  let truncated = paths.length > MAX_SLIDES
  const sections: OfficeSection[] = []
  for (const { path, number } of paths.slice(0, MAX_SLIDES)) {
    if (budget <= 0) { truncated = true; break }
    const doc = parser.parseFromString(decoder.decode(files[path]), 'application/xml')
    const raw = Array.from(doc.getElementsByTagNameNS('*', 't'))
      .map((node) => node.textContent ?? '')
      .filter(Boolean)
      .join('\n')
    if (raw.length > budget) truncated = true
    const text = raw.slice(0, budget)
    budget -= text.length
    if (text) sections.push({ label: `Slide ${number}`, text })
  }
  return { sections, truncated }
}

/** Inflating only slide XML keeps compressed-bomb media out of the main thread. */
function unzipSlides(
  bytes: Uint8Array,
  unzipSync: typeof import('fflate')['unzipSync'],
): { files: Record<string, Uint8Array>; limited: boolean } {
  let remaining = MAX_ZIP_BYTES
  let limited = false
  const files = unzipSync(bytes, {
    filter: (info) => {
      if (!SLIDE_PATH.test(info.name) || info.compression !== 8) return false
      if (info.originalSize > MAX_SLIDE_XML_BYTES || info.originalSize > remaining) {
        limited = true
        return false
      }
      remaining -= info.originalSize
      return true
    },
  })
  return { files, limited }
}

type SpreadsheetModule = typeof import('xlsx')
type MammothModule = typeof import('mammoth')

/** CJS interop for dynamic imports under both Vite and Node ESM. */
async function loadSpreadsheet(): Promise<SpreadsheetModule> {
  const mod: unknown = await import('xlsx')
  return (mod && typeof mod === 'object' && 'read' in mod
    ? mod
    : (mod as { default: SpreadsheetModule }).default) as SpreadsheetModule
}

async function loadMammoth(): Promise<MammothModule> {
  const mod: unknown = await import('mammoth')
  return (mod && typeof mod === 'object' && 'extractRawText' in mod
    ? mod
    : (mod as { default: MammothModule }).default) as MammothModule
}

function cellText(value: unknown): string {
  return value == null ? '' : String(value)
}

async function parseSpreadsheet(bytes: Uint8Array): Promise<OfficePreview> {
  const XLSX = await loadSpreadsheet()
  const workbook = XLSX.read(bytes, { type: 'array' })
  if (workbook.SheetNames.length === 0) throw new Error('This file has no readable sheets.')
  const names = workbook.SheetNames.slice(0, MAX_SHEETS)
  const sheets: OfficeSheet[] = names.map((name) => {
    const sheet = workbook.Sheets[name]
    const full = XLSX.utils.decode_range(sheet?.['!ref'] ?? 'A1')
    const end = {
      r: Math.min(full.e.r, full.s.r + MAX_ROWS - 1),
      c: Math.min(full.e.c, full.s.c + MAX_COLS - 1),
    }
    const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
      range: XLSX.utils.encode_range({ s: full.s, e: end }),
    })
    let cellTruncated = false
    const capped = rows.slice(0, MAX_ROWS).map((row) =>
      Array.from({ length: Math.min(row.length, MAX_COLS) }, (_, index) => {
        const text = cellText(row[index])
        if (text.length <= MAX_CELL_CHARS) return text
        cellTruncated = true
        return text.slice(0, MAX_CELL_CHARS)
      }),
    )
    return {
      name,
      rows: capped,
      truncated:
        full.e.r - full.s.r + 1 > MAX_ROWS ||
        full.e.c - full.s.c + 1 > MAX_COLS ||
        cellTruncated,
    }
  })
  // SheetJS also accepts arbitrary bytes as a CSV-ish sheet; control-character
  // soup is not a readable preview, so treat it like a failed parse.
  const readable = sheets.some((sheet) => sheet.rows.some((row) => row.some((cell) => /[^\p{Cc}\s]/u.test(cell))))
  if (!readable) throw new Error('This file has no readable content.')
  return {
    type: 'sheets',
    sheets,
    truncated: workbook.SheetNames.length > MAX_SHEETS || sheets.some((sheet) => sheet.truncated),
  }
}

async function parseDocx(bytes: Uint8Array): Promise<OfficePreview> {
  const mammoth = await loadMammoth()
  const buffer = Uint8Array.from(bytes).buffer as ArrayBuffer
  const { value } = await mammoth.extractRawText({ arrayBuffer: buffer })
  return {
    type: 'text',
    sections: [{ label: 'Document', text: value.slice(0, MAX_TEXT_CHARS) }],
    truncated: value.length > MAX_TEXT_CHARS,
  }
}

async function parsePptx(bytes: Uint8Array): Promise<OfficePreview> {
  const { unzipSync } = await import('fflate')
  const { files, limited } = unzipSlides(bytes, unzipSync)
  const { sections, truncated } = pptxSections(files)
  return { type: 'text', sections, truncated: truncated || limited }
}

/** Parses one supported Office attachment; throws for anything else. */
export async function parseOfficeFile(file: { name: string; url: string }): Promise<OfficePreview> {
  const ext = officeExtension(file.name)
  const bytes = dataUrlBytes(file.url)
  if (!ext || !bytes) throw new Error('This file cannot be previewed.')
  switch (ext) {
    case 'xls':
    case 'xlsx':
      return parseSpreadsheet(bytes)
    case 'docx':
      return parseDocx(bytes)
    case 'pptx':
      return parsePptx(bytes)
  }
}
