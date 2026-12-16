# 恢复 ModelSelector 并让 motet-chat 用回库选择器 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `motet-ui` 中恢复 `bd9ae76^` 的原生 `<select>` 版 `ModelSelector`（含导出、双语文档、registry 与文档 demo），并让 `motet-chat` 的 composer 工具栏换回用它。

**Architecture:** 两仓库顺序推进：先在库侧逐文件/逐 hunk 选择性恢复（绝不整体 revert），跑完库侧 CI 并重建 `dist/`，再改 app 侧 `modelControl` 与测试。库的三处入口（`motet-ui`/`motet-ui/ai` 导出、en/zh 文档站、shadcn registry）必须一致；app 只换选择器，其余宿主化改造成果保留。

**Tech Stack:** pnpm 10.34.3 / TypeScript / React 19 / Next.js 16（docs 与 app）/ Vitest 4 / Fumadocs MDX / tsup / @changesets/cli / node:sqlite（app 侧，本任务不碰）。

**Spec:** `docs/superpowers/specs/2026-12-16-restore-model-selector-design.md`

## Global Constraints

- 两仓库都**不提交**：`motet-ui` 与 `motet-chat` 只在各自工作区留改动；本计划没有 Commit 步骤，用验证步骤代替。
- 库侧 `HEAD=bd9ae76`、app 侧 `HEAD=6f5b16c`，两边工作区起始都是干净的；用 `git show bd9ae76^:<path>` / `git show 6f5b16c^:<path>` 取回历史内容。
- **禁止整体 `git revert bd9ae76` 或 `6f5b16c`**：前者带回 7 对已删文档页与 ~10 个已删组件的 demo 导入，后者撤销内置 Markdown / `useStickyScroll` / `ModeChips` / `MessageCitations`。
- app 的 `package.json` 仍声明 `"motet-ui": "^0.2.0"`，`pnpm-workspace.yaml` 的 `overrides: motet-ui: link:../motet-ui/packages/motet-ui` 与 `minimumReleaseAgeExclude` 不动；依赖不变，因此**不跑 `pnpm install`**。
- 库 `exports` 指向 gitignored `dist/`；改库源码后必须 `pnpm --filter motet-ui build`，app 才看得到。文档站 vitest 用 alias 指向库源码，不需要先 build；`apps/docs` 的 `build`/`typecheck` 会自行 prebuild。
- 库约定：模块带 `'use client'`，颜色只用 `--mt-*` token，组件渲染传入的 props 而不带 runtime/网络/AI SDK 依赖；文档双语（en/zh 页面、标题 id、预览、链接、props 一一对应，英文页英文、中文页中文）；`registry/public/r/*.json` 与 `apps/docs/public/r/*.json` 是生成物，绝不手改。
- agent-facing 三处同步：`AGENTS.md`、`skills/motet/SKILL.md`、`apps/docs/public/llms.txt`；`check-export.mjs` 不得失去现有检查。
- 库 CI 顺序（`CONTRIBUTING.md`）：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`。
- 不动：`SECURITY.md`、历史 CHANGELOG / 已有 spec 与 plan、`SelectOption.disabled` 的实现与测试、`origin/changeset-release/main` 版本 PR。
- 要恢复的是 `bd9ae76^` 的**原生 `<select>`**：`AIModelOption = { id, name, disabled? }`，`DEFAULT_MODELS`；`align`/`compact`/`itemLayout` 解构为 `_align`/`_compact`/`_itemLayout`、无默认值、不转发 DOM。不是 `eff2f2d` 之前的弹层版。

## Review Focus

1. `/api/models` 尚未返回（`availability === null`）时，原生 select 应禁用而不是可聚焦却空白、七项全灰 → Task 7 的 `disables the selector while availability loads` 用例。
2. `available === []` 时应显示禁用的「未配置模型」按钮且没有 `combobox` → Task 7 的 `tells the reader no model is configured` 用例。
3. 旧消费者传 `align`/`compact`/`itemLayout` 时，不应泄漏到 DOM 或改变布局 → Task 1 恢复的 `ignores the legacy layout props without leaking them to the DOM`，以及 Task 2 的 `legacy layout props do not reach the DOM`。
4. 宿主模型表里多出的 `provider`/`keyEnv` 字段传给 `models` 时应结构兼容、不报类型错 → Task 7 的 `pnpm typecheck` 与 `chat.test.tsx` 的 7 项 option 断言。
5. 文档宣告的 `https://rodson.github.io/motet-ui/r/model-selector.json` 必须在静态导出里有对应 JSON，且 Code 页签展示的代码真的用了该组件 → Task 6 的 `pnpm --filter docs build`（含 `sync-registry.mjs` 与 `check-export.mjs`）与 Task 4 的 `blocks.test.tsx`。

