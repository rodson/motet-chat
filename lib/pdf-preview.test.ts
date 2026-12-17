import { describe, expect, it } from 'vitest'
import { MAX_PDF_PIXELS, MAX_PDF_SCALE, MIN_PDF_SCALE, dataUrlBytes, fitPageScale } from './pdf-preview'

describe('dataUrlBytes', () => {
  it('decodes local base64 data URLs and rejects everything else', () => {
    expect(new TextDecoder().decode(dataUrlBytes('data:application/pdf;base64,aGVsbG8=')!)).toBe('hello')
    expect(dataUrlBytes('https://example.com/a.pdf')).toBeNull()
    expect(dataUrlBytes('data:text/plain,hello')).toBeNull()
    expect(dataUrlBytes('data:text/plain;base64,%%%%')).toBeNull()
  })
})

describe('fitPageScale', () => {
  it('fits a page to the container width', () => {
    expect(fitPageScale({ width: 600, height: 800 }, 600)).toBe(1)
    expect(fitPageScale({ width: 600, height: 800 }, 300)).toBe(0.5)
  })

  it('uses device pixel ratio and clamps to the scale range', () => {
    expect(fitPageScale({ width: 600, height: 800 }, 600, 2)).toBe(2)
    expect(fitPageScale({ width: 600, height: 800 }, 600, 3)).toBe(3)
    expect(fitPageScale({ width: 600, height: 800 }, 600, 10)).toBeLessThanOrEqual(MAX_PDF_SCALE)
    expect(fitPageScale({ width: 600, height: 800 }, 5000)).toBeLessThanOrEqual(MAX_PDF_SCALE)
    expect(fitPageScale({ width: 600, height: 800 }, 10)).toBe(MIN_PDF_SCALE)
  })

  it('returns the minimum scale for degenerate sizes', () => {
    expect(fitPageScale({ width: 600, height: 800 }, 0)).toBe(MIN_PDF_SCALE)
    expect(fitPageScale({ width: 600, height: 800 }, -100)).toBe(MIN_PDF_SCALE)
    expect(fitPageScale({ width: 0, height: 800 }, 600)).toBe(MIN_PDF_SCALE)
  })

  it('lets the pixel budget win over the minimum scale for huge pages', () => {
    const scale = fitPageScale({ width: 20_000, height: 20_000 }, 1)
    expect(scale).toBeLessThan(MIN_PDF_SCALE)
    expect(20_000 * 20_000 * scale * scale).toBeLessThanOrEqual(MAX_PDF_PIXELS)
  })

  it('lowers the scale when the rendered area exceeds the pixel budget', () => {
    const scale = fitPageScale({ width: 10_000, height: 10_000 }, 10_000)
    expect(scale).toBeLessThan(0.5)
    expect(scale).toBeGreaterThanOrEqual(MIN_PDF_SCALE)
    expect(10_000 * 10_000 * scale * scale).toBeLessThanOrEqual(MAX_PDF_PIXELS)
  })
})
