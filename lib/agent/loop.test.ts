import { beforeEach, describe, expect, it } from 'vitest'
import type { ModelMessage, PrepareStepFunction, StepResult, StopCondition, ToolSet } from 'ai'

let loop: typeof import('./loop')

beforeEach(async () => {
  loop = await import('./loop')
})

/**
 * Minimal StepResult-shaped fixture: the loop helpers only read usage (token
 * accounting), performance (the estimate when usage is missing) and messages.
 */
function makeStep(fields: {
  totalTokens?: number
  inputTokens?: number
  outputTokens?: number
  rate?: number
  stepTimeMs?: number
  messages?: ModelMessage[]
}): StepResult<ToolSet> {
  return {
    usage: {
      inputTokens: fields.inputTokens,
      outputTokens: fields.outputTokens,
      totalTokens: fields.totalTokens,
    },
    performance: {
      effectiveTotalTokensPerSecond: fields.rate ?? 0,
      stepTimeMs: fields.stepTimeMs ?? 0,
    },
    messages: fields.messages ?? [],
  } as unknown as StepResult<ToolSet>
}

function toolResult(id: string, value: string, outputType: 'text' | 'json' = 'text'): ModelMessage {
  return {
    role: 'tool',
    content: [
      {
        type: 'tool-result',
        toolCallId: id,
        toolName: 'readFile',
        output:
          outputType === 'text'
            ? { type: 'text', value }
            : { type: 'json', value: { text: value } },
      },
    ],
  }
}

function outputOf(message: ModelMessage): unknown {
  if (message.role !== 'tool') throw new Error('Expected a tool message')
  const part = message.content[0]
  if (part.type !== 'tool-result') throw new Error('Expected a tool result part')
  return part.output
}

function partOf(message: ModelMessage): { toolCallId: string; toolName: string } {
  if (message.role !== 'tool') throw new Error('Expected a tool message')
  const part = message.content[0]
  if (part.type !== 'tool-result') throw new Error('Expected a tool result part')
  return { toolCallId: part.toolCallId, toolName: part.toolName }
}

interface EditingFixture {
  system: ModelMessage
  user: ModelMessage
  messages: ModelMessage[]
  big: string
  small: string
}

function editingMessages(): EditingFixture {
  const system: ModelMessage = { role: 'system', content: 'You are a workspace helper.' }
  const user: ModelMessage = {
    role: 'user',
    content: [{ type: 'text', text: 'Summarize the CSVs.' }],
  }
  const big = 'x'.repeat(loop.MAX_TOOL_RESULT_CHARS + 1)
  const small = 'ok'
  return {
    system,
    user,
    big,
    small,
    messages: [
      system,
      user,
      toolResult('old-1', big),
      toolResult('old-2', big, 'json'),
      toolResult('old-3', small),
      toolResult('recent-1', big),
      toolResult('recent-2', big),
      toolResult('recent-3', big),
    ],
  }
}

