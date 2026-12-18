import type { ModelMessage, StepResult, ToolSet } from 'ai'

/** Hard total-token budget for one streamText tool loop; checked only at step boundaries. */
export const MAX_LOOP_TOKENS = 100_000
/** Accumulated tokens above which old, oversized tool results are edited out of the prompt. */
export const CONTEXT_EDIT_TOKENS = 32_000
/** Tool result outputs longer than this (serialized characters) are candidates for editing. */
export const MAX_TOOL_RESULT_CHARS = 4_000
/** Most recent tool results kept verbatim, in message order. */
export const RECENT_TOOL_RESULTS = 3
/** Bounded handle replacing an old large result; the model can re-read the workspace file. */
export const CLEARED_TOOL_RESULT =
  '[Old tool result cleared by context editing; re-read the workspace file if needed.]'

type ToolMessage = Extract<ModelMessage, { role: 'tool' }>
type ToolResultPart = Extract<ToolMessage['content'][number], { type: 'tool-result' }>

function positive(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

/** Tokens spent by one step; performance is only a fallback when usage is unavailable. */
function stepTokens(step: StepResult<ToolSet>): number {
  const usage = step.usage
  const reported =
    positive(usage?.totalTokens) || positive(usage?.inputTokens) + positive(usage?.outputTokens)
  if (reported > 0) return reported
  // Wall-clock cancellation is streamText's timeout + abortSignal, not a stop
  // condition; performance only estimates tokens for providers that omit usage.
  const performance = step.performance
  const seconds = positive(performance?.stepTimeMs) / 1000
  return positive(performance?.effectiveTotalTokensPerSecond) * seconds
}

function accumulatedTokens(steps: StepResult<ToolSet>[]): number {
  return steps.reduce((total, step) => total + stepTokens(step), 0)
}

/** Custom StopCondition: stop the loop once accumulated token usage reaches the ceiling. */
export function budgetExceeded(options: { steps: StepResult<ToolSet>[] }): boolean {
  return accumulatedTokens(options.steps) >= MAX_LOOP_TOKENS
}

function serializedLength(value: unknown): number {
  try {
    const serialized = JSON.stringify(value)
    return serialized === undefined ? 0 : serialized.length
  } catch {
    return 0
  }
}

function outputChars(output: ToolResultPart['output']): number {
  switch (output.type) {
    case 'text':
    case 'error-text':
      return output.value.length
    case 'json':
    case 'error-json':
    case 'content':
      // Covers text and file content parts without inspecting provider-specific shapes.
      return serializedLength(output.value)
    default:
      return 0
  }
}

interface ResultPosition {
  messageIndex: number
  partIndex: number
  part: ToolResultPart
}

/**
 * Context editing only: replace old oversized tool result outputs with a bounded
 * handle. The most recent results, small results, system/user/assistant messages
 * and approval parts are kept as-is. Returning undefined leaves the outer call's
 * settings (system, activeTools, model, instructions) completely untouched.
 */
export function prepareAgentStep(options: {
  messages: ModelMessage[]
  steps: StepResult<ToolSet>[]
}): { messages?: ModelMessage[] } | undefined {
  const { messages, steps } = options
  if (steps.length === 0 || accumulatedTokens(steps) < CONTEXT_EDIT_TOKENS) return undefined

  const positions: ResultPosition[] = []
  messages.forEach((message, messageIndex) => {
    if (message.role !== 'tool') return
    message.content.forEach((part, partIndex) => {
      if (part.type === 'tool-result') positions.push({ messageIndex, partIndex, part })
    })
  })

  const oldResults = positions
    .slice(0, Math.max(0, positions.length - RECENT_TOOL_RESULTS))
    .filter(({ part }) => outputChars(part.output) > MAX_TOOL_RESULT_CHARS)
  if (oldResults.length === 0) return undefined

  const replacements = new Map<number, Map<number, ToolResultPart>>()
  for (const { messageIndex, partIndex, part } of oldResults) {
    let byPart = replacements.get(messageIndex)
    if (byPart === undefined) {
      byPart = new Map()
      replacements.set(messageIndex, byPart)
    }
    byPart.set(partIndex, {
      ...part,
      output: { type: 'text', value: CLEARED_TOOL_RESULT },
    })
  }

  const edited: ModelMessage[] = messages.map((message, messageIndex) => {
    const byPart = replacements.get(messageIndex)
    if (byPart === undefined || message.role !== 'tool') return message
    return {
      ...message,
      content: message.content.map((part, partIndex) => byPart.get(partIndex) ?? part),
    }
  })
  return { messages: edited }
}