---

### Task 1: 恢复库源码、导出与组件测试

**Files:**
- Create: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/components/ai/model-selector.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/ai.ts`
- Create: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai/model-selector.test.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/responsive-classes.test.tsx:1-10,47-52`
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ssr-smoke.test.tsx:50-90`

**Interfaces:**
- Consumes: `useControllableState` 与 `cn`（现有 `packages/motet-ui/src/lib/` 工具，签名不变）。
- Produces: 从 `motet-ui` 与 `motet-ui/ai` 导出 `ModelSelector`（`forwardRef<HTMLSelectElement, ModelSelectorProps>`）、`DEFAULT_MODELS: AIModelOption[]`、`type ModelSelectorProps`、`type AIModelOption`。`ModelSelectorProps` = `Omit<SelectHTMLAttributes<HTMLSelectElement>, 'value'|'defaultValue'|'onChange'|'children'>` 加 `models?: AIModelOption[]`、`value?: string`、`defaultValue?: string`、`onChange?: (id: string) => void`、`align?: 'left'|'right'`、`compact?: boolean`、`itemLayout?: 'detailed'|'name-only'`。默认 `models = DEFAULT_MODELS`；未受控默认 `defaultValue ?? models[0]?.id ?? ''`；无 `id`/`aria-labelledby` 时可访问名 `Select model`。

- [ ] **Step 1: 恢复组件测试（先红）**

`git show bd9ae76^:packages/motet-ui/tests/ai/model-selector.test.tsx > packages/motet-ui/tests/ai/model-selector.test.tsx`

这 11 个用例名必须保留：`uses a native select and skips disabled models`、`supports defaultValue and controlled value`、`keeps focus-visible styling with tokens`、`defaults to neutral example models`、`lets the host override the accessible name`、`leaves the name to a host label when one is wired up`、`submits the picked id under its name`、`reports the picked id and merges className`、`works inside a stateful parent`、`ignores the legacy layout props without leaking them to the DOM`、`has no a11y violations with disabled options`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter motet-ui test -- tests/ai/model-selector.test.tsx`
Expected: FAIL，无法解析 `@/components/ai/model-selector`。

- [ ] **Step 3: 恢复源码与 barrel 导出**

