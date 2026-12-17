import { describe, expect, it } from 'vitest'
import { clampPreviewWidth, closeTab, openTab, type PreviewFile } from './file-preview'

const pdf: PreviewFile = { id: 'a', name: 'a.pdf', mediaType: 'application/pdf', url: 'data:application/pdf;base64,AAAA' }
const png: PreviewFile = { id: 'b', name: 'b.png', mediaType: 'image/png', url: 'data:image/png;base64,BBBB' }
const xlsx: PreviewFile = { id: 'c', name: 'c.xlsx', mediaType: 'application/vnd.ms-excel', url: 'data:application/vnd.ms-excel;base64,CCCC' }

describe('file preview tabs', () => {
  it('opens a tab once and activates an already open file', () => {
    expect(openTab([], pdf)).toEqual({ tabs: [pdf], activeId: 'a' })
    expect(openTab([pdf], png)).toEqual({ tabs: [pdf, png], activeId: 'b' })
    expect(openTab([pdf, png], pdf)).toEqual({ tabs: [pdf, png], activeId: 'a' })
  })

  it('closes a tab and moves the active one to its neighbour', () => {
    expect(closeTab([pdf, png, xlsx], 'b', 'b')).toEqual({ tabs: [pdf, xlsx], activeId: 'c' })
    expect(closeTab([pdf, png], 'a', 'b')).toEqual({ tabs: [pdf], activeId: 'a' })
    expect(closeTab([pdf], 'a', 'a')).toEqual({ tabs: [], activeId: null })
  })
})

describe('preview width', () => {
  it('keeps the pane between a quarter and 70% of the content row', () => {
    expect(clampPreviewWidth(45, 10)).toBe(55)
    expect(clampPreviewWidth(45, -10)).toBe(35)
    expect(clampPreviewWidth(60, 40)).toBe(70)
    expect(clampPreviewWidth(30, -40)).toBe(25)
    expect(clampPreviewWidth(45, 0)).toBe(45)
  })
})
