# 恢复 popover 版 ModelSelector Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把库里刚恢复的原生 `<select>` 版 `ModelSelector` 换成 `af6535e` / `motet-ui@0.5.0` 的 portalled 弹层版，让 `motet-chat` 工具栏重新显示主题化的深色模型菜单。

**Architecture:** 在上一轮未提交改动之上做选择性替换：库侧取回弹层源码与其历史测试，把上一轮为原生 select 写的双语文档/props/预览/block demo/changeset 逐处改回弹层语义，重建 `dist/` 与 registry；app 的 `modelControl` 接线不变，只把测试与文档改回弹层语义。绝不 revert `eff2f2d`，也不照搬 0.5.0 的整棵文档树。

**Tech Stack:** pnpm 10.34.3 / TypeScript / React 19 / Next.js 16（docs 与 app）/ Vitest 5 / Fumadocs MDX / tsup / @floating-ui/react-dom（经 `lib/position.ts`）/ @changesets/cli。

**Spec:** `docs/superpowers/specs/2026-12-16-restore-popover-model-selector-design.md`

## Global Constraints

- 两仓库都**不提交**：`motet-ui`（`main`）与 `motet-chat`（`dev`）保留上一轮完整未提交改动，本计划在其之上增量替换；没有 Commit 步骤，用验证命令收口。
- 要恢复的引用是 `af6535e`（等价于 tag `motet-ui@0.5.0` / `281d4b9`）；**不要用 `eff2f2d^`**（实际是 `90de133`）。`git show af6535e:<path>` 取回内容。
- 弹层 API：`forwardRef<HTMLButtonElement, ModelSelectorProps>`；`AIModelOption = { id, name, description?, family?, tag?, contextWindow?, latency?, icon?, disabled? }`；`DEFAULT_MODELS` 4 个富示例；解构默认 `models = DEFAULT_MODELS`、`align = 'left'`、`compact = false`、`itemLayout = 'detailed'`；`disabled` 由 `ButtonHTMLAttributes` 继承并落到触发按钮。
- 库 `exports` 指向 gitignored `dist/`；改库源码后必须 `pnpm --filter motet-ui build`，app 才看得到。文档站 vitest 用 alias 指向库源码；`--filter docs build` 会 prebuild + `registry:build` + `sync-registry.mjs` + `check-export.mjs`。
- 不动：`src/ai.ts` 的两行 ModelSelector 导出、`src/index.ts`、package `exports` / tsup、32 组件 / 46 registry 计数（`AGENTS.md`、`skills/motet/SKILL.md`、`llms.txt`、各 README 的 `<summary>`）、`page-manifest.ts`（`// AI (6)`）、`{en,zh}/components/ai/meta.json`、`home-copy.ts`、`install.ts`、`content-coverage.test.tsx`（32 页、`RULINGS_INVENTORY` 6 个 AI、`NOT_PAGES.DEFAULT_MODELS`）、registry 生成脚本与其测试、历史 spec/plan 文档、`SECURITY.md`、历史 CHANGELOG、版本 PR。
- 库约定：模块带 `'use client'`，颜色只用 `--mt-*` token，双语文档 en/zh 页面/标题 id/预览/props 一一对应；`PROPS.ModelSelector` 由 `props-sources.test.tsx` 按源码解构默认值与接口核对；registry 生成物绝不手改。
- app 的 `package.json` 仍是 `"motet-ui": "^0.2.0"` + `pnpm-workspace.yaml` 的 `overrides: motet-ui: link:../motet-ui/packages/motet-ui`；依赖不变，**不跑 `pnpm install`**。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`。

## Review Focus

1. `/api/models` 未返回时，弹层触发器应 `disabled` 且不能展开 → Task 7 的 `disables the selector while availability loads`。
2. `available === []` 时显示禁用的「未配置模型」按钮且没有 `aria-haspopup="listbox"` 的触发器 → Task 7 的 `tells the reader no model is configured`。
3. portal 菜单应挂在 body、带 `.motet` 主题且在 `Modal` backdrop 之上 → Task 1 的 `renders the menu through a Motet portal in the body` 与 `paints a ModelSelector menu above the backdrop`。
4. 禁用项应由鼠标与键盘跳过、"N available" 只数可用模型 → Task 1 的 `ignores disabled options by click and keyboard` / `counts only enabled models as available`，Task 7 的 7 项 option 与 "1 available" 断言。
5. 富 `AIModelOption` / 默认布局 prop 与 props 表、registry 生成物一致 → Task 2 的 `props-sources.test.tsx`、Task 5 的 `pnpm registry:build` 与 Task 6 的 `--filter docs build`（`check-export.mjs`）。

---

### Task 1: 换回弹层源码与库组件测试

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/components/ai/model-selector.tsx`（整体换成 `af6535e` 版）
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai/model-selector.test.tsx`（整体换成 `af6535e` 版）
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/responsive-classes.test.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/console/paint-order.test.tsx`

