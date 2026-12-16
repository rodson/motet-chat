import { getToolName, isToolUIPart, type DynamicToolUIPart, type ToolUIPart, type UIMessage } from 'ai'
import type { ChatMessagePart, CitationSource, ProcessStep } from 'motet-ui'

export { MODELS, resolveModel, readModelName } from './models'

/** What a step row says it did. */
const LABELS = { thinking: 'Thought', search: 'Searched the web', open: 'Opened a page' } as const

/** The first non-empty paragraph, with its whitespace collapsed. */
function firstLine(text: string): string {
  return text.split(/\n\s*\n/).map((block) => block.replace(/\s+/g, ' ').trim()).find(Boolean) ?? ''
}

/** Restores the step count the library's default done label dropped. */
export function formatDoneLabel({
  durationSeconds,
  stepCount,
}: {
  durationSeconds: number | null
  stepCount: number
}): string {
  const known = typeof durationSeconds === 'number' && Number.isFinite(durationSeconds) && durationSeconds >= 0
  const duration = known
    ? `Worked for ${Number.isInteger(durationSeconds) ? durationSeconds : durationSeconds.toFixed(1)}s`
    : 'Done'
  return `${duration} · ${stepCount} steps`
}

/** Seconds the turn took, when the route recorded them. */
function readDuration(metadata: unknown): number | null {
  const seconds = (metadata as { durationSeconds?: unknown } | null | undefined)?.durationSeconds
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? seconds : null
}

/** DeepSeek appends its call id as a fragment; it is not part of the page. */
function cleanUrl(url: string): string {
  const hash = url.indexOf('#')
  return hash !== -1 && url.startsWith('ws_call_id=', hash + 1) ? url.slice(0, hash) : url
}

/** Model output can carry arbitrary URLs; only web URLs become citations. */
function isWebUrl(url: string): boolean {
  try {
    const { protocol } = new URL(url)
    return protocol === 'http:' || protocol === 'https:'
  } catch {
    return false
  }
}

/** One row for a reasoning part, or nothing while it has no text. */
function thinkingStep(
  part: { id?: string; text: string; state?: 'streaming' | 'done' },
  index: number,
): ProcessStep | undefined {
  const head = firstLine(part.text)
  if (head === '') return undefined
  return {
    id: part.id ?? `reasoning-${index}`,
    kind: 'thinking',
    label: `${LABELS.thinking}: ${head}`,
    detail: part.text,
    status: part.state === 'streaming' ? 'running' : undefined,
  }
}

/** `undefined` for a call that finished; the row status otherwise. */
function toolStatus(part: ToolUIPart | DynamicToolUIPart): ProcessStep['status'] {
  if (part.state === 'output-error' || part.state === 'output-denied') return 'error'
  if (part.state !== 'output-available') return 'running'
  return (part.output as { status?: unknown } | undefined)?.status === 'failed' ? 'error' : undefined
}

/** What the provider says the web search did, before or after its result arrives. */
function readAction(part: ToolUIPart | DynamicToolUIPart): { type?: unknown; queries?: unknown; url?: unknown } | undefined {
  const output = part.state === 'output-available' ? part.output : undefined
  const fromOutput = (output as { action?: unknown } | undefined)?.action
  const call = 'callProviderMetadata' in part ? part.callProviderMetadata : undefined
  const fromCall = (call?.deepseek as unknown as { webSearchCall?: { action?: unknown } } | undefined)?.webSearchCall?.action
  const action = fromOutput ?? fromCall
  return typeof action === 'object' && action !== null ? action : undefined
}

