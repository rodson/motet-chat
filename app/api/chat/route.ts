import {
  deepseek,
  type DeepSeekLanguageModelResponsesOptions,
} from '@ai-sdk/deepseek'
import { convertToModelMessages, generateId, isToolUIPart, streamText, type UIMessage } from 'ai'
import { resolveModel } from '../../../lib/chat'
import { finalizeMessages, parseChatId } from '../../../lib/history'
import { saveChat } from '../../../lib/history-store'
import { modelById, WEB_MODEL_ID } from '../../../lib/models'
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
  // Keeps `source-url` parts in the stream for the host's citation list.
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

  // Web search is a provider-executed tool of the DeepSeek Responses API.
  const modelId = web ? WEB_MODEL_ID : resolveModel(model)
  const languageModel = web ? deepseek.responses(WEB_MODEL_ID) : resolveLanguageModel(modelId)
  if (!availableModelIds().includes(modelId) || !languageModel) {
    return Response.json(
      { error: `${modelById(modelId)?.keyEnv} is not set. Add it to .env.local and restart the dev server.` },
      { status: 400 },
    )
  }
  // Other providers never declared that tool, so sending the saved tool parts
  // to them leaves an unanswered function call in the history.
  const history: UIMessage[] = modelById(modelId)?.provider === 'deepseek'
    ? uiMessages
    : uiMessages.map((message) => ({
        ...message,
        parts: message.parts.filter((part) => !(isToolUIPart(part) && part.providerExecuted)),
      }))
  const messages = await convertToModelMessages(history)
  const thinking = { type: think === false ? 'disabled' : 'enabled' } as const
  // originalMessages enables persistence mode (the response gets a stable id),
  // and onEnd saves the updated list even when the client stopped the stream.
  const startedAt = Date.now()
  const streamOptions = (originalMessages: UIMessage[]) => ({
    ...responseOptions,
    originalMessages,
    generateMessageId: generateId,
    // The process block's header shows how long the turn worked; the start
    // event carries the model that produced it into message.metadata.
    messageMetadata: ({ part }: { part: { type: string } }) => {
      if (part.type === 'start') return { modelId }
      if (part.type === 'finish') return { durationSeconds: (Date.now() - startedAt) / 1000 }
      return undefined
    },
    onEnd: ({ messages }: { messages: UIMessage[] }) =>
      saveChat({ id: chatId, messages: finalizeMessages(messages) }),
  })

  const result = streamText({
    model: languageModel,
    system: SYSTEM,
    messages,
    tools: web ? { webSearch: deepseek.tools.webSearch() } : undefined,
    providerOptions: web
      ? { deepseek: { thinking } satisfies DeepSeekLanguageModelResponsesOptions }
      : providerOptionsFor(modelId, think !== false),
  })
  return result.toUIMessageStreamResponse(streamOptions(uiMessages))
}