**Interfaces:**
- Consumes: 现有 `src/lib/{utils,scroll-into-view,portal,position,use-controllable-state,use-escape,use-paint-layer,use-outside-click}.ts(x)`、`src/components/foundation/badge.tsx`、`lucide-react`、`@floating-ui/react-dom`；`src/ai.ts` 已有两行 `ModelSelector` 导出。
- Produces: `ModelSelector`（button + `role="listbox"` portal）、`DEFAULT_MODELS: AIModelOption[]`（4 个富示例，id `deep-reasoning` / `balanced` / `compute` / `fast`）、`ModelSelectorProps` / `AIModelOption` 类型；供 Task 2–7 使用。

- [ ] **Step 1: 先换成历史测试（RED）**

`git show af6535e:packages/motet-ui/tests/ai/model-selector.test.tsx > packages/motet-ui/tests/ai/model-selector.test.tsx`

18 个用例名保留，含 `shows the selected model on a listbox-popup button`、`opens with Enter and moves the active option with arrows, Home and End`、`renders the menu through a Motet portal in the body`、`ignores disabled options by click and keyboard`、`counts only enabled models as available`、`renders only names in the name-only layout, keeping the count and check`、`has no a11y violations with disabled options`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/model-selector.test.tsx`
Expected: FAIL（当前原生 `<select>` 没有 `aria-haspopup` / `role="listbox"` / portal）。

- [ ] **Step 3: 换回弹层源码**

`git show af6535e:packages/motet-ui/src/components/ai/model-selector.tsx > packages/motet-ui/src/components/ai/model-selector.tsx`；`src/ai.ts` 不动。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter motet-ui exec vitest run tests/ai/model-selector.test.tsx`
Expected: PASS（18 个用例）。

- [ ] **Step 5: 恢复 responsive 与 paint-order 用例**

`tests/responsive-classes.test.tsx`：把 `it('ModelSelector has no responsive utility classes', …)` 换成 `af6535e` 的 `it('ModelSelector tag', …)`（渲染 `{ id:'a', name:'Alpha', description:'d', tag:'Fast' }`，`expectNamespaced(container.querySelector('.motet-reveal-inline-flex'), 'motet-reveal-inline-flex')`）。
`tests/console/paint-order.test.tsx`：加回 `import { ModelSelector } from '@/components/ai/model-selector'` 与 `it('paints a ModelSelector menu above the backdrop', …)`（内容取 `af6535e` 同文件 53-62 行：`Modal` 内 `<ModelSelector />`、`userEvent.click(trigger())`、`findByRole('listbox')` 的 `z-index` 大于 backdrop）。`tests/ssr-smoke.test.tsx` 不动。

- [ ] **Step 6: 跑库测试**

Run: `pnpm --filter motet-ui test`
Expected: PASS（含 ssr-smoke 的「已挂载清单含 ModelSelector」「8 个已删组件仍不存在」）。