`git show bd9ae76^:packages/motet-ui/src/components/ai/model-selector.tsx > packages/motet-ui/src/components/ai/model-selector.tsx`，并在 `src/ai.ts` 末尾加两行（与该文件其它组导出的风格一致）：
`export { ModelSelector, DEFAULT_MODELS } from './components/ai/model-selector'`
`export type { ModelSelectorProps, AIModelOption } from './components/ai/model-selector'`
`src/index.ts` 的 `export * from './ai'` 不动。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter motet-ui test -- tests/ai/model-selector.test.tsx`
Expected: PASS（11 个用例）。

- [ ] **Step 5: 恢复 responsive 与 SSR smoke 断言**

`tests/responsive-classes.test.tsx`：加回 `import { ModelSelector } from '@/components/ai/model-selector'` 与 `it('ModelSelector has no responsive utility classes', …)`（内容取 `bd9ae76^` 同文件 47-52 行：渲染 `models={[{ id: 'a', name: 'Alpha' }]}`、`expectNamespaced(select, 'rounded-full')`）。
`tests/ssr-smoke.test.tsx`：把 `'ModelSelector'` 从 `no longer exports the removed ai components` 的 `for` 列表移到 `mounted` 期望清单（清单由 `Object.entries(api)` 派生）。

- [ ] **Step 6: 跑库组件测试**

Run: `pnpm --filter motet-ui test -- tests/ai/model-selector.test.tsx tests/responsive-classes.test.tsx tests/ssr-smoke.test.tsx`
Expected: PASS；`ssr-smoke` 的 `no longer exports…` 仍对其余 8 个组件成立。

---

### Task 2: 文档站预览 demo 与预览测试（原生 select 语义）

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/previews/ai.tsx`（import 段、`PromptComposerDemo` 的 toolbar 注释、新增 ModelSelector 段）
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/tests/ai-previews.test.tsx`（新增 `describe('ModelSelector')`）

**Interfaces:**
- Consumes: Task 1 的 `ModelSelector`、`DEFAULT_MODELS`、`type AIModelOption`；现有 `useText`、`useDocsLang`、`Typography`、`Button`。
- Produces: `export function ModelSelectorDemo()`（受控，`data-testid="model-value"` 显示选中 id，初值 `'deep-reasoning'`）与 `export function ModelSelectorVariants()`（4 个 `<ModelSelector>`，最后一个带一个 `disabled` 选项）。供 Task 3 的 en/zh MDX 页面 import。

- [ ] **Step 1: 写失败的预览测试**

在 `ai-previews.test.tsx` 新增 `describe('ModelSelector')`，4 个用例，**不要照搬 `bd9ae76^` 的 listbox 断言**：
- `selects a model and reports the id`：`render(<previews.ModelSelectorDemo />)`，`fireEvent.change(screen.getByRole('combobox'), { target: { value: 'fast' } })`，断言 `screen.getByTestId('model-value')` 文本为 `fast`。
- `defaults to the first model when uncontrolled`：渲染 `previews.ModelSelectorVariants()`，`screen.getAllByRole('combobox')` 长度 4，第 1 个 `toHaveValue('fast')`、第 2 个 `toHaveValue('balanced')`。
- `render four native selects with a disabled option`：最后一个 `combobox` 的 `within(...).getAllByRole('option')` 长度 4、`options[2]` 带 `disabled`、且没有 `role="listbox"`。
- `legacy layout props do not reach the DOM`：`getAllByRole('combobox')` 中每个都没有 `align` / `compact` / `itemlayout` 属性。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs test -- tests/ai-previews.test.tsx`
Expected: FAIL，`previews.ModelSelectorDemo` 未导出。

- [ ] **Step 3: 实现两个预览**

`previews/ai.tsx` 的 `motet-ui` import 补 `ModelSelector`/`DEFAULT_MODELS`/`type AIModelOption`。新增 `ModelSelectorDemo`（`useText` 的 `Selected id:` / `当前 id：` 文案 + `data-testid="model-value"`）与 `ModelSelectorVariants`：依次 `<ModelSelector models={DEFAULT_MODELS} defaultValue="fast" compact />`、`defaultValue="balanced" align="right"`、`models={custom}`（`small`/`large`）、`models={gated}`（`DEFAULT_MODELS` 第 3 项加 `disabled: true`，`defaultValue="fast" itemLayout="name-only"`）。**不要引入 `description`/`tag`/`icon`/`ZH_MODEL_TEXT`**：恢复的 `AIModelOption` 只有 `{ id, name, disabled? }`，库也没有可覆盖的菜单文案。把 `PromptComposerDemo` 的 `// No model picker component ships with the library` 注释改成如实描述（`toolbar` 插槽由宿主放自己的控件），按钮组本身不动。

- [ ] **Step 4: 跑预览测试确认通过**

Run: `pnpm --filter docs test -- tests/ai-previews.test.tsx`
Expected: PASS，含既有的 `hosts a host-owned toolbar and keeps the mode chips working`（按钮组仍在）与新增 4 例。

---

### Task 3: 双语组件页、props 表与清单测试

**Files:**
- Create: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/model-selector.mdx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/meta.json`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/props/ai.ts`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/lib/page-manifest.ts:61-66`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/lib/home-copy.ts:61`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/tests/content-coverage.test.tsx:51,70,115`

**Interfaces:**
- Consumes: Task 2 的 `ModelSelectorDemo`/`ModelSelectorVariants`；`PROPS` 的 `Record<string, PropDoc[]>` 结构（`name`/`type`/`default?`/`required?`/`description`）。
- Produces: `PROPS.ModelSelector`（en/zh 的 name/type/default/required 完全一致，只有 description 用各自语言）；en/zh 页面各含 `## Preview [#preview]`、`## Usage [#usage]`、`## Variants [#variants]`、`## Install [#install]`、`## Props [#props]`、`## Accessibility [#accessibility]` 等标题 id 与对应中文标题（双语 id 对照由 `content-coverage` 保证）。

- [ ] **Step 1: 先改清单测试，确认红**

