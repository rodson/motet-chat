import { getToolName, isToolUIPart, type DynamicToolUIPart, type ToolUIPart, type UIMessage } from 'ai'
import type { AIModelOption, ChatMessagePart, CitationSource, ProcessStep } from 'motet-ui'

/** The models the selector offers, and the only ids the API route accepts. */
export const MODELS: AIModelOption[] = [
  {
    id: 'deepseek-flash',
    name: 'DeepSeek Flash',
    description: 'Fast and inexpensive, good for everyday chat',
    tag: 'Fast',
    icon: 'fast',
  },
  {
    id: 'deepseek-v4-pro',
    name: 'DeepSeek V4 Pro',
    description: 'Stronger reasoning, supports web search',
    tag: 'Reasoning',
    icon: 'reasoning',
  },
]

/** Keeps a model id from the request body inside the list above. */
export function resolveModel(id: unknown): string {
  return MODELS.find((model) => model.id === id)?.id ?? MODELS[0].id
}

/** What a step row says it did. */
const LABELS = { thinking: 'Thought', search: 'Searched the web', open: 'Opened a page' } as const

/** The first non-empty paragraph, with its whitespace collapsed. */
function firstLine(text: string): string {
  return text.split(/\n\s*\n/).map((block) => block.replace(/\s+/g, ' ').trim()).find(Boolean) ?? ''
}

/** Seconds the turn took, when the route recorded them. */
function readDuration(metadata: unknown): number | null {
  const seconds = (metadata as { durationSeconds?: unknown } | null | undefined)?.durationSeconds
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0 ? seconds : null
}

/** The name of the model recorded on this message; older messages have none. */
export function readModelName(metadata: unknown): string | undefined {
  const id = (metadata as { modelId?: unknown } | null | undefined)?.modelId
  return MODELS.find((model) => model.id === id)?.name
}

/** DeepSeek appends its call id as a fragment; it is not part of the page. */
function cleanUrl(url: string): string {
  const hash = url.indexOf('#')
  return hash !== -1 && url.startsWith('ws_call_id=', hash + 1) ? url.slice(0, hash) : url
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
  const sources: CitationSource[] = []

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

  message.parts.forEach((part, index) => {
    // Tool parts are checked first: their type is `tool-<name>` or `dynamic-tool`.
    if (isToolUIPart(part)) {
      steps.push(...toolSteps(part))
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
      case 'source-url':
        sources.push({ id: part.sourceId, title: part.title ?? part.url, url: part.url })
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

  // ChatMessage shows one source list per message, after the text.
  if (sources.length > 0) parts.push({ type: 'sources', sources })
  return parts
}
