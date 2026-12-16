# PromptComposer 声明式控件 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 给 `motet-ui` 的 `PromptComposer` 加声明式 props，让它自己渲染模式 chip 的禁用态与 `ModelSelector`；`motet-chat` 不再传 `toolbar`，删掉宿主 workaround。

**Architecture:** 库侧在 `prompt-composer.tsx` 内 import `./model-selector`，用 6 个扁平 props 驱动 chip + picker + 空态；同步双语 props/文档/预览/block、registry 生成物与 changesets，重建 `dist/`；app 侧把 JSX 换成数据 props 并删 `ModeChips`。`toolbar` 保留为其他消费者的逃生口。

**Tech Stack:** pnpm 10.34.3 / TypeScript / React 19 / Next.js 16（docs 与 app）/ Vitest 5 / Fumadocs MDX / tsup / @changesets/cli。

**Spec:** `docs/superpowers/specs/2026-12-16-composer-declarative-controls-design.md`

## Global Constraints

- 两仓库都**不提交**：`motet-ui`（`main`）与 `motet-chat`（`dev`）保留前三轮完整未提交改动，本计划增量修改；没有 Commit 步骤，用验证命令收口。
- 要加的 6 个 props（全部可选）：`models?: AIModelOption[]`、`model?: string`、`onModelChange?: (id: string) => void`、`modelSelectorProps?: Omit<ModelSelectorProps, 'models' | 'value' | 'defaultValue' | 'onChange'>`、`disabledModes?: Partial<Record<keyof ComposerModes, boolean>>`、`noModelsLabel?: string`（解构默认 `'No models configured'`）。类型文本要与 `props-sources.test.tsx` 的 `normalize()` / `sourceDefault()` 逐字一致。
- 渲染规则：`models` 与 `onModelChange` **同时**给出才渲染选择器或空态；`models.length === 0` 时渲染禁用按钮（文案 `noModelsLabel`），否则 `<ModelSelector {...modelSelectorProps} models={models} value={model} onChange={onModelChange} />`；`{toolbar}` 仍在最后渲染。`ModeChip` 加回 `disabled = false`（`opacity-45 cursor-not-allowed`），`toggleMode` 在 `disabledModes?.[key]` 时提前返回。chip 文案固定英文 "Think" / "Search"。
- **不能把 app 概念搬进库**：`MODELS`、`Provider` / `KeyEnv`、`/api/models` 可用性、`webSearchAllowed` / `clampWebMode` / `isModelEnabled`、中文「未配置模型」全部留在 app；`noModelsLabel` 默认英文，app 不覆盖。
- 库 `exports` 指向 gitignored `dist/`；改库源码后必须 `pnpm --filter motet-ui build`，app 才看得到。文档站 vitest alias 到源码；`--filter docs build` 自行 prebuild + `registry:build` + `sync-registry.mjs` + `check-export.mjs`。
- 不动：src 的 `index.ts` / `ai.ts` 导出、`package.json` / tsup、32 组件 / 46 registry 计数（`AGENTS.md`、`skills/motet/SKILL.md`、`llms.txt`、README `<summary>`）、`page-manifest.ts`、meta.json、`home-copy.ts`、`install.ts`、`content-coverage.test.tsx`、registry 生成脚本与其测试、历史 spec/plan 文档、`SECURITY.md`、历史 CHANGELOG、版本 PR。`registry/public/r/*.json` 是生成物，绝不手改。
- `AGENTS.md` 约定：组件只渲染传入的 props；公开 prop 改动要 en/zh 双语文档 + 测试 + changeset；每个模块 `'use client'`、颜色只用 `--mt-*` token；`PROPS` 的 name/type/default/required 由 `props-sources.test.tsx` 按源码核对，en/zh 形状须一致。
- app 的 `package.json` 仍是 `"motet-ui": "^0.2.0"` + `pnpm-workspace.yaml` 的 `link:` override；依赖不变，不跑 `pnpm install`。`package.test.ts` 约束两份 README 的 engines / 六个 provider key / 三个 base URL。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`。

## Review Focus

1. 只给 `models` 不给 `onModelChange`（或反之）时不应出现半个选择器 → Task 1 的 `does not render a picker without both models and onModelChange`。
2. `models={[]}` 应显示禁用的 "No models configured" 按钮且没有 `aria-haspopup` → Task 1 的 `shows a disabled no-models label for an empty list`、Task 7 的 `tells the reader no model is configured`。
3. `disabledModes={{ web: true }}` 应让 Search chip `disabled` 且点击不上报 → Task 1 的 `disables a mode chip with disabledModes and does not toggle it`、Task 7 的 chip 用例。
4. `modelSelectorProps.disabled` 加载态应让触发器禁用且不能展开 → Task 1 的 `passes modelSelectorProps through`、Task 7 的 `disables the selector while availability loads`。
5. `r/prompt-composer.json` 应声明 `r/model-selector.json` 依赖且 catalog 仍 46 项 → Task 5 的 `pnpm registry:build` 与 Task 6 的 `--filter docs build`（`check-export.mjs`）。

---

### Task 1: `PromptComposer` 新 props 与组件测试

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/components/ai/prompt-composer.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai/prompt-composer.test.tsx`

