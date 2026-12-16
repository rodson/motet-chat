import { convertToModelMessages, generateId, isToolUIPart, stepCountIs, streamText, type UIMessage } from 'ai'
import { resolveModel } from '../../../lib/chat'
import { createWebSearchTool } from '../../../lib/tavily'
import { finalizeMessages, parseChatId } from '../../../lib/history'
import { saveChat } from '../../../lib/history-store'
import { modelById } from '../../../lib/models'
import { availableModelIds, providerOptionsFor, resolveLanguageModel } from '../../../lib/providers'

interface ChatRequest {
  messages: UIMessage[]
  chatId?: unknown
  model?: string
  think?: boolean
  web?: boolean
}

const SYSTEM = "You are a concise, friendly assistant. Reply in the same language as the user's message. Keep answers short and direct."

const responseOptions = {
  // Keeps `source-url` parts in the stream for the library's sources popover.
  sendSources: true,
  onError: (error: unknown) => {
    console.error('[api/chat]', error)
    return error instanceof Error ? error.message : 'Something went wrong calling the model.'
  },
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
    system: SYSTEM,
    messages,
    tools: web && tavilyKey ? { webSearch: createWebSearchTool(tavilyKey) } : undefined,
    stopWhen: web ? stepCountIs(5) : undefined,
    providerOptions: providerOptionsFor(modelId, think !== false),
  })
  // originalMessages enables persistence mode (the response gets a stable id),
  // and onEnd saves the updated list even when the client stopped the stream.
  return result.toUIMessageStreamResponse({
    ...responseOptions,
    originalMessages: uiMessages,
    generateMessageId: generateId,
    // The process block's header shows how long the turn worked; the start
    // event records which model answered in the stored message metadata.
    messageMetadata: ({ part }: { part: { type: string } }) => {
      if (part.type === 'start') return { modelId }
      if (part.type === 'finish') return { durationSeconds: (Date.now() - startedAt) / 1000 }
      return undefined
    },
    onEnd: ({ messages }: { messages: UIMessage[] }) =>
      saveChat({ id: chatId, messages: finalizeMessages(messages) }),
  })
}
