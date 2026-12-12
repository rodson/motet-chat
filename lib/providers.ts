import { deepseek } from '@ai-sdk/deepseek'
import { createAlibaba } from '@ai-sdk/alibaba'
import { createAnthropic } from '@ai-sdk/anthropic'
import { createGoogle } from '@ai-sdk/google'
import { createMoonshotAI } from '@ai-sdk/moonshotai'
import { createOpenAI } from '@ai-sdk/openai'
import { streamText, type LanguageModel } from 'ai'
import { MODELS, modelById, type KeyEnv, type Provider } from './models'

export interface ProviderConfig {
  provider: Provider
  keyEnv: KeyEnv
  apiKey: string | undefined
  baseURL: string | undefined
  modelId: string
}

export type ChatProviderOptions = NonNullable<Parameters<typeof streamText>[0]['providerOptions']>

/** Kimi and Qwen use their China endpoints; the global providers are overridable. */
const FIXED_BASE_URL: Partial<Record<Provider, string>> = {
  moonshotai: 'https://api.moonshot.cn/v1',
  alibaba: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
}

const BASE_URL_ENV: Partial<Record<Provider, string>> = {
  openai: 'OPENAI_BASE_URL',
  anthropic: 'ANTHROPIC_BASE_URL',
  google: 'GOOGLE_BASE_URL',
}

function nonEmpty(value: string | undefined): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function configuredKeys(env: Record<string, string | undefined>): Set<KeyEnv> {
  const keys = new Set<KeyEnv>()
  for (const model of MODELS) if (nonEmpty(env[model.keyEnv])) keys.add(model.keyEnv)
  return keys
}

export function configuredProviders(env: Record<string, string | undefined> = process.env): Set<Provider> {
  const keys = configuredKeys(env)
  return new Set(MODELS.filter((model) => keys.has(model.keyEnv)).map((model) => model.provider))
}

export function availableModelIds(env: Record<string, string | undefined> = process.env): string[] {
  const providers = configuredProviders(env)
  return MODELS.filter((model) => providers.has(model.provider)).map((model) => model.id)
}

/** Pure config resolution: no SDK objects, no network, fully testable. */
export function providerConfig(id: string, env: Record<string, string | undefined> = process.env): ProviderConfig | undefined {
  const model = modelById(id)
  if (!model) return undefined
  const overrideEnv = BASE_URL_ENV[model.provider]
  return {
    provider: model.provider,
    keyEnv: model.keyEnv,
    apiKey: nonEmpty(env[model.keyEnv]),
    baseURL: FIXED_BASE_URL[model.provider] ?? (overrideEnv ? nonEmpty(env[overrideEnv]) : undefined),
    modelId: id,
  }
}

export function resolveLanguageModel(
  id: string,
  env: Record<string, string | undefined> = process.env,
): LanguageModel | undefined {
  const config = providerConfig(id, env)
  if (!config?.apiKey) return undefined
  const settings = { apiKey: config.apiKey, ...(config.baseURL ? { baseURL: config.baseURL } : {}) }
  switch (config.provider) {
    case 'deepseek':
      return deepseek(config.modelId)
    case 'moonshotai':
      return createMoonshotAI(settings)(config.modelId)
    case 'alibaba':
      return createAlibaba(settings)(config.modelId)
    case 'openai':
      return createOpenAI(settings)(config.modelId)
    case 'anthropic':
      return createAnthropic(settings)(config.modelId)
    case 'google':
      return createGoogle(settings)(config.modelId)
  }
}

/** Thinking is provider-specific; never send one provider's options to another. */
export function providerOptionsFor(id: string, think: boolean): ChatProviderOptions | undefined {
  switch (modelById(id)?.provider) {
    case 'deepseek':
      return { deepseek: { thinking: { type: think ? 'enabled' : 'disabled' } } }
    case 'moonshotai':
      // Kimi K3 always thinks; only the effort can be changed.
      return { moonshotai: { reasoningEffort: think ? 'high' : 'low' } }
    case 'alibaba':
      return { alibaba: { enableThinking: think } }
    case 'openai':
      return { openai: { reasoningEffort: think ? 'medium' : 'none' } }
    case 'anthropic':
      // Opus 5.5 rejects thinking: { type: 'disabled' }.
      return { anthropic: { thinking: { type: 'adaptive' }, effort: think ? 'high' : 'low' } }
    case 'google':
      return {
        google: { thinkingConfig: { thinkingLevel: think ? 'high' : 'low', includeThoughts: think } },
      }
    default:
      return undefined
  }
}
