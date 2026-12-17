// @vitest-environment jsdom
import { strToU8, unzipSync, zipSync } from 'fflate'
import * as XLSX from 'xlsx'
import { describe, expect, it, vi } from 'vitest'

vi.mock('mammoth', () => ({
  extractRawText: vi.fn(async () => ({ value: 'Hello from docx', messages: [] })),
}))

import { extractRawText } from 'mammoth'
import {
  MAX_CELL_CHARS,
  MAX_COLS,
  MAX_ROWS,
  MAX_SHEETS,
  MAX_SLIDES,
  MAX_TEXT_CHARS,
  dataUrlBytes,
  officeExtension,
  parseOfficeFile,
  slidesFromPptx,
} from './office-preview'

function toDataUrl(bytes: Uint8Array, mediaType = 'application/octet-stream'): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return `data:${mediaType};base64,${btoa(binary)}`
}

function workbookUrl(bookType: 'xlsx' | 'biff8'): string {
  const rows = [
    ['Name', 'Score'],
    ...Array.from({ length: MAX_ROWS + 10 }, (_, index) => [`Row ${index}`, String(index)]),
  ]
  const wide = Array.from({ length: MAX_COLS + 5 }, (_, index) => `C${index}`)
  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Scores')
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([wide]), 'Wide')
  const bytes = XLSX.write(workbook, { type: 'array', bookType }) as ArrayBuffer
  return toDataUrl(new Uint8Array(bytes), 'application/vnd.ms-excel')
}

const slide = (text: string[]) =>
  `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${text.map((value) => `<a:t>${value}</a:t>`).join('')}</p:sld>`

const pptxUrl = (entries: Record<string, Uint8Array> = {}): string => toDataUrl(zipSync({
  'ppt/slides/slide1.xml': strToU8(slide(['Hello', 'World'])),
  'ppt/slides/slide10.xml': strToU8(slide(['Ten'])),
  'ppt/slides/slide2.xml': strToU8(slide(['Second'])),
  '[Content_Types].xml': strToU8('<Types/>'),
  ...entries,
}), 'application/vnd.openxmlformats-officedocument.presentationml.presentation')

describe('office preview helpers', () => {
  it('recognizes only the four supported extensions, case-insensitively', () => {
    expect(officeExtension('成绩表.XLS')).toBe('xls')
    expect(officeExtension('a.xlsx')).toBe('xlsx')
    expect(officeExtension('notes.DOCX')).toBe('docx')
    expect(officeExtension('deck.pptx')).toBe('pptx')
    for (const name of ['a.doc', 'a.ppt', 'a.pdf', 'a.csv', 'a', 'a.xlsx.txt']) {
      expect(officeExtension(name)).toBeNull()
    }
  })

  it('decodes local base64 data URLs and rejects everything else', () => {
    const bytes = new TextEncoder().encode('hello')
    expect(new TextDecoder().decode(dataUrlBytes(toDataUrl(bytes, 'text/plain'))!)).toBe('hello')
    expect(dataUrlBytes('https://example.com/a.xlsx')).toBeNull()
    expect(dataUrlBytes('data:text/plain,hello')).toBeNull()
    expect(dataUrlBytes('data:text/plain;base64,%%%%')).toBeNull()
  })

  it('orders pptx slides numerically and joins their text nodes', () => {
    expect(slidesFromPptx(unzipSync(zipSync({
      'ppt/slides/slide1.xml': strToU8(slide(['Hello', 'World'])),
      'ppt/slides/slide10.xml': strToU8(slide(['Ten'])),
      'ppt/slides/slide2.xml': strToU8(slide(['Second'])),
      'ppt/presentation.xml': strToU8('<p:presentation/>'),
    })))).toEqual([
      { label: 'Slide 1', text: 'Hello\nWorld' },
      { label: 'Slide 2', text: 'Second' },
      { label: 'Slide 10', text: 'Ten' },
    ])
  })
})

