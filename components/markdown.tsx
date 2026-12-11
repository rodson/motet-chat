'use client'

import { CodeBlock, type ChatMessagePart, type ProcessStep } from 'motet-ui'
import { isValidElement, memo, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

type TextPart = Extract<ChatMessagePart, { type: 'text' }>

/** A fenced block arrives as <pre><code class="language-ts">…</code></pre>. */
function pre({ children }: { children?: ReactNode }) {
  const code = isValidElement<{ className?: string; children?: ReactNode }>(children)
    ? children.props
    : undefined
  const language = /language-([\w-]+)/.exec(code?.className ?? '')?.[1] ?? 'text'
  return <CodeBlock code={String(code?.children ?? '').replace(/\n$/, '')} language={language} className="not-prose" />
}

/** react-markdown sanitises hrefs; only web links open in a new tab. */
function a({ href, children }: { href?: string; children?: ReactNode }) {
  const external = href !== undefined && /^https?:\/\//i.test(href)
  return (
    <a
      href={href}
      target={external ? '_blank' : undefined}
      rel={external ? 'noreferrer noopener' : undefined}
    >
      {children}
    </a>
  )
}

/** Memoised so only the answer that is still arriving gets parsed again. */
export const MarkdownBody = memo(function MarkdownBody({
  text,
  tone,
}: {
  text: string
  tone?: 'answer' | 'step'
}) {
  return (
    <div className={tone === 'step' ? 'prose markdown markdown-step' : 'prose markdown'}>
      <Markdown remarkPlugins={[remarkGfm]} components={{ pre, a }}>
        {text}
      </Markdown>
    </div>
  )
})

/** Pass as `renderText` to ChatMessage. */
export function renderMarkdown(part: TextPart): ReactNode {
  return <MarkdownBody text={part.text} />
}

/** Pass as `renderStepDetail` to ChatMessage. Tool bodies stay verbatim. */
export function renderStepDetail(step: ProcessStep): ReactNode {
  if (step.kind !== 'thinking' || step.detail === undefined) return null
  return <MarkdownBody text={step.detail} tone="step" />
}
