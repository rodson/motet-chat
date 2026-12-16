# 按用户所选模型请求 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 移除 web 模式对 `deepseek-v4-pro` 的强制替换，请求、消息头与选择器始终使用用户所选的 model id。

**Architecture:** 只改 app 仓库：`app/api/chat/route.ts` 用 `resolveModel(model)` 得到唯一 `modelId`，以 `isDeepSeek = modelById(modelId)?.provider === 'deepseek'` 决定 Responses 端点、服务端工具与 providerOptions 分支；随后删掉 `WEB_MODEL_ID` 常量并同步两份 README 与 CLAUDE.md。

**Tech Stack:** Next.js 16 App Router / AI SDK 7 / `@ai-sdk/deepseek` 3.0.97 / TypeScript / Vitest 4 / pnpm。

**Spec:** `docs/superpowers/specs/2026-12-16-honor-selected-model-design.md`

## Global Constraints

- 两仓库依旧不提交：`motet-ui`（main）与 `motet-chat`（dev）保留所有未提交改动；本任务只改 app 仓库。
- `pnpm test && pnpm typecheck && pnpm build` 收口；`package.test.ts` 约束两份 README 的 engines / 六个 provider key / 三个 base URL，改 README 时两份一起。
- 库侧代码不动、不 rebuild `dist/`。
- 保留 `webSearchAllowed` / `clampWebMode` / `disabledModes` 作为 UI 禁用提示，保留「非 DeepSeek 模型的历史要过滤 providerExecuted 工具 part」的正确性兜底：它们不改变模型选择。
- 不在服务端或 UI 侧自动切换模型；不新增 `loading` / 模式联动之类的宿主状态；不把 DeepSeek 的 provider-executed 工具塞给不认识它的供应商。
- 不改 `MODELS` 注册表、`MODELS` 的七项顺序、`providerOptionsFor`、会话历史结构、`toMotetParts`、UI 组件库接线、历史 spec/plan 文档。

## Review Focus

1. `web: true` + `model: 'deepseek-flash'`：应按 Flash 请求（Responses 端点）并挂上 `webSearch` 工具，`messageMetadata.start` 记 `deepseek-flash`，不换成 V4 Pro → Task 1 的 `stamps the selected model even when web search is on` 与 `keeps the DeepSeek Responses endpoint for the selected model`。
2. `web: true` + `model: 'deepseek-v4-pro'`：仍走 Responses 端点、带工具、元数据为 `deepseek-v4-pro`，联网搜索保持可用 → Task 1 的 `keeps web search working for the selected V4 Pro`。
3. 直接 POST 里 `web: true` 且是非 DeepSeek 模型：不替换模型、不挂 DeepSeek 工具、不报错，providerOptions 走 `providerOptionsFor` → Task 1 的 `does not hand a DeepSeek tool to another provider`。
4. `web` 缺省或 false：行为不变——`resolveModel` 默认 `deepseek-flash`、`deepseek.chat` 路径、无 `tools` → Task 1 保留的 `stamps the model on start and the turn duration on finish only` 与 `calls the provider chosen by the model id`。
5. 未配置 key 或非白名单 id：仍按所选 id 做校验/回退，400 报出 key 名 → 保留的 `rejects a model whose key is not set`、`falls back to the first model for anything else`（`lib/models.test.ts`）。

---

### Task 1: 路由按所选模型请求

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/app/api/chat/route.ts:1-10,31-44,73-81`
- Test: `/Users/rodson/rodson/motet-chat/app/api/chat/route.test.ts`

**Interfaces:**
- Consumes: `resolveModel(model)`、`modelById(id)?.provider`、`resolveLanguageModel(modelId)`、`providerOptionsFor(modelId, think !== false)`、`deepseek.responses(modelId)`、`deepseek.tools.webSearch()`；测试里 `deepseek` 被 mock 为 `Object.assign((id) => id, { responses: (id) => id, tools: { webSearch: () => ({}) } })`。
- Produces: `const modelId = resolveModel(model)`；`const isDeepSeek = modelById(modelId)?.provider === 'deepseek'`；`const webTool = web && isDeepSeek`；`languageModel = webTool ? deepseek.responses(modelId) : resolveLanguageModel(modelId)`。后续 `tools` / `providerOptions` / 历史过滤 / `messageMetadata` 用同一组变量。

- [ ] **Step 1: 改测试（RED）**

`route.test.ts`：把 `stamps the web-search model even when the selector chose another` 改名为 `stamps the selected model even when web search is on`，断言 `{ modelId: 'deepseek-flash' }`；把 `forces V4 Pro and stamps it when web search is on` 改名为 `does not hand a DeepSeek tool to another provider`，用 `model: 'kimi-k3', web: true` + `vi.stubEnv('MOONSHOT_API_KEY', 'sk-test')`，断言 `options.model` 有定义且不等于 `'deepseek-v4-pro'`、`options.tools` 为 `undefined`、`options.providerOptions` 等于 `providerOptionsFor('kimi-k3', true)`、元数据为 `{ modelId: 'kimi-k3' }`。新增两例：`keeps the DeepSeek Responses endpoint for the selected model`（`model: 'deepseek-flash', web: true`，断言 `deepseek.responses` 被以 `'deepseek-flash'` 调用、`options.tools` 为 `{ webSearch: {} }`）、`keeps web search working for the selected V4 Pro`（`model: 'deepseek-v4-pro', web: true`，断言 `options.tools`、`{ modelId: 'deepseek-v4-pro' }`）。其余用例不动。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test app/api/chat/route.test.ts`
Expected: FAIL（新断言仍拿到 `deepseek-v4-pro`；非 DeepSeek 用例仍被换成 V4 Pro）。

