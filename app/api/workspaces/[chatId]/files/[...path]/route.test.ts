import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const CHAT_ID = '11111111-1111-4111-8111-111111111111'
const OTHER_CHAT_ID = '22222222-2222-4222-8222-222222222222'

let route: typeof import('./route')
let workspace: typeof import('../../../../../../lib/agent/workspace')

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.resetModules()
  route = await import('./route')
  workspace = await import('../../../../../../lib/agent/workspace')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

const ctx = (chatId: string, path: string[]) => ({ params: Promise.resolve({ chatId, path }) })
const request = (query = '') =>
  new Request(`http://localhost/api/workspaces/${CHAT_ID}/files/notes/report.md${query}`)

const write = (chatId: string, path: string, content: string, mediaType: string) =>
  workspace.writeWorkspaceFile(chatId, { path, content, mediaType })

describe('GET /api/workspaces/[chatId]/files/[...path]', () => {
  it('serves workspace bytes with media type', async () => {
    write(CHAT_ID, 'notes/report.md', 'Hello, 世界', 'text/markdown')
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff])
    write(CHAT_ID, 'attachments/pixel.png', png.toString('base64'), 'image/png')

    const textRes = await route.GET(request(), ctx(CHAT_ID, ['notes', 'report.md']))
    expect(textRes.status).toBe(200)
    expect(textRes.headers.get('content-type')).toBe('text/markdown')
    expect(textRes.headers.get('content-disposition')).toBeNull()
    expect(await textRes.text()).toBe('Hello, 世界')

    // Binary content is stored as base64 but must be served as the original bytes.
    const imageRes = await route.GET(request(), ctx(CHAT_ID, ['attachments', 'pixel.png']))
    expect(imageRes.status).toBe(200)
    expect(imageRes.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await imageRes.arrayBuffer())).toEqual(png)
  })

  it('serves a download with content disposition', async () => {
    write(CHAT_ID, 'notes/report.md', 'A report', 'text/markdown')

    const res = await route.GET(request('?download=1'), ctx(CHAT_ID, ['notes', 'report.md']))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/markdown')
    expect(res.headers.get('content-disposition')).toBe('attachment; filename="report.md"')
    expect(await res.text()).toBe('A report')
  })

  it('sandboxes active content without breaking downloads', async () => {
    const html = '<script>alert(1)</script>'
    write(CHAT_ID, 'notes/page.html', html, 'text/html')

    const res = await route.GET(request(), ctx(CHAT_ID, ['notes', 'page.html']))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('text/html')
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
    expect(res.headers.get('content-security-policy')).toBe(
      "sandbox; default-src 'none'; base-uri 'none'",
    )
    expect(res.headers.get('content-disposition')).toBeNull()
    expect(await res.text()).toBe(html)

    const download = await route.GET(request('?download=1'), ctx(CHAT_ID, ['notes', 'page.html']))
    expect(download.status).toBe(200)
    expect(download.headers.get('content-disposition')).toBe('attachment; filename="page.html"')
    expect(download.headers.get('content-security-policy')).toBeNull()
    expect(await download.text()).toBe(html)
  })

  it('rejects an invalid chat id or path', async () => {
    write(CHAT_ID, 'notes/report.md', 'A report', 'text/markdown')

    const invalid: Array<[string, string[]]> = [
      ['not-a-chat-id', ['notes', 'report.md']],
      [CHAT_ID, []],
      [CHAT_ID, ['notes', '..', 'secret']],
      [CHAT_ID, ['', 'etc']],
      [CHAT_ID, ['/etc/passwd']],
      [CHAT_ID, ['.motet', 'config.json']],
    ]
    for (const [chatId, path] of invalid) {
      const res = await route.GET(request(), ctx(chatId, path))
      expect(res.status, `${chatId}/${path.join('/')}`).toBe(400)
    }
  })

  it('returns 404 for a missing file', async () => {
    write(OTHER_CHAT_ID, 'notes/report.md', 'Someone else', 'text/markdown')

    const res = await route.GET(request(), ctx(CHAT_ID, ['notes', 'report.md']))
    expect(res.status).toBe(404)
    expect(await res.json()).toEqual({ error: 'File not found' })
  })
})
