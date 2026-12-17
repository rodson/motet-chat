import { describe, expect, it, vi } from 'vitest'

const { parseOfficeFile } = vi.hoisted(() => ({ parseOfficeFile: vi.fn() }))

vi.mock('@/lib/office-preview', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/lib/office-preview')>(),
  parseOfficeFile,
}))

import { loadOfficePreview } from './office-preview'

const file = (url: string) => ({ id: url, name: 'a.xlsx', mediaType: 'application/octet-stream', url })

describe('loadOfficePreview', () => {
  it('turns a failed parse into null and evicts the failed cache entry', async () => {
    parseOfficeFile.mockRejectedValueOnce(new Error('bad zip'))
    const broken = file('data:application/octet-stream;base64,ZmFpbA==')
    await expect(loadOfficePreview(broken)).resolves.toBeNull()

    parseOfficeFile.mockResolvedValueOnce({ type: 'text', sections: [], truncated: false })
    await expect(loadOfficePreview(broken)).resolves.toEqual({ type: 'text', sections: [], truncated: false })
    expect(parseOfficeFile).toHaveBeenCalledTimes(2)
  })
})
