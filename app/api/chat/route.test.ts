import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { UIMessage } from 'ai'
import { providerOptionsFor } from '../../../lib/providers'

const { streamText, captured } = vi.hoisted(() => ({
  streamText: vi.fn(),
  captured: [] as Array<{
    originalMessages: UIMessage[]
    sendSources: boolean
    onEnd: (event: { messages: UIMessage[] }) => void
    generateMessageId?: () => string
    messageMetadata?: (options: { part: { type: string } }) => unknown
  }>,
}))

vi.mock('ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('ai')>()
  return {
    ...actual,
    streamText: (...args: unknown[]) => {
      streamText(...args)
      return {
        toUIMessageStreamResponse: (options: (typeof captured)[number]) => {
          captured.push(options)
          return new Response('ok')
        },
      }
    },
  }
})

vi.mock('@ai-sdk/deepseek', () => ({
  deepseek: Object.assign((id: string) => id, {
    responses: (id: string) => ({ responses: id }),
    tools: { webSearch: () => ({}) },
  }),
}))

const chatId = 'b8e5f3a2-1c4d-4f6a-9b0e-2d7c8a1f3e45'
const messages: UIMessage[] = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'Hi' }] },
]
const finalMessages: UIMessage[] = [
  ...messages,
  { id: 'a1', role: 'assistant', parts: [{ type: 'text', text: 'Hello' }] },
]
// A saved DeepSeek web-search turn: a provider-executed tool part plus the answer.
const webHistory = [
  { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'games?' }] },
  {
    id: 'a1',
    role: 'assistant',
    parts: [
      {
        type: 'dynamic-tool', toolName: 'webSearch', toolCallId: 'c1', state: 'output-available',
        input: {}, output: { status: 'completed', action: { type: 'search', queries: ['x'] } },
        providerExecuted: true,
      },
      { type: 'text', text: 'Thirteen games.' },
    ],
  },
] as unknown as UIMessage[]
// The same turn with the new client-executed tool part.
const clientHistory = structuredClone(webHistory) as unknown as UIMessage[]
clientHistory[1]!.parts[0] = { ...(clientHistory[1]!.parts[0] as object), providerExecuted: false } as never

const sentMessages = (call = 0) =>
  (streamText.mock.calls[call]?.[0] as { messages: unknown[] }).messages

let route: typeof import('./route')
let store: typeof import('../../../lib/history-store')