`content-coverage.test.tsx`：`ai: [...]` 加 `'ModelSelector'`；`NOT_PAGES` 加 `DEFAULT_MODELS: 'a constant, documented on ModelSelector'`；`expect(COMPONENT_PAGES).toHaveLength(31)` → `32`。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs test -- tests/content-coverage.test.tsx`
Expected: FAIL（缺 en/zh `model-selector` 页面与 manifest 条目）。

- [ ] **Step 2: 补 manifest、meta 与首页清单**

`page-manifest.ts`：在 `// AI (5)` 段加 `page('ModelSelector', 'ai')`，注释改 `// AI (6)`（顺序与 `meta.json` 一致）。`{en,zh}/components/ai/meta.json` 的 `pages` 只加回 `"model-selector"`。`home-copy.ts` 的 `const AI = [...]` 加 `'ModelSelector'`，其余改写过的字符串不动。

- [ ] **Step 3: 写 `PROPS.ModelSelector`（按源码重写）**

`{en,zh}/components/props/ai.ts` 各加 `ModelSelector: [...]`：`models`（`AIModelOption[]`，`default: 'DEFAULT_MODELS'`）、`value`（`string`）、`defaultValue`（`string`，无 `default` 值）、`onChange`（`(id: string) => void`）、`align`（`'left' | 'right'`）、`compact`（`boolean`）、`itemLayout`（`'detailed' | 'name-only'`）。**后三个不写 `default`**：`tests/props-sources.test.tsx` 的 `sourceDefault()` 读源码解构默认值，源码里是 `_align`/`_compact`/`_itemLayout` 无默认值；描述写成「为兼容旧消费者保留、被忽略、不转发给 DOM」。`models` 的选项形状只写 `{ id, name, disabled? }`，`disabled` 项可见不可选；`DEFAULT_MODELS` 是中性示例数据。两处文件头部注释里关于 `DEFAULT_STARTERS` 的说明保留。

- [ ] **Step 4: 写 en/zh 页面（重写，不照搬父版本）**

以 `bd9ae76^:apps/docs/content/{en,zh}/components/ai/model-selector.mdx` 作**骨架**（frontmatter `title`/`description`、import 两个预览与 `PROPS`、`## … [#id]` 结构、`<Preview>` / `<InstallTabs component="ModelSelector" />` / `<PropsTable props={PROPS.ModelSelector} id="props" />`），把弹层内容改成原生 `<select>` 事实：
- frontmatter description：一个原生 select 形式的模型选择器（en 英文、zh 中文）。
- Usage 示例：`import { ModelSelector, type AIModelOption } from 'motet-ui/ai'`，`const models: AIModelOption[] = [{ id: 'small', name: 'Small' }, { id: 'large', name: 'Large', disabled: true }]`，`<ModelSelector models={models} value={model} onChange={setModel} />`。
- Props 段说明：接受 `<select>` 属性（`value`/`defaultValue`/`onChange`/`children` 除外），ref 指向 `<select>`，`className` 合并，`disabled` 透传。
- Accessibility：无 `aria-haspopup`/`role="listbox"`/`aria-activedescendant`；缺省可访问名 `Select model`，宿主可用 `aria-label` / `<label htmlFor>` / `aria-labelledby` 覆盖；禁用项用原生 `disabled`；键盘由浏览器原生 select 处理。
- Variants / Notes：说明三个兼容 props 被忽略、`DEFAULT_MODELS` 是示例、未受控默认第一个模型；删掉「N available」「316px/240px」「portal」「icon 取值」等旧内容。中文页用中文文案，标题 id 与英文页一一对应。

- [ ] **Step 5: 跑文档测试确认通过**

Run: `pnpm --filter docs test -- tests/content-coverage.test.tsx tests/props-sources.test.tsx tests/ai-previews.test.tsx`
Expected: PASS；`props-sources` 的 `documents the default the source applies` 与 en/zh 形状对照都过。

---

