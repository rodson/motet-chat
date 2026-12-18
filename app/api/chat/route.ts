import {
  consumeStream,
  convertToModelMessages,
  generateId,
  getToolName,
  isFileUIPart,
  isStepCount,
  isToolUIPart,
  streamText,
  type ToolSet,
  type UIMessage,
} from 'ai'
import { verifyToolApprovalSignature } from 'ai/internal'
import { resolveModel } from '../../../lib/chat'
import { finalizeMessages, parseChatId } from '../../../lib/history'
import { saveChat } from '../../../lib/history-store'
import { modelById } from '../../../lib/models'
import { availableModelIds, providerOptionsFor, resolveLanguageModel } from '../../../lib/providers'
import { buildToolApproval, grantSpecifier } from '../../../lib/agent/permissions'
import { recordGrant, updateRun } from '../../../lib/agent/run'
import { resolveActiveTools } from '../../../lib/agent/tools'
import { ingestAttachments, snapshotWorkspace } from '../../../lib/agent/workspace'
import { budgetExceeded, prepareAgentStep } from '../../../lib/agent/loop'
import { buildSystemPrompt } from '../../../lib/prompt'

interface ChatRequest {
  messages: UIMessage[]
  chatId?: unknown
  model?: string
  think?: boolean
  web?: boolean
}

/** Server-side loop ceilings; never surfaced as host parameters. */
const MAX_STEPS = 20
const TIMEOUT = {
  totalMs: 5 * 60_000,
  stepMs: 60_000,
  toolMs: 30_000,
  tools: { webSearchMs: 15_000 },
}
/** The approval UI's "Always allow" button supplies this reason on the response. */
const ALWAYS_ALLOW_REASON = 'always allow'

const responseOptions = {
  // Keeps `source-url` parts in the stream for the library's sources popover.
  sendSources: true,
  onError: (error: unknown) => {
    console.error('[api/chat]', error)
    return error instanceof Error ? error.message : 'Something went wrong calling the model.'
  },
}

/**
 * "Always allow" is not an SDK concept; the smallest server-side equivalent is
 * a signed approval response carrying a fixed reason. Only after verifying the
 * SDK's HMAC signature do we derive a session grant from the bound tool input.
 * No client-supplied path/specifier string is ever trusted.
 */
async function recordAlwaysAllowGrants(
  chatId: string,
  uiMessages: UIMessage[],
  tools: ToolSet | undefined,
): Promise<void> {
  const secret = process.env.AGENT_APPROVAL_SECRET
  // Without a secret there is no signature to verify; the unsigned approval
  // flow still works, but no persistent "always allow" grant can be derived.
  if (!secret) return
  // Like the SDK's `collectToolApprovals`, only the resumed assistant message
  // can carry approval responses; stored history has no approval parts.
  const resumed = uiMessages.at(-1)
  if (resumed?.role !== 'assistant') return
  for (const part of resumed.parts) {
    if (!isToolUIPart(part) || part.state !== 'approval-responded') continue
    const { approval, toolCallId, input } = part
    if (
      !approval.approved ||
      approval.reason?.trim().toLowerCase() !== ALWAYS_ALLOW_REASON ||
      !approval.signature
    ) continue
    const tool = getToolName(part)
    if (!tools || !Object.hasOwn(tools, tool)) continue
    let verified = false
    try {
      verified = await verifyToolApprovalSignature({
        secret,
        signature: approval.signature,
        approvalId: approval.id,
        toolCallId,
        toolName: tool,
        input,
      })
    } catch {
      // A malformed/forged signature is simply not an approval, not a 500.
    }
    if (!verified) continue
    const specifier = grantSpecifier(tool, input)
    if (!specifier) continue
    recordGrant(chatId, tool, specifier)
  }
}

export async function POST(req: Request) {
  const { messages: uiMessages, chatId: chatIdRaw, model, think, web }: ChatRequest = await req.json()
  const chatId = parseChatId(chatIdRaw)
  if (!chatId) return Response.json({ error: 'Invalid chatId' }, { status: 400 })

  // The selected id is the only model id: web mode never substitutes another one.
  const modelId = resolveModel(model)
  const languageModel = resolveLanguageModel(modelId)
  if (!availableModelIds().includes(modelId) || !languageModel) {
    return Response.json(
      { error: `${modelById(modelId)?.keyEnv} is not set. Add it to .env.local and restart the dev server.` },
      { status: 400 },
    )
  }
  const tavilyKey = process.env.TAVILY_API_KEY
  if (web && !tavilyKey) {
    return Response.json(
      { error: 'TAVILY_API_KEY is not set. Add it to .env.local and restart the dev server.' },
      { status: 400 },
    )
  }
  const active = resolveActiveTools({
    model: modelId,
    modes: { think: think !== false, web: web === true },
    env: process.env,
    chatId,
  })
  const latest = uiMessages.at(-1)
  // Attachments are copied in before the turn-start snapshot so the snapshot
  // describes the workspace the model actually sees.
  ingestAttachments(chatId, latest?.parts.filter(isFileUIPart) ?? [])
  // Only a new user turn starts a snapshot; approval / askUser continuations
  // resume an assistant message and must not evict genuine turn-start snapshots.
  if (latest?.role === 'user') snapshotWorkspace(chatId, latest.id ?? chatId)
  await recordAlwaysAllowGrants(chatId, uiMessages, active.tools)

  // Old DeepSeek turns saved provider-executed tool parts; no chat endpoint
  // declared that tool, so drop them before sending the history to any model.
  const history: UIMessage[] = uiMessages.map((message) => ({
    ...message,
    parts: message.parts.filter((part) => !(isToolUIPart(part) && part.providerExecuted)),
  }))
  const messages = await convertToModelMessages(history, { ignoreIncompleteToolCalls: true })
  const startedAt = Date.now()
  const result = streamText({
    model: languageModel,
    system: buildSystemPrompt({ capabilities: active.capabilities, date: new Date() }),
    messages,
    tools: active.tools,
    stopWhen: [isStepCount(MAX_STEPS), budgetExceeded],
    timeout: TIMEOUT,
    abortSignal: req.signal,
    toolCallConcurrency: 1,
    prepareStep: prepareAgentStep,
    toolApproval: buildToolApproval({ registrations: active.registrations, chatId }),
    experimental_toolApprovalSecret: process.env.AGENT_APPROVAL_SECRET,
    providerOptions: providerOptionsFor(modelId, think !== false),
  })
  // originalMessages enables persistence mode (the response gets a stable id),
  // and onEnd saves the updated list even when the client stopped the stream.
  return result.toUIMessageStreamResponse({
    ...responseOptions,
    // Consumes the tee'd stream so an aborted response still reaches onEnd.
    consumeSseStream: consumeStream,
    originalMessages: uiMessages,
    generateMessageId: generateId,
    // The process block's header shows how long the turn worked; the start
    // event records which model answered in the stored message metadata.
    messageMetadata: ({ part }: { part: { type: string } }) => {
      if (part.type === 'start') return { modelId }
      if (part.type === 'finish') return { durationSeconds: (Date.now() - startedAt) / 1000 }
      return undefined
    },
    onEnd: ({ messages }: { messages: UIMessage[] }) => {
      const finalized = finalizeMessages(messages)
      saveChat({ id: chatId, messages: finalized })
      updateRun(chatId, {
        status: 'idle',
        stepCount: finalized.reduce(
          (count, message) =>
            count + message.parts.filter((part) => part.type === 'step-start').length,
          0,
        ),
      })
    },
  })
}
