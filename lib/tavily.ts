import { tool } from 'ai'
import { z } from 'zod'

const TAVILY_URL = 'https://api.tavily.com/search'

/** Web search depends on the Tavily key alone, not on the selected model. */
export function tavilyConfigured(env: Record<string, string | undefined> = process.env): boolean {
  return typeof env.TAVILY_API_KEY === 'string' && env.TAVILY_API_KEY !== ''
}

interface TavilyResult {
  title?: unknown
  url?: unknown
  content?: unknown
  favicon?: unknown
}

/**
 * A server-side AI SDK tool that calls Tavily Search. The output carries the
 * `action` shape the host's process-timeline mapper already understands, plus
 * the results its citation list turns into sources.
 */
export function createWebSearchTool(apiKey: string) {
  return tool({
    description: 'Search the web for current information and return the sources that back the answer.',
    inputSchema: z.object({ query: z.string().min(1) }),
    execute: async ({ query }) => {
      const res = await fetch(TAVILY_URL, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({ query, max_results: 5, search_depth: 'basic', include_favicon: true }),
      })
      if (!res.ok) throw new Error(`Tavily search failed: ${res.status}`)

      const body = (await res.json()) as { results?: unknown }
      const results: Array<{ title: string; url: string; content: string; favicon?: string }> = []
      for (const item of Array.isArray(body.results) ? body.results : []) {
        const result = item as TavilyResult
        if (typeof result.url !== 'string') continue
        results.push({
          title: typeof result.title === 'string' ? result.title : result.url,
          url: result.url,
          content: typeof result.content === 'string' ? result.content : '',
          ...(typeof result.favicon === 'string' ? { favicon: result.favicon } : {}),
        })
      }
      return { action: { type: 'search', queries: [query] } as const, results }
    },
  })
}