### Task 4: 文档站 block demo 与措辞一致性

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/blocks/chat-page.tsx:166-183`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/tests/blocks.test.tsx:27,84,93`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/blocks/chat-page.mdx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx:66`

**Interfaces:**
- Consumes: Task 1 的 `ModelSelector`；现有 `MODELS: string[]`（3 个名字，`Atlas Deep` 为首项）、`model` / `setModel` 状态、`<BlockSource>` 读取该组件文件。
- Produces: `ChatPageBlock` 的 `toolbar` 使用库 `ModelSelector`；`r/model-selector.json` 安装行与 Code 页签展示的代码一致。

- [ ] **Step 1: 加一个「用的是库组件」的断言（先红）**

在 `blocks.test.tsx` 新增用例 `uses the library ModelSelector inside the host label`：`render(<ChatPageBlock />)`，断言 `getByRole('combobox', { name: 'Model' })` 的 `tagName === 'SELECT'`、`parentElement.tagName === 'LABEL'`、无 `aria-haspopup`，且 `picker.className` 含 `cursor-pointer`（库组件的类串有、当前宿主手写 `<select>` 没有）。既有三个用例及其结构断言不动。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs test -- tests/blocks.test.tsx`
Expected: 新用例 FAIL（`className` 不含 `cursor-pointer`）。

- [ ] **Step 2: 把宿主 `<select>` 换成 `ModelSelector`**

保留外层 `<label className="inline-flex …">` 与 `<span className="sr-only">Model</span>`；把 `<select …>` 换成 `<ModelSelector models={MODELS.map((name) => ({ id: name, name }))} value={model} onChange={setModel} />`，删掉 `// No model picker ships with the library` 注释与手写的 `className`。`MODELS`、`text | process` part、CodeBlock、streaming、chips 全部不动。用例名里的「native」可去掉，但 `combobox` / `tagName` / 3 个 option / 首项 `Atlas Deep` / `fireEvent.change` 切到 `Atlas Fast` / `picker.parentElement!.parentElement` 与 chip 同行这些断言保持。

- [ ] **Step 3: 跑 block 测试确认通过**

Run: `pnpm --filter docs test -- tests/blocks.test.tsx`
Expected: PASS。

- [ ] **Step 4: 双语 prose 与安装行**

`{en,zh}/blocks/chat-page.mdx`：加回 `ModelSelector` 的说明与 `https://rodson.github.io/motet-ui/r/model-selector.json` 安装行（可从 `bd9ae76^` 对应 hunk 取措辞，去掉弹层描述）；其余 `process-timeline`/`code-block` 内容不动。`{en,zh}/components/ai/prompt-composer.mdx:66` 在「a model picker or any other control of yours」那句后各补一句指向 `model-selector` 页面（en 英文、zh 中文）。

---

### Task 5: registry、changeset 与全局计数

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/registry/tests/build.test.mjs:98-101,131`
- Delete: `/Users/rodson/rodson/motet-ui/.changeset/remove-model-selector.md`
- Create: `/Users/rodson/rodson/motet-ui/.changeset/restore-model-selector.md`
- Modify（计数）: `AGENTS.md:5,16`、`skills/motet/SKILL.md`、`apps/docs/public/llms.txt`、`README.md`、`README.zh-CN.md`、`apps/docs/content/{en,zh}/index.mdx`、`apps/docs/content/{en,zh}/getting-started.mdx`

**Interfaces:**
- Consumes: Task 1 的源码与 `ai.ts` 导出（`registry/build.mjs` 的 `findPublicComponents()` 顺着 `src/index.ts` 收集）。
- Produces: 生成的 `r/model-selector.json` 与含 46 项的 `r/registry.json`；一个 `minor` changeset 取代删除用的 changeset。

- [ ] **Step 1: 恢复 registry 断言并确认红**

`build.test.mjs`：新增用例 `it('keeps DEFAULT_MODELS inside its component file', …)`，内容为 `const items = await readItems(); expect(items['model-selector'].files[0].content).toContain('export const DEFAULT_MODELS')`；`expect(files.length).toBeGreaterThanOrEqual(29)` → `30`。既有 `keeps DEFAULT_STARTERS inside its component file` 不动。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter @motet-ui/registry test -- build.test.mjs`
Expected: FAIL（`items['model-selector']` 尚未生成）。

- [ ] **Step 2: 生成 registry 并复跑**

Run: `pnpm registry:build`
Expected: `registry/public/r/model-selector.json` 出现，`r/registry.json` 为 46 项。
Run: `pnpm --filter @motet-ui/registry test -- build.test.mjs`
Expected: PASS（`>40` / `>30` / `>=30` / `>30` 各 guard 都过）。

- [ ] **Step 3: 换 changeset**

删除 `.changeset/remove-model-selector.md`，新增 `.changeset/restore-model-selector.md`：`---\n'motet-ui': minor\n---` 加消费者视角说明——`ModelSelector` / `DEFAULT_MODELS` 重新从 `motet-ui` 与 `motet-ui/ai` 导出；原生 `<select>`，`AIModelOption = { id, name, disabled? }`；`align`/`compact`/`itemLayout` 仅为兼容保留、被忽略。两个矛盾的 changeset 不能并存。

