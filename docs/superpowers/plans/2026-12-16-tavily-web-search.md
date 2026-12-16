# Tavily 联网搜索 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用服务端 Tavily 工具替换 DeepSeek 托管 `web_search`，让任意所选模型的 Search 模式都能联网并给出真实来源。

**Architecture:** 新 `lib/tavily.ts` 用 AI SDK `tool()` 封装 Tavily `/search`（零新依赖），`POST /api/chat` 在 `web` 时挂 `webSearch` 工具与 `stopWhen`，其余路径恒定走 `resolveLanguageModel(modelId)`；`GET /api/models` 与 UI 禁用态改为只看 `TAVILY_API_KEY`；过程块与引用列表由宿主按工具输出形状渲染。

**Tech Stack:** Next.js 16 App Router / AI SDK 7 (`ai`, `tool`, `stepCountIs`, `zod`) / TypeScript / Vitest 4 / pnpm / Tavily Search REST API。

**Spec:** `docs/superpowers/specs/2026-12-16-tavily-web-search-design.md`

## Global Constraints

- 两仓库依旧不提交：`motet-ui`（main，本任务不动）与 `motet-chat`（dev）保留所有未提交改动。
- `TAVILY_API_KEY` 只存在于服务端；`.env.example` 列出它；`package.test.ts` 约束两份 README 的 engines / 六个原 provider key / 三个 base URL，并需扩展到新 key。
- Node ≥ 22.13（`node:sqlite`）、pnpm；不跑 `pnpm install`（零新依赖）；`pnpm test && pnpm typecheck && pnpm build` 收口。
- 不改 `pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude`。
- `sendSources: true` 与 `MessageCitations` 的 `source-url` 分支保留，供将来别的 provider 发真实 sources；`messageMetadata`、`onEnd`、`originalMessages` 持久化模式不变。
- 非目标/反目标：不改 `MODELS` 注册表、`providerOptionsFor` 的 thinking 映射、会话历史结构、`useStickyScroll`、库 `motet-ui`、历史 spec/plan 文档；不换模型或按模型限制 Search；不新增 `@ai-sdk/*` provider 包。
- 两仓库都不提交；没有 Commit 步骤，用验证命令收口。

## Review Focus

1. `web: true` 且 `TAVILY_API_KEY` 缺失：400 点名 `TAVILY_API_KEY`，不调用 `streamText` → Task 2 的 `rejects a web turn without a Tavily key`。
2. 任意非 DeepSeek 模型 + `web: true`：工具挂上、模型仍是所选 id、`providerOptions` 走 `providerOptionsFor` → Task 2 的 `keeps the selected model and its thinking options with web on`。
3. Tavily 返回非 2xx / 空 results：工具 `execute` 抛错或返回空 results，UI 不出现空 "Sources" → Task 1 的 `throws on a failed Tavily response`、Task 4 的 `renders nothing for a tool result with no urls`。
4. `/api/models` 只按 `TAVILY_API_KEY` 给 `webSearch`，与任何 provider key 无关 → Task 3 的 `reports web search only from the Tavily key`。
5. 旧 DeepSeek `providerExecuted` 工具 parts 的历史在任何模型下都被过滤 → Task 2 扩展的 `drops DeepSeek web tool parts from history for every model`。

---

### Task 1: Tavily 工具与 key 判定

**Files:**
- Create: `/Users/rodson/rodson/motet-chat/lib/tavily.ts`
- Create: `/Users/rodson/rodson/motet-chat/lib/tavily.test.ts`

**Interfaces:**
- Consumes: `tool` from `ai`、`z` from `zod`。
- Produces: `tavilyConfigured(env: Record<string, string | undefined> = process.env): boolean`；`createWebSearchTool(apiKey: string)` 返回 `tool({ description, inputSchema: z.object({ query: z.string().min(1) }), execute })`；`execute` 返回 `{ action: { type: 'search', queries: [query] }, results: Array<{ title: string; url: string; content: string }> }`（供 Task 2/4 使用）。