---

### Task 2: 双语组件页、props 表与措辞

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/model-selector.mdx`（整体换成 `af6535e` 版）
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/props/ai.ts`（只换 `PROPS.ModelSelector` 块）
- Modify: `/Users/rodson/rodson/motet-ui/README.md:106`、`README.zh-CN.md:106`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx:66`、`{en,zh}/blocks/chat-page.mdx`

**Interfaces:**
- Consumes: Task 1 的弹层源码；现有 `content-coverage.test.tsx` 的 32 页 / en/zh 标题 id 对照；`props-sources.test.tsx` 的 `sourceProps` / `sourceDefault`。
- Produces: 与弹层源码一致的 `PROPS.ModelSelector`（en/zh 的 name/type/default/required 相同，只有 description 用各自语言）与 en/zh 页面。

- [ ] **Step 1: 替换 props 块并跑数据驱动校验**

把 `{en,zh}/components/props/ai.ts` 的 `ModelSelector: [...]` 块换成 `af6535e` 对应 7 行（`models` 默认 `DEFAULT_MODELS`、`align` 默认 `'left'`、`compact` 默认 `'false'`、`itemLayout` 默认 `'detailed'`，`models` 描述列出富 `AIModelOption` 字段）。**不要整文件恢复**（父版本还文档化了 7 个已删组件、`renderData`、`onVoteChange`、`visibleModes` 等）。这是文档数据，`props-sources.test.tsx` 是绿色门而非 RED 门：Task 1 已把源码换成弹层版，无失败可观察。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs exec vitest run tests/props-sources.test.tsx`
Expected: PASS（`mirrors the source type and required marker`、`documents the default the source applies`、en/zh 形状一致）。

- [ ] **Step 2: 覆盖 en/zh 页面**

`git show af6535e:apps/docs/content/en/components/ai/model-selector.mdx > apps/docs/content/en/components/ai/model-selector.mdx`，zh 同理。两页标题 id 序列仍是 `preview, usage, variants, install, props, accessibility, notes`，描述 `<button>` 属性、富选项、`icon` 取值、`compact` / `align` / `itemLayout`、316/240px portal 菜单、固定英文 "Select model" / "N available"。

- [ ] **Step 3: 同步其余 prose**

`README.md:106` / `README.zh-CN.md:106` 的 `ModelSelector` 条目改回弹层版措辞（结合 `af6535e` 行与现有文案）；`{en,zh}/components/ai/prompt-composer.mdx:66` 把「一个可以放在这里的原生 select」改成「portalled 弹层版」说法（en 英文、zh 中文）；`{en,zh}/blocks/chat-page.mdx:25` 把「inside a host label」/「宿主用 `<label>` 包住库的 `ModelSelector`」改成「a portalled `ModelSelector` in the `toolbar`」/「`toolbar` 插槽里放的是库 `ModelSelector` 的 portalled 弹层」，`r/model-selector.json` 安装行与第 10 行导语不动。

- [ ] **Step 4: 跑文档测试**

Run: `pnpm --filter docs test`
Expected: PASS（`content-coverage` 32 页 / en/zh 对照、`props-sources` 的 sourceDefault 与 en/zh 形状、`home-locale` 等）；此时 `ai-previews` / `blocks` 仍可能因 Task 3/4 未完成而红，若为红按输出确认只属这两处。

---

### Task 3: 文档站预览 demo 与预览测试

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/previews/ai.tsx`（ModelSelector 段 + import）
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/tests/ai-previews.test.tsx`（`describe('ModelSelector')`）

**Interfaces:**
- Consumes: Task 1 的 `ModelSelector` / `DEFAULT_MODELS` / `AIModelOption`；现有 `useText` / `useDocsLang` / `Typography`。
- Produces: `ModelSelectorDemo`（`data-testid="model-value"`）与 `ModelSelectorVariants`（3 个弹层触发器）；Task 2 的 en/zh MDX import 它们。

