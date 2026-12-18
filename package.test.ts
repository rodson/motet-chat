import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import pkg from './package.json'

const readmes = ['./README.md', './README.zh-CN.md'] as const

describe('Node requirements', () => {
  it('declares a Node floor where node:sqlite needs no flag', () => {
    expect(pkg.engines?.node).toBe('>=22.13')
  })

  it.each(readmes)('%s documents the same floor', (path) => {
    const text = readFileSync(new URL(path, import.meta.url), 'utf8')
    expect(text).toContain('22.13')
    expect(text).toContain('23.4')
    expect(text).not.toContain('Node ≥ 22.5')
    expect(text).not.toContain('Node >= 22.5')
  })
})

const providerPackages = [
  '@ai-sdk/moonshotai',
  '@ai-sdk/alibaba',
  '@ai-sdk/openai',
  '@ai-sdk/anthropic',
  '@ai-sdk/google',
]

const keys = [
  'DEEPSEEK_API_KEY',
  'MOONSHOT_API_KEY',
  'DASHSCOPE_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GOOGLE_GENERATIVE_AI_API_KEY',
  'TAVILY_API_KEY',
  'AGENT_APPROVAL_SECRET',
]

const baseUrls = ['OPENAI_BASE_URL', 'ANTHROPIC_BASE_URL', 'GOOGLE_BASE_URL']

describe('multi-provider setup', () => {
  it('declares all five new provider packages', () => {
    for (const name of providerPackages) expect(pkg.dependencies).toHaveProperty(name)
  })

  it('lists every key and optional proxy base URL in .env.example', () => {
    const text = readFileSync(new URL('./.env.example', import.meta.url), 'utf8')
    for (const key of [...keys, ...baseUrls]) expect(text).toContain(`${key}=`)
  })

  it.each(readmes)('%s documents the provider keys and web search behavior', (path) => {
    const text = readFileSync(new URL(path, import.meta.url), 'utf8')
    for (const key of keys) expect(text).toContain(key)
    for (const url of baseUrls) expect(text).toContain(url)
    expect(text).toContain('deepseek-v4-pro')
  })
})
