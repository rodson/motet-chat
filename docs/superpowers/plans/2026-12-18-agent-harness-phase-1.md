# Agent Harness 第一期「能改东西」Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 app 第一次拥有可交付的 agent harness：会话工作区、typed 工具、动态提示词、确定性审批、计划与产物 part，完成"上传 3 个 CSV → 计划 → 读取 → 写入 → diff 可见 → 产物可下载"的端到端任务。

**Architecture:** 服务端在 `lib/agent/` 建 SQLite 虚拟工作区、工具注册表、权限决策、循环条件与提示词生成，保持 [app/api/chat/route.ts](../../../app/api/chat/route.ts) 的唯一 `streamText` 与 `useChat` → `toUIMessageStreamResponse` → `motet-ui/ai-sdk` 适配器链路；库侧新增 `plan` / `artifact` 两种 `ChatMessagePart` 及适配器 `rules` 扩展，app 只传数据。产物走校验过的工作区路由，附件保留原 `FileUIPart` 并复制一份进工作区。

**Tech Stack:** pnpm / TypeScript / React 19 / Next.js 16.5.1 / `ai@7.1.4` · `@ai-sdk/react@4.0.199` / `node:sqlite` / `motet-ui@0.5.0`（本地 link，`dist/`）/ Vitest 4 + jsdom / zod 4。

**Spec:** `docs/superpowers/specs/2026-12-18-agent-harness-design.md`（本计划只覆盖第一期；二期「能长跑与被干预」、三期「能扩展」另立计划）

## Global Constraints

