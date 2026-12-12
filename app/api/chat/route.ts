import {
  deepseek,
  type DeepSeekLanguageModelChatOptions,
  type DeepSeekLanguageModelResponsesOptions,
} from '@ai-sdk/deepseek'
import { convertToModelMessages, generateId, streamText, type UIMessage } from 'ai'
import { resolveModel } from '../../../lib/chat'
import { finalizeMessages, parseChatId } from '../../../lib/history'
import { saveChat } from '../../../lib/history-store'

interface ChatRequest {
  messages: UIMessage[]
  chatId?: unknown
  model?: string
  think?: boolean
  web?: boolean
}

const SYSTEM = "You are a concise, friendly assistant. Reply in the same language as the user's message. Keep answers short and direct."

const responseOptions = {
  // Sends the `source-url` parts that SourceCitations renders.
  sendSources: true,
  onError: (error: unknown) => {
    console.error('[api/chat]', error)
    if (!process.env.DEEPSEEK_API_KEY) {
      return 'DEEPSEEK_API_KEY is not set. Add it to .env.local and restart the dev server.'
    }
    return error instanceof Error ? error.message : 'Something went wrong calling DeepSeek.'
  },
}

export async function POST(req: Request) {
  const { messages: uiMessages, chatId: chatIdRaw, model, think, web }: ChatRequest = await req.json()
  const chatId = parseChatId(chatIdRaw)
  if (!chatId) return Response.json({ error: 'Invalid chatId' }, { status: 400 })

  const messages = await convertToModelMessages(uiMessages)
  const thinking = { type: think === false ? 'disabled' : 'enabled' } as const
  // Web search needs V4 Pro on the Responses API; the chat endpoint drops
  // provider tools entirely. Record the actual model on the answer so the
  // label stays with the message when the selector changes later.
  const modelId = web ? 'deepseek-v4-pro' : resolveModel(model)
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

  if (web) {
    // Web search is a provider-executed tool of the Responses API, supported
    // with deepseek-v4-pro; the chat endpoint drops provider tools entirely.
    const result = streamText({
      model: deepseek.responses(modelId),
      system: SYSTEM,
      messages,
      tools: { webSearch: deepseek.tools.webSearch() },
      providerOptions: {
        deepseek: { thinking } satisfies DeepSeekLanguageModelResponsesOptions,
      },
    })
    return result.toUIMessageStreamResponse(streamOptions(uiMessages))
  }

  const result = streamText({
    model: deepseek(modelId),
    system: SYSTEM,
    messages,
    providerOptions: {
      deepseek: { thinking } satisfies DeepSeekLanguageModelChatOptions,
    },
  })
  return result.toUIMessageStreamResponse(streamOptions(uiMessages))
}
