import { getToolName, isToolUIPart, type DynamicToolUIPart, type ToolUIPart, type UIMessage } from 'ai'
import type { AIModelOption, ChatMessagePart, CitationSource, ToolCallData } from 'motet-ui'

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

/** Turns an AI SDK tool part into the data ToolCallCard takes. */
export function toToolCall(part: ToolUIPart | DynamicToolUIPart): ToolCallData {
  const name = getToolName(part)
  return {
    id: part.toolCallId,
    name,
    description: part.title,
    kind: 'search',
    status:
      part.state === 'output-available'
        ? 'success'
        : part.state === 'output-error' || part.state === 'output-denied'
          ? 'error'
          : 'running',
    input: part.input === undefined ? undefined : JSON.stringify(part.input, null, 2),
    output:
      part.state === 'output-available'
        ? JSON.stringify(part.output, null, 2)
        : part.state === 'output-error'
          ? part.errorText
          : part.state === 'output-denied'
            ? 'Denied by the user.'
            : undefined,
  }
}

/** Turns one AI SDK UI message into the parts ChatMessage renders. */
export function toMotetParts(message: UIMessage): ChatMessagePart[] {
  const parts: ChatMessagePart[] = []
  const sources: CitationSource[] = []

  for (const part of message.parts) {
    // Tool parts are checked first: their type is `tool-<name>` or `dynamic-tool`.
    if (isToolUIPart(part)) {
      parts.push({ type: 'tool', tool: toToolCall(part) })
      continue
    }
    switch (part.type) {
      case 'text':
        parts.push({ type: 'text', text: part.text })
        break
      case 'reasoning':
        parts.push({
          type: 'reasoning',
          status: part.state === 'streaming' ? 'thinking' : 'done',
          text: part.text,
        })
        break
      case 'source-url':
        sources.push({ id: part.sourceId, title: part.title ?? part.url, url: part.url })
        break
    }
  }

  // ChatMessage shows one source list per message, after the text.
  if (sources.length > 0) parts.push({ type: 'sources', sources })
  return parts
}
