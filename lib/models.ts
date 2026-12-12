import type { AIModelOption } from 'motet-ui'

/** The providers the chat route can call; each has its own key. */
export type Provider = 'deepseek' | 'moonshotai' | 'alibaba' | 'openai' | 'anthropic' | 'google'

export type KeyEnv =
  | 'DEEPSEEK_API_KEY'
  | 'MOONSHOT_API_KEY'
  | 'DASHSCOPE_API_KEY'
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'GOOGLE_GENERATIVE_AI_API_KEY'

export interface ModelDefinition extends AIModelOption {
  provider: Provider
  keyEnv: KeyEnv
}

/** The models the selector offers, and the only ids the API route accepts. */
export const MODELS: ModelDefinition[] = [
  {
    id: 'deepseek-flash',
    name: 'DeepSeek Flash',
    description: 'Fast and inexpensive, good for everyday chat',
    tag: 'Fast',
    icon: 'fast',
    provider: 'deepseek',
    keyEnv: 'DEEPSEEK_API_KEY',
  },
  {
    id: 'deepseek-v4-pro',
    name: 'DeepSeek V4 Pro',
    description: 'Stronger reasoning, supports web search',
    tag: 'Reasoning',
    icon: 'reasoning',
    provider: 'deepseek',
    keyEnv: 'DEEPSEEK_API_KEY',
  },
  {
    id: 'kimi-k3',
    name: 'Kimi K3',
    description: 'Moonshot reasoning model with a long context',
    tag: 'Reasoning',
    icon: 'reasoning',
    provider: 'moonshotai',
    keyEnv: 'MOONSHOT_API_KEY',
  },
  {
    id: 'qwen-plus',
    name: 'Qwen Plus',
    description: 'Alibaba Cloud all-round chat model',
    tag: 'Balanced',
    icon: 'flagship',
    provider: 'alibaba',
    keyEnv: 'DASHSCOPE_API_KEY',
  },
  {
    id: 'gpt-5.6',
    name: 'GPT-5.6',
    description: 'OpenAI ChatGPT model with adjustable reasoning effort',
    tag: 'Flagship',
    icon: 'flagship',
    provider: 'openai',
    keyEnv: 'OPENAI_API_KEY',
  },
  {
    id: 'claude-opus-5-5',
    name: 'Claude Opus 5.5',
    description: 'Anthropic model with adaptive thinking',
    tag: 'Reasoning',
    icon: 'reasoning',
    provider: 'anthropic',
    keyEnv: 'ANTHROPIC_API_KEY',
  },
  {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    description: 'Fast Google model with visible thought summaries',
    tag: 'Fast',
    icon: 'fast',
    provider: 'google',
    keyEnv: 'GOOGLE_GENERATIVE_AI_API_KEY',
  },
]

/** Web search is a DeepSeek Responses API tool, so it always uses this model. */
export const WEB_MODEL_ID = 'deepseek-v4-pro'

export function modelById(id: string): ModelDefinition | undefined {
  return MODELS.find((model) => model.id === id)
}

/** Keeps a model id from the request body inside the list above. */
export function resolveModel(id: unknown): string {
  return modelById(typeof id === 'string' ? id : '')?.id ?? MODELS[0].id
}

/** The name of the model recorded on this message; older messages have none. */
export function readModelName(metadata: unknown): string | undefined {
  const id = (metadata as { modelId?: unknown } | null | undefined)?.modelId
  return modelById(typeof id === 'string' ? id : '')?.name
}