- [ ] **Step 1: 换回历史预览测试（RED）**

把当前 4 个原生 select 用例换成 `af6535e` 的 `describe('ModelSelector')` 3 个用例：`opens, switches the model with the mouse, and closes`、`switches with the keyboard and closes on Escape`、`variants render compact and right-aligned triggers that open`（分别断言 `aria-expanded`、`role="option"`、`listbox`、`model-value`、4 个 variant 按钮中的 3 个）。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs exec vitest run tests/ai-previews.test.tsx`
Expected: FAIL（当前 demo 渲染的是 4 个原生 select）。

- [ ] **Step 2: 换回预览实现**

`previews/ai.tsx` 的 import 段保持 `ModelSelector` / `DEFAULT_MODELS` / `type AIModelOption`，ModelSelector 段换成 `af6535e` 的 `ZH_MODEL_TEXT`（4 条中文描述）、`useModels(): AIModelOption[]`（zh 时替换 description）、`ModelSelectorDemo` 与 `ModelSelectorVariants`（3 个按钮：`compact`、`align="right"`、自定义 `small`/`large` 列表）。去掉上一轮为原生版写的 `compact`/`align` 兼容注释；`PromptComposerDemo` 的按钮组与注释不动。

- [ ] **Step 3: 跑预览测试**

Run: `pnpm --filter docs exec vitest run tests/ai-previews.test.tsx`
Expected: PASS。

---

### Task 4: 文档站 block demo 与 block 测试

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/blocks/chat-page.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/tests/blocks.test.tsx`

**Interfaces:**
- Consumes: Task 1 的弹层 `ModelSelector`；现有 `text | process` parts、CodeBlock、streaming、`PromptComposer` 的 think/web 模式。
- Produces: `ChatPageBlock` 的 `toolbar` 使用 portalled 弹层选择器，Code 页签与 `r/model-selector.json` 一致。

- [ ] **Step 1: 改 block 测试（RED）**

把 4 个 chat-page 用例中的原生 select 断言换成弹层语义：触发器 `getByRole('button', { name: /Atlas/ })` 带 `aria-haspopup="listbox"`、无 `role="combobox"`；`fireEvent.click` 打开后 `findByRole('listbox')` 与 `getAllByRole('option')` 3 项；切换模型用点击 `role="option"`；去掉 `tagName === 'SELECT'` / `LABEL` parent / `fireEvent.change`。其余 trimmed-API 断言（process part、CodeBlock、chips）不动。可参照 `af6535e:apps/docs/tests/blocks.test.tsx` 的 `it('switches the model', …)`。
Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs exec vitest run tests/blocks.test.tsx`
Expected: FAIL（当前是宿主 `<label>` + 原生 select）。

- [ ] **Step 2: 换掉 block 里的 select**

删 `useId`；`MODELS` 保持 `string[]`（或按最清楚的示例改成 `AIModelOption[]` 并映射），`toolbar` 里改成 `<ModelSelector models={MODELS.map((name) => ({ id: name, name }))} value={model} onChange={setModel} align="right" compact />`；去掉 `<label htmlFor>` 与 sr-only `Model`、`id` 与「fallback aria-label」注释。`text | process` part、CodeBlock、streaming、chips、其余布局都不动。若选了 `AIModelOption[]`，`blocks.test.tsx` 的 option 名字断言随之对齐。

- [ ] **Step 3: 跑 block 测试**

Run: `pnpm --filter docs exec vitest run tests/blocks.test.tsx`
Expected: PASS。

---

### Task 5: registry 重建与 changeset 重写

**Files:**
- Delete: `/Users/rodson/rodson/motet-ui/.changeset/restore-model-selector.md`
- Create: `/Users/rodson/rodson/motet-ui/.changeset/ai-group-trim.md`

**Interfaces:**
- Consumes: Task 1 的源码（`registry/build.mjs` 顺着 `src/index.ts` → `ai.ts` 收集并传递跟踪相对 import）。
- Produces: 重新生成的 `registry/public/r/model-selector.json`（`dependencies: ['lucide-react']`，registryDependencies 含 `motet-theme` / `portal` / `position` / `scroll-into-view` / `use-controllable-state` / `use-escape` / `use-outside-click` / `use-paint-layer` / `badge`）；一个只讲 AI-group trim 的 minor changeset。

- [ ] **Step 1: 重新生成 registry 并核对**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm registry:build`
Expected: 46 items；`registry/public/r/model-selector.json` 内容含 `aria-haspopup` / `MotetPortal` / `export const DEFAULT_MODELS`，且不再是 `<select>` 实现。
Run: `pnpm --filter @motet-ui/registry test`
Expected: PASS（含 `keeps DEFAULT_MODELS inside its component file`、`>=30` cn-files 与 `compile.test.mjs` 的 tsc 检查）。