/** The rows one tool call contributes: one per query, one for a page, one otherwise. */
function toolSteps(part: ToolUIPart | DynamicToolUIPart): ProcessStep[] {
  const status = toolStatus(part)
  const action = readAction(part)

  if (action?.type === 'search' && Array.isArray(action.queries)) {
    return action.queries
      .filter((query): query is string => typeof query === 'string' && !query.startsWith('ws_call_id='))
      .map((query, n) => ({
        id: `${part.toolCallId}-q${n}`,
        kind: 'search',
        label: `${LABELS.search}: ${query}`,
        status,
      }))
  }
  if (action?.type === 'open_page' && typeof action.url === 'string') {
    return [{ id: part.toolCallId, kind: 'open', label: `${LABELS.open}: ${cleanUrl(action.url)}`, status }]
  }

  const detail =
    part.state === 'output-available'
      ? JSON.stringify({ input: part.input, output: part.output }, null, 2)
      : part.state === 'output-error'
        ? part.errorText
        : part.state === 'output-denied'
          ? 'Denied by the user.'
          : undefined
  return [{ id: part.toolCallId, kind: 'tool', label: `Ran ${getToolName(part)}`, detail, status }]
}

/**
 * Turns one AI SDK UI message into the parts ChatMessage renders. An assistant
 * turn that thought or called tools becomes one `process` part, first, followed
 * by the answer; anything else is plain text.
 */
export function toMotetParts(message: UIMessage, { streaming }: { streaming: boolean }): ChatMessagePart[] {
  const parts: ChatMessagePart[] = []

  if (message.role === 'user') {
    for (const part of message.parts) {
      if (part.type === 'text') parts.push({ type: 'text', text: part.text })
    }
    return parts
  }

  // The answer is the last thing the model wrote; everything before it is process.
  const answerIndex = message.parts.reduce(
    (last, part, index) => (part.type === 'text' && part.text.trim() !== '' ? index : last),
    -1,
  )
  const steps: ProcessStep[] = []
  const sources: CitationSource[] = []
  const seen = new Set<string>()
  const addSource = (id: string, title: string, rawUrl: string, favicon?: string) => {
    const url = cleanUrl(rawUrl)
    if (!isWebUrl(url) || seen.has(url)) return
    seen.add(url)
    sources.push({
      id: id || url,
      title: title || url,
      url,
      ...(favicon && isWebUrl(favicon) ? { favicon } : {}),
    })
  }

  message.parts.forEach((part, index) => {
    // Tool parts are checked first: their type is `tool-<name>` or `dynamic-tool`.
    if (isToolUIPart(part)) {
      steps.push(...toolSteps(part))
      if (part.state === 'output-available') {
        const results = (part.output as { results?: unknown } | undefined)?.results
        if (Array.isArray(results)) {
          for (const item of results) {
            if (typeof item !== 'object' || item === null) continue
            const result = item as { title?: unknown; url?: unknown; favicon?: unknown }
            if (typeof result.url !== 'string') continue
            addSource(
              '',
              typeof result.title === 'string' ? result.title : result.url,
              result.url,
              typeof result.favicon === 'string' ? result.favicon : undefined,
            )
          }
        }
      }
      return
    }
    if (part.type === 'source-url') {
      addSource(part.sourceId ?? '', part.title ?? '', part.url)
      return
    }
    switch (part.type) {
      case 'reasoning': {
        const step = thinkingStep(part, index)
        if (step) steps.push(step)
        break
      }
      case 'text':
        if (part.text.trim() !== '' && index !== answerIndex) {
          steps.push({ id: `note-${index}`, kind: 'note', label: part.text })
        }
        break
    }
  })

  const answer = message.parts[answerIndex]
  if (steps.some((step) => step.kind !== 'note')) {
    parts.push({
      type: 'process',
      status: streaming ? 'running' : 'done',
      durationSeconds: readDuration(message.metadata),
      steps,
    })
    if (answer?.type === 'text') parts.push({ type: 'text', text: answer.text })
  } else {
    for (const part of message.parts) {
      if (part.type === 'text' && part.text.trim() !== '') parts.push({ type: 'text', text: part.text })
    }
  }

  if (sources.length > 0) parts.push({ type: 'sources', sources })
  return parts
}
