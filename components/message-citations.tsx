'use client'

import type { UIMessage } from 'ai'
import type { ReactNode } from 'react'

interface Citation {
  id: string
  title: string
  url: string
}

/** DeepSeek appends its call id as a fragment; it is not part of the page. */
function cleanUrl(url: string): string {
  const hash = url.indexOf('#')
  return hash !== -1 && url.startsWith('ws_call_id=', hash + 1) ? url.slice(0, hash) : url
}

function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** Host-owned source list: the current library has no `sources` part. */
export function MessageCitations({ parts }: { parts: UIMessage['parts'] }): ReactNode {
  const seen = new Set<string>()
  const citations: Citation[] = []

  for (const part of parts) {
    if (part.type !== 'source-url') continue
    const url = cleanUrl(part.url)
    if (!isWebUrl(url)) continue
    const id = part.sourceId || url
    if (seen.has(id)) continue
    seen.add(id)
    citations.push({ id, title: part.title ?? url, url })
  }

  if (citations.length === 0) return null

  return (
    <section aria-label="Sources" className="flex flex-col gap-1.5 text-xs">
      <h2 className="font-semibold text-[var(--mt-text-secondary)]">Sources</h2>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {citations.map((citation) => (
          <li key={citation.id} className="min-w-0 truncate">
            <a
              href={citation.url}
              target="_blank"
              rel="noreferrer noopener"
              className="text-[var(--mt-text-tertiary)] underline underline-offset-2 hover:text-[var(--mt-text-primary)]"
            >
              {citation.title}
            </a>
          </li>
        ))}
      </ul>
    </section>
  )
}
