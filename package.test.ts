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
