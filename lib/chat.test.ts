import { describe, expect, it } from 'vitest'
import type { UIMessage } from 'ai'
import { toMotetParts, resolveModel, readModelName, formatDoneLabel, MODELS } from './chat'

const message = (parts: unknown[], metadata?: unknown): UIMessage =>
  ({ id: 'a1', role: 'assistant', parts, metadata }) as unknown as UIMessage

const text = (value: string) => ({ type: 'text', text: value })
const reasoning = (value: string, state: 'streaming' | 'done' = 'done', id = 'r1') => ({
  type: 'reasoning', id, text: value, state,
})
const search = (queries: string[], toolCallId = 'c1') => ({
  type: 'dynamic-tool', toolName: 'webSearch', toolCallId, state: 'output-available', input: {},
  output: { status: 'completed', action: { type: 'search', queries } }, providerExecuted: true,
})
const open = (url: string, toolCallId = 'c2') => ({
  type: 'dynamic-tool', toolName: 'webSearch', toolCallId, state: 'output-available', input: {},
  output: { status: 'completed', action: { type: 'open_page', url } }, providerExecuted: true,
})

const stepsOf = (parts: unknown[], streaming = false) => {
  const block = toMotetParts(message(parts), { streaming }).find((part) => part.type === 'process')
  return block?.type === 'process' ? block.steps : undefined
}

const tavily = (queries: string[] = ['nba']) => ({
  type: 'tool-webSearch', toolCallId: 'c9', state: 'output-available', input: { query: queries[0] },
  output: { action: { type: 'search', queries }, results: [] },
})

