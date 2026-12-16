import { describe, expect, it } from 'vitest'
import { MODELS } from './models'
import {
  availableModelIds,
  providerConfig,
  providerOptionsFor,
  resolveLanguageModel,
} from './providers'

const keys = {
  DEEPSEEK_API_KEY: 'sk-deepseek',
  MOONSHOT_API_KEY: 'sk-moonshot',
  DASHSCOPE_API_KEY: 'sk-dashscope',
  OPENAI_API_KEY: 'sk-openai',
  ANTHROPIC_API_KEY: 'sk-anthropic',
  GOOGLE_GENERATIVE_AI_API_KEY: 'sk-google',
} as Record<string, string>

const urls = {
  OPENAI_BASE_URL: 'https://proxy.test/openai/v1',
  ANTHROPIC_BASE_URL: 'https://proxy.test/anthropic',
  GOOGLE_BASE_URL: 'https://proxy.test/google',
} as Record<string, string>

describe('availableModelIds', () => {
  it('counts only non-empty keys, enabling every model of a provider', () => {
    expect(availableModelIds({ ...keys, OPENAI_API_KEY: '' })).toEqual(MODELS.map((model) => model.id).filter((id) => id !== 'gpt-5.6'))
    expect(availableModelIds({ DEEPSEEK_API_KEY: 'sk' })).toEqual(['deepseek-flash', 'deepseek-v4-pro'])
    expect(availableModelIds({})).toEqual([])
    expect(availableModelIds({ OPENAI_API_KEY: '  ' })).toEqual(['gpt-5.6'])
  })

  it('lists available model ids in registry order', () => {
    expect(availableModelIds({ DEEPSEEK_API_KEY: 'sk', GOOGLE_GENERATIVE_AI_API_KEY: 'sk' })).toEqual([
      'deepseek-flash', 'deepseek-v4-pro', 'gemini-3.8-flash',
    ])
    expect(availableModelIds({})).toEqual([])
    expect(availableModelIds(keys)).toEqual(MODELS.map((model) => model.id))
  })
})

describe('providerConfig', () => {
  it('resolves all seven models with their key and endpoint', () => {
    const env = { ...keys, ...urls }
    expect(providerConfig('deepseek-flash', env)).toEqual({
      provider: 'deepseek', keyEnv: 'DEEPSEEK_API_KEY', apiKey: 'sk-deepseek',
      baseURL: undefined, modelId: 'deepseek-flash',
    })
    expect(providerConfig('kimi-k3', env)).toEqual({
      provider: 'moonshotai', keyEnv: 'MOONSHOT_API_KEY', apiKey: 'sk-moonshot',
      baseURL: 'https://api.moonshot.cn/v1', modelId: 'kimi-k3',
    })
    expect(providerConfig('qwen-plus', env)).toEqual({
      provider: 'alibaba', keyEnv: 'DASHSCOPE_API_KEY', apiKey: 'sk-dashscope',
      baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1', modelId: 'qwen-plus',
    })
    expect(providerConfig('gpt-5.6', env)).toEqual({
      provider: 'openai', keyEnv: 'OPENAI_API_KEY', apiKey: 'sk-openai',
      baseURL: 'https://proxy.test/openai/v1', modelId: 'gpt-5.6',
    })
    expect(providerConfig('claude-opus-5-5', env)).toEqual({
      provider: 'anthropic', keyEnv: 'ANTHROPIC_API_KEY', apiKey: 'sk-anthropic',
      baseURL: 'https://proxy.test/anthropic', modelId: 'claude-opus-5-5',
    })
    expect(providerConfig('gemini-3.8-flash', env)).toEqual({
      provider: 'google', keyEnv: 'GOOGLE_GENERATIVE_AI_API_KEY', apiKey: 'sk-google',
      baseURL: 'https://proxy.test/google', modelId: 'gemini-3.8-flash',
    })
  })

  it('uses package defaults when a baseURL override is empty or missing', () => {
    expect(providerConfig('gpt-5.6', keys)?.baseURL).toBeUndefined()
    expect(providerConfig('gpt-5.6', { ...keys, OPENAI_BASE_URL: '' })?.baseURL).toBeUndefined()
    expect(providerConfig('claude-opus-5-5', keys)?.baseURL).toBeUndefined()
    expect(providerConfig('gemini-3.8-flash', keys)?.baseURL).toBeUndefined()
  })

  it('reports an unset key without throwing, and rejects unknown ids', () => {
    expect(providerConfig('kimi-k3', {})?.apiKey).toBeUndefined()
    expect(providerConfig('missing', keys)).toBeUndefined()
  })
})

describe('resolveLanguageModel', () => {
  it('builds a model only when its key is configured', () => {
    expect(resolveLanguageModel('deepseek-flash', {})).toBeUndefined()
    expect(resolveLanguageModel('missing', keys)).toBeUndefined()
    for (const model of MODELS) {
      expect(resolveLanguageModel(model.id, keys)).toBeDefined()
    }
    const kimi = resolveLanguageModel('kimi-k3', keys)
    expect(typeof kimi === 'string' ? kimi : kimi?.modelId).toBe('kimi-k3')
  })
})

describe('providerOptionsFor', () => {
  it('maps the think mode to each provider own options', () => {
    expect(providerOptionsFor('deepseek-flash', true)).toEqual({ deepseek: { thinking: { type: 'enabled' } } })
    expect(providerOptionsFor('deepseek-flash', false)).toEqual({ deepseek: { thinking: { type: 'disabled' } } })
    expect(providerOptionsFor('kimi-k3', true)).toEqual({ moonshotai: { reasoningEffort: 'high' } })
    expect(providerOptionsFor('kimi-k3', false)).toEqual({ moonshotai: { reasoningEffort: 'low' } })
    expect(providerOptionsFor('qwen-plus', true)).toEqual({ alibaba: { enableThinking: true } })
    expect(providerOptionsFor('qwen-plus', false)).toEqual({ alibaba: { enableThinking: false } })
    expect(providerOptionsFor('gpt-5.6', true)).toEqual({ openai: { reasoningEffort: 'medium' } })
    expect(providerOptionsFor('gpt-5.6', false)).toEqual({ openai: { reasoningEffort: 'none' } })
    expect(providerOptionsFor('claude-opus-5-5', true)).toEqual({
      anthropic: { thinking: { type: 'adaptive' }, effort: 'high' },
    })
    expect(providerOptionsFor('claude-opus-5-5', false)).toEqual({
      anthropic: { thinking: { type: 'adaptive' }, effort: 'low' },
    })
    expect(providerOptionsFor('gemini-3.8-flash', true)).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'high', includeThoughts: true } },
    })
    expect(providerOptionsFor('gemini-3.8-flash', false)).toEqual({
      google: { thinkingConfig: { thinkingLevel: 'low', includeThoughts: false } },
    })
    expect(providerOptionsFor('missing', true)).toBeUndefined()
  })
})
