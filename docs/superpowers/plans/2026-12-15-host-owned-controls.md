# Host-owned controls + adopt new motet-ui capabilities — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 motet-chat 顺应当地 motet-ui 的「宿主拥有控件与内容」方向恢复编译，并采用 `useStickyScroll` 与内置 Markdown，删掉宿主重复实现。

**Architecture:** 库侧只补一个通用 `SelectOption.disabled`（含测试、文档、changeset、重建 dist）；app 侧用库 `Select` 与 `Button` 组合出宿主模型选择器、可禁用模式 chip、引用列表，`ChatMessage` 走内置 Markdown，`useStickyScroll` 管贴底滚动，app 自己的 `toMotetParts` 保留。

**Tech Stack:** Next.js 16.5.1 / React 19 / AI SDK 7 / TypeScript 5.9 / Vitest 4 / pnpm / motet-ui 本地 link 0.5.0（tsup + build-styles）。

**Spec:** `docs/superpowers/specs/2026-12-15-host-owned-controls-design.md`

## Global Constraints

- 两个仓库都不提交；`../motet-ui` 有大量未提交重构，只做增量修改，不回滚/覆盖。
- 库 `exports` 指向 gitignored `dist/`；改库源码必须 `pnpm --filter motet-ui build`。
- 库模块带 `'use client'`，颜色只用 `--mt-*` token，样式作用域 `.motet`，新公开 prop 要有测试与文档 + changeset。
- app 侧 `pnpm-workspace.yaml` 的 `overrides: motet-ui: link:../motet-ui/packages/motet-ui` 与 `minimumReleaseAgeExclude` 不动；删依赖后跑 `pnpm install` 更新 lockfile。
- `package.test.ts` 约束两份 README 与 `.env.example` / `package.json` 的 engines、key、base URL 描述一致；改 README 时两份一起。
- 不用脆弱 CSS / 库内部 DOM 选择器；不把 app 的模型、provider、路由逻辑塞进库。
- `sendSources: true` 保留；`web` 不可用时必须保持关闭。

## Review Focus

1. `availability === null`（加载中）时七个模型全灰 —— `ModelPicker` 必须给 `Select` 传 `disabled`；由 Task 2 的 `model-picker.test.tsx`「加载中禁用选择器」钉住。
2. `Select` 菜单里禁用项被 Enter/Space、Arrow/Home/End 命中 —— 库 `choose()` 与导航必须跳过；由 Task 1 的 `console-a.test.tsx`「键盘导航跳过禁用项」钉住。
3. `source-url` 里带 `#ws_call_id=…`、非 http(s) 或缺 `title` 的引用 —— 剥片段、跳过危险 href、回退显示 url；由 Task 4 的 `message-citations.test.tsx` 钉住。
4. 思考/工具步骤正文在删掉 `renderStepDetail` 后仍可读 —— `ProcessTimeline` 纯文本渲染；由 Task 6 的 `components/chat.test.tsx`/全量测试与构建确认无残留引用。
5. 恢复历史会话与发送新回合时的滚动位置 —— `follow(true)` 必须生效、`useStickyScroll` 的容器替换语义不回归；由 Task 5 的 `chat.test.tsx` 冒烟与 `pnpm build` 钉住。

---

### Task 1: 库 `Select` 补通用 disabled 选项

**Files:**
- Modify: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/src/components/console/select.tsx`
- Test: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/tests/console/console-a.test.tsx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/en/components/props/console.ts`, `.../zh/components/props/console.ts`
- Create: `/Users/rodson/rodsoncode/motet-ui/.changeset/select-disabled-option.md`

**Interfaces:**
- Produces: `SelectOption = { value: string; label: string; meta?: string; disabled?: boolean }`，从 `motet-ui` 与 `motet-ui/console` 导出；禁用项可见、带 `aria-disabled="true"`、不可点击/键盘选中、导航跳过；全禁用时 `activeIndex = -1` 且无 `aria-activedescendant`。

- [ ] **Step 1: 写失败测试** — 在 `describe('Select')` 加：禁用项可见且带 `aria-disabled`、点击与 Enter 不触发 `onChange`、ArrowDown/Home/End 跳过禁用项、首个可用项高亮、全部禁用时无 `aria-activedescendant`。
- [ ] **Step 2: 跑测试确认失败** — `cd /Users/rodson/rodsoncode/motet-ui && pnpm --filter motet-ui test -- tests/console/console-a.test.tsx`，预期 FAIL（`disabled` 未实现）。
- [ ] **Step 3: 实现** — `SelectOption.disabled?: boolean`；加「第一个可用项下标」helper，`openMenu` / ArrowUp/Down / Home/End / `onMouseMove` / `choose()` / `setActiveIndex` 共用；禁用项样式变弱（`--mt-text-tertiary`）、`aria-disabled`。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令，预期 PASS。
- [ ] **Step 5: 文档 + changeset** — 两份 `props/console.ts` 的 `options` 描述补 `disabled?`；新增 minor changeset 描述「SelectOption.disabled 让选项可见但不可选，键盘跳过」。
- [ ] **Step 6: 重建并跑库侧检查** — `pnpm --filter motet-ui build`，再 `pnpm --filter motet-ui test && pnpm typecheck && pnpm lint`；`dist/console.d.ts` 应含 `disabled?`。