describe('toMotetParts', () => {
  it('keeps a user message as its text parts', () => {
    const user = { id: 'u1', role: 'user', parts: [text('one'), text('two')] } as unknown as UIMessage
    expect(toMotetParts(user, { streaming: false })).toEqual([
      { type: 'text', text: 'one' },
      { type: 'text', text: 'two' },
    ])
  })

  it('leaves a turn without reasoning or tools as plain text', () => {
    expect(toMotetParts(message([text('one'), { type: 'step-start' }, text('two')]), { streaming: false })).toEqual([
      { type: 'text', text: 'one' },
      { type: 'text', text: 'two' },
    ])
  })

  it('puts one process part first, then the answer, then the sources part', () => {
    const parts = [
      { type: 'step-start' },
      reasoning('Let me look'),
      search(['nba games today', 'ws_call_id=call_1']),
      open('https://www.nba.com/games#ws_call_id=call_2'),
      text('Thirteen games.'),
      { type: 'source-url', sourceId: 's1', url: 'https://example.com/a', title: 'A' },
    ]
    expect(toMotetParts(message(parts, { durationSeconds: 47.2 }), { streaming: false })).toEqual([
      {
        type: 'process',
        status: 'done',
        durationSeconds: 47.2,
        steps: [
          { id: 'r1', kind: 'thinking', label: 'Thought: Let me look', detail: 'Let me look' },
          { id: 'c1-q0', kind: 'search', label: 'Searched the web: nba games today' },
          { id: 'c2', kind: 'open', label: 'Opened a page: https://www.nba.com/games' },
        ],
      },
      { type: 'text', text: 'Thirteen games.' },
      { type: 'sources', sources: [{ id: 's1', title: 'A', url: 'https://example.com/a' }] },
    ])
  })

  it('maps source-url parts to a sources part', () => {
    const parts = [text('Answer.'), { type: 'source-url', sourceId: 's1', url: 'https://example.com/a', title: 'A' }]
    expect(toMotetParts(message(parts), { streaming: false })).toEqual([
      { type: 'text', text: 'Answer.' },
      { type: 'sources', sources: [{ id: 's1', title: 'A', url: 'https://example.com/a' }] },
    ])
  })

  it('collects Tavily tool results into a sources part', () => {
    const parts = [
      text('Answer.'),
      {
        type: 'tool-webSearch', toolCallId: 'c1', state: 'output-available', input: {},
        output: {
          action: { type: 'search', queries: ['nba'] },
          results: [{ title: 'Scores', url: 'https://espn.test/nba', favicon: 'https://cdn.test/fav.png' }],
        },
      },
    ]
    expect(toMotetParts(message(parts), { streaming: false }).at(-1)).toEqual({
      type: 'sources',
      sources: [{ id: 'https://espn.test/nba', title: 'Scores', url: 'https://espn.test/nba', favicon: 'https://cdn.test/fav.png' }],
    })
  })

  it('deduplicates urls across tool results and source-url', () => {
    const parts = [
      text('Answer.'),
      { type: 'source-url', sourceId: 's1', url: 'https://x.test/p', title: 'From source' },
      {
        type: 'tool-webSearch', toolCallId: 'c1', state: 'output-available', input: {},
        output: { action: { type: 'search', queries: ['x'] }, results: [{ title: 'From tool', url: 'https://x.test/p' }] },
      },
    ]
    expect(toMotetParts(message(parts), { streaming: false }).at(-1)).toMatchObject({
      type: 'sources', sources: [{ id: 's1', title: 'From source', url: 'https://x.test/p' }],
    })
  })

  it('strips the ws_call_id fragment from tool result urls', () => {
    const parts = [{
      type: 'tool-webSearch', toolCallId: 'c1', state: 'output-available', input: {},
      output: { action: { type: 'search', queries: ['x'] }, results: [{ title: 'Page', url: 'https://x.test/p#ws_call_id=call_1' }] },
    }]
    expect(toMotetParts(message(parts), { streaming: false }).at(-1)).toEqual({
      type: 'sources', sources: [{ id: 'https://x.test/p', title: 'Page', url: 'https://x.test/p' }],
    })
  })

  it('skips unsafe urls in sources', () => {
    const parts = [
      text('Answer.'),
      { type: 'source-url', sourceId: 'a', url: 'javascript:alert(1)' },
      { type: 'source-url', sourceId: 'b', url: '/relative' },
      {
        type: 'tool-webSearch', toolCallId: 'c1', state: 'output-available', input: {},
        output: { action: { type: 'search', queries: ['x'] }, results: [{ title: 'Safe', url: 'https://x.test/p', favicon: 'javascript:alert(1)' }] },
      },
    ]
    expect(toMotetParts(message(parts), { streaming: false }).at(-1)).toEqual({
      type: 'sources', sources: [{ id: 'https://x.test/p', title: 'Safe', url: 'https://x.test/p' }],
    })
  })

  it('marks the block running while the turn streams, whatever the steps say', () => {
    const parts = [reasoning('Done thinking'), text('Answer')]
    expect(toMotetParts(message(parts), { streaming: true })[0]).toMatchObject({ type: 'process', status: 'running' })
    expect(toMotetParts(message(parts), { streaming: false })[0]).toMatchObject({ status: 'done' })
  })

  it('reads the duration from message metadata and ignores anything else', () => {
    const block = (metadata: unknown) => toMotetParts(message([reasoning('x'), text('y')], metadata), { streaming: false })[0]
    expect(block({ durationSeconds: 0 })).toMatchObject({ durationSeconds: 0 })
    expect(block({ durationSeconds: 12.5 })).toMatchObject({ durationSeconds: 12.5 })
    expect(block({})).toMatchObject({ durationSeconds: null })
    expect(block({ durationSeconds: '12' })).toMatchObject({ durationSeconds: null })
    expect(block({ durationSeconds: -1 })).toMatchObject({ durationSeconds: null })
    expect(block({ durationSeconds: Number.NaN })).toMatchObject({ durationSeconds: null })
    expect(block(undefined)).toMatchObject({ durationSeconds: null })
  })

  it('keeps narration as a note and the last non-empty text as the answer', () => {
    const parts = [reasoning('a'), text('Looking it up.'), search(['x']), text(''), text('Done.')]
    expect(toMotetParts(message(parts), { streaming: false })).toEqual([
      {
        type: 'process',
        status: 'done',
        durationSeconds: null,
        steps: [
          { id: 'r1', kind: 'thinking', label: 'Thought: a', detail: 'a' },
          { id: 'note-1', kind: 'note', label: 'Looking it up.' },
          { id: 'c1-q0', kind: 'search', label: 'Searched the web: x' },
        ],
      },
      { type: 'text', text: 'Done.' },
    ])
  })

  it('folds steps that arrive after the answer into the same block', () => {
    expect(toMotetParts(message([text('Looking it up.'), search(['x'])]), { streaming: false })).toEqual([
      {
        type: 'process',
        status: 'done',
        durationSeconds: null,
        steps: [{ id: 'c1-q0', kind: 'search', label: 'Searched the web: x' }],
      },
      { type: 'text', text: 'Looking it up.' },
    ])
  })

  it('keeps a turn stopped before it answered as a block with no answer and no blank rows', () => {
    const parts = [reasoning('', 'streaming', 'r0'), text('   '), reasoning('Real thought'), text('')]
    expect(toMotetParts(message(parts), { streaming: false })).toEqual([
      {
        type: 'process',
        status: 'done',
        durationSeconds: null,
        steps: [{ id: 'r1', kind: 'thinking', label: 'Thought: Real thought', detail: 'Real thought' }],
      },
    ])
  })

  it('labels a long thought with its first line and keeps the whole text as detail', () => {
    const long = 'First line\nstill the first line\n\nSecond paragraph.'
    expect(stepsOf([reasoning(long), text('Answer')])).toEqual([
      { id: 'r1', kind: 'thinking', label: 'Thought: First line still the first line', detail: long },
    ])
  })

  it('gives a single-paragraph thought its full text as its body', () => {
    const long = 'One paragraph that runs on and on, with no blank line anywhere in it, far past the width of a row.'
    expect(stepsOf([reasoning(long), text('Answer')])).toEqual([
      { id: 'r1', kind: 'thinking', label: `Thought: ${long}`, detail: long },
    ])
  })

  it('marks a streaming thought as running', () => {
    expect(stepsOf([reasoning('Thinking', 'streaming')])).toEqual([
      { id: 'r1', kind: 'thinking', label: 'Thought: Thinking', detail: 'Thinking', status: 'running' },
    ])
  })

  it('skips junk queries and strips only the ws_call_id fragment', () => {
    const parts = [
      search(['a', 'ws_call_id=call_1']),
      open('https://x.test/p#ws_call_id=call_2'),
      open('https://x.test/q#top', 'c3'),
    ]
    expect(stepsOf(parts)?.map((step) => step.label)).toEqual([
      'Searched the web: a',
      'Opened a page: https://x.test/p',
      'Opened a page: https://x.test/q#top',
    ])
  })

  it('reads the action from callProviderMetadata while there is no output yet', () => {
    const pending = {
      type: 'dynamic-tool', toolName: 'webSearch', toolCallId: 'c4', state: 'input-available', input: {},
      callProviderMetadata: { deepseek: { webSearchCall: { action: { type: 'search', queries: ['x', 'ws_call_id=call_4'] } } } },
      providerExecuted: true,
    }
    expect(stepsOf([pending])).toEqual([{ id: 'c4-q0', kind: 'search', label: 'Searched the web: x', status: 'running' }])
  })

  it('falls back to a generic row for other tools, and marks failures', () => {
    const lookup = { type: 'dynamic-tool', toolName: 'lookup', toolCallId: 'c9', state: 'output-available', input: { id: 7 }, output: { ok: true } }
    const failed = { type: 'dynamic-tool', toolName: 'webSearch', toolCallId: 'c8', state: 'output-error', input: {}, errorText: 'boom' }
    const failedSearch = { ...search(['y'], 'c7'), output: { status: 'failed', action: { type: 'search', queries: ['y'] } } }
    expect(stepsOf([lookup, failed, failedSearch])).toEqual([
      { id: 'c9', kind: 'tool', label: 'Ran lookup', detail: '{\n  "input": {\n    "id": 7\n  },\n  "output": {\n    "ok": true\n  }\n}' },
      { id: 'c8', kind: 'tool', label: 'Ran webSearch', detail: 'boom', status: 'error' },
      { id: 'c7-q0', kind: 'search', label: 'Searched the web: y', status: 'error' },
    ])
  })
})