- 两仓库都**不提交**（`../motet-ui` main、`motet-chat` dev）；沿用既有计划惯例，**本计划没有 Commit 步骤**，每个任务以 `git status --short` 确认改动范围收口。spec/plan 文档是 `docs/superpowers/` 下的未跟踪文件，历史 spec/plan 不改写。
- Node ≥ 22.13（`node:sqlite`）；不跑 `pnpm install`，第一期零新依赖、不动 lockfile、`pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude`。
- 保持服务端单入口唯一 `streamText`；`originalMessages`、`generateMessageId`、`messageMetadata`（`start` → `modelId`，`finish` → `durationSeconds`）、`sendSources: true`、`responseOptions.onError`、`onEnd` → `saveChat(finalizeMessages(...))` 不变；新增 `consumeSseStream: consumeStream`。
- 无登录，一切 agent 状态按 `chatId`（UUID v4，`parseChatId` 校验）分区；工作区是 **SQLite 虚拟文件存储**，模型不写宿主真实 FS、不提供 `Bash`/exec；路径校验、工作区隔离、无 shell、网络白名单才是安全边界，**审批弹窗不是**。
- 权限 `mode` 是服务端常量 `'default'`；`toolApproval` 是 `streamText` 顶层配置（`needsApproval` 已废弃）；`experimental_toolApprovalSecret` 从 `AGENT_APPROVAL_SECRET` 读（**新 env**：`.env.example`、两份 README、`package.test.ts` 的 `keys` 都要加）。
- 第一期状态传输：**不引 `data-*` UI parts、不新增轮询端点、不迁移 `toUIMessageStreamResponse`**；计划/产物由工具输出 parts 经适配器 `rules` 映射。`toolCallConcurrency: 1`；`prepareStep` 只做上下文编辑，不改 `system`。
- 第一期边界：无 steering/排队消息、无压缩摘要重注入、无 auto memory 加载、无 rewind、无挂起审批跨刷新续跑、无常驻文件树 UI、无 MCP/skills/hooks/subagents、无后台任务；`finalizeMessages` 的过滤行为不改。
- 库 `exports` 指向 gitignored `dist/`；改 `src/` 必须 `pnpm --filter motet-ui build`；公开 prop/part 变更要测试 + en/zh 双语文档 + 预览 + changeset + registry 生成物（生成物不手改）。颜色只用 `--mt-*` token，组件只渲染传入 props，`'use client'`，键盘/ARIA 不退化。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`；app 收尾 `pnpm test && pnpm typecheck && pnpm build`。单文件测试用 `pnpm exec vitest run <file>`（`pnpm test -- <file>` 会跑全量）。DB 测试 `vi.stubEnv('CHAT_DB_PATH', ':memory:')`；路由测试 `vi.mock('ai')` / `vi.mock('@ai-sdk/deepseek')`；组件测试 `vi.mock('@ai-sdk/react')`；[vitest.config.mts](../../../vitest.config.mts) 的 `dedupe` / `alias` 不动。
- 提示词与 UI 文案英文、文档中文；行为变更同步 `README.md` / `README.zh-CN.md` / `CLAUDE.md`；`package.test.ts` 约束两份 README 的 engines、六个 provider key、`TAVILY_API_KEY`、三个 base URL 一致（再加 `AGENT_APPROVAL_SECRET`）。
- 精确 API 名（已核实 `ai@7.1.4`）：`isStepCount`（`stepCountIs` 是别名）、`StopCondition`、`prepareStep`、`activeTools`、`toolApproval`、`experimental_toolApprovalSecret`、`timeout: { totalMs, stepMs, toolMs, tools }`、`toolCallConcurrency`、`consumeSseStream: consumeStream`、`addToolApprovalResponse`、`addToolOutput`、`lastAssistantMessageIsCompleteWithApprovalResponses`、`lastAssistantMessageIsCompleteWithToolCalls`。

## File Structure

| 文件 | 职责 |
|---|---|
| `lib/agent/workspace.ts` / `.test.ts` | 虚拟文件表、路径/版本/上限、快照、附件复制 |
| `lib/agent/run.ts` / `.test.ts` | `agent_runs`（计划、步数、状态）与 grants 表读写 |
| `lib/agent/tools.ts` / `.test.ts` | 唯一工具注册表与 `resolveActiveTools` |
| `lib/agent/permissions.ts` / `.test.ts` | `decide` / grant 派生 / `buildToolApproval` |
| `lib/agent/loop.ts` / `.test.ts` | `budgetExceeded` 与 `prepareAgentStep` |
| `lib/prompt.ts` / `.test.ts` | `buildSystemPrompt` 纯函数 |
| `lib/db.ts` | 追加四张表的 `CREATE TABLE IF NOT EXISTS` |
| `lib/chat.ts` / `lib/chat.test.ts` | `rules.tool` 新增 `parts` |
| `app/api/chat/route.ts` / `route.test.ts` | 单入口接线、附件复制、循环/审批/落库 |
| `app/api/models/route.ts`、`app/api/chats/[id]/route.ts`、`app/api/workspaces/[chatId]/files/[...path]/route.ts` 及测试 | 能力元数据、恢复摘要、产物字节/下载 |
| `components/chat.tsx` / `components/chat.test.tsx` | 两个 Modal、`onOpenArtifact` / `onDownloadArtifact`、组合式自动继续 |
| 库 `chat-message.tsx`、`plan-list.tsx`、`artifact-card.tsx`、`ai.ts`、`to-motet-parts.ts` 及测试/文档/changeset | 新 part、新组件、`rules` 扩展 |
| `README.md`、`README.zh-CN.md`、`CLAUDE.md`、`.env.example`、`package.test.ts` | 行为规格与 key 一致性 |

## Review Focus

1. 路径穿越 / 保留前缀（`../`、绝对路径、`.motet/`、空段）应被拒绝，且不能写到别的 chatId → Task 1 的 `rejects paths outside the workspace root` 与 `isolates files by chat id`、Task 9 的 `rejects an invalid chat id or path`。
2. 两个写入竞争同一路径时 `expectedVersion` 应阻止后到者静默覆盖 → Task 1 的 `rejects a stale expectedVersion`。
3. 超过 `MAX_WORKSPACE_FILE_BYTES` / `MAX_WORKSPACE_FILES` 或非 UTF-8 的 base64 附件不应静默截断或进错 mediaType → Task 1 的 `rejects oversized attachments` 与 `keeps binary attachments as base64 with mediaType`。
4. 没有 webSearch 时提示词不得出现搜索能力或工具指引，`streamText` 的 `tools` 不含 `webSearch`（工作区工具仍常驻活跃，不要求 `tools === undefined`）→ Task 3 的 `omits tool guidance without capabilities`、Task 8 的 `keeps webSearch out of tools when web is off`。
5. 普通工具结果（如 `webSearch` 的 `{ action, results }`）不应产生空的 `plan` / `artifact` part 或打乱 `file → process → text → sources` 顺序 → Task 7 的 `ignores tool results without parts`、Task 10 的 `leaves a webSearch turn without plan or artifact parts`。

---

### Task 1: 工作区、快照与运行状态

**Files:**
- Create: `lib/agent/workspace.ts`, `lib/agent/workspace.test.ts`, `lib/agent/run.ts`, `lib/agent/run.test.ts`
- Modify: `lib/db.ts`（`getDb()` 的 `db.exec` 里追加建表）
- Test: 上述两个 `.test.ts`

**Interfaces:**
- Consumes: `getDb()`（`./db` 的相对路径按新文件位置）、`parseChatId`（`../../lib/history`）、`FileUIPart`（`ai`）、`MAX_FILE_BYTES` / `MAX_FILES`（`../../lib/attachments`）。
- Produces:
  - `export interface WorkspaceFile { path: string; content: string; mediaType: string; version: number; updatedAt: number }`
  - `export interface WorkspaceSummary { path: string; mediaType: string; size: number; version: number }`
  - `export const MAX_WORKSPACE_FILE_BYTES: number`、`MAX_WORKSPACE_FILES: number`、`MAX_SNAPSHOTS: number`（服务端常量，值与 `MAX_FILE_BYTES` / `MAX_FILES` 同量级）
  - `export function normalizeWorkspacePath(input: string): string`（非法抛 `Error('Invalid workspace path')`）
  - `export function listWorkspaceFiles(chatId: string): WorkspaceSummary[]`
  - `export function readWorkspaceFile(chatId: string, path: string): WorkspaceFile | undefined`
  - `export function writeWorkspaceFile(chatId: string, input: { path: string; content: string; mediaType: string; expectedVersion?: number }): WorkspaceFile`（版本冲突抛 `Error('Workspace file changed')`）
  - `export function grepWorkspaceFiles(chatId: string, query: string, limit?: number): Array<{ path: string; line: number; text: string }>`
  - `export function snapshotWorkspace(chatId: string, promptId: string): void`
  - `export function ingestAttachments(chatId: string, parts: FileUIPart[]): WorkspaceSummary[]`（写 `attachments/<清洗后的文件名>`；文本类存文本，其余 base64 + 原 `mediaType`）
  - `export interface PlanStep { id: string; label: string; status: 'pending' | 'in_progress' | 'completed' }`
  - `export interface Grant { chatId: string; tool: string; specifier: string; scope: 'session' }`
  - `export function readPlan(chatId: string): PlanStep[]`、`writePlan(chatId: string, steps: PlanStep[]): void`、`updateRun(chatId: string, patch: { status?: string; stepCount?: number }): void`、`readRun(chatId: string): { status: string; stepCount: number }`、`listGrants(chatId: string): Grant[]`、`recordGrant(chatId: string, tool: string, specifier: string): void`

- [ ] **Step 1: 写失败测试** — `workspace.test.ts`：`normalizes a relative path`, `rejects paths outside the workspace root`（`..`、绝对路径、空段、`.motet/` 前缀）, `isolates files by chat id`, `rejects a stale expectedVersion`, `rejects oversized attachments`, `keeps binary attachments as base64 with mediaType`, `writes a turn-start snapshot keyed by prompt id`, `bounds grep results`；`run.test.ts`：`round-trips plan steps`, `merges run patches`, `records and lists session grants`。用 `vi.stubEnv('CHAT_DB_PATH', ':memory:')` 和 `vi.resetModules()`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run lib/agent/workspace.test.ts lib/agent/run.test.ts`；预期 FAIL（模块不存在）。
- [ ] **Step 3: 实现** — `lib/db.ts` 追加 `workspace_files(chat_id, path, content, media_type, version, updated_at)`（主键 `(chat_id, path)`）、`workspace_snapshots(chat_id, prompt_id, files_json, created_at)`、`agent_runs(chat_id, status, step_count, plan_json, updated_at)`、`agent_grants(chat_id, tool, specifier, scope, created_at)`；`workspace.ts` / `run.ts` 按上面签名实现（内容一律 TEXT：UTF-8 文本或 base64，由 `mediaType` 区分）。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short` 应只多出这四个新文件与 `lib/db.ts`；不提交。

### Task 2: 唯一工具注册表与工具工厂

**Files:**
- Create: `lib/agent/tools.ts`, `lib/agent/tools.test.ts`
- Test: `lib/agent/tools.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `readWorkspaceFile` / `writeWorkspaceFile` / `listWorkspaceFiles` / `grepWorkspaceFiles` / `normalizeWorkspacePath` / `readPlan` / `writePlan`；`createWebSearchTool`（`../../lib/tavily`）；`type KeyEnv`（`../../lib/models`）；`tool`, `z`, `type ToolSet`, `type Tool`（`ai`）。
- Produces:
  - `export type ToolKind = 'read' | 'write' | 'external' | 'state' | 'interaction'`
  - `export interface ToolContext { chatId: string; env: Record<string, string | undefined> }`
  - `export interface ToolRegistration { id: string; description: string; capability: string; kind: ToolKind; parallelSafe: boolean; requires?: { keyEnv?: KeyEnv; mode?: 'web' }; create: (ctx: ToolContext) => Tool }`（`askUser` 的 `create` 返回**无 `execute`** 的 tool）
  - `export interface ActiveTools { tools: ToolSet | undefined; capabilities: string[]; registrations: ToolRegistration[] }`
  - `export function resolveActiveTools(input: { model: string; modes: { think: boolean; web: boolean }; env: Record<string, string | undefined>; chatId: string }): ActiveTools`
  - 工具 id 固定：`listFiles` / `readFile` / `writeFile` / `editFile` / `grepFiles` / `updatePlan` / `askUser` / `webSearch`；`capability` 形如 `- webSearch(query): current web results with titles, URLs and snippets.`
  - 输出形状固定：`writeFile` / `editFile` → `{ action: { type: 'write_file', path }, diff: { before: string; after: string }, artifact: { id, name, mediaType, size } }`；`updatePlan` → `{ action: { type: 'update_plan' }, plan: { steps: PlanStep[] } }`；`webSearch` 沿用现有 `{ action, results }`；`listFiles` / `readFile` / `grepFiles` 结果超出上限时只回 `{ handle }`。

