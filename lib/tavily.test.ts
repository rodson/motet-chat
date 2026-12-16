import { afterEach, describe, expect, it, vi } from 'vitest'
import { createWebSearchTool, tavilyConfigured } from './tavily'

const response = (body: unknown, ok = true) => ({ ok, json: async () => body }) as Response

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('tavilyConfigured', () => {
  it('detects a non-empty Tavily key', () => {
    expect(tavilyConfigured({ TAVILY_API_KEY: 'tvly-x' })).toBe(true)
    expect(tavilyConfigured({})).toBe(false)
    expect(tavilyConfigured({ TAVILY_API_KEY: '' })).toBe(false)
  })
})

describe('createWebSearchTool', () => {
  it('searches Tavily and returns the step action and results', async () => {
    const fetch = vi.fn(async () => response({ results: [{ title: 'A', url: 'https://a.test', content: 'x', favicon: 'https://cdn.test/fav.png' }] }))
    vi.stubGlobal('fetch', fetch)
    const webSearch = createWebSearchTool('tvly-x')

    const output = await webSearch.execute!({ query: 'nba' }, {} as never)

    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('https://api.tavily.com/search')
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tvly-x' })
    expect(JSON.parse(init.body as string)).toMatchObject({ query: 'nba', max_results: 5, search_depth: 'basic', include_favicon: true })
    expect(output).toEqual({
      action: { type: 'search', queries: ['nba'] },
      results: [{ title: 'A', url: 'https://a.test', content: 'x', favicon: 'https://cdn.test/fav.png' }],
    })
  })

  it('throws on a failed Tavily response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({}, false)))
    const webSearch = createWebSearchTool('tvly-x')

    await expect(webSearch.execute!({ query: 'nba' }, {} as never)).rejects.toThrow('Tavily search failed')
  })
})