- [ ] **Step 4: 同步计数与 agent-facing 文件**

31 → 32 组件、AI 5 → 6、registry 45 → 46：
`AGENTS.md` 第 5 行与第 16 行；`skills/motet/SKILL.md`；`apps/docs/public/llms.txt` 的 registry 索引描述；`README.md` / `README.zh-CN.md` 的 AI 组件列表与 `<summary>All 31 components — 16 foundation, 5 AI, 10 console</summary>`；`apps/docs/content/{en,zh}/index.mdx` 的组说明与 AI 列表；`apps/docs/content/{en,zh}/getting-started.mdx` 的 `motet-ui/ai` 行与「45 items」。`SECURITY.md` 不动。

- [ ] **Step 5: 核对计数一致**

Run: `cd /Users/rodson/rodson/motet-ui && grep -rn "31 components\|5 AI\|45 items\|45 registry items\|all 45" AGENTS.md skills/motet/SKILL.md apps/docs/public/llms.txt README.md README.zh-CN.md apps/docs/content/en apps/docs/content/zh | head -40`
Expected: 除历史 changelog 页里的旧版本号外无遗漏的旧计数（`apps/docs/tests/changelog.test.tsx` 与历史 CHANGELOG 里的版本是记录，不算）。

---

### Task 6: 库侧完整验证并重建 `dist/`

**Files:** 无新增；按失败输出修 Task 1–5 里的文件。

**Interfaces:**
- Consumes: Task 1–5 的全部改动。
- Produces: 重建后的 `packages/motet-ui/dist/`（app 靠它看到 `ModelSelector`）与静态导出的 `apps/docs/out/`。

- [ ] **Step 1: 按 CI 顺序跑检查**

Run（依次，任一失败先修再继续）:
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
Expected: 全部 PASS。最后一条会跑 `prebuild` 的库构建、`registry:build`、`sync-registry.mjs`、`next build` 与 `postbuild` 的 `check-export.mjs`；这是 Review Focus #5 的守门点——若报「页面宣告的 `r/model-selector.json` 不在 `out/r/`」，回到 Task 5 Step 2 而非手改 JSON。

- [ ] **Step 2: 确认生成物与工作区范围**

Run: `cd /Users/rodson/rodson/motet-ui && ls packages/motet-ui/dist/ai.d.ts registry/public/r/model-selector.json apps/docs/public/r/model-selector.json && grep -c "ModelSelector" packages/motet-ui/dist/ai.d.ts && git status --short`
Expected: 三个文件存在、`dist/ai.d.ts` 含 `ModelSelector`、`git status --short` 只列出 Task 1–5 涉及的文件（生成物是 gitignored）。

---