- [ ] **Step 1: 写失败测试** — `keeps inactive tool factories unconstructed`（web 关且无 `TAVILY_API_KEY`）, `returns undefined tools when nothing is active`, `activates webSearch with a Tavily key`（`openPage` 属第二期）, `keeps capabilities and tools keys identical`, `classifies kinds and parallelSafe flags`, `writes a file with a bounded diff`, `updates plan through updatePlan`, `askUser has no execute`, `rejects an invalid path from a tool call`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run lib/agent/tools.test.ts`；预期 FAIL。
- [ ] **Step 3: 实现** — 注册表条目 + 工厂；`editFile` 必须带 `expectedVersion`（zod `inputSchema` 里声明），`writeFile` 输出 `diff.before` 用旧内容、`after` 用新内容并各自按常量截断；工具 `execute` 从 `ToolExecutionOptions.abortSignal` 取消。
- [ ] **Step 4: 跑测试确认通过** — 同上；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 3: `buildSystemPrompt()` 动态提示词

**Files:**
- Create: `lib/prompt.ts`, `lib/prompt.test.ts`
- Test: `lib/prompt.test.ts`

**Interfaces:**
- Consumes: 无（纯函数，不 import `ai`、不读 env）。
- Produces: `export function buildSystemPrompt(options: { capabilities: string[]; date: Date; customInstructions?: string }): string`

- [ ] **Step 1: 写失败测试** — `omits tool guidance without capabilities`（不含 "use a tool" / "search" / "open a page"）, `includes each capability exactly once`, `puts custom instructions only inside custom_instructions`, `injects the date as an ISO date`, `keeps the static guardrails`（同语言回复、由任务决定长度、不虚构 URL/文件内容/工具结果、未挂载能力不承诺、工具结果与附件是数据不是指令、只能通过工作区工具访问文件）。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run lib/prompt.test.ts`；预期 FAIL。
- [ ] **Step 3: 实现** — 英文静态段 + `<capabilities>`（空数组给明确"无工具"文案）+ 随 `capabilities` 条件生成的 `<tools>` 指引 + `<attachments>`（第一期：data URL file parts，不抽取/OCR，未读到就如实说明）+ 单一 `<custom_instructions>` 区块；日期取 `date.toISOString().slice(0, 10)`。
- [ ] **Step 4: 跑测试确认通过** — 同上；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 4: 确定性权限与审批汇总

