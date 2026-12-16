# 用 Tavily 替换 DeepSeek 托管 web search 设计

**日期：** 2026-12-16
**状态：** 用户已批准（方案 1：零新依赖 `tool()` + `fetch`；Search 对 7 个模型全部可用）

## 意图与为什么

DeepSeek 的托管 `web_search` 只在 `deepseek-v4-pro` 上执行，且 `@ai-sdk/deepseek@3.0.97` 不产生 `source` 流块，于是 `sendSources: true` 一直是空转、[MessageCitations](../../components/message-citations.tsx) 永远等不到 `source-url`，真实 URL 只藏在 `tool-webSearch` 的 `web_search_call` action 里。用户要求「不再使用 deepseek 的 web search，改用 TAVILY 进行 web search」，并确认 **Search 对 7 个模型全部可用**——Tavily 与模型无关，也不该再引入按模型区分的逻辑限制。

## 目标 / 非目标 / 反目标

- 目标：联网搜索由服务端 AI SDK 工具调用 Tavily Search API 提供，对任意所选模型可用；过程块显示搜索步骤、消息后显示真实来源；模型 id 始终是用户所选；两边测试/typecheck/build 通过，行为规格文档同步。
- 非目标：改 `MODELS` 注册表、`providerOptionsFor` 的 thinking 映射、会话历史结构、消息映射的整体结构、`useStickyScroll`、库 `motet-ui`、历史 spec/plan 文档。
- 反目标：换模型或按模型限制 Search；把 provider-executed 工具塞给别的供应商；新增 `@ai-sdk/*` provider 包；为别的 provider 启用托管搜索/grounding。

## 约束

- 两仓库依旧不提交：`motet-ui`（main，本任务不动）与 `motet-chat`（dev）保留所有未提交改动。
- `TAVILY_API_KEY` 只存在于服务端；`.env.example` 列出它；`package.test.ts` 约束两份 README 的 engines / 六个原 provider key / 三个 base URL，并需扩展到新 key。
- Node ≥ 22.13（`node:sqlite`）、pnpm；不跑 `pnpm install`（零新依赖）；`pnpm test && pnpm typecheck && pnpm build` 收口。
- 不改 `pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude`。
- `sendSources: true` 与 `MessageCitations` 的 `source-url` 分支保留，供将来别的 provider 发真实 sources；`messageMetadata`、`onEnd`、`originalMessages` 持久化模式不变。

## 考虑过的方案

1. **零新依赖：AI SDK `tool()` + `fetch`（选定）**：新 `lib/tavily.ts` 里定义工具，`execute` 直接 POST `https://api.tavily.com/search`（Bearer `TAVILY_API_KEY`），`streamText` 加 `tools` + `stopWhen`。优点：不引入 SDK/axios 与 lockfile 变更，不受 `minimumReleaseAgeExclude` 影响，输出结构可控。
2. **安装 `@tavily/core`**：官方 SDK 封装参数/重试，但多一个依赖（含 axios）和 lockfile 变更；本 app 只需一次 `/search`。
3. **在 `streamText` 前手工搜索并拼进 system prompt**：最简单，但过程块没有工具步骤，模型也无法决定再搜一次。

**用户选择 1 并确认 7 模型通用，理由：** 最少的宿主限制与最小的改动面。

## 设计

**新文件 `lib/tavily.ts`（纯配置 + 工具工厂）**

- `export function tavilyConfigured(env: Record<string, string | undefined> = process.env): boolean` — 非空 key 判定。
- `export function createWebSearchTool(apiKey: string)` — `tool({ description: 'Search the web with Tavily', inputSchema: z.object({ query: z.string().min(1) }), execute })`；`execute` 用 `fetch('https://api.tavily.com/search', { method:'POST', headers:{ 'content-type':'application/json', Authorization:`Bearer ${apiKey}` }, body: JSON.stringify({ query, max_results:5, search_depth:'basic' }) })`；非 2xx 抛 Error；返回 `{ action: { type: 'search', queries: [query] }, results: response.results.map(({title,url,content}) => ({ title, url, content })) }`。这个 `action` 形状让现有 [lib/chat.ts](../../lib/chat.ts) 的 `toolSteps()` 直接显示 `Searched the web: …`，无需改映射。
- `lib/tavily.test.ts`：stub fetch 覆盖成功结果、缺 key 不调用、非 2xx 抛错、query 校验。

