/** The providers the chat route can call; each has its own key. */
export type Provider = 'deepseek' | 'moonshotai' | 'alibaba' | 'openai' | 'anthropic' | 'google'

export type KeyEnv =
  | 'DEEPSEEK_API_KEY'
  | 'MOONSHOT_API_KEY'
  | 'DASHSCOPE_API_KEY'
  | 'OPENAI_API_KEY'
  | 'ANTHROPIC_API_KEY'
  | 'GOOGLE_GENERATIVE_AI_API_KEY'

/** Host-owned registry: the selector only sees `{ id, name, disabled }`. */
export interface ModelDefinition {
  id: string
  name: string
  provider: Provider
  keyEnv: KeyEnv
}

/** The models the selector offers, and the only ids the API route accepts. */
export const MODELS: ModelDefinition[] = [
  { id: 'deepseek-flash', name: 'DeepSeek Flash', provider: 'deepseek', keyEnv: 'DEEPSEEK_API_KEY' },
  { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', provider: 'deepseek', keyEnv: 'DEEPSEEK_API_KEY' },
  { id: 'kimi-k3', name: 'Kimi K3', provider: 'moonshotai', keyEnv: 'MOONSHOT_API_KEY' },
  { id: 'qwen-plus', name: 'Qwen Plus', provider: 'alibaba', keyEnv: 'DASHSCOPE_API_KEY' },
  { id: 'gpt-5.6', name: 'GPT-5.6', provider: 'openai', keyEnv: 'OPENAI_API_KEY' },
  { id: 'claude-opus-5-5', name: 'Claude Opus 5.5', provider: 'anthropic', keyEnv: 'ANTHROPIC_API_KEY' },
  { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', provider: 'google', keyEnv: 'GOOGLE_GENERATIVE_AI_API_KEY' },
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
