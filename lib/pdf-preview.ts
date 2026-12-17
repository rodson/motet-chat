/** Bounds and sizing for the host-side PDF page renderer. */

export const MAX_PDF_PAGES = 50
export const MIN_PDF_SCALE = 0.25
export const MAX_PDF_SCALE = 6
/** ~4096 × 4096 pixels of canvas per page. */
export const MAX_PDF_PIXELS = 16_777_216
export const MAX_PDF_DIMENSION = 8192
/** One cached document per open tab at most (MAX_FILES = 5). */
export const MAX_PDF_DOCUMENTS = 5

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

/** Scales a PDF page (in points) to the pane width without unbounded canvases. */
export function fitPageScale(
  page: { width: number; height: number },
  containerWidth: number,
  dpr = 1,
): number {
  if (containerWidth <= 0 || page.width <= 0 || page.height <= 0) return MIN_PDF_SCALE
  const widthScale = Math.min(MAX_PDF_SCALE, Math.max(MIN_PDF_SCALE, (containerWidth * dpr) / page.width))
  const area = page.width * page.height
  // The area budget wins even over the minimum scale: an oversized page must
  // never produce a canvas larger than MAX_PDF_PIXELS.
  return Math.min(widthScale, Math.sqrt(MAX_PDF_PIXELS / area))
}