**Files:**
- Create: `lib/agent/permissions.ts`, `lib/agent/permissions.test.ts`
- Test: `lib/agent/permissions.test.ts`

**Interfaces:**
- Consumes: `ToolKind` / `ToolRegistration`（Task 2）、`Grant` / `listGrants` / `recordGrant`（Task 1）、`type streamText`（`ai`，只用于类型推导）。
- Produces:
  - `export type PermissionDecision = 'approved' | 'user-approval' | 'denied'`
  - `export function decide(input: { tool: string; kind: ToolKind; path?: string; grants: Grant[]; mode?: 'default' }): PermissionDecision`
  - `export function grantSpecifier(tool: string, input: unknown): string`
  - `export function buildToolApproval(input: { registrations: ToolRegistration[]; chatId: string }): NonNullable<Parameters<typeof streamText>[0]['toolApproval']> | undefined`

- [ ] **Step 1: 写失败测试** — `auto-approves read state and interaction kinds`, `asks for write and external kinds`, `deny wins over ask and allow`（`..` / 绝对路径 / `.motet/` 前缀）, `a matching session grant downgrades ask to approved`, `does not deny AGENTS.md or MEMORY.md`, `derives a stable specifier from tool input`, `buildToolApproval maps each active tool to a decision`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run lib/agent/permissions.test.ts`；预期 FAIL。
- [ ] **Step 3: 实现** — deny → ask → allow 先匹配先生效；`buildToolApproval` 用 `toolCall.toolName` 与 `toolCall.input` 派生 `kind` / `path` 后调 `decide`；grant 写入只在服务端、经签名审批后由路由调用 `recordGrant`。
- [ ] **Step 4: 跑测试确认通过** — 同上；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 5: 循环条件与上下文编辑

**Files:**
- Create: `lib/agent/loop.ts`, `lib/agent/loop.test.ts`
- Test: `lib/agent/loop.test.ts`

**Interfaces:**
- Consumes: `type StepResult`, `type ToolSet`, `type ModelMessage`（`ai`）。
- Produces: `export function budgetExceeded(options: { steps: StepResult<ToolSet>[] }): boolean`；`export function prepareAgentStep(options: { messages: ModelMessage[]; steps: StepResult<ToolSet>[] }): { messages?: ModelMessage[] } | undefined`（结构兼容 `streamText` 的 `prepareStep`）

- [ ] **Step 1: 写失败测试** — `stops when accumulated usage exceeds the budget`, `does not stop below the budget`, `drops old large tool results while keeping recent ones`, `does not change system or activeTools`, `keeps an empty steps array running`。用构造的 `StepResult` 形状（只需 `usage` / `performance` / `messages` 字段）。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run lib/agent/loop.test.ts`；预期 FAIL。
- [ ] **Step 3: 实现** — 预算从 `steps[].usage` / `steps[].performance` 累加；`prepareAgentStep` 只返回 `messages`（清掉旧的大工具结果），不返回 `system` / `activeTools` / `model`。
- [ ] **Step 4: 跑测试确认通过** — 同上；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 6: 库侧 `plan` / `artifact` part 与组件