- [ ] **Step 1: 写失败的测试（RED）**

`lib/tavily.test.ts`：`detects a non-empty Tavily key`（`tavilyConfigured({TAVILY_API_KEY:'tvly-x'})` true，`{}`/空串 false）；`searches Tavily and returns the step action and results`（stub `fetch` 返回 `{ results: [{title:'A',url:'https://a.test',content:'x'}] }`，断言请求 URL `https://api.tavily.com/search`、`Authorization: Bearer tvly-x`、body 含 `query`/`max_results: 5`/`search_depth: 'basic'`，返回值含 `action: { type:'search', queries:['nba'] }` 与 `results`）；`throws on a failed Tavily response`（`ok: false` → reject）。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test lib/tavily.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现 `lib/tavily.ts`**

按 Interfaces 的两个签名实现；`execute` 用 POST `https://api.tavily.com/search`，headers `content-type: application/json` + `Authorization: Bearer ${apiKey}`，body `JSON.stringify({ query, max_results: 5, search_depth: 'basic' })`；`!res.ok` 抛 `Error('Tavily search failed: ' + res.status)`；把 `response.results` 映射成 `{title,url,content}`。

- [ ] **Step 4: 跑测试确认通过，并跑 lib 相关套件**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test lib/tavily.test.ts && pnpm test lib/chat.test.ts`
Expected: PASS（`lib/chat.test.ts` 暂不改，验证现有映射未被破坏）。

---

### Task 2: 路由挂 Tavily 工具

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/app/api/chat/route.ts`
- Modify: `/Users/rodson/rodson/motet-chat/app/api/chat/route.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `tavilyConfigured()` / `createWebSearchTool()`；`stepCountIs` from `ai`；现有 `resolveModel`、`resolveLanguageModel`、`providerOptionsFor`、`convertToModelMessages`。
- Produces: `streamText` 的 `tools: { webSearch }` 与 `stopWhen: stepCountIs(5)` 仅在 `web` 时给出；`providerOptions` 恒为 `providerOptionsFor(modelId, think !== false)`；`languageModel` 恒为 `resolveLanguageModel(modelId)`。

- [ ] **Step 1: 改测试（RED）**

`route.test.ts`：保留 `vi.mock('@ai-sdk/deepseek', ...)`（`resolveLanguageModel('deepseek-flash')` 仍会调用 `deepseek(id)`），但删掉对 `responses` / `tools` 形状的依赖；`beforeEach` stub `TAVILY_API_KEY='tvly-test'`；把 `saves the web-search branch too` 的断言补上 `streamText.mock.calls[0][0].tools.webSearch` 有 `execute`、`stopWhen` 是函数；把 `keeps the DeepSeek Responses endpoint for the selected model` 与 `keeps web search working for the selected V4 Pro` 合并/改名为 `keeps the selected model and its thinking options with web on`（`model:'kimi-k3'` + `MOONSHOT_API_KEY` stub，断言 `options.model` 有定义、`tools.webSearch`、`providerOptions` 等于 `providerOptionsFor('kimi-k3', true)`、元数据 `{modelId:'kimi-k3'}`）；`does not hand a DeepSeek tool to another provider` 改成断言 `web:false` 时无 `tools`；新增 `rejects a web turn without a Tavily key`（`vi.stubEnv('TAVILY_API_KEY', undefined)`、POST `web:true`，断言 400 与 `TAVILY_API_KEY is not set. Add it to .env.local and restart the dev server.`、`streamText` 未调用）；把 `drops DeepSeek web tool parts from history sent to another provider` 扩成 `drops DeepSeek web tool parts from history for every model`（再对 `model:'deepseek-flash'` 断言一次）；`keeps web tool parts in the history sent to DeepSeek` 改名为 `keeps client tool parts in history`（用 `providerExecuted: false` 的 webSearch part 断言保留）。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test app/api/chat/route.test.ts`
Expected: FAIL（工具/`stopWhen`/400/历史过滤仍是旧行为）。