**Interfaces:**
- Consumes: 现有 `ModelSelector` / `ModelSelectorProps` / `AIModelOption`（`./model-selector`）、`cn`（`../../lib/utils`）、`ComposerModes`、`ModeChip`。
- Produces: `PromptComposerProps` 的 6 个新成员与对应渲染；供 Task 2–7 使用。

- [ ] **Step 1: 写失败的组件测试（RED）**

在 `prompt-composer.test.tsx` 的 `describe('PromptComposer')` 内新增 5 个用例（用现有 `Harness`）：
- `renders a model selector from models, model and onModelChange`：`render(<Harness models={[{ id:'a', name:'Alpha' }, { id:'b', name:'Beta' }]} model="a" onModelChange={onModelChange} />)`，断言 `getByRole('button', { name:/Alpha/ })` 带 `aria-haspopup="listbox"`，点击后 `getByRole('option', { name:/Beta/ })`，点击回调 `onModelChange` 收到 `'b'`。
- `does not render a picker without both models and onModelChange`：分别只传 `models` 与只传 `onModelChange`，断言 `queryByRole('button', { name:/Alpha/ })` 为 null、`container.querySelector('[aria-haspopup]')` 为 null。
- `passes modelSelectorProps through`：传 `modelSelectorProps={{ disabled: true, itemLayout: 'name-only' }}`，断言触发器 `toBeDisabled()`、`aria-expanded="false"`，点击后仍无 `listbox`。
- `shows a disabled no-models label for an empty list`：`models={[]}` + `onModelChange`，断言禁用按钮名 `"No models configured"`、无 `aria-haspopup`；再用 `noModelsLabel="暂无模型"` 断言文案被覆盖。
- `disables a mode chip with disabledModes and does not toggle it`：`disabledModes={{ web: true }}` + `onModesChange={vi.fn()}`，断言 `Search` 为 `disabled`，`user.click(search)` 后 `onModesChange` 未调用、`Think` 可点。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/prompt-composer.test.tsx`
Expected: FAIL（新 prop 未实现；现有 10 个用例仍通过）。

- [ ] **Step 3: 实现 6 个 props 与渲染**

`prompt-composer.tsx`：`import { ModelSelector, type AIModelOption, type ModelSelectorProps } from './model-selector'`；接口加 6 个成员（类型见 Global Constraints，逐字照抄）；解构加 `models`、`model`、`onModelChange`、`modelSelectorProps`、`disabledModes`、`noModelsLabel = 'No models configured'`；`const showPicker = models !== undefined && onModelChange !== undefined`；`toggleMode` 开头加 `if (disabledModes?.[key]) return`；`ModeChip` 增 `disabled = false`（`disabled` 落到 `<button>`，className 追加禁用样式）；底部 flex 行 chip 之后、`{toolbar}` 之前插入 `showPicker && (models.length === 0 ? <button type="button" disabled ...>{noModelsLabel}</button> : <ModelSelector {...modelSelectorProps} models={models} value={model} onChange={onModelChange} />)`，并把 `disabled={disabledModes?.[key]}` 传给两个 chip。禁用按钮复用 `ModeChip` 的 `--mt-*` 边框/文字样式，不引入新 token。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter motet-ui exec vitest run tests/ai/prompt-composer.test.tsx`
Expected: PASS（15 个用例，含 `keeps the toolbar slot` 的 `[aria-haspopup]` 断言——该用例未传 `models`）。