### Task 2: app 宿主模型选择器

**Files:**
- Create: `components/model-picker.tsx`, `components/model-picker.test.tsx`
- Modify: `components/chat.tsx:194-212`（`modelControl`）

**Interfaces:**
- Consumes: `MODELS: ModelDefinition[]`、`isModelEnabled(id, available)`、`Select` 与新 `SelectOption.disabled`。
- Produces: `export function ModelPicker({ available, value, onChange }: { available: string[] | null; value: string; onChange: (id: string) => void })`；`available.length === 0` 时渲染「未配置模型」按钮，`available === null` 时 `Select` 带 `disabled`。

- [ ] **Step 1: 写失败测试** — `model-picker.test.tsx`：7 个选项中只有配置的可用；加载中 `Select` 禁用；选中项调用 `onChange(id)`；空列表显示「未配置模型」。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test components/model-picker.test.tsx`，预期 FAIL（文件不存在）。
- [ ] **Step 3: 实现 `ModelPicker`** — 用 `Select` + `MODELS.map(...)`，`placeholder="Select model"`，`className` 约束工具栏宽度。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2，预期 PASS。
- [ ] **Step 5: 接线** — `chat.tsx` 的 `modelControl` 换成 `<ModelPicker available={availability?.available ?? null} value={model} onChange={...} />`，保留 `setModel` 与 `clampWebMode` 调用。

### Task 3: app 宿主模式 chip

**Files:**
- Create: `components/mode-chips.tsx`, `components/mode-chips.test.tsx`
- Modify: `components/chat.tsx`（`PromptComposer` 的 `toolbar`）

**Interfaces:**
- Consumes: `ComposerModes = { think: boolean; web: boolean }`、`clampWebMode`、`webSearchAllowed`、`Button`。
- Produces: `export function ModeChips({ modes, onModesChange, webAllowed }: { modes: ComposerModes; onModesChange: (next: ComposerModes) => void; webAllowed: boolean })`；两个 `Button`（"Think" / "Search"）带 `aria-pressed`，`webAllowed` 为 false 时 Search 带 `disabled`。

- [ ] **Step 1: 写失败测试** — Think/Search 可读名与 `aria-pressed` 切换；`webAllowed=false` 时 Search 禁用；点击 Think 调 `onModesChange({ ...modes, think: !modes.think })`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test components/mode-chips.test.tsx`，预期 FAIL。
- [ ] **Step 3: 实现 `ModeChips`** — `Button size="sm" pill`，`variant="primary"` 表示激活、`outline` 表示未激活，`--mt-*` token，图标沿用 lucide `Brain` / `Globe`。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2，预期 PASS。
- [ ] **Step 5: 接线** — `PromptComposer` 去掉 `modes` / `onModesChange`，`toolbar` 渲染 `<ModeChips ... />` 与 `<ModelPicker ... />` 同一行；`clampWebMode` 仍在 `onModesChange` 与可用性 effect 里兜底。

### Task 4: app 引用列表

**Files:**
- Create: `components/message-citations.tsx`, `components/message-citations.test.tsx`
- Modify: `app/api/chat/route.ts:22-24`（注释）, `components/chat.tsx`（`messages.map`）

**Interfaces:**
- Consumes: `UIMessage['parts']` 中的 `source-url`（`sourceId`, `title?`, `url`）。
- Produces: `export function MessageCitations({ parts }: { parts: UIMessage['parts'] }): ReactNode`；无引用返回 `null`；去重键 `sourceId ?? url`；仅 http(s) 渲染；`#ws_call_id=…` 片段剥掉；`title` 缺失回退 url；外部链接 `target="_blank"` + `rel="noreferrer noopener"`。

