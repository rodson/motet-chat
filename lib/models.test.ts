import { describe, expect, it } from 'vitest'
import { MODELS, WEB_MODEL_ID, modelById, readModelName, resolveModel } from './models'

describe('MODELS', () => {
  it('lists exactly one provider and key for each of the seven models', () => {
    expect(MODELS.map((model) => model.id)).toEqual([
      'deepseek-flash',
      'deepseek-v4-pro',
      'kimi-k3',
      'qwen-plus',
      'gpt-5.6',
      'claude-opus-5-5',
      'gemini-3.8-flash',
    ])
    expect(MODELS.map((model) => [model.provider, model.keyEnv])).toEqual([
      ['deepseek', 'DEEPSEEK_API_KEY'],
      ['deepseek', 'DEEPSEEK_API_KEY'],
      ['moonshotai', 'MOONSHOT_API_KEY'],
      ['alibaba', 'DASHSCOPE_API_KEY'],
      ['openai', 'OPENAI_API_KEY'],
      ['anthropic', 'ANTHROPIC_API_KEY'],
      ['google', 'GOOGLE_GENERATIVE_AI_API_KEY'],
    ])
    expect(WEB_MODEL_ID).toBe('deepseek-v4-pro')
  })

  it('looks up a definition by its id', () => {
    expect(modelById('kimi-k3')?.name).toBe('Kimi K3')
    expect(modelById('missing')).toBeUndefined()
  })
})

describe('resolveModel', () => {
  it('accepts every registered id', () => {
    for (const model of MODELS) expect(resolveModel(model.id)).toBe(model.id)
  })

  it('falls back to the first model for anything else', () => {
    expect(resolveModel('anything-else')).toBe('deepseek-flash')
    expect(resolveModel(undefined)).toBe('deepseek-flash')
  })
})

describe('readModelName', () => {
  it('names the model that answered this message', () => {
    expect(readModelName({ modelId: 'claude-opus-5-5' })).toBe('Claude Opus 5.5')
    expect(readModelName({ modelId: 'deepseek-v4-pro', durationSeconds: 2 })).toBe('DeepSeek V4 Pro')
  })

  it('shows nothing for old or unknown metadata', () => {
    expect(readModelName(undefined)).toBeUndefined()
    expect(readModelName({})).toBeUndefined()
    expect(readModelName({ modelId: 'retired-model' })).toBeUndefined()
    expect(readModelName({ modelId: 42 })).toBeUndefined()
    expect(readModelName(null)).toBeUndefined()
  })
})
