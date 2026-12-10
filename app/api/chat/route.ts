import {
  deepseek,
  type DeepSeekLanguageModelChatOptions,
  type DeepSeekLanguageModelResponsesOptions,
} from '@ai-sdk/deepseek'
import { convertToModelMessages, streamText, type UIMessage } from 'ai'
import { resolveModel } from '@/lib/chat'

interface ChatRequest {
  messages: UIMessage[]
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
  const { messages: uiMessages, model, think, web }: ChatRequest = await req.json()
  const messages = await convertToModelMessages(uiMessages)
  const thinking = { type: think === false ? 'disabled' : 'enabled' } as const

  if (web) {
    // Web search is a provider-executed tool of the Responses API, supported
    // with deepseek-v4-pro; the chat endpoint drops provider tools entirely.
    const result = streamText({
      model: deepseek.responses('deepseek-v4-pro'),
      system: SYSTEM,
      messages,
      tools: { webSearch: deepseek.tools.webSearch() },
      providerOptions: {
        deepseek: { thinking } satisfies DeepSeekLanguageModelResponsesOptions,
      },
    })
    return result.toUIMessageStreamResponse(responseOptions)
  }

  const result = streamText({
    model: deepseek(resolveModel(model)),
    system: SYSTEM,
    messages,
    providerOptions: {
      deepseek: { thinking } satisfies DeepSeekLanguageModelChatOptions,
    },
  })
  return result.toUIMessageStreamResponse(responseOptions)
}