describe('formatDoneLabel', () => {
  it('shows the whole-second duration and the step count', () => {
    expect(formatDoneLabel({ durationSeconds: 12, stepCount: 3 })).toBe('Worked for 12s · 3 steps')
    expect(formatDoneLabel({ durationSeconds: 0, stepCount: 0 })).toBe('Worked for 0s · 0 steps')
  })

  it('rounds a fractional duration to one decimal', () => {
    expect(formatDoneLabel({ durationSeconds: 12.25, stepCount: 2 })).toBe('Worked for 12.3s · 2 steps')
  })

  it('falls back to Done for an unknown or invalid duration', () => {
    expect(formatDoneLabel({ durationSeconds: null, stepCount: 4 })).toBe('Done · 4 steps')
    expect(formatDoneLabel({ durationSeconds: -1, stepCount: 1 })).toBe('Done · 1 steps')
    expect(formatDoneLabel({ durationSeconds: Number.NaN, stepCount: 1 })).toBe('Done · 1 steps')
  })
})

describe('Tavily tool parts', () => {
  it('shows a search step for a Tavily tool result', () => {
    expect(stepsOf([tavily(), text('Answer.')])).toEqual([
      { id: 'c9-q0', kind: 'search', label: 'Searched the web: nba' },
    ])
  })
})

describe('resolveModel', () => {
  it('accepts a model from the list', () => {
    expect(resolveModel('deepseek-flash')).toBe('deepseek-flash')
    expect(resolveModel('deepseek-v4-pro')).toBe('deepseek-v4-pro')
  })

  it('falls back to the first model for anything else', () => {
    expect(resolveModel('anything-else')).toBe(MODELS[0].id)
    expect(resolveModel(undefined)).toBe(MODELS[0].id)
  })
})

describe('readModelName', () => {
  it('names the model that answered this message', () => {
    expect(readModelName({ modelId: 'deepseek-flash' })).toBe('DeepSeek Flash')
    expect(readModelName({ modelId: 'deepseek-v4-pro', durationSeconds: 2 })).toBe('DeepSeek V4 Pro')
    expect(readModelName({ modelId: 'gemini-3.8-flash' })).toBe('Gemini 3.8 Flash')
  })

  it('shows nothing when the message has no recorded model', () => {
    expect(readModelName(undefined)).toBeUndefined()
    expect(readModelName({})).toBeUndefined()
    expect(readModelName({ modelId: 'retired-model' })).toBeUndefined()
    expect(readModelName({ modelId: 42 })).toBeUndefined()
    expect(readModelName(null)).toBeUndefined()
  })
})
