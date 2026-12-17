import { describe, expect, it } from 'vitest'
import { dataUrlSize, formatFileSize, officeExtension } from './office-preview'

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

  it('sizes base64 payloads from their length without decoding them', () => {
    expect(dataUrlSize('data:application/octet-stream;base64,YWJj')).toBe(3)
    expect(dataUrlSize('data:application/octet-stream;base64,YQ==')).toBe(1)
    expect(dataUrlSize('data:application/octet-stream;base64,YWI=')).toBe(2)
    expect(dataUrlSize('data:application/octet-stream;base64,')).toBe(0)
    expect(dataUrlSize('data:application/octet-stream;base64,AAAA')).toBe(3)
    expect(dataUrlSize('data:application/octet-stream;base64,' + 'A'.repeat(4 * 1024))).toBe(3 * 1024)
  })

  it('rejects URLs that are not local base64 data URLs', () => {
    expect(dataUrlSize('https://example.com/a.xlsx')).toBeNull()
    expect(dataUrlSize('data:text/plain,hello')).toBeNull()
    expect(dataUrlSize('data:text/plain;base64,%%%%')).toBeNull()
  })

  it('formats bytes in B, KB and MB', () => {
    expect(formatFileSize(0)).toBe('0 B')
    expect(formatFileSize(1023)).toBe('1023 B')
    expect(formatFileSize(1024)).toBe('1 KB')
    expect(formatFileSize(22 * 1024)).toBe('22 KB')
    expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB')
    expect(formatFileSize(10 * 1024 * 1024)).toBe('10.0 MB')
  })
})
