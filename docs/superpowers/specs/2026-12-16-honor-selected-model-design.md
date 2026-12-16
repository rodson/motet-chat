# 按用户所选模型请求：移除 web 模式的强制模型替换设计

**日期：** 2026-12-16
**状态：** 用户已批准（方案 1）

## 意图与为什么

用户看到选择器是 "DeepSeek Flash"、消息头却是 "DeepSeek V4 Pro"，追问后明确要求：**项目不应该做逻辑限制，按照用户选的模型来请求**；也不接受「打开 Search 时自动把选择器切到 V4 Pro」这种 UI 侧改模型的做法——「如果改了模型，用户也会觉得奇怪」。

根因是 [app/api/chat/route.ts](../../app/api/chat/route.ts) 里 `const modelId = web ? WEB_MODEL_ID : resolveModel(model)` 与 `deepseek.responses(WEB_MODEL_ID)`：web 模式忽略请求体的 model id，强制用 `deepseek-v4-pro`。`messageMetadata` 记录的是实际 `modelId`，于是消息头如实显示 V4 Pro，与选择器不一致。

## 目标 / 非目标 / 反目标

- 目标：请求、消息头、选择器三处的模型 id 始终是用户选的 id；web 模式不再替换模型；V4 Pro + Search 仍能联网；两边测试/CI/构建通过，行为规格文档同步。
- 非目标：改 `MODELS` 注册表、provider 选项映射、会话历史结构、消息映射 `toMotetParts`、UI 组件库接线、历史 spec/plan 文档。
- 反目标：在服务端或 UI 侧自动切换模型；新增 `loading` / 模式联动之类的宿主状态；把 DeepSeek 的 provider-executed 工具塞给不认识它的供应商。

## 约束

- 两仓库依旧不提交：`motet-ui`（main）与 `motet-chat`（dev）保留所有未提交改动；本任务只改 app 仓库。
- `pnpm test && pnpm typecheck && pnpm build` 收口；`package.test.ts` 约束两份 README 的 engines / 六个 provider key / 三个 base URL，改 README 时两份一起。
- 模块带 `'use client'` 约定不适用于 route；库侧代码不动、不 rebuild `dist/`。
- 保留 `webSearchAllowed` / `clampWebMode` / `disabledModes` 作为 UI 禁用提示，保留「非 DeepSeek 模型的历史要过滤 providerExecuted 工具 part」的正确性兜底：它们不改变模型选择。

## 考虑过的方案

1. **只删模型替换（选定）**：`modelId = resolveModel(model)`；`web` 且选中 DeepSeek 模型时用 `deepseek.responses(modelId)` + `webSearch` 工具，其余走 `resolveLanguageModel(modelId)`；provider 判断与 `disabledModes` 保留。选 Flash + Search 时 DeepSeek 服务端忽略工具（不联网），但模型标签一致；选 V4 Pro + Search 正常联网。
2. **连 provider 判断与 `disabledModes` 一起删**：字面「零逻辑限制」，但非 DeepSeek 模型带 `web` 会收到不认识的 provider-executed 工具（可能 500），UI 也不再提示；用户没有要求牺牲正确性。
3. **连 web 功能一起删**：Search 变装饰，最简单但丢掉联网搜索，超出请求范围。

**用户选择 1，理由：** 用户选什么就请求什么，且不引入新故障。

## 设计

- 删 [lib/models.ts](../../lib/models.ts) 的 `WEB_MODEL_ID` 常量与其注释；[route.ts](../../app/api/chat/route.ts) 不再 import 它。
- `route.ts`：`const modelId = resolveModel(model)`；`const isDeepSeek = modelById(modelId)?.provider === 'deepseek'`；`const languageModel = web && isDeepSeek ? deepseek.responses(modelId) : resolveLanguageModel(modelId)`；`tools: web && isDeepSeek ? { webSearch: deepseek.tools.webSearch() } : undefined`；`providerOptions` 的 web 分支同样用 `web && isDeepSeek`，其余用 `providerOptionsFor(modelId, think !== false)`。`availableModelIds` / `messageMetadata` / `onEnd` / 历史过滤不动。
- 测试：[app/api/chat/route.test.ts](../../app/api/chat/route.test.ts) 改写「stamps the web-search model even when the selector chose another」与「forces V4 Pro …」两个用例，新增「Flash + web 仍用 Flash 且带 webSearch 工具」「V4 Pro + web 用 Responses 端点」的断言；[lib/models.test.ts](../../lib/models.test.ts) 删 `WEB_MODEL_ID` 断言。其余 web 分支测试（`saves the web-search branch too`、历史过滤）保持。
- 文档：两份 README 的「Search 走 DeepSeek Responses API 因此 web 模式固定用 deepseek-v4-pro / 该回合标成 V4 Pro」改成「按所选模型请求；web 仅对 DeepSeek 模型挂服务端工具，DeepSeek 只在 `deepseek-v4-pro` 上执行它，`deepseek-flash` 上会被忽略」；`CLAUDE.md` 架构段/方向段的对应描述同步。保留 `providerOptionsFor`、`clampWebMode`、`aria-disabled` 等其余描述。

## 留给实现者的判断

- `isDeepSeek` 用 `modelById(modelId)?.provider === 'deepseek'` 复用现有注册表，不新增映射表。
- 端点判断与工具、`providerOptions` 分支共用同一个 `web && isDeepSeek` 条件，避免三处不一致。
- 设计文档与计划文档沿用 `docs/superpowers/{specs,plans}/` 未跟踪文件惯例，不提交。
