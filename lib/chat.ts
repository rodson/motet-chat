import { getToolName, type DynamicToolUIPart, type ToolUIPart, type UIMessage } from 'ai'
import type { CitationSource, ProcessStep } from 'motet-ui'
import { toMotetParts as fromUIMessage, type MotetPartRules, type ToolPartMapping } from 'motet-ui/ai-sdk'

export { MODELS, resolveModel } from './models'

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

/** Tavily results become citations; the adapter validates, cleans and dedups them. */
function toolSources(part: ToolUIPart | DynamicToolUIPart): CitationSource[] {
  if (part.state !== 'output-available') return []
  const results = (part.output as { results?: unknown } | undefined)?.results
  if (!Array.isArray(results)) return []
  const sources: CitationSource[] = []
  for (const item of results) {
    if (typeof item !== 'object' || item === null) continue
    const result = item as { title?: unknown; url?: unknown; favicon?: unknown }
    if (typeof result.url !== 'string') continue
    sources.push({
      id: '',
      title: typeof result.title === 'string' ? result.title : result.url,
      url: result.url,
      ...(typeof result.favicon === 'string' ? { favicon: result.favicon } : {}),
    })
  }
  return sources
}

/**
 * This app's content policy for the library's `motet-ui/ai-sdk` adapter: how a
 * step reads, which text answers the turn, and where citations come from.
 * The adapter owns assembly, URL validation, dedup and the process part.
 */
const chatPartRules: MotetPartRules = {
  reasoning: thinkingStep,
  tool: (part): ToolPartMapping => ({ steps: toolSteps(part), sources: toolSources(part) }),
  answer: (texts) => texts.reduce((last, text, index) => (text.trim() !== '' ? index : last), -1),
  url: cleanUrl,
  duration: readDuration,
}

/** Turns one AI SDK UI message into the parts ChatMessage renders. */
export function toMotetParts(message: UIMessage) {
  return fromUIMessage(message, { rules: chatPartRules })
}