- [ ] **Step 3: 改 `route.ts`**

删 `deepseek` / `DeepSeekLanguageModelResponsesOptions` import，import `stepCountIs` 与 Task 1 两个函数；`const modelId = resolveModel(model)`、`const languageModel = resolveLanguageModel(modelId)`；`web` 且 `!tavilyConfigured()` 时返回上述 400；`history` 对所有模型统一 `filter(part => !(isToolUIPart(part) && part.providerExecuted))`；`tools: web ? { webSearch: createWebSearchTool(tavilyKey) } : undefined`；`stopWhen: web ? stepCountIs(5) : undefined`；`providerOptions: providerOptionsFor(modelId, think !== false)`。`sendSources`、`messageMetadata`、`onEnd`、`originalMessages`、`onError` 不动。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test app/api/chat/route.test.ts`
Expected: PASS；`rejects a model whose key is not set`、`stamps the model on start...`、`calls the provider chosen by the model id` 仍绿。

- [ ] **Step 5: typecheck**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm typecheck`
Expected: PASS。全量 `pnpm test` 此时可能因 Task 3 未改的可用性/UI 用例而红，属跨任务依赖，在 ledger 记一行即可。

---

### Task 3: 可用性与 UI 禁用态只看 Tavily key

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/app/api/models/route.ts`、`app/api/models/route.test.ts`
- Modify: `/Users/rodson/rodson/motet-chat/lib/chat-session.ts`、`lib/chat-session.test.ts`
- Modify: `/Users/rodson/rodson/motet-chat/components/chat.tsx`、`components/chat.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `tavilyConfigured()`；`clampWebMode` 保留。
- Produces: `GET /api/models` 的 `webSearch: tavilyConfigured()`；`webSearchAllowed` 从 `lib/chat-session.ts` 删除；`components/chat.tsx` 的 `searchAllowed = availability?.webSearch ?? false`。

- [ ] **Step 1: 改测试（RED）**

`app/api/models/route.test.ts`：`KEYS` 加 `TAVILY_API_KEY`；`reports only models whose key is set` 里 `webSearch` 改 false；新增 `reports web search only from the Tavily key`（stub 它 → `webSearch: true`，且 `OPENAI_API_KEY` 单独配置时仍 false）。`lib/chat-session.test.ts` 删 `describe('webSearchAllowed')` 与 import。`components/chat.test.tsx` 把 `turns Search off when a non-DeepSeek model is selected` 改名为 `keeps Search on when switching to another model`，断言切到 Kimi K3 后 `aria-pressed="true"` 且 `sendMessage` 的 body 含 `{ model:'kimi-k3', web: true }`；`disables Search through disabledModes` 保持（默认 `webSearch: false`）。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test app/api/models/route.test.ts components/chat.test.tsx lib/chat-session.test.ts`
Expected: FAIL（可用性仍来自 DeepSeek key、切换模型仍关 web）。

- [ ] **Step 3: 改三个源文件**

`app/api/models/route.ts`：`webSearch: tavilyConfigured()`；`lib/chat-session.ts` 删 `webSearchAllowed`；`components/chat.tsx`：`const searchAllowed = availability?.webSearch ?? false`，availability effect 用 `clampWebMode(current, availability?.webSearch ?? false)`，`onModelChange` 只 `setModel(id)`，`onModesChange`/`disabledModes` 不变。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test app/api/models/route.test.ts components/chat.test.tsx lib/chat-session.test.ts && pnpm typecheck`
Expected: PASS。

---

