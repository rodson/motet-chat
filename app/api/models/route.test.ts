import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const KEYS = [
  'DEEPSEEK_API_KEY',
  'MOONSHOT_API_KEY',
  'DASHSCOPE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'TAVILY_API_KEY',
] as const

// Registry order, minus the web-gated tool at the end.
const WORKSPACE_CAPABILITIES = [
  'listFiles',
  'readFile',
  'writeFile',
  'editFile',
  'grepFiles',
  'updatePlan',
  'askUser',
]

let route: typeof import('./route')

beforeEach(async () => {
  vi.resetModules()
  for (const key of KEYS) vi.stubEnv(key, undefined)
  route = await import('./route')
})

afterEach(() => {
  vi.doUnmock('../../../lib/agent/tools')
  vi.unstubAllEnvs()
})

describe('GET /api/models', () => {
  it('reports only models whose key is set', async () => {
    vi.stubEnv('DEEPSEEK_API_KEY', 'sk-test')
    vi.stubEnv('MOONSHOT_API_KEY', 'sk-test')

    const res = route.GET()
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      available: ['deepseek-flash', 'deepseek-v4-pro', 'kimi-k3'],
      webSearch: false,
      capabilities: WORKSPACE_CAPABILITIES,
    })
  })

  it('reports no models and no web search without keys', async () => {
    expect(await route.GET().json()).toEqual({
      available: [],
      webSearch: false,
      capabilities: WORKSPACE_CAPABILITIES,
    })
  })

  it('reports web search as unavailable when another provider is configured', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test')

    expect(await route.GET().json()).toEqual({
      available: ['gpt-5.6'],
      webSearch: false,
      capabilities: WORKSPACE_CAPABILITIES,
    })
  })

  it('reports web search only from the Tavily key', async () => {
    vi.stubEnv('TAVILY_API_KEY', 'tvly-test')
    expect(await route.GET().json()).toEqual({
      available: [],
      webSearch: true,
      capabilities: [...WORKSPACE_CAPABILITIES, 'webSearch'],
    })

    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    expect(await route.GET().json()).toEqual({
      available: ['gpt-5.6'],
      webSearch: true,
      capabilities: [...WORKSPACE_CAPABILITIES, 'webSearch'],
    })
  })

  it('reports capabilities gated by env', async () => {
    expect((await route.GET().json()).capabilities).toEqual(WORKSPACE_CAPABILITIES)

    vi.stubEnv('TAVILY_API_KEY', 'tvly-test')
    expect((await route.GET().json()).capabilities).toEqual([...WORKSPACE_CAPABILITIES, 'webSearch'])
  })

  it('drops capabilities whose required key env is missing', async () => {
    vi.doMock('../../../lib/agent/tools', () => ({
      TOOL_REGISTRATIONS: [
        { id: 'listFiles' },
        { id: 'keyedTool', requires: { keyEnv: 'OPENAI_API_KEY' } },
      ],
    }))
    vi.resetModules()
    const mocked = await import('./route')

    expect((await mocked.GET().json()).capabilities).toEqual(['listFiles'])

    vi.stubEnv('OPENAI_API_KEY', 'sk-test')
    expect((await mocked.GET().json()).capabilities).toEqual(['listFiles', 'keyedTool'])
  })
})