describe('agent loop budget', () => {
  it('stops when accumulated usage exceeds the budget', () => {
    const steps = [
      makeStep({ totalTokens: Math.floor(loop.MAX_LOOP_TOKENS * 0.6) }),
      makeStep({
        inputTokens: Math.floor(loop.MAX_LOOP_TOKENS * 0.3),
        outputTokens: Math.floor(loop.MAX_LOOP_TOKENS * 0.2),
      }),
    ]
    expect(loop.budgetExceeded({ steps })).toBe(true)
    expect(loop.budgetExceeded({ steps: [makeStep({ totalTokens: loop.MAX_LOOP_TOKENS })] })).toBe(
      true,
    )
  })

  it('does not stop below the budget', () => {
    expect(
      loop.budgetExceeded({ steps: [makeStep({ totalTokens: loop.MAX_LOOP_TOKENS - 1 })] }),
    ).toBe(false)
    expect(
      loop.budgetExceeded({
        steps: [makeStep({ totalTokens: 10 }), makeStep({ inputTokens: 20, outputTokens: 30 })],
      }),
    ).toBe(false)
    // Wall-clock cancellation belongs to timeout + abortSignal, not this stop condition.
    expect(
      loop.budgetExceeded({
        steps: [makeStep({ totalTokens: 10, rate: 0, stepTimeMs: 10 * 60 * 1000 })],
      }),
    ).toBe(false)
  })

  it('estimates tokens from performance when a provider omits usage', () => {
    const rate = 100
    const stepTimeMs = (loop.MAX_LOOP_TOKENS / rate) * 1000 / 2
    const step = makeStep({ rate, stepTimeMs })
    expect(loop.budgetExceeded({ steps: [step] })).toBe(false)
    expect(loop.budgetExceeded({ steps: [step, step] })).toBe(true)
  })

  it('keeps an empty steps array running', () => {
    const { messages } = editingMessages()
    expect(loop.budgetExceeded({ steps: [] })).toBe(false)
    expect(loop.prepareAgentStep({ messages, steps: [] })).toBeUndefined()
    expect(loop.budgetExceeded({ steps: [makeStep({})] })).toBe(false)
  })
})

describe('agent loop context editing', () => {
  it('drops old large tool results while keeping recent ones', () => {
    const { messages, system, user, big, small } = editingMessages()
    const steps = [makeStep({ totalTokens: loop.CONTEXT_EDIT_TOKENS, messages })]
    const result = loop.prepareAgentStep({ messages, steps })
    expect(result).toBeDefined()
    const edited = result!.messages!
    expect(edited).toHaveLength(messages.length)
    expect(edited[0]).toBe(system)
    expect(edited[1]).toBe(user)
    expect(outputOf(edited[2])).toEqual({ type: 'text', value: loop.CLEARED_TOOL_RESULT })
    expect(partOf(edited[2])).toEqual({ toolCallId: 'old-1', toolName: 'readFile' })
    expect(outputOf(edited[3])).toEqual({ type: 'text', value: loop.CLEARED_TOOL_RESULT })
    expect(partOf(edited[3])).toEqual({ toolCallId: 'old-2', toolName: 'readFile' })
    // Small old results and the most recent ones are untouched.
    expect(edited[4]).toBe(messages[4])
    expect(outputOf(edited[4])).toEqual({ type: 'text', value: small })
    for (let i = 5; i < edited.length; i++) expect(edited[i]).toBe(messages[i])
    expect(outputOf(edited[5])).toEqual({ type: 'text', value: big })
    // The input array is not mutated.
    expect(outputOf(messages[2])).toEqual({ type: 'text', value: big })
  })

  it('does not change system or activeTools', () => {
    const { messages, system } = editingMessages()
    const steps = [makeStep({ totalTokens: loop.CONTEXT_EDIT_TOKENS, messages })]
    const result = loop.prepareAgentStep({ messages, steps })
    expect(result).toBeDefined()
    expect(Object.keys(result!)).toEqual(['messages'])
    expect('system' in result!).toBe(false)
    expect('activeTools' in result!).toBe(false)
    expect('model' in result!).toBe(false)
    expect('instructions' in result!).toBe(false)
    expect(result!.messages![0]).toBe(system)
  })

  it('leaves messages untouched below the context edit budget', () => {
    const { messages, system } = editingMessages()
    const steps = [makeStep({ totalTokens: loop.CONTEXT_EDIT_TOKENS - 1, messages })]
    expect(loop.prepareAgentStep({ messages, steps })).toBeUndefined()
    expect(loop.prepareAgentStep({ messages: [system], steps })).toBeUndefined()
  })

  it('matches the streamText stopWhen and prepareStep shapes', () => {
    const stopCondition: StopCondition<ToolSet> = loop.budgetExceeded
    const prepareStep: PrepareStepFunction<ToolSet> = loop.prepareAgentStep
    expect(stopCondition({ steps: [] })).toBe(false)
    expect(typeof prepareStep).toBe('function')
  })
})