- [ ] **Step 3: 改 `route.ts`**

删 `WEB_MODEL_ID` import；`const modelId = resolveModel(model)`；新增 `const isDeepSeek = modelById(modelId)?.provider === 'deepseek'` 与 `const webTool = web && isDeepSeek`；`const languageModel = webTool ? deepseek.responses(modelId) : resolveLanguageModel(modelId)`；`tools: webTool ? { webSearch: deepseek.tools.webSearch() } : undefined`；`providerOptions: webTool ? { deepseek: { thinking } satisfies DeepSeekLanguageModelResponsesOptions } : providerOptionsFor(modelId, think !== false)`。历史过滤（`:47-52`）、`availableModelIds` 校验、`messageMetadata`、`onEnd` 不动。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test app/api/chat/route.test.ts`
Expected: PASS；`saves the web-search branch too`、`keeps web tool parts in the history sent to DeepSeek`、`drops DeepSeek web tool parts from history sent to another provider` 仍绿。

- [ ] **Step 5: 全量测试与 typecheck**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck`
Expected: PASS（`lib/models.test.ts` 此时仍有 `WEB_MODEL_ID` 断言，Task 2 收口）。

---

### Task 2: 删 `WEB_MODEL_ID` 并同步行为规格文档

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/lib/models.ts:31-32`
- Modify: `/Users/rodson/rodson/motet-chat/lib/models.test.ts`
- Modify: `/Users/rodson/rodson/motet-chat/README.md:71`、`README.zh-CN.md:70`、`CLAUDE.md:72`

**Interfaces:**
- Consumes: Task 1 的最终路由（不再 import `WEB_MODEL_ID`）。
- Produces: 源码/测试/两份 README/CLAUDE.md 都不再出现「web 模式固定用 `deepseek-v4-pro`」；`WEB_MODEL_ID` 完全消失。

- [ ] **Step 1: 确认残留范围**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test lib/models.test.ts`
Expected: 此时仍 PASS（该测试只断言常量值），所以本步改成范围核对：`grep -rn "WEB_MODEL_ID" app lib README.md README.zh-CN.md CLAUDE.md`，应看到 `lib/models.ts` 与 `lib/models.test.ts` 两处残留。

- [ ] **Step 2: 删常量与其断言**

删 `lib/models.ts` 的 `/** Web search is a DeepSeek Responses API tool, so it always uses this model. */` 与 `export const WEB_MODEL_ID = 'deepseek-v4-pro'`；`lib/models.test.ts` 的 import 去掉 `WEB_MODEL_ID`、删 `expect(WEB_MODEL_ID).toBe('deepseek-v4-pro')`。`MODELS` 七项及顺序不动。

- [ ] **Step 3: 同步两份 README 与 CLAUDE.md**

`README.md:71` 与 `README.zh-CN.md:70` 的末句改成：始终按所选模型请求；`web` 且选中 DeepSeek 模型时走 Responses API 并挂 `deepseek.tools.webSearch()`，DeepSeek 只在 `deepseek-v4-pro` 上执行该工具、在 `deepseek-flash` 上忽略它，所以消息头始终与选择器一致。`CLAUDE.md:72` 的「`Search` 走 DeepSeek Responses API ... 因此 web 模式固定用 `deepseek-v4-pro`」改成「`Search` 对 DeepSeek 模型走 Responses API 并挂服务端工具，模型仍是所选 id；`providerOptionsFor` 负责普通回合」；保留同段其余描述（providerExecuted 历史过滤、`messageMetadata`、`onEnd`、`disabledModes`、`clampWebMode`、key/base URL）。`package.test.ts` 的 key / base URL / engines 描述不动。

- [ ] **Step 4: 收尾验证与范围核对**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck && pnpm build && git status --short`
Run: `grep -rn "WEB_MODEL_ID\|web 模式固定用\|so a search turn is labelled" app lib README.md README.zh-CN.md CLAUDE.md`
Expected: 三命令 PASS（含 `package.test.ts`）；grep 无输出；`git status --short` 只含既有未提交改动与本任务涉及文件 + 未跟踪 spec/plan 文档，无提交。