describe('parseOfficeFile', () => {
  it('reads every sheet of an xlsx workbook and caps rows and columns', async () => {
    const result = await parseOfficeFile({ name: '成绩表.xlsx', url: workbookUrl('xlsx') })
    expect(result.type).toBe('sheets')
    if (result.type !== 'sheets') return
    expect(result.sheets.map((sheet) => sheet.name)).toEqual(['Scores', 'Wide'])
    expect(result.sheets[0].rows).toHaveLength(MAX_ROWS)
    expect(result.sheets[0].rows[0]).toEqual(['Name', 'Score'])
    expect(result.sheets[1].rows[0]).toHaveLength(MAX_COLS)
    expect(result.truncated || result.sheets.some((sheet) => sheet.truncated)).toBe(true)
  })

  it('reads legacy .xls (BIFF) workbooks', async () => {
    const result = await parseOfficeFile({ name: '成绩表.xls', url: workbookUrl('biff8') })
    expect(result.type).toBe('sheets')
    if (result.type !== 'sheets') return
    expect(result.sheets[0].name).toBe('Scores')
    expect(result.sheets[0].rows[0]).toEqual(['Name', 'Score'])
  })

  it('extracts plain text from a docx', async () => {
    const result = await parseOfficeFile({ name: 'notes.docx', url: 'data:application/vnd.openxmlformats-officedocument.wordprocessingml.document;base64,AAAA' })
    expect(extractRawText).toHaveBeenCalled()
    expect(result).toEqual({
      type: 'text',
      sections: [{ label: 'Document', text: 'Hello from docx' }],
      truncated: false,
    })
  })

  it('reads slide text from a pptx', async () => {
    const result = await parseOfficeFile({ name: 'deck.pptx', url: pptxUrl() })
    expect(result.type).toBe('text')
    if (result.type !== 'text') return
    expect(result.sections).toEqual([
      { label: 'Slide 1', text: 'Hello\nWorld' },
      { label: 'Slide 2', text: 'Second' },
      { label: 'Slide 10', text: 'Ten' },
    ])
  })

  it('rejects unsupported names and remote URLs', async () => {
    await expect(parseOfficeFile({ name: 'a.ppt', url: 'data:application/octet-stream;base64,AAAA' })).rejects.toThrow()
    await expect(parseOfficeFile({ name: 'a.xlsx', url: 'https://example.com/a.xlsx' })).rejects.toThrow()
  })

  it('rejects corrupt workbook bytes instead of showing a blank preview', async () => {
    await expect(parseOfficeFile({ name: 'broken.xlsx', url: toDataUrl(new Uint8Array(2048).fill(7)) })).rejects.toThrow()
  })

  it('caps the sheet count and reports truncation', async () => {
    const workbook = XLSX.utils.book_new()
    for (let index = 0; index < MAX_SHEETS + 3; index++) {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['A']]), `Sheet ${index}`)
    }
    const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
    const result = await parseOfficeFile({ name: 'many.xlsx', url: toDataUrl(new Uint8Array(bytes)) })
    expect(result.type).toBe('sheets')
    if (result.type !== 'sheets') return
    expect(result.sheets).toHaveLength(MAX_SHEETS)
    expect(result.truncated).toBe(true)
  })

  it('caps the slide count and reports truncation', async () => {
    const slides: Record<string, Uint8Array> = {}
    for (let index = 1; index <= MAX_SLIDES + 2; index++) slides[`ppt/slides/slide${index}.xml`] = strToU8(slide([`Slide ${index}`]))
    const result = await parseOfficeFile({ name: 'many.pptx', url: toDataUrl(zipSync(slides)) })
    expect(result.type).toBe('text')
    if (result.type !== 'text') return
    expect(result.sections).toHaveLength(MAX_SLIDES)
    expect(result.truncated).toBe(true)
  })

  it('uses one global text budget across slides and reports truncation', async () => {
    const long = 'x'.repeat(MAX_TEXT_CHARS)
    const result = await parseOfficeFile({
      name: 'long.pptx',
      url: toDataUrl(zipSync({
        'ppt/slides/slide1.xml': strToU8(slide([long])),
        'ppt/slides/slide2.xml': strToU8(slide([long])),
        'ppt/slides/slide3.xml': strToU8(slide([long])),
      })),
    })
    expect(result.type).toBe('text')
    if (result.type !== 'text') return
    expect(result.sections.reduce((total, section) => total + section.text.length, 0)).toBeLessThanOrEqual(MAX_TEXT_CHARS)
    expect(result.truncated).toBe(true)
  })

  it('ignores non-slide entries in a pptx zip', async () => {
    const result = await parseOfficeFile({
      name: 'media.pptx',
      url: pptxUrl({ 'ppt/media/image1.bin': new Uint8Array(4096).fill(3) }),
    })
    expect(result.type).toBe('text')
    if (result.type !== 'text') return
    expect(result.sections).toHaveLength(3)
  })

  it('caps individual cell text and reports truncation', async () => {
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([Array.from({ length: 10 }, () => 'y'.repeat(5000))]), 'Big')
    const bytes = XLSX.write(workbook, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer
    const result = await parseOfficeFile({ name: 'big.xlsx', url: toDataUrl(new Uint8Array(bytes)) })
    expect(result.type).toBe('sheets')
    if (result.type !== 'sheets') return
    expect(result.sheets[0].rows[0].every((cell) => cell.length <= MAX_CELL_CHARS)).toBe(true)
    expect(result.truncated).toBe(true)
  })
})