- [ ] **Step 5: 跑库组件测试套件**

Run: `pnpm --filter motet-ui test`
Expected: PASS（`ssr-smoke` / `responsive-classes` / `paint-order` 等不受影响）。

---

### Task 2: 双语 props 表与 `prompt-composer.mdx`

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/props/ai.ts`（`PROPS.PromptComposer`）
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx`

**Interfaces:**
- Consumes: Task 1 的接口；`props-sources.test.tsx` 的 `sourceProps` / `sourceDefault`（`normalize()` 会折叠空白）。
- Produces: en/zh 各 15 行 `PROPS.PromptComposer`；与源码一致的 en/zh 页面（标题 id 序列 `preview, usage, variants?, install, props, accessibility, notes` 保持双语一致）。

- [ ] **Step 1: 补 props 行并跑数据驱动校验**

`{en,zh}/components/props/ai.ts` 的 `PROPS.PromptComposer` 增 6 行：`models` 类型 `AIModelOption[]`、`model` `string`、`onModelChange` `(id: string) => void`、`modelSelectorProps` `Omit<ModelSelectorProps, 'models' | 'value' | 'defaultValue' | 'onChange'>`、`disabledModes` `Partial<Record<keyof ComposerModes, boolean>>`、`noModelsLabel` `string` 且 `default: "'No models configured'"`。把 `toolbar` 行的描述改成「仍可选，用于再放一个自己的控件」。en/zh 形状完全一致，只有 description 用各自语言。这是文档数据，`props-sources` 是绿色门（Task 1 已完成源码，无 RED 可观察）。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs exec vitest run tests/props-sources.test.tsx`
Expected: PASS（`mirrors the source type and required marker`、`documents the default the source applies`、en/zh 形状一致）。

- [ ] **Step 2: 改写 en/zh 页面**

`prompt-composer.mdx` en/zh：description 改成「两个模式 chip、可选的模型选择器与 Send/Stop」；Usage 示例代码加上 `models={models}` / `model={model}` / `onModelChange={setModel}` / `disabledModes={{ web: !webAllowed }}`，并说明这些列表与可用性由宿主提供；正文把「`toolbar` 放自己的控件」改成「声明式 props 渲染 chip 与选择器，`toolbar` 仍可选」；Accessibility 补禁用 chip、`aria-haspopup` 的 portalled listbox、`noModelsLabel` 禁用按钮；Notes 说明 `models=[]` 空态与 chip 固定英文标签、`noModelsLabel` 可本地化。标题 `[#id]` 序列 en/zh 保持一一对应，不新增只有一侧的 heading。

- [ ] **Step 3: 跑文档测试**

Run: `pnpm --filter docs test`
Expected: PASS（除 Task 3/4 尚未完成的预览与 block 用例外无其它红；`content-coverage` 32 页 / en/zh 对照 / `props-sources` 均过）。

---

### Task 3: 文档站预览 demo 与预览测试

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/previews/ai.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/tests/ai-previews.test.tsx`

**Interfaces:**
- Consumes: Task 1 的新 props；`DEFAULT_MODELS` / `type AIModelOption`；现有 `useText` / `useState` / `Typography`。
- Produces: `PromptComposerControlsDemo`（声明式 props 展示 chip 禁用、选择器、空态），供 Task 2 的 MDX import。

- [ ] **Step 1: 写失败的预览测试（RED）**

在 `ai-previews.test.tsx` 新增 `describe('PromptComposer declarative controls')` 3 个用例：
- `renders a disabled Search chip from disabledModes`：渲染 `previews.PromptComposerControlsDemo`，断言 `getByRole('button', { name: 'Search' })` 为 `disabled`，`Think` 可点。
- `renders a model selector from models`：`aria-haspopup="listbox"` 触发器，点击后 `getAllByRole('option')` 非空，点击某个 option 后触发器名改变。
- `shows the no-models label for an empty list`：切到空态（demo 自带按钮或两种变体）后断言禁用的 "No models configured" 按钮。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs exec vitest run tests/ai-previews.test.tsx`
Expected: FAIL（`PromptComposerControlsDemo` 未导出）。

- [ ] **Step 2: 实现预览**

`previews/ai.tsx` 保留 `PromptComposerDemo` 的宿主按钮组（演示 `toolbar` 逃生口），新增 `export function PromptComposerControlsDemo()`：本地 `useState` 管 `value`、`modes`、`model`、`empty`，用 `DEFAULT_MODELS.map(...)` 或中性示例，`<PromptComposer ... modes={modes} onModesChange={setModes} disabledModes={{ web: false }} models={empty ? [] : models} model={model} onModelChange={setModel} modelSelectorProps={{ itemLayout: 'name-only', compact: true }} />`，并给一个切换空态的按钮（名称如 "Toggle empty models"）与一个把 `disabledModes` 置 `{ web: true }` 的开关（名称如 "Disable search"）。文案走 `useText` 双语。

- [ ] **Step 3: 跑预览测试**

Run: `pnpm --filter docs exec vitest run tests/ai-previews.test.tsx`
Expected: PASS（含既有 `hosts a host-owned toolbar and keeps the mode chips working` 与 `describe('ModelSelector')`）。

---

### Task 4: 文档站 block demo、block 测试与 prose

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/blocks/chat-page.tsx`、`apps/docs/tests/blocks.test.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/blocks/chat-page.mdx`

**Interfaces:**
- Consumes: Task 1 的新 props；现有 `MODELS: string[]`、`model` / `setModel`、`text | process` parts、CodeBlock、streaming、chips。
- Produces: `ChatPageBlock` 不再传 `toolbar`，改用声明式 props；Code 页签展示新用法。

- [ ] **Step 1: 改 block 测试（RED）**

`blocks.test.tsx` 的 chat-page 用例把 `screen.getByRole('button', { name: 'Think' }).parentElement` 与 picker parent 的断言改成「两个 chip 与选择器触发器都是同一 flex 行的子元素」；`uses the library portalled ModelSelector` 保持选择器语义；新增 `renders the picker through declarative props`：`render(<ChatPageBlock />)`，断言 `screen.getByRole('button', { name: 'Think' }).parentElement` 与 `screen.getByRole('button', { name: /Atlas/ }).parentElement` 相同。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs exec vitest run tests/blocks.test.tsx`
Expected: FAIL（当前仍传 `toolbar`）。

- [ ] **Step 2: 换掉 block 的 `toolbar`**

`chat-page.tsx`：删 `toolbar={…}` 与 `<ModelSelector>` import；`<PromptComposer>` 增 `modes={modes}`、`onModesChange={setModes}`、`models={MODELS.map((name) => ({ id: name, name }))}`、`model={model}`、`onModelChange={setModel}`、`modelSelectorProps={{ align: 'right', compact: true, itemLayout: 'name-only' }}`。其余 `text | process` part、CodeBlock、streaming、布局不动。

- [ ] **Step 3: 跑 block 测试**

Run: `pnpm --filter docs exec vitest run tests/blocks.test.tsx`
Expected: PASS。

- [ ] **Step 4: 双语 prose**

`{en,zh}/blocks/chat-page.mdx:10,25` 把「`ModelSelector` in its host-owned `toolbar` slot」/「`toolbar` 插槽里放的是库 `ModelSelector` 的 portalled 弹层」改成「declarative `models` / `model` / `onModelChange` props 让 `PromptComposer` 渲染选择器」；`r/model-selector.json` 安装行与第 10 行导语的其余内容不动。

---

### Task 5: registry 生成物与 changesets

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/.changeset/ai-group-trim.md`
- Create: `/Users/rodson/rodson/motet-ui/.changeset/composer-controls.md`

**Interfaces:**
- Consumes: Task 1 的 `prompt-composer.tsx` → `./model-selector` import（`registry/build.mjs` 沿 import 图传递收集）。
- Produces: `r/prompt-composer.json` 带 `r/model-selector.json` registryDependency（catalog 仍 46 项）；不矛盾的 changesets。

- [ ] **Step 1: 重新生成并核对依赖**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm registry:build`
Expected: 46 items；`registry/public/r/prompt-composer.json` 的 `registryDependencies` 含 `https://rodson.github.io/motet-ui/r/model-selector.json`。
Run: `pnpm --filter @motet-ui/registry test`
Expected: PASS（传递依赖、绝对 URL、生成内容一致性、46 项 guard）。

- [ ] **Step 2: 改 changesets**

`.changeset/ai-group-trim.md` 第 3 条去掉「不再接受 `disabledModes`」「`toolbar` 是宿主控件的位置」，改成如实记录 `visibleModes` / `deepSearch` / `attachments` / `onVoiceTrigger` / `ComposerAttachment` 的删除、`toolbar` 仍保留。新增 `.changeset/composer-controls.md`（`'motet-ui': minor`）：写 `PromptComposer` 新增 6 个 props、可声明式渲染模式 chip 禁用态与 `ModelSelector`（含 `models=[]` 的 `noModelsLabel` 空态），`toolbar` 仍可选；明确模型列表与可用性由宿主提供、组件不发请求。其余 changeset 不动。

- [ ] **Step 3: 核对目录**

Run: `cd /Users/rodson/rodson/motet-ui && ls .changeset/ && grep -rn "host-owned controls go\|no longer accepts .disabledModes" .changeset/ || true`
Expected: 6 个 `.md` + `config.json`，grep 无输出。

---

### Task 6: 库侧完整 CI 与重建 `dist/`

**Files:** 无新增；按失败输出修 Task 1–5 的文件。

**Interfaces:**
- Consumes: Task 1–5 全部改动。
- Produces: 重建后的 `packages/motet-ui/dist/`（app 靠它看到新 props）与静态导出的 `apps/docs/out/`。

- [ ] **Step 1: 按 CI 顺序跑检查**

```
cd /Users/rodson/rodson/motet-ui
pnpm typecheck
pnpm lint
pnpm test
pnpm --filter motet-ui test:packaging
pnpm --filter motet-ui build
pnpm registry:build
pnpm --filter docs build
```
Expected: 全部 PASS；`check-export.mjs` 报 `out/ ok`。

- [ ] **Step 2: 核对生成物**

Run: `cd /Users/rodson/rodson/motet-ui && grep -c "onModelChange\|disabledModes" packages/motet-ui/dist/ai.d.ts && grep -c "model-selector.json" registry/public/r/prompt-composer.json && node -e "console.log(require('./registry/public/r/registry.json').items.length)"`
Expected: 前者 ≥1、中者 ≥1、输出 `46`。

---

### Task 7: app 换成声明式 props 并删 workaround

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/components/chat.tsx`、`components/chat.test.tsx`
- Delete: `/Users/rodson/rodson/motet-chat/components/mode-chips.tsx`、`components/mode-chips.test.tsx`

**Interfaces:**
- Consumes: Task 6 重建的 `PromptComposer` 新 props；现有 `MODELS`、`isModelEnabled`、`webSearchAllowed`、`clampWebMode`、`availability`、`modes`/`setModes`、`model`/`setModel`。
- Produces: 无 `toolbar`、无 `modelControl`、无 `ModeChips` 的 `PromptComposer` 调用；`chat-scroll.test.tsx` 不改。

- [ ] **Step 1: 改测试（RED）**

`chat.test.tsx`：`shows only the two mode chips the library offers` 保持；新增/调整 `disables Search through disabledModes`（`Search` 为 `disabled`、`aria-pressed="false"`，`Think` 可点）；`tells the reader no model is configured` 的按钮名改成 `"No models configured"`；其余选择器断言（`aria-haspopup`、7 个 option、`aria-disabled`、`"1 available"`、加载态禁用触发器、切换到 `Kimi K3` 与 `web: false`）保持弹层语义不变。
Run: `cd /Users/rodson/rodson/motet-chat && pnpm test`
Expected: FAIL（此时 app 仍传 `toolbar`，无 `disabledModes` 与 `"No models configured"`）。

- [ ] **Step 2: 改 `PromptComposer` 调用**

`chat.tsx`：删 `ModeChips` import、`modelControl` 整段、`toolbar={…}`；`PromptComposer` 增 `modes={modes}`、`onModesChange={(next) => setModes(clampWebMode(next, searchAllowed))}`、`disabledModes={{ web: !searchAllowed }}`、`models={availability?.available.length === 0 ? [] : MODELS.map((item) => ({ ...item, disabled: !isModelEnabled(item.id, availability?.available ?? null) }))}`、`model={model}`、`onModelChange={(id) => { setModel(id); setModes((current) => clampWebMode(current, webSearchAllowed(id, availability?.webSearch ?? false))) }}`、`modelSelectorProps={{ disabled: availability === null, itemLayout: 'name-only', compact: true }}`。`placeholder` / `className="motet-chat-composer"` 保留；`noModelsLabel` 不传。删除 `components/mode-chips.tsx` 与 `components/mode-chips.test.tsx`。

- [ ] **Step 3: app 验证**

Run: `pnpm test && pnpm typecheck && pnpm build`
Expected: PASS；typecheck 证明 `MODELS` 多出的 `provider` / `keyEnv` 与 `AIModelOption[]` 结构兼容、6 个新 prop 类型正确。

---

### Task 8: app 文档同步与收尾核对

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/README.md`、`README.zh-CN.md`、`CLAUDE.md`

**Interfaces:**
- Consumes: Task 7 的最终接线；`package.test.ts` 的 README 一致性断言（不能破坏）。
- Produces: 两份 README 与 CLAUDE.md 描述与新 API 一致。

- [ ] **Step 1: 改写「宿主拥有控件」段落**

两份 README 的 `How motet-ui is wired in` / `motet-ui 怎么接进来的`、`Host-owned controls and remaining gaps` / `宿主拥有的控件与尚存缺口` 与 `CLAUDE.md` 架构段/闭环段/方向段：把「宿主用 `Button` 自绘 chip、选择器放 `toolbar`」改成「`PromptComposer` 用 `modes` / `disabledModes` / `models` / `model` / `onModelChange` / `modelSelectorProps` 声明式渲染 chip 与选择器，app 只提供 `MODELS` 注册表与 `/api/models` 可用性，`clampWebMode` 留在回调」。保留 `SelectOption.disabled` 是库通用能力但 app 不再使用、`^0.2.0` + link 本地构建 / rebuild 提示、以及 Markdown / `useStickyScroll` / 引用列表 / 头像等其余宿主化成果的描述。历史 spec/plan 文档不改。

- [ ] **Step 2: 收尾验证与范围核对**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck && pnpm build && git status --short`
Run: `cd /Users/rodson/rodson/motet-ui && git status --short`
Expected: app 三命令 PASS、`package.test.ts` 仍过；两边状态只含前三轮与本任务涉及的文件与未跟踪的 spec/plan 文档，无提交。

- [ ] **Step 3: 报告待用户处理的对外状态**

在最终回复里说明：`origin/changeset-release/main`（`de6678f Version Packages`）仍把 0.6.0 写成「删除 ModelSelector」；本任务未碰该版本 PR，由用户决定关闭或更新。