- [ ] **Step 2: 换 changeset**

删除 `.changeset/restore-model-selector.md`，新增 `.changeset/ai-group-trim.md`（`---\n'motet-ui': minor\n---`），从消费者视角只写相对 0.5.0 的真实破坏性变化：7 个组件（`CommandPalette`、`SourceCitations`、`InlineCitation`、`StreamingText`、`ThinkingAccordion`、`ToolCallCard`、`VoiceWave`）被删、`ChatMessagePart` 收缩为 `'text' | 'process'`、`PromptComposer` 不再接受 `visibleModes` / `disabledModes`（改用 `toolbar`）。**不提 ModelSelector**：它与已发布 0.5.0 完全一致；不要恢复 `remove-model-selector.md`。其余 4 个 changeset 不动。

- [ ] **Step 3: 核对 changeset 目录**

Run: `cd /Users/rodson/rodson/motet-ui && ls .changeset/ && grep -rln "native \`<select>\`\|ModelSelector is back\|becomes a native" .changeset/ || true`
Expected: 5 个 `.md`（含 `config.json` 共 6 个文件）且 grep 无输出。

---

### Task 6: 库侧完整 CI 与重建 `dist/`

**Files:** 无新增；按失败输出修 Task 1–5 里的文件。

**Interfaces:**
- Consumes: Task 1–5 全部改动。
- Produces: 重建后的 `packages/motet-ui/dist/`（app 靠它看到弹层版）与静态导出的 `apps/docs/out/`。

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
Expected: 全部 PASS；最后一条的 `check-export.mjs` 报 `out/ ok`（页面 en/zh、registry 文件与宣告 URL 一致）。

- [ ] **Step 2: 核对生成物与范围**

Run: `cd /Users/rodson/rodson/motet-ui && grep -c "ModelSelector" packages/motet-ui/dist/ai.d.ts && grep -c "aria-haspopup" registry/public/r/model-selector.json && git status --short`
Expected: 前者 ≥1、后者 ≥1；`git status --short` 只列上一轮与本任务涉及的文件（生成物 gitignored）。

---