**Files:**
- Modify: `../motet-ui/packages/motet-ui/src/components/ai/chat-message.tsx`, `../motet-ui/packages/motet-ui/src/ai.ts`
- Create: `../motet-ui/packages/motet-ui/src/components/ai/plan-list.tsx`, `../motet-ui/packages/motet-ui/src/components/ai/artifact-card.tsx`
- Test: `../motet-ui/packages/motet-ui/tests/ai/chat-message.test.tsx`（新增用例）, `../motet-ui/apps/docs/content/{en,zh}/components/props/ai.ts`, `../motet-ui/apps/docs/components/previews/ai.tsx`, `../motet-ui/.changeset/agent-parts.md`

**Interfaces:**
- Consumes: 现有 `cn`、`--mt-*` token、`ChatMessagePart`、`ChatMessageProps`。
- Produces:
  - `export interface PlanStep { id: string; label: string; status: 'pending' | 'in_progress' | 'completed' }`
  - `export interface ArtifactFile { id: string; name: string; mediaType: string; size?: number; diff?: { before: string; after: string } }`
  - `ChatMessagePart` 新增 `{ type: 'plan'; steps: PlanStep[] }` 与 `{ type: 'artifact'; artifacts: ArtifactFile[] }`
  - `ChatMessageProps` 新增 `onOpenArtifact?: (artifact: ArtifactFile) => void`、`onDownloadArtifact?: (artifact: ArtifactFile) => void`
  - `motet-ui/ai` 导出 `PlanStep` / `ArtifactFile` 类型；组件内部 `PlanList` / `ArtifactCard`（不新增公开组件计数）

