// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  MAX_FILE_BYTES,
  addAttachments,
  readAttachment,
  type PendingAttachment,
} from './attachments'

describe('attachments', () => {
  it('readAttachment builds a FileUIPart', async () => {
    const file = new File(['hello'], 'notes.txt', { type: 'text/plain' })

    const attachment = await readAttachment(file)

    expect(attachment).toEqual({
      id: expect.any(String),
      name: 'notes.txt',
      size: 5,
      mediaType: 'text/plain',
      part: {
        type: 'file',
        mediaType: 'text/plain',
        filename: 'notes.txt',
        url: expect.stringMatching(/^data:/),
      },
    })
  })

  it('readAttachment falls back to application/octet-stream', async () => {
    const file = new File(['x'], 'a.bin', { type: '' })

    const attachment = await readAttachment(file)

    expect(attachment.mediaType).toBe('application/octet-stream')
    expect(attachment.part.mediaType).toBe('application/octet-stream')
  })

  it('readAttachment rejects when the read is aborted', async () => {
    const realRead = FileReader.prototype.readAsDataURL
    const spy = vi.spyOn(FileReader.prototype, 'readAsDataURL').mockImplementation(function (this: FileReader, blob: Blob) {
      realRead.call(this, blob)
      this.abort()
    })
    const file = new File(['hello'], 'aborted.txt', { type: 'text/plain' })

    try {
      const outcome = await Promise.race([
        readAttachment(file).then(() => 'resolved', (cause: unknown) => cause),
        new Promise((resolve) => setTimeout(() => resolve('still pending'), 1000)),
      ])

      expect(outcome).toBeInstanceOf(Error)
      expect((outcome as Error).message).toBe('Failed to read aborted.txt')
    } finally {
      spy.mockRestore()
    }
  })

  it('addAttachments appends a batch', async () => {
    const current: PendingAttachment[] = [
      await readAttachment(new File(['a'], 'a.txt', { type: 'text/plain' })),
    ]
    const files = [
      new File(['bb'], 'b.txt', { type: 'text/plain' }),
      new File(['ccc'], 'c.txt', { type: 'text/plain' }),
    ]

    const { attachments, error } = await addAttachments(current, files)

    expect(error).toBeNull()
    expect(attachments).toHaveLength(3)
    expect(attachments.map((item) => item.name)).toEqual(['a.txt', 'b.txt', 'c.txt'])
  })

  it('addAttachments rejects an oversized batch', async () => {
    const current: PendingAttachment[] = [
      await readAttachment(new File(['a'], 'a.txt', { type: 'text/plain' })),
    ]
    const file = new File(['big'], 'big.txt', { type: 'text/plain' })
    Object.defineProperty(file, 'size', { value: MAX_FILE_BYTES + 1 })

    const result = await addAttachments(current, [file])

    expect(result.attachments).toBe(current)
    expect(result.error).toBe('Each file must be 10 MB or smaller.')
  })

  it('addAttachments rejects more than MAX_FILES', async () => {
    const current: PendingAttachment[] = []
    for (const name of ['1', '2', '3', '4']) {
      current.push(await readAttachment(new File(['a'], `${name}.txt`, { type: 'text/plain' })))
    }
    const before = [...current]
    const files = [
      new File(['b'], '5.txt', { type: 'text/plain' }),
      new File(['c'], '6.txt', { type: 'text/plain' }),
    ]

    const result = await addAttachments(current, files)

    expect(result.attachments).toBe(current)
    expect(result.attachments).toEqual(before)
    expect(result.error).toBe('You can attach up to 5 files.')
  })
})
