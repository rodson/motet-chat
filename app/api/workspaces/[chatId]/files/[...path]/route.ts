import { parseChatId } from '../../../../../../lib/history'
import { normalizeWorkspacePath, readWorkspaceFile } from '../../../../../../lib/agent/workspace'

type Ctx = { params: Promise<{ chatId: string; path: string[] }> }

const badRequest = () => Response.json({ error: 'Invalid chat id or workspace path' }, { status: 400 })
const notFound = () => Response.json({ error: 'File not found' }, { status: 404 })

/** Mirrors the workspace store: text content is UTF-8, everything else is base64. */
function isTextMediaType(mediaType: string): boolean {
  return (
    mediaType === 'text' ||
    mediaType.startsWith('text/') ||
    mediaType === 'application/json' ||
    mediaType === 'application/xml' ||
    mediaType === 'application/javascript' ||
    mediaType === 'application/yaml' ||
    mediaType === 'application/x-yaml' ||
    mediaType.endsWith('+json') ||
    mediaType.endsWith('+xml')
  )
}

/** Header values must be ASCII; keep a readable fallback for non-ASCII names. */
function asciiFilename(name: string): string {
  return name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
}

function contentType(mediaType: string): string {
  return /^[\x20-\x7e]+$/.test(mediaType) ? mediaType : 'application/octet-stream'
}

function disposition(path: string): string {
  const name = path.split('/').pop() ?? 'download'
  const ascii = asciiFilename(name)
  const encoded = encodeURIComponent(name)
  return `attachment; filename="${ascii}"${ascii === name ? '' : `; filename*=UTF-8''${encoded}`}`
}

export async function GET(req: Request, ctx: Ctx) {
  const { chatId, path } = await ctx.params
  if (!parseChatId(chatId)) return badRequest()

  const raw = Array.isArray(path) ? path.join('/') : ''
  let safePath: string
  try {
    safePath = normalizeWorkspacePath(raw)
  } catch {
    return badRequest()
  }
  // artifact ids are normalized paths; refuse anything normalization rewrote.
  if (safePath !== raw) return badRequest()

  const file = readWorkspaceFile(chatId, safePath)
  if (!file) return notFound()

  const bytes = isTextMediaType(file.mediaType)
    ? Buffer.from(file.content, 'utf8')
    : Buffer.from(file.content, 'base64')
  const headers = new Headers({
    'content-type': contentType(file.mediaType),
    'x-content-type-options': 'nosniff',
  })
  if (new URL(req.url).searchParams.get('download') === '1') {
    headers.set('content-disposition', disposition(safePath))
  } else {
    // Anyone can navigate straight to this route; an opaque origin keeps
    // active content (HTML/SVG) from running as a same-origin document.
    headers.set('content-security-policy', "sandbox; default-src 'none'; base-uri 'none'")
  }
  return new Response(bytes, { headers })
}