### Task 7: app 工具栏换回 `ModelSelector`

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/components/chat.tsx:4-20,197-210,295-310`
- Delete: `/Users/rodson/rodson/motet-chat/components/model-picker.tsx`、`components/model-picker.test.tsx`
- Modify: `/Users/rodson/rodson/motet-chat/components/chat.test.tsx:74-121`

**Interfaces:**
- Consumes: Task 6 重建的 `motet-ui` 导出 `ModelSelector`；现有 `MODELS`、`isModelEnabled`、`webSearchAllowed`、`clampWebMode`、`availability`（`{ available: string[]; webSearch: boolean } | null`）、`model`/`setModel`、`modes`/`setModes`。
- Produces: `modelControl`（JSX）继续保持 `toolbar` 里 `ModeChips` + 选择器的一行排布；`lib/models.ts` 不改。

- [ ] **Step 1: 写失败的 `chat.test.tsx`（先红）**

把 `Select` 语义改成原生 select 语义：
- `shows the gated model selector inside the composer, with no Enter hint`：`const trigger = await screen.findByRole('combobox')`；`document.querySelector('.motet-chat-composer')` 包含它；无 `↵ Send`；`screen.getAllByRole('option')` 7 项、首项 `DeepSeek Flash`、后 6 项带 `disabled`（不再断言 `aria-disabled` 或「1 available」）。
- `turns Search off when a non-DeepSeek model is selected`：`await user.selectOptions(trigger, 'kimi-k3')`；`expect(trigger).toHaveValue('kimi-k3')`；`Search` 的 `aria-pressed` 为 `'false'`；`sendMessage` 仍收到 `{ model: 'kimi-k3', web: false }`。
- 新增 `disables the selector while availability loads`：`fetchMock` 对 `/api/models` 返回永不 resolve 的 Promise，`render(<Chat />)` 后 `expect(await screen.findByRole('combobox')).toBeDisabled()`。
- 新增 `tells the reader no model is configured`：`fetchMock` 返回 `{ available: [], webSearch: false }`，断言禁用的「未配置模型」按钮存在且 `queryByRole('combobox')` 为 `null`。
其余用例（两个 chip、删除对话框、Escape）不动。
Run: `cd /Users/rodson/rodson/motet-chat && pnpm test -- components/chat.test.tsx`
Expected: FAIL（`combobox` 不存在）。

- [ ] **Step 2: 改 `modelControl` 与 import**

`components/chat.tsx`：从 `motet-ui` 的 import 加回 `ModelSelector`，删 `import { ModelPicker } from './model-picker'`。`modelControl` 改成 `6f5b16c^` 形状加一条门控：
```
const modelControl = availability?.available.length === 0 ? (
  <button type="button" disabled className="h-8 rounded-full border border-[var(--mt-border-default)] px-3 text-xs text-[var(--mt-text-secondary)]">
    未配置模型
  </button>
) : (
  <ModelSelector
    models={MODELS.map((item) => ({ ...item, disabled: !isModelEnabled(item.id, availability?.available ?? null) }))}
    value={model}
    onChange={(id) => {
      setModel(id)
      setModes((current) => clampWebMode(current, webSearchAllowed(id, availability?.webSearch ?? false)))
    }}
    disabled={availability === null}
    itemLayout="name-only"
    compact
  />
)
```
`toolbar` 里的 `ModeChips` + `modelControl` 容器不动。

- [ ] **Step 3: 删宿主选择器并跑 app 测试**

删除 `components/model-picker.tsx` 与 `components/model-picker.test.tsx`。
Run: `pnpm test`
Expected: PASS（`chat.test.tsx` 新用例、`chat-scroll`、`mode-chips`、`message-citations`、`lib/*`、`package.test.ts` 全过）。

- [ ] **Step 4: typecheck 与 build**

Run: `pnpm typecheck && pnpm build`
Expected: PASS；typecheck 证明 `MODELS` 多出的 `provider`/`keyEnv` 字段与 `AIModelOption[]` 结构兼容（Review Focus #4）。

---

### Task 8: app 文档同步与收尾核对

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/README.md`、`README.zh-CN.md`、`CLAUDE.md`

**Interfaces:**
- Consumes: Task 7 的最终接线；`package.test.ts` 对两份 README 的 engines / 六个 provider key / 三个 base URL 的断言（不能破坏）。
- Produces: 两份 README 与 CLAUDE.md 描述与代码一致。

- [ ] **Step 1: 更新接线与「缺口」描述**

两份 README 的 `## How motet-ui is wired in` / `## motet-ui 怎么接进来的`、`Host-owned controls and remaining gaps` 及模型选择器相关段落：把「宿主用库 `Select` 自绘 `ModelPicker`、为此给库补了 `SelectOption.disabled`」改成「工具栏用库 `ModelSelector` 接宿主 `MODELS` 注册表，`disabled` 选项表达未配置 key 的模型；`SelectOption.disabled` 仍是库里的通用能力，本 app 不再使用」。保留 `^0.2.0` 声明 + link 本地构建的说明。`CLAUDE.md` 同步架构段、`修改 ../motet-ui 的闭环`、`当前本地库（0.5.0）的方向` 段里 `ModelSelector` 被删除的表述；不改写历史 plan/spec 文档。

- [ ] **Step 2: 收尾验证与范围核对**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck && pnpm build && git status --short`
Run: `cd /Users/rodson/rodson/motet-ui && git status --short`
Expected: app 三命令 PASS；`package.test.ts` 仍通过；两边 `git status --short` 只含本计划涉及的文件与未跟踪的 spec/plan 文档，无提交。

- [ ] **Step 3: 报告待用户处理的对外状态**

在最终回复里说明：`origin/changeset-release/main`（`de6678f Version Packages`）已把「0.6.0 删除 ModelSelector」写进 changelog 并删掉删除用 changeset；本计划未碰该版本 PR，恢复落地后需用户决定关闭或更新它。