- [ ] **Step 1: 写失败测试** — 渲染多条引用（含重复 id、缺 title、`javascript:` href、`#ws_call_id=` 片段、相对链接）断言去重、回退、跳过危险 href、片段剥离、空输入返回 null。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test components/message-citations.test.tsx`，预期 FAIL。
- [ ] **Step 3: 实现 `MessageCitations`** — 纯函数收集 + 链接列表，用 `--mt-*` token，「Sources」标题。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2，预期 PASS。
- [ ] **Step 5: 接线** — assistant 消息的 `<ChatMessage>` 后面渲染 `<MessageCitations parts={message.parts} />`；`route.ts` 注释改为宿主渲染引用。

### Task 5: `chat.tsx` 采用 sticky scroll、avatar、步数标签

**Files:**
- Modify: `components/chat.tsx`, `lib/chat.ts`, `lib/chat.test.ts`, `components/chat.test.tsx`

**Interfaces:**
- Consumes: `useStickyScroll<HTMLDivElement>()` → `{ ref, follow }`; `MotetChatMark({ size })`; `ChatMessageProps.processLabels.formatDone`.
- Produces: `export function formatDoneLabel(info: { durationSeconds: number | null; stepCount: number }): string`，格式 `Worked for <秒>s · N steps` / `Done · N steps`（整数秒保持整数，否则一位小数）。

- [ ] **Step 1: 写失败测试** — `lib/chat.test.ts` 加 `formatDoneLabel` 的四组断言（整数、小数、null、负数/NaN 视为 null）。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test lib/chat.test.ts`，预期 FAIL。
- [ ] **Step 3: 实现并接线** — `lib/chat.ts` 导出 `formatDoneLabel`；`chat.tsx` 用 `useStickyScroll` 的 `ref` 替换 `thread` 与手写 `useEffect`，`useLayoutEffect(() => follow(), [messages, status, error, follow])`，`send()` 与 `selectChat()` 恢复后 `follow(true)`；`avatar={<MotetChatMark size={18} />}`；`processLabels={{ formatDone: formatDoneLabel }}`。
- [ ] **Step 4: 跑测试与类型检查** — `pnpm typecheck && pnpm test`，预期 PASS；按新控件更新 `components/chat.test.tsx` 的可访问性查询（button 名、option、禁用 chip、切换后 `web: false`）。

### Task 6: 删宿主 Markdown renderer 与依赖

**Files:**
- Delete: `components/markdown.tsx`, `components/markdown.test.tsx`
- Modify: `components/chat.tsx`（去掉 `renderText` / `renderStepDetail` 与 import）, `app/globals.css`, `package.json`, `pnpm-lock.yaml`（由 install 生成）

**Interfaces:**
- Produces: 无 `renderText` / `renderStepDetail` 的 `<ChatMessage>`；`app/globals.css` 只留两条 `@import` 与 `.motet-chat-welcome`。

- [ ] **Step 1: 去掉插槽与 import** — `chat.tsx` 删除 `renderMarkdown, renderStepDetail` 的 import 与两个 prop。
- [ ] **Step 2: 删文件与依赖** — 删两个 markdown 文件、`react-markdown` / `remark-gfm` / `@tailwindcss/typography`、`@plugin` 行与 `.motet .markdown*` 规则。
- [ ] **Step 3: `pnpm install`** — 更新 `pnpm-lock.yaml`，确认 `motet-ui` 仍是 `link:`。
- [ ] **Step 4: 验证** — `pnpm typecheck && pnpm test && pnpm build`，预期 PASS，且无残留 `renderMarkdown` / `MarkdownBody` 引用。

### Task 7: 同步两份 README 与 CLAUDE.md

**Files:**
- Modify: `README.md`, `README.zh-CN.md`, `CLAUDE.md`

**Interfaces:**
- Consumes: Task 1–6 的最终行为与依赖清单。

- [ ] **Step 1: 改写「Library gaps」** — 记录已被宿主实现的能力、库侧新增的 `SelectOption.disabled`、尚存缺口（通用 `motet-ui/ai-sdk` 适配器缺 app 专属规则、思考正文退回纯文本等）。
- [ ] **Step 2: 更新接线与架构段** — `Select` 宿主选择器、宿主 chip 与引用、`useStickyScroll`、内置 Markdown、`avatar` / `processLabels`、依赖变化；两份 README 与 CLAUDE.md 保持一致。
- [ ] **Step 3: 跑 `pnpm test package.test.ts`** — 预期 PASS（key / engines / base URL 描述仍一致）。

### Task 8: 两仓库全量验证与改动核对

**Files:** 无新增，只跑命令。

- [ ] **Step 1: app 全量** — `pnpm typecheck && pnpm test && pnpm build`。
- [ ] **Step 2: 库 CI 顺序** — `pnpm --filter motet-ui test:packaging && pnpm registry:build && pnpm --filter docs build`（若因既有未提交重构失败，报告原因，不擅自改那些文件）。
- [ ] **Step 3: 核对** — 两个仓库各跑 `git status --short`，确认只有预期增量改动、无提交。

---

**Self-review:** 规格的库补丁、宿主选择器/chip/引用、avatar/步数、sticky scroll、内置 Markdown、依赖清理、文档、验证命令都有对应任务；接口名在 Task 1→2（`SelectOption.disabled`）、Task 5（`formatDoneLabel`）、Task 4（`MessageCitations`）之间一致；Review Focus 五条各自挂到了 Task 1/2/4/6/5 的测试；「不提交」写进 Global Constraints，因此无 commit 步骤；计划未写成代码转录。
