# 库默认渲染交互式引用 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `motet-ui` 的 `ChatMessage` 从 `sources` part 默认渲染「N sources」浮层（含 favicon），并删掉 app 自绘的引用列表。

**Architecture:** 库侧在 `chat-message.tsx` 内加 `CitationSource` 类型、`sources` part 与 portalled `SourcePopover`，并让 `motet-ui/ai-sdk` 适配器自动汇总 `source-url`；重建 `dist/` 与 registry 后，app 把 Tavily 的 `include_favicon` 结果映射成 `sources` part、删除 `MessageCitations` 组件与 JSX。

**Tech Stack:** React 19 / TypeScript / Tailwind v4 作用域样式 / floating-ui（经 `lib/position.ts`）/ Vitest 5（库）与 4（app）/ Fumadocs MDX / tsup + build-styles / @changesets/cli / pnpm 10.34.3。

**Spec:** `docs/superpowers/specs/2026-12-16-library-source-citations-design.md`

## Global Constraints

- 两仓库都**不提交**：`motet-ui`（main）与 `motet-chat`（dev）保留所有未提交改动；没有 Commit 步骤，用验证命令收口。
- 库 `exports` 指向 gitignored `dist/`；改源码必须 `pnpm --filter motet-ui build`；`pnpm registry:build` 重新生成，`apps/docs/public/r` 由 docs build 同步。
- 库模块带 `'use client'`，颜色只用 `--mt-*` token，样式作用域 `.motet`；每个模块渲染时不依赖 `window`/`document`；公开 API 改动要 en/zh 双语文档 + 测试 + changeset。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`；app 收尾 `pnpm test && pnpm typecheck && pnpm build`。
- `package.test.ts` 约束两份 README 的 engines / 六个 provider key + `TAVILY_API_KEY` / 三个 base URL；改 README 时两份一起。
- favicon 是「库无网络请求」约定的唯一例外，且必须由宿主数据驱动：只渲染 `favicon` 字段里的 http(s) URL，`referrerPolicy="no-referrer"`，加载失败退回域名首字母徽标；同步修正 AGENTS.md / 两份库 README 里的绝对表述。
- 非目标/反目标：不改 32 组件 / 46 registry 项计数与 agent-facing 三处清单；不新增独立组件源文件；不新增 `@ai-sdk/*` 或图片依赖；不改 `ProcessTimeline` / `PromptComposer`；历史 spec/plan 文档不动；不在 app 保留自绘引用 UI。

## Review Focus

1. `sources` part 出现在 user 消息里：不应渲染触发按钮或浮层 → Task 1 的 `does not render sources for a user message`。
2. `streaming` 为 true：不应出现「N sources」触发按钮 → Task 1 的 `holds back the sources trigger while streaming`。
3. `CitationSource.url` 是 `javascript:` / 相对路径：条目不应产生可点链接 → Task 1 的 `skips unsafe source urls`。
4. Escape / 点外部关闭：`aria-expanded` 变 false、浮层卸载、焦点回到触发按钮 → Task 1 的 `closes the sources popover with Escape and outside clicks`。
5. 同一 url 同时由 `source-url` part 和 Tavily 工具结果给出：只生成一个来源 → Task 2 的 `deduplicates source-url parts`、Task 5 的 `deduplicates urls across tool results and source-url`。

---

### Task 1: `ChatMessage` 的 `sources` part 与内建浮层

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/components/ai/chat-message.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/ai.ts`
- Test: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai/chat-message.test.tsx`

**Interfaces:**
- Consumes: `MotetPortal`、`usePosition`、`useEscape`、`useOutsideClick`、`usePaintLayer`、`cn`；现有 `ChatMessagePart` 的 `text` / `process` 分支。
- Produces: `export interface CitationSource { id: string; title: string; url: string; favicon?: string; domain?: string }`（`ai.ts` 导出该类型）；`ChatMessagePart` 新增 `{ type: 'sources'; sources: CitationSource[] }`。

- [ ] **Step 1: 写失败的测试（RED）**

`chat-message.test.tsx` 新增：`renders a sources trigger and opens a portalled panel`（assistant，`parts` 含 text + sources 三项 `{id,title,url,favicon?,domain?}`，断言按钮名 `/3 sources/`、`aria-expanded="false"`、点击后面板 `aria-label="Sources"` 在 `document.body`、链接文本与 `href`/`target`/`rel`、favicon `<img>` 的 `referrerPolicy`）；`does not render sources for a user message`；`holds back the sources trigger while streaming`；`skips unsafe source urls`（`javascript:alert(1)` 与 `/relative` 不产生链接）；`closes the sources popover with Escape and outside clicks`（Escape 后 `aria-expanded="false"`、面板消失、触发按钮有焦点）。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai/chat-message.test.tsx`
Expected: FAIL（`sources` part 未定义、无触发按钮）。

- [ ] **Step 3: 实现 part 类型与 `SourcePopover`**

在 `chat-message.tsx` 导出 `CitationSource`，把 `sources` 加入 `ChatMessagePart`；`ai.ts` 增加 `export type { CitationSource }`。同文件内实现 `SourcePopover({ sources })`：仅 `role === 'assistant' && !streaming && sources.length > 0` 时由 `renderPart` 的 `'sources'` 分支渲染；触发按钮叠放最多 3 个 favicon（无则域名首字母徽标）、`"N source(s)"` 文案、chevron、`aria-expanded`/`aria-controls`；面板用 `MotetPortal themeFrom` + `usePosition`（左对齐、offset 8）+ `usePaintLayer`，`aria-label="Sources"`、`max-h-[min(50vh,320px)] overflow-y-auto`；条目 `<a>` 仅 http(s)（`getCitationDomain` 取显式 `domain` 或去掉 `www.` 的 hostname）、`target="_blank"` + `rel="noreferrer noopener"`，favicon `<img>` 限 http(s) 且 `referrerPolicy="no-referrer"`、`onError` 退回徽标；`useEscape` / `useOutsideClick` 关闭并把焦点还给触发按钮。颜色只用 `--mt-*`。

- [ ] **Step 4: 跑测试确认通过，并跑库组件套件与 typecheck**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter motet-ui test && pnpm --filter motet-ui exec tsc --noEmit`
Expected: PASS；`has no a11y violations (assistant)` 仍绿（必要时把新 DOM 纳入该用例的 axe 范围）。

---

### Task 2: `motet-ui/ai-sdk` 适配器自动汇总 `source-url`

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/adapters/ai-sdk/to-motet-parts.ts`
- Test: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai-sdk/mapper.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `sources` part 与 `CitationSource`；`UIMessage['parts']` 的 `source-url` 形状 `{ type:'source-url', sourceId?, url, title? }`。
- Produces: `toMotetParts()` 结果末尾的 `{ type:'sources', sources: CitationSource[] }`（去重、只放行 http(s)）。

- [ ] **Step 1: 写失败的测试（RED）**

`mapper.test.ts` 新增：`emits a sources part from source-url parts`（断言 `type:'sources'`、title 回退到 url、`sourceId || url` 作 id）、`deduplicates source-url parts`（同一 url 两项只一条）、`skips non-http source urls`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai-sdk/mapper.test.ts`
Expected: FAIL（适配器注释里明确忽略 `source`）。

- [ ] **Step 3: 改适配器**

在 `toMotetParts` 循环里收集 `part.type === 'source-url'` 的 `{ id: part.sourceId || part.url, title: part.title ?? part.url, url }`，按 url 去重、仅 http(s)，循环后在 `parts` 末尾 push `sources` part（空数组不 push）；`process` part 仍 `unshift` 在最前。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai-sdk/mapper.test.ts tests/ai/chat-message.test.tsx`
Expected: PASS；`exports only toMotetParts at runtime` 仍绿。

---

### Task 3: 库侧双语文档、预览、changeset 与完整 CI 重建

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/chat-message.mdx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/previews/ai.tsx`、`apps/docs/tests/ai-previews.test.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/AGENTS.md`、`README.md`、`README.zh-CN.md`、`packages/motet-ui/README.md`
- Create: `/Users/rodson/rodson/motet-ui/.changeset/source-citations-popover.md`
- Generated: `packages/motet-ui/dist/`、`registry/public/r/`、`apps/docs/public/r/`、`apps/docs/out/`

**Interfaces:**
- Consumes: Task 1/2 的最终源码；`props-sources.test.tsx` 逐字核对源码（本计划不加 prop，不改行）。
- Produces: 双语文档与预览描述三种 part 和浮层；`dist/ai.d.ts` 含 `CitationSource` 与 `sources` part；catalog 仍 46 项。

- [ ] **Step 1: 补预览与其测试**

`previews/ai.tsx` 新增 `export function ChatMessageSourcesDemo()`：一个 assistant `ChatMessage`，`parts` 含 text + `sources`（3~5 项，带 `favicon` 可选值）；`ai-previews.test.tsx` 新增断言触发按钮、展开后链接数与安全属性。

- [ ] **Step 2: 改双语 MDX 与「无网络请求」表述**

en/zh `chat-message.mdx` 的 description / 开头段 / Usage / part 类型段 / Variants 改成三种 part（`text` / `process` / `sources`），说明「N sources」浮层、favicon 由宿主数据提供、无 favicon 时字母徽标、streaming 时不显示；AGENTS.md 第 5/58 行与根 README / 库 README 的「no network requests」「`<img>` is disallowed」补一句例外：仅 `CitationSource.favicon` 的 http(s) URL 会由浏览器加载，Markdown 仍禁止图片。32 组件 / 46 registry 项计数与 agent-facing 三处清单不动。

- [ ] **Step 3: 补 changeset**

`.changeset/source-citations-popover.md`（`'motet-ui': minor`）：`ChatMessage` 新增 `sources` part 与交互式浮层、`CitationSource` 类型、favicon 的 opt-in 行为、`motet-ui/ai-sdk` 适配器汇总 `source-url`。

- [ ] **Step 4: 按 CI 顺序跑检查并重建**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm typecheck && pnpm lint && pnpm test && pnpm --filter motet-ui test:packaging && pnpm --filter motet-ui build && pnpm registry:build && pnpm --filter docs build`
Expected: 全部 PASS；`check-export.mjs` 报 `out/ ok`。

- [ ] **Step 5: 核对生成物**

Run: `cd /Users/rodson/rodson/motet-ui && grep -c "CitationSource" packages/motet-ui/dist/ai.d.ts && node -e "console.log(require('./registry/public/r/registry.json').items.length)"`
Expected: 前者 ≥1，后者输出 `46`。

---

### Task 4: app 的 Tavily 结果带 favicon

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/lib/tavily.ts`、`lib/tavily.test.ts`

**Interfaces:**
- Consumes: Tavily `/search` 的 `include_favicon` 请求字段与 `results[].favicon` 响应字段。
- Produces: `createWebSearchTool` 输出 `results: Array<{ title: string; url: string; content: string; favicon?: string }>`。

- [ ] **Step 1: 改测试（RED）**

`lib/tavily.test.ts` 的 `searches Tavily and returns the step action and results`：请求体断言加 `include_favicon: true`；stub 结果的条目带 `favicon: 'https://cdn.test/fav.png'`；返回断言里 `results[0]` 含该 `favicon`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test lib/tavily.test.ts`
Expected: FAIL。

- [ ] **Step 3: 改 `lib/tavily.ts`**

请求体加 `include_favicon: true`；`TavilyResult` 加 `favicon?: unknown`；映射结果在 `typeof result.favicon === 'string'` 时带上 `favicon`（只放行 http(s) 由 Task 5 的引用映射统一处理）。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test lib/tavily.test.ts && pnpm typecheck`
Expected: PASS。

---

### Task 5: app 改用 `sources` part 并删自绘引用

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/lib/chat.ts`、`lib/chat.test.ts`
- Modify: `/Users/rodson/rodson/motet-chat/components/chat.tsx`
- Delete: `/Users/rodson/rodson/motet-chat/components/message-citations.tsx`、`components/message-citations.test.tsx`

**Interfaces:**
- Consumes: Task 3 重建的 `dist/` 里 `ChatMessagePart` 的 `sources` 分支与 `CitationSource`；Task 4 的 `results[].favicon`。
- Produces: `toMotetParts` 结果末尾的 `{ type:'sources', sources }`；`ChatMessage` 自己渲染浮层，`chat.tsx` 不再有引用 JSX。

- [ ] **Step 1: 改测试（RED）**

`lib/chat.test.ts`：把 `ignores source-url parts the library can no longer render` 改成 `maps source-url parts to a sources part`，并新增 `collects Tavily tool results into a sources part`（含 `favicon`）、`deduplicates urls across tool results and source-url`、`strips the ws_call_id fragment from tool result urls`、`skips unsafe urls in sources`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test lib/chat.test.ts`
Expected: FAIL（mapper 仍忽略 sources）。

- [ ] **Step 3: 改 mapper 并删宿主 UI**

`lib/chat.ts`：在 `toMotetParts` 循环里按现有 `cleanUrl` / http(s) 规则收集 `source-url` 与 `isToolUIPart(part) && state === 'output-available'` 的 `output.results[]`（`title` 回退 url、`favicon` 仅 http(s)），按 url 去重；循环后在 `parts` 末尾追加 `sources` part（空则不追加），删掉「库不再有 sources part」注释。`chat.tsx` 删 `MessageCitations` import 与 `<MessageCitations …>` 一行；删除 `components/message-citations.tsx` 与 `components/message-citations.test.tsx`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck`
Expected: PASS；`components/chat.test.tsx` 的现有用例不受影响。

---

### Task 6: app 行为规格文档与收尾验证

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/README.md`、`README.zh-CN.md`、`CLAUDE.md`

**Interfaces:**
- Consumes: Task 1–5 的最终接线；`package.test.ts` 的 README 一致性断言。
- Produces: 三份文档描述「库默认渲染交互式 sources 浮层、favicon 来自 Tavily」。

- [ ] **Step 1: 确认文档范围**

Run: `grep -n "两种 part\|two part types\|MessageCitations\|引用列表\|citation" README.md README.zh-CN.md CLAUDE.md`
Expected: 命中需要改写的句子。

- [ ] **Step 2: 改写文档**

两份 README 与 `CLAUDE.md`：把「库只有 text/process 两种 part、引用列表由宿主自绘」改成「三种 part，`ChatMessage` 默认渲染带 favicon 的交互式 sources 浮层，app 只负责把 Tavily `include_favicon` 结果与 `source-url` 映射成 `sources` part」；保留 `providerOptionsFor`、`clampWebMode`、`aria-disabled`、key/base URL、`toMotetParts` 等其余描述；`package.test.ts` 的 key/base URL/engines 断言不动。

- [ ] **Step 3: 收尾验证与范围核对**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck && pnpm build && git status --short`
Run: `cd /Users/rodson/rodson/motet-ui && git status --short`
Run: `grep -rn "MessageCitations\|message-citations" /Users/rodson/rodson/motet-chat/app /Users/rodson/rodson/motet-chat/lib /Users/rodson/rodson/motet-chat/components /Users/rodson/rodson/motet-chat/README.md /Users/rodson/rodson/motet-chat/README.zh-CN.md /Users/rodson/rodson/motet-chat/CLAUDE.md`
Expected: app 三命令 PASS；grep 无输出；两边状态只含既有未提交改动与本任务涉及文件 + 未跟踪 spec/plan 文档，无提交。