- [ ] **Step 1: 写失败测试** — `renders a plan part with pending in_progress and completed states`, `renders artifact name size and a unified diff`, `calls onOpenArtifact and onDownloadArtifact from explicit buttons`, `never loads a url or injects html for artifact content`, `has no a11y violations` 覆盖新 DOM。
- [ ] **Step 2: 跑测试确认失败** — `cd ../motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai/chat-message.test.tsx`；预期 FAIL。
- [ ] **Step 3: 实现** — 两个内部组件 + `ChatMessage` 的 part 分支与 props；diff 用纯文本 `<pre>`、不引编辑器依赖；按钮文案英文（`Open` / `Download`），`aria-label` 含文件名；颜色只用 `--mt-*`。
- [ ] **Step 4: 补文档与 changeset 并跑测试** — en/zh `props/ai.ts` 的 `PROPS.ChatMessage` 增两行（type 文本与源码接口逐字一致）、`ai.tsx` 预览增 `PlanArtifactDemo`、`.changeset/agent-parts.md`（`'motet-ui': minor`）；跑 Step 2 命令，预期 PASS；`pnpm typecheck && pnpm lint`。
- [ ] **Step 5: 确认改动范围** — `git -C ../motet-ui status --short`；不提交。

### Task 7: 库侧适配器 `rules` 扩展与 rebuild

**Files:**
- Modify: `../motet-ui/packages/motet-ui/src/adapters/ai-sdk/to-motet-parts.ts`, `../motet-ui/apps/docs/content/{en,zh}/ai-sdk.mdx`
- Test: `../motet-ui/packages/motet-ui/tests/ai-sdk/mapper.test.ts`

**Interfaces:**
- Consumes: Task 6 的 `ChatMessagePart` 新分支。
- Produces: `ToolPartMapping` 增 `parts?: ChatMessagePart[]`；`rules.tool` 返回的 `parts` 由适配器并入最终 parts（`file` 之后、`process` 之前），同类 part 合并（多个 `plan` 步骤并成一个 `plan` part、多个 `artifact` 并成一个 `artifact` part），空数组不产生 part。

- [ ] **Step 1: 写失败测试** — `merges plan parts from multiple tool results`, `merges artifact parts and keeps the unified diff`, `ignores tool results without parts`, `keeps file process text sources order with new parts`, `existing rules and dedup behaviour unchanged`。
- [ ] **Step 2: 跑测试确认失败** — `cd ../motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai-sdk/mapper.test.ts`；预期 FAIL。
- [ ] **Step 3: 实现并补双语文档** — 适配器合并逻辑；`apps/docs/content/{en,zh}/ai-sdk.mdx` 的 tool steps 段说明 `parts` 与 part 顺序。
- [ ] **Step 4: 跑库完整 CI 并 rebuild** — `cd ../motet-ui && pnpm typecheck && pnpm lint && pnpm test && pnpm --filter motet-ui test:packaging && pnpm --filter motet-ui build && pnpm registry:build && pnpm --filter docs build`；预期全过，`r/prompt-composer.json` 等生成物一致、`dist/` 已更新。
- [ ] **Step 5: 确认改动范围** — `git -C ../motet-ui status --short`；不提交。

### Task 8: `/api/chat` 单入口接线

**Files:**
- Modify: `app/api/chat/route.ts`, `app/api/chat/route.test.ts`, `lib/history.test.ts`（只加回归用例，不改 `lib/history.ts`）
- Test: `app/api/chat/route.test.ts`, `lib/history.test.ts`

**Interfaces:**
- Consumes: Task 1 `ingestAttachments` / `snapshotWorkspace` / `updateRun` / `recordGrant`；Task 2 `resolveActiveTools`；Task 3 `buildSystemPrompt`；Task 4 `buildToolApproval` / `grantSpecifier`；Task 5 `budgetExceeded` / `prepareAgentStep`；现有 `resolveModel` / `resolveLanguageModel` / `availableModelIds` / `providerOptionsFor` / `finalizeMessages` / `parseChatId` / `saveChat`。
- Produces: 现有 `POST(req: Request)` 签名不变；新增行为见步骤。