const post = (body: object) =>
  new Request('http://localhost/api/chat', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

beforeEach(async () => {
  vi.stubEnv('CHAT_DB_PATH', ':memory:')
  vi.stubEnv('DEEPSEEK_API_KEY', 'sk-test')
  vi.stubEnv('TAVILY_API_KEY', 'tvly-test')
  vi.resetModules()
  captured.length = 0
  streamText.mockClear()
  route = await import('./route')
  store = await import('../../../lib/history-store')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('POST /api/chat persistence', () => {
  it('rejects a missing chatId without calling the model', async () => {
    const res = await route.POST(post({ messages }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'Invalid chatId' })
    expect(streamText).not.toHaveBeenCalled()
  })

  it('rejects a malformed chatId without calling the model', async () => {
    const res = await route.POST(post({ chatId: 'not-an-id', messages }))

    expect(res.status).toBe(400)
    expect(streamText).not.toHaveBeenCalled()
  })

  it('passes originalMessages and saves the finished message list', async () => {
    const res = await route.POST(post({ chatId, messages }))

    expect(res.status).toBe(200)
    expect(streamText).toHaveBeenCalledTimes(1)
    const options = captured[0]
    expect(options.originalMessages).toEqual(messages)
    expect(options.sendSources).toBe(true)
    expect(typeof options.onEnd).toBe('function')

    options.onEnd({ messages: finalMessages })
    expect(store.getChat(chatId)).toEqual({ id: chatId, title: 'Hi', messages: finalMessages })
  })

  it('gives the stored assistant message a stable id', async () => {
    await route.POST(post({ chatId, messages }))

    const generateMessageId = captured[0].generateMessageId
    expect(typeof generateMessageId).toBe('function')
    expect(generateMessageId?.().length).toBeGreaterThan(0)
  })

  it('stores a stopped reasoning part as done, not forever thinking', async () => {
    await route.POST(post({ chatId, messages }))

    const stopped: UIMessage[] = [
      ...messages,
      {
        id: 'a1',
        role: 'assistant',
        parts: [{ type: 'reasoning', text: 'Let me think', state: 'streaming' }],
      },
    ]
    captured[0].onEnd({ messages: stopped })

    expect(store.getChat(chatId)?.messages.at(-1)?.parts[0]).toMatchObject({ state: 'done' })
  })

  it('saves the web-search branch too', async () => {
    await route.POST(post({ chatId, messages, web: true }))

    expect(captured[0].originalMessages).toEqual(messages)
    expect(typeof captured[0].onEnd).toBe('function')
    const options = streamText.mock.calls[0]?.[0] as { tools?: { webSearch?: { execute?: unknown } }; stopWhen?: unknown }
    expect(typeof options.tools?.webSearch?.execute).toBe('function')
    expect(typeof options.stopWhen).toBe('function')
  })

  it('rejects a web turn without a Tavily key', async () => {
    vi.stubEnv('TAVILY_API_KEY', undefined)
    const res = await route.POST(post({ chatId, messages, web: true }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'TAVILY_API_KEY is not set. Add it to .env.local and restart the dev server.',
    })
    expect(streamText).not.toHaveBeenCalled()
  })

  it('stamps the model on start and the turn duration on finish only', async () => {
    await route.POST(post({ chatId, messages }))

    const messageMetadata = captured[0].messageMetadata
    expect(typeof messageMetadata).toBe('function')
    expect(messageMetadata?.({ part: { type: 'start' } })).toEqual({ modelId: 'deepseek-flash' })
    expect(messageMetadata?.({ part: { type: 'finish' } })).toEqual({ durationSeconds: expect.any(Number) })
    expect(messageMetadata?.({ part: { type: 'text-delta' } })).toBeUndefined()
  })

  it('stamps the model the selector chose', async () => {
    await route.POST(post({ chatId, messages, model: 'deepseek-v4-pro' }))

    expect(captured[0].messageMetadata?.({ part: { type: 'start' } })).toEqual({ modelId: 'deepseek-v4-pro' })
  })

  it('stamps the selected model even when web search is on', async () => {
    await route.POST(post({ chatId, messages, model: 'deepseek-flash', web: true }))

    expect(captured[0].messageMetadata?.({ part: { type: 'start' } })).toEqual({ modelId: 'deepseek-flash' })
  })

  it('rejects a model whose key is not set', async () => {
    vi.stubEnv('MOONSHOT_API_KEY', undefined)
    const res = await route.POST(post({ chatId, messages, model: 'kimi-k3' }))

    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      error: 'MOONSHOT_API_KEY is not set. Add it to .env.local and restart the dev server.',
    })
    expect(streamText).not.toHaveBeenCalled()
  })

  it('calls the provider chosen by the model id', async () => {
    vi.stubEnv('MOONSHOT_API_KEY', 'sk-test')
    const res = await route.POST(post({ chatId, messages, model: 'kimi-k3' }))

    expect(res.status).toBe(200)
    expect(streamText).toHaveBeenCalledTimes(1)
    const options = streamText.mock.calls[0]?.[0] as { model?: unknown; providerOptions?: unknown; tools?: unknown }
    expect(options.model).toBeDefined()
    expect(options.providerOptions).toEqual(providerOptionsFor('kimi-k3', true))
    expect(options.tools).toBeUndefined()
    expect(captured[0].messageMetadata?.({ part: { type: 'start' } })).toEqual({ modelId: 'kimi-k3' })
  })

  it('keeps the selected model and its thinking options with web on', async () => {
    vi.stubEnv('MOONSHOT_API_KEY', 'sk-test')
    await route.POST(post({ chatId, messages, model: 'kimi-k3', web: true }))

    const options = streamText.mock.calls[0]?.[0] as {
      model?: unknown; tools?: { webSearch?: { execute?: unknown } }; providerOptions?: unknown
    }
    expect(options.model).toBeDefined()
    expect(typeof options.tools?.webSearch?.execute).toBe('function')
    expect(options.providerOptions).toEqual(providerOptionsFor('kimi-k3', true))
    expect(captured[0].messageMetadata?.({ part: { type: 'start' } })).toEqual({ modelId: 'kimi-k3' })
  })

  it('keeps no tools when web is off', async () => {
    vi.stubEnv('MOONSHOT_API_KEY', 'sk-test')
    await route.POST(post({ chatId, messages, model: 'kimi-k3' }))

    const options = streamText.mock.calls[0]?.[0] as { tools?: unknown; stopWhen?: unknown }
    expect(options.tools).toBeUndefined()
    expect(options.stopWhen).toBeUndefined()
  })

  it('stamps an Anthropic model when its key is configured', async () => {
    vi.stubEnv('ANTHROPIC_API_KEY', 'sk-test')
    await route.POST(post({ chatId, messages, model: 'claude-opus-5-5' }))

    expect(captured[0].messageMetadata?.({ part: { type: 'start' } })).toEqual({ modelId: 'claude-opus-5-5' })
  })

  it('drops DeepSeek web tool parts from history for every model', async () => {
    vi.stubEnv('GOOGLE_GENERATIVE_AI_API_KEY', 'sk-test')
    const res = await route.POST(post({ chatId, messages: webHistory, model: 'gemini-3.8-flash' }))
    expect(res.status).toBe(200)
    expect(JSON.stringify(sentMessages())).not.toContain('webSearch')
    expect(JSON.stringify(sentMessages())).toContain('Thirteen games.')

    await route.POST(post({ chatId, messages: webHistory, model: 'deepseek-flash' }))
    expect(JSON.stringify(sentMessages(1))).not.toContain('webSearch')
    expect(JSON.stringify(sentMessages(1))).toContain('Thirteen games.')
  })

  it('keeps a stopped web turn usable on the next request', async () => {
    const stoppedWebHistory = [
      { id: 'u1', role: 'user', parts: [{ type: 'text', text: 'games?' }] },
      {
        id: 'a1', role: 'assistant',
        parts: [{
          type: 'tool-webSearch', toolCallId: 'c7', state: 'input-available',
          input: { query: 'nba' }, output: undefined,
        }],
      },
      { id: 'u2', role: 'user', parts: [{ type: 'text', text: 'and now?' }] },
    ] as unknown as UIMessage[]
    const res = await route.POST(post({ chatId, messages: stoppedWebHistory }))

    expect(res.status).toBe(200)
    expect(JSON.stringify(sentMessages())).not.toContain('tool-call')
    expect(JSON.stringify(sentMessages())).toContain('and now?')
  })

  it('keeps client tool parts in history', async () => {
    await route.POST(post({ chatId, messages: clientHistory, web: true }))

    expect(JSON.stringify(sentMessages())).toContain('webSearch')
  })
})