### Task 7: app 测试改回弹层语义（app 生产代码不变）

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/components/chat.test.tsx`、`components/chat-scroll.test.tsx`
- **不改** `components/chat.tsx` 的 `modelControl`（现有 6 个 prop 弹层版全部接受）

**Interfaces:**
- Consumes: Task 6 重建的弹层 `ModelSelector`；现有 `MODELS` / `isModelEnabled` / `clampWebMode` / `webSearchAllowed` / `availability`。
- Produces: 与新 UI 语义一致的 app 测试；`disabled={availability === null}` 落到触发按钮，`itemLayout="name-only"` 重新生效。

- [ ] **Step 1: 改测试（RED 由库侧切换提供）**

`chat.test.tsx`（参照 `6f5b16c^` 查询方式，保留当前宿主 chip 用例）：
- `shows the gated model selector inside the composer, with no Enter hint`：触发器 `await screen.findByRole('button', { name: /DeepSeek Flash/ })`，在 `.motet-chat-composer` 内，无 `↵ Send`；`user.click(trigger)` 后 `findByText('1 available')`、7 个 `role="option"`、首项 `DeepSeek Flash`、后 6 项 `aria-disabled="true"`。
- `disables the selector while availability loads`：`fetchMock` 对 `/api/models` 返回永不 resolve 的 Promise，断言 `findByRole('button', { name: /DeepSeek Flash/ })` 为 `toBeDisabled()`。
- `tells the reader no model is configured`：`{ available: [], webSearch: false }`，断言禁用的「未配置模型」按钮，且 `queryByRole('button', { name: /DeepSeek Flash/ })` 为 `null`。
- `turns Search off when a non-DeepSeek model is selected`：`user.click(trigger)` + `user.click(screen.getByRole('option', { name: /Kimi K3/ }))`，断言 `getByRole('button', { name: /Kimi K3/ })`、`Search` 的 `aria-pressed` 为 `'false'`，`sendMessage` 仍收 `{ model: 'kimi-k3', web: false }`。
`chat-scroll.test.tsx:57`：把 `findByRole('combobox')).toHaveValue('deepseek-flash')` 换成 `await screen.findByRole('button', { name: /DeepSeek Flash/ })`（用 `waitFor` 保证等到可用性返回后再断言 `followMock`）。
Run: `cd /Users/rodson/rodson/motet-chat && pnpm test`
Expected: PASS（若 Task 6 的 `dist/` 未重建，这里会先红；按执行顺序已完成）。

- [ ] **Step 2: app 验证**

Run: `pnpm typecheck && pnpm build`
Expected: PASS；typecheck 证明 `provider` / `keyEnv` 额外字段与富 `AIModelOption[]` 结构兼容，`disabled` 由 `ButtonHTMLAttributes` 接受。

---

### Task 8: app 文档同步与收尾核对

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/README.md`、`README.zh-CN.md`、`CLAUDE.md`

**Interfaces:**
- Consumes: Task 7 的最终行为；`package.test.ts` 对两份 README 的 engines / 六个 provider key / 三个 base URL 的断言（不能破坏）。
- Produces: 两份 README 与 CLAUDE.md 描述与弹层版一致。

- [ ] **Step 1: 改回弹层措辞**

两份 README 的 `How motet-ui is wired in` / `motet-ui 怎么接进来的`、`Host-owned controls and remaining gaps` / `宿主拥有的控件与尚存缺口` 与 `CLAUDE.md` 架构段/闭环段/「当前本地库方向」段：把「原生 `<select>`」「`{ id, name, disabled? }`」「描述行/图标/N available 已不存在」「`itemLayout` / `compact` 被忽略」「宿主 `<label>`」改成弹层事实（portalled listbox、`AIModelOption` 富字段可用、`itemLayout="name-only"` 生效、禁用项 `aria-disabled`、"1 available" 计数回来、菜单随 `.motet` 主题且依赖 0.2.0 的 `translate` 修复）。保留 `^0.2.0` + link 本地构建、rebuild 提示、`SelectOption.disabled` 是库通用能力但 app 不再使用、以及其余宿主化成果的描述。历史 spec/plan 文档不改。

- [ ] **Step 2: 收尾验证与范围核对**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck && pnpm build && git status --short`
Run: `cd /Users/rodson/rodson/motet-ui && git status --short`
Expected: app 三命令 PASS、`package.test.ts` 仍过；两边状态只含上一轮与本任务涉及的文件与未跟踪的 spec/plan 文档，无提交。

- [ ] **Step 3: 报告待用户处理的对外状态**

在最终回复里说明：`origin/changeset-release/main`（`de6678f Version Packages`）仍把 0.6.0 写成「删除 ModelSelector」；本任务未碰该版本 PR，弹层版落地后需用户决定关闭或更新它。