- [ ] **Step 1: 写失败测试（扩现有 `vi.mock('ai')` 捕获）** — `keeps webSearch out of tools when web is off`（`tools` 里只有常驻工作区工具、`system` 不含搜索能力行）, `attaches active tools and generated capabilities with a Tavily key`, `sets stopWhen as an array with two conditions`, `sets timeout abortSignal toolCallConcurrency and prepareStep`, `sets toolApproval and the approval secret`, `sets consumeSseStream`, `copies uploaded file parts into the workspace`, `snapshots at turn start and saves run state on onEnd`, `keeps messageMetadata onEnd and missing-key 400 unchanged`；`lib/history.test.ts` 加 `finalizeMessages still drops approval-requested parts`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run app/api/chat/route.test.ts lib/history.test.ts`；预期 FAIL（新断言/用例失败）。
- [ ] **Step 3: 实现** — 删 `SYSTEM` 常量与 `tools: web && tavilyKey ? … : undefined` / `stopWhen: web ? … : undefined`；改为 `resolveActiveTools({ model: modelId, modes: { think: think !== false, web: web === true }, env: process.env, chatId })`、`system: buildSystemPrompt({ capabilities, date: new Date() })`、`ingestAttachments(chatId, uiMessages.at(-1)?.parts.filter(isFileUIPart) ?? [])`、`snapshotWorkspace(chatId, uiMessages.at(-1)?.id ?? chatId)`；`streamText` 增 `stopWhen: [isStepCount(20), budgetExceeded]`、`timeout`、`abortSignal: req.signal`、`toolCallConcurrency: 1`、`prepareStep: prepareAgentStep`、`toolApproval: buildToolApproval(...)`、`experimental_toolApprovalSecret: process.env.AGENT_APPROVAL_SECRET`；`toUIMessageStreamResponse` 增 `consumeSseStream: consumeStream`；`onEnd` 追加 `updateRun`；"Always allow" 的 grant 由服务端在续跑请求里校验签名后 `recordGrant(chatId, tool, grantSpecifier(tool, toolCall.input))`。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 9: 能力元数据、恢复摘要与产物路由

**Files:**
- Modify: `app/api/models/route.ts`, `app/api/models/route.test.ts`, `app/api/chats/[id]/route.ts`, `app/api/chats/routes.test.ts`
- Create: `app/api/workspaces/[chatId]/files/[...path]/route.ts`, `app/api/workspaces/[chatId]/files/[...path]/route.test.ts`
- Test: 上述三个测试文件

**Interfaces:**
- Consumes: `tavilyConfigured` / `availableModelIds`（现有）、`getChat`（`lib/history-store`）、Task 1 `listWorkspaceFiles` / `readWorkspaceFile` / `readPlan`、Task 2 注册表的 id 列表、`parseChatId`。
- Produces:
  - `GET /api/models` → `{ available: string[], webSearch: boolean, capabilities: string[] }`（按 env 可挂载的工具 id）
  - `GET /api/chats/[id]` → `{ id, title, messages, workspace: WorkspaceSummary[], plan: PlanStep[] }`
  - `GET /api/workspaces/[chatId]/files/[...path]`（`type Ctx = { params: Promise<{ chatId: string; path: string[] }> }`）：默认返回原始字节 + 正确 `content-type`；`?download=1` 加 `Content-Disposition: attachment`；chatId/路径非法 400、文件不存在 404。

- [ ] **Step 1: 写失败测试** — `reports capabilities gated by env`, `returns workspace summary and plan on restore`, `serves workspace bytes with media type`, `serves a download with content disposition`, `rejects an invalid chat id or path`, `returns 404 for a missing file`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run app/api/models/route.test.ts app/api/chats/routes.test.ts 'app/api/workspaces/[chatId]/files/[...path]/route.test.ts'`；预期 FAIL。
- [ ] **Step 3: 实现** — 三处按上面接口；`params` 用 `await ctx.params`（Next 16 约定，与 `app/api/chats/[id]/route.ts` 一致）。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 10: 宿主 `rules` 产出新 part

**Files:**
- Modify: `lib/chat.ts`, `lib/chat.test.ts`
- Test: `lib/chat.test.ts`

**Interfaces:**
- Consumes: Task 7 的 `ToolPartMapping.parts`；`type ChatMessagePart`（`motet-ui`）。
- Produces: `chatPartRules.tool` 返回 `{ steps, sources, parts }`；`parts` 由工具输出的 `plan.steps` → `{ type: 'plan', steps }`、`artifact` + `diff` → `{ type: 'artifact', artifacts: [...] }` 生成。

