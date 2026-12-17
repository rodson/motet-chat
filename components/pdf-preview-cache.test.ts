import { beforeEach, describe, expect, it, vi } from 'vitest'

const { getDocument } = vi.hoisted(() => ({ getDocument: vi.fn() }))

vi.mock('pdfjs-dist', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  getDocument,
}))

import { MAX_PDF_DOCUMENTS } from '@/lib/pdf-preview'
import { loadPdfDocument } from './pdf-preview'

const file = (url: string) => ({ id: url, name: 'a.pdf', mediaType: 'application/pdf', url })

beforeEach(() => getDocument.mockReset())

describe('loadPdfDocument', () => {
  it('rejects a failed document and evicts the failed cache entry', async () => {
    getDocument.mockImplementationOnce(() => ({ promise: Promise.reject(new Error('bad pdf')) }))
    const broken = file('data:application/pdf;base64,ZmFpbA==')
    await expect(loadPdfDocument(broken)).rejects.toThrow('bad pdf')

    getDocument.mockReturnValueOnce({ promise: Promise.resolve({ numPages: 1, destroy: vi.fn() }) })
    await expect(loadPdfDocument(broken)).resolves.toEqual({ numPages: 1, destroy: expect.any(Function) })
    expect(getDocument).toHaveBeenCalledTimes(2)
  })

  it('destroys the oldest document when the cache is full', async () => {
    const docs: { destroy: ReturnType<typeof vi.fn> }[] = []
    getDocument.mockImplementation(() => {
      const doc = { numPages: 1, destroy: vi.fn(async () => {}) }
      docs.push(doc)
      return { promise: Promise.resolve(doc) }
    })
    for (let index = 0; index <= MAX_PDF_DOCUMENTS; index++) {
      await loadPdfDocument(file(`data:application/pdf;base64,${Buffer.from(String(index)).toString('base64')}`))
    }
    expect(docs[0].destroy).toHaveBeenCalled()
  })

  it('loads a local data URL only once', async () => {
    getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 1 }) })
    const cached = file('data:application/pdf;base64,Y2FjaGVk')
    await loadPdfDocument(cached)
    await loadPdfDocument(cached)
    expect(getDocument).toHaveBeenCalledTimes(1)
    expect(getDocument).toHaveBeenCalledWith(expect.objectContaining({ data: expect.any(Uint8Array) }))
  })
})