**`app/api/chat/route.ts`**

- 删 `deepseek`、`DeepSeekLanguageModelResponsesOptions` import；`const modelId = resolveModel(model)`、`const languageModel = resolveLanguageModel(modelId)` 恒定；`isDeepSeek` / `webTool` 消失。
- `const tavilyKey = nonEmpty(process.env.TAVILY_API_KEY)`；`web` 为真而 key 缺失时返回 400 `TAVILY_API_KEY is not set. Add it to .env.local and restart the dev server.`（与现有缺 key 行为一致）。
- `tools: web ? { webSearch: createWebSearchTool(tavilyKey) } : undefined`；`stopWhen: web ? stepCountIs(5) : undefined`；`providerOptions: providerOptionsFor(modelId, think !== false)` 恒定。
- 历史过滤改为**所有模型**统一丢弃 `providerExecuted` 工具 parts（旧 DeepSeek 回合的托管工具 parts 对 chat 端点没有意义），保留其余 parts。
- `sendSources`、`messageMetadata`、`onEnd`、`originalMessages`、`onError` 不动。

**可用性与 UI 状态**

- `GET /api/models`：`webSearch: tavilyConfigured()`。
- `lib/chat-session.ts` 删除 `webSearchAllowed`（Tavily 与模型无关）与其用例；`clampWebMode` 保留。
- `components/chat.tsx`：`const searchAllowed = availability?.webSearch ?? false`；`onModesChange` 仍 `clampWebMode(next, searchAllowed)`；`disabledModes={{ web: !searchAllowed }}` 不变；`onModelChange` 不再调用 `clampWebMode`；availability effect 里的 `clampWebMode(current, webSearchAllowed(...))` 改为直接使用 `availability?.webSearch ?? false`。

**引用列表**

- `components/message-citations.tsx` 在现有 `source-url` 提取之外，再从 `isToolUIPart(part)` 且 `state === 'output-available'` 的 `output.results[]` 收集 `{ title, url }`，汇入同一套去重（按 url/sourceId）、`isWebUrl`、`cleanUrl`、`target=_blank` + `rel` 渲染；`source-url` 分支不变，合并时按清理后的 url 去重。
- `components/message-citations.test.tsx` 新增「从 Tavily 工具结果提取来源」与「两条路径同一 url 只出现一次」两例。

**测试与文档**

- 改 `app/api/chat/route.test.ts`（`saves the web-search branch too` 等 web 用例需 stub `TAVILY_API_KEY`；断言 `tools.webSearch` 存在、`stopWhen`、`providerOptions`、`languageModel` 恒为 chat 模型、无 key 时 400）、`app/api/models/route.test.ts`、`lib/chat-session.test.ts`、`components/chat.test.tsx`、`lib/chat.test.ts`（若工具输出形状需新增步骤断言）、`package.test.ts`（`keys` 加 `TAVILY_API_KEY`；两份 README 也要含它）。
- 两份 README 与 `CLAUDE.md`：把「Search 走 DeepSeek Responses API / `deepseek-v4-pro` / `webSearchAllowed` 按 provider 限制 / `sendSources` 产出 `source-url`」改成「Tavily 服务端工具对 7 个模型通用、`TAVILY_API_KEY`、过程块搜索步骤、引用来自工具结果、`sendSources` 保留给未来 provider」；保留 `providerOptionsFor`、`clampWebMode`、`aria-disabled`、key/base URL 等其余描述。

## 留给实现者的判断

- 工具名沿用 `webSearch`，让现有过程块标签与历史数据形状保持一致；`max_results: 5` / `search_depth: 'basic'` / `stepCountIs(5)` 作为默认值，不暴露成宿主参数。
- 缺 TAVILY key 时 400 而不是「静默不搜索」，让用户得到可读提示；UI 已用 `disabledModes` 禁用 chip，这条只防直接 POST。
- 设计/计划文档沿用 `docs/superpowers/{specs,plans}/` 未跟踪文件惯例，不提交。