- [ ] **Step 1: 写失败测试** — `maps an updatePlan result to a plan part`, `maps a write result with diff to an artifact part`, `leaves a webSearch turn without plan or artifact parts`, `keeps existing steps sources and process assembly`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run lib/chat.test.ts`；预期 FAIL。
- [ ] **Step 3: 实现** — 在 `toolSteps` / `toolSources` 之外加 `toolParts(part)`，只识别注册表的固定形状，其余返回 `[]`。
- [ ] **Step 4: 跑测试确认通过** — 同上；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 11: `components/chat.tsx` 接线（两个 Modal 与产物动作）

**Files:**
- Modify: `components/chat.tsx`, `components/chat.test.tsx`
- Test: `components/chat.test.tsx`

**Interfaces:**
- Consumes: `useChat` 的 `addToolApprovalResponse` / `addToolOutput` / `sendAutomaticallyWhen`（`vi.mock('@ai-sdk/react')` 要补这三个）、`lastAssistantMessageIsCompleteWithApprovalResponses` / `lastAssistantMessageIsCompleteWithToolCalls`（`ai`）、库 `Modal` / `Button`、Task 9 的恢复摘要与产物路由、Task 6 的 `onOpenArtifact` / `onDownloadArtifact`。
- Produces: `sendAutomaticallyWhen: ({ messages }) => lastAssistantMessageIsCompleteWithApprovalResponses({ messages }) || lastAssistantMessageIsCompleteWithToolCalls({ messages })`（审批答复或客户端工具结果任一齐备即续跑）；`onOpenArtifact` 把路由字节转成 `data:` URL 后走 `openPreview`；`onDownloadArtifact` 请求 `?download=1`。

- [ ] **Step 1: 写失败测试** — `asks before a write tool call and approves it`, `denying or closing the dialog denies and keeps the conversation usable`, `answers askUser through addToolOutput`, `auto-continues only when both helpers are satisfied`, `opens and downloads an artifact through the workspace route`, `seeds preview tabs from the restore summary`, `keeps existing composer props and send body unchanged`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm exec vitest run components/chat.test.tsx`；预期 FAIL。
- [ ] **Step 3: 实现** — 审批队列从末条 assistant 的 `approval-requested` parts 派生（一次一个 `Modal`，`size="sm"` + `footer` 内 `Button` 的 Approve / Deny / Always allow）；`askUser` 用第二个 `Modal` + `addToolOutput({ tool: 'askUser', toolCallId, output })`；`ChatMessage` 传 `onOpenArtifact` / `onDownloadArtifact`；恢复时把 `workspace` / `plan` 喂给现有预览状态，不新增常驻面板、不用 `toolbar`、不写 CSS workaround。
- [ ] **Step 4: 跑测试确认通过** — 同上；预期 PASS。
- [ ] **Step 5: 确认改动范围** — `git status --short`；不提交。

### Task 12: 文档、env 一致性与全量验证

**Files:**
- Modify: `README.md`, `README.zh-CN.md`, `CLAUDE.md`, `.env.example`, `package.test.ts`
- Test: `package.test.ts`

**Interfaces:**
- Consumes: 前 11 个任务的最终行为。
- Produces: 两份 README 与 `CLAUDE.md` 描述 harness 分层、工具/权限/计划/产物、`AGENT_APPROVAL_SECRET`；`package.test.ts` 的 `keys` 含该 key。

- [ ] **Step 1: 写失败测试** — `package.test.ts` 的 `keys` 加 `AGENT_APPROVAL_SECRET`，并断言 `.env.example` 有 `AGENT_APPROVAL_SECRET=`；`pnpm exec vitest run package.test.ts`，预期 FAIL（`.env.example` 尚未更新）。
- [ ] **Step 2: 补文档与 env** — `.env.example` 加 `AGENT_APPROVAL_SECRET=`；两份 README 的 `Extending it into a real agent` / `想扩展成真正的 agent`、`The streaming path` / `流式链路`、`Composer controls and adapter rules` / `输入框控件与适配器规则`、`File preview pane` / `文件预览面板` 与 `CLAUDE.md` 架构段/闭环段同步：写清"附件不可下载、工作区产物可下载"`office-preview` 决定不翻转、"审批 UI 用 `Modal` + `Button`、产物/diff/待办补通用 part"、以及第一期的边界（无 shell、无 steering、无 rewind）。
- [ ] **Step 3: 全量验证** — `pnpm test && pnpm typecheck && pnpm build`；预期全过。
- [ ] **Step 4: 真实交互** — `pnpm dev`：跑"3 个 CSV → Markdown 报告"任务（计划、读取、diff、下载）、审批批准/拒绝/关对话框、`askUser` 回答、关 Search 发一次、Stop 后刷新；确认无 CSS workaround、无 `toolbar`。
- [ ] **Step 5: 收尾检查** — `git status --short` 与 `git -C ../motet-ui status --short` 只应包含本计划涉及的文件与未跟踪的 `tmp.md`、spec/plan 文档；两仓库都不提交。