### Task 4: 过程步骤与引用来自 Tavily 工具结果

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/components/message-citations.tsx`、`components/message-citations.test.tsx`
- Modify: `/Users/rodson/rodson/motet-chat/lib/chat.test.ts`（新增形状断言）

**Interfaces:**
- Consumes: Task 1 的输出形状 `{ action: { type:'search', queries: string[] }, results: [{title,url,content}] }`；`isToolUIPart` from `ai`。
- Produces: `MessageCitations` 从工具结果和 `source-url` 两条路径汇入同一份去重后的 citations。

- [ ] **Step 1: 写失败的测试（RED）**

`message-citations.test.tsx`：新增 `renders sources from a Tavily tool result`（`tool-webSearch` part，`state:'output-available'`、`output` 为上述形状，断言链接文本用 `title`、`href` 用 url）；`deduplicates urls across source-url and tool results`；`renders nothing for a tool result with no urls`（`results: []`）。`lib/chat.test.ts` 新增 `shows a search step for a Tavily tool result`（断言 `kind:'search'`、`label:'Searched the web: nba'`）。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test components/message-citations.test.tsx lib/chat.test.ts`
Expected: FAIL（引用列表只认 `source-url`；步骤断言按现有 `action` 形状可能已通过，作为回归保留）。

- [ ] **Step 3: 改 `message-citations.tsx`**

在原 `source-url` 循环里加一条分支：`isToolUIPart(part)` 且 `part.state === 'output-available'`，从 `(part.output as { results?: unknown }).results` 过滤出带字符串 `url` 的条目，用 `part.title ?? url` 作标题、`url` 作 id；汇入同一个 `seen`/`citations`，清理后 url 相同只保留一条。保留 `cleanUrl` / `isWebUrl` / 渲染结构不变。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test components/message-citations.test.tsx lib/chat.test.ts`
Expected: PASS。

---

### Task 5: env、行为规格文档与收尾验证

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/.env.example`
- Modify: `/Users/rodson/rodson/motet-chat/package.test.ts`
- Modify: `/Users/rodson/rodson/motet-chat/README.md`、`README.zh-CN.md`、`CLAUDE.md`

**Interfaces:**
- Consumes: Task 1–4 的最终行为；`package.test.ts` 的 README 一致性断言。
- Produces: 两份 README 与 `.env.example` 都含 `TAVILY_API_KEY`；文档不再描述 DeepSeek 托管 web search。

- [ ] **Step 1: 确认 RED**

`package.test.ts` 的 `keys` 加 `TAVILY_API_KEY`；`.env.example` 加 `TAVILY_API_KEY=`（注释说明 Tavily 用于联网搜索）。
Run: `cd /Users/rodson/rodson/motet-chat && pnpm test package.test.ts`
Expected: FAIL（两份 README 尚未提到新 key）。

- [ ] **Step 2: 同步两份 README 与 CLAUDE.md**

两份 README 的 provider key 表/段落加 `TAVILY_API_KEY`，把「Search 走 DeepSeek Responses API / `deepseek-v4-pro` / `webSearchAllowed` 按 provider 限制 / `sendSources` 产出 `source-url`」改成「服务端 Tavily 工具对 7 个模型通用、只看 `TAVILY_API_KEY`、过程块显示 `Searched the web:`、引用来自工具结果 `results[].url`、`sendSources` 保留给未来 provider」；`CLAUDE.md` 架构段/方向段同样更新并保留 `providerOptionsFor`、`clampWebMode`、`aria-disabled`、key/base URL、`toMotetParts` 等描述；`package.test.ts` 的 `deepseek-v4-pro` 断言不动（模型表仍有该 id）。

- [ ] **Step 3: 收尾验证与范围核对**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck && pnpm build && git status --short`
Run: `grep -rn "deepseek.tools.webSearch\|deepseek.responses\|webSearchAllowed" app lib components README.md README.zh-CN.md CLAUDE.md`
Expected: 三命令 PASS（含 `package.test.ts`）；grep 无输出；`git status --short` 只含既有未提交改动与本任务涉及文件 + 未跟踪 spec/plan 文档，无提交。
