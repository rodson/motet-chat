# PromptComposer 选择器智能默认值 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 删掉 `modelSelectorProps`，让 `PromptComposer` 内置选择器默认紧凑/仅名称、`ModelSelector` 从 `models` 自己判断是否无可选模型，app 不再传任何选择器配置。

**Architecture:** 库侧两处源码改动（`model-selector.tsx` 推导有效禁用态、`prompt-composer.tsx` 删 prop 并固定内置选择器外观），随后清掉 en/zh 文档、预览、block、props 表、组件测试与 changeset 的痕迹，重建 `dist/` 与 registry；app 删一行并同步两份 README 与 CLAUDE.md。

**Tech Stack:** pnpm 10.34.3 / React 19 / TypeScript / Next.js 16（docs 与 app）/ Vitest 5（库）/ Vitest 4（app）/ tsup + build-styles / @changesets/cli。

**Spec:** `docs/superpowers/specs/2026-12-16-composer-picker-smart-defaults-design.md`

## Global Constraints

- 判定标准只有「app 调用是否易用简洁」；不考虑其他消费者与未来兼容。**不新增任何 prop**（尤其 `loading` / `autoCompact`）。
- 两仓库都**不提交**：`motet-ui`（main）与 `motet-chat`（dev）保留所有未提交改动，本计划增量修改；没有 Commit 步骤，用验证命令收口。
- 库 `exports` 指向 gitignored `dist/`；改源码后必须 `pnpm --filter motet-ui build`，app 才看得到。
- 库模块带 `'use client'`，颜色只用 `--mt-*` token；公开 prop 删除要有 en/zh 双语文档 + 测试 + changeset；`registry/public/r/*.json` 与 `apps/docs/public/r/*.json` 是生成物，绝不手改。
- 不改 `ModelSelector` 作为独立组件的默认值（`compact = false` / `itemLayout = 'detailed'`）；只改 `PromptComposer` 内部渲染它时传的值。
- 不动：流式链路、`MODELS` / `lib/providers.ts`、`clampWebMode`、`/api/models`、历史 spec/plan 文档、`package.test.ts`、32 组件 / 46 registry 计数与 agent-facing 三处、`SECURITY.md`、历史 CHANGELOG、`origin/changeset-release/main` 版本 PR。
- app `package.json` 仍是 `"motet-ui": "^0.2.0"` + `pnpm-workspace.yaml` 的 `link:` override；依赖不变，不跑 `pnpm install`。`package.test.ts` 约束两份 README 的 engines / 六个 provider key / 三个 base URL，改 README 时两份一起。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`；app 收尾 `pnpm test && pnpm typecheck && pnpm build`。

## Review Focus

1. 非空 `models` 全部 `disabled`（app 加载态）时，触发器禁用且不能展开；菜单已展开后数据变成全禁用，菜单要关闭且不能再触发 `onModelChange` → Task 1 的 `disables the trigger when no option can be chosen` 与搬移后的 `closes an open menu when disabled turns on`。
2. `models={[]}` 是空态而非「无可用项」：显示禁用 "No models configured" 按钮，不出现 `aria-haspopup` → Task 2 的 `shows a disabled no-models label for an empty list`。
3. 只有一个可用项、其余 `disabled` 时触发器仍可展开并能选中该项 → Task 1 的 `keeps a single enabled option selectable`。
4. 内置选择器默认 `name-only` + `compact`：菜单不渲染 description/tag、触发按钮与 `h-8` chip 等高 → Task 2 的 `renders the built-in picker in the name-only layout by default`、Task 3 的 `blocks.test.tsx` 现有 `queryByText('256K')` 断言。
5. app 真实加载态（`/api/models` 永不返回）触发器禁用 → Task 5 保持 `components/chat.test.tsx` 的 `disables the selector while availability loads` 不变。

---

### Task 1: `ModelSelector` 从数据推导有效禁用态

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/components/ai/model-selector.tsx`
- Test: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai/model-selector.test.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai/prompt-composer.test.tsx`（删两个旧用例）

**Interfaces:**
- Consumes: 现有 `disabled` 实现（render 期 `if (disabled && open) setOpen(false)`、`openMenu` / `choose` / 两个 key handler 早退、`closeMenu` 不恢复焦点、触发按钮 `disabled={disabled}`）。
- Produces: `pickerDisabled = disabled || (models.length > 0 && models.every((option) => option.disabled))`；后续所有 `disabled` 判断改用 `pickerDisabled`。`ModelSelectorProps` 不变。

- [ ] **Step 1: 写失败的测试（RED）**

`model-selector.test.tsx` 新增三例：`disables the trigger when no option can be chosen`（`models` 三项全 `disabled: true`，断言 `toBeDisabled()`、`aria-expanded="false"`，点击后无 `listbox`、`onChange` 未调用）、`keeps a single enabled option selectable`（一项 enabled、两项 disabled，断言可展开并选到 enabled 项）、`closes an open menu when disabled turns on`（用 `disabled` prop 从 false 切 true，断言 `listbox` 消失、触发器 `disabled`、`aria-expanded="false"`、`{Enter}` 不触发 `onChange`）——第三例是把 `prompt-composer.test.tsx` 的 `closes an open picker when modelSelectorProps.disabled turns on` 搬过来。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodson/motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai/model-selector.test.tsx`
Expected: FAIL（第一例触发器未禁用；第二、三例通过——第三例是既有行为的回归）。

- [ ] **Step 3: 实现 `pickerDisabled`**

在 `model-selector.tsx` 解构之后计算 `pickerDisabled`（`models` 已由 `models = DEFAULT_MODELS` 默认值给出），把上述所有 `disabled` 判断与 `<button disabled={...}>` 换成 `pickerDisabled`；`...props` 里不再含 `disabled`（已解构）。

- [ ] **Step 4: 跑测试确认通过，并删旧用例**

删 `prompt-composer.test.tsx` 的 `passes modelSelectorProps through` 与 `closes an open picker when modelSelectorProps.disabled turns on`（Task 2 会删掉该 prop；此时先删以保持套件绿）。
Run: `cd /Users/rodson/rodson/motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai/model-selector.test.tsx tests/ai/prompt-composer.test.tsx`
Expected: PASS。

- [ ] **Step 5: 库组件套件**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter motet-ui test`
Expected: PASS（其余组件测试不依赖 `disabled` 推导）。

---

### Task 2: 删 `modelSelectorProps` 并固定内置选择器默认外观

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/packages/motet-ui/src/components/ai/prompt-composer.tsx`
- Test: `/Users/rodson/rodson/motet-ui/packages/motet-ui/tests/ai/prompt-composer.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `pickerDisabled`；`AIModelOption` / `ModelSelector` 现有导出。
- Produces: `PromptComposerProps` 少一个成员（`modelSelectorProps` 完全消失）；内置调用固定为 `<ModelSelector models={models} value={model} onChange={onModelChange} compact itemLayout="name-only" />`；`toolbar` 仍在最后渲染。

- [ ] **Step 1: 改测试为默认外观断言（RED）**

把 `passes the name-only layout through to the menu` 改名为 `renders the built-in picker in the name-only layout by default`，删掉 `modelSelectorProps={{ itemLayout: 'name-only' }}`，保留 `w-[240px]` 断言并补上 `expect(trigger.className).toContain('h-8')`；新增 `disables the built-in picker when every option is disabled`（`models` 全 disabled，断言触发器 `toBeDisabled()`、点击无 `listbox`）。
Run: `cd /Users/rodson/rodson/motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai/prompt-composer.test.tsx`
Expected: FAIL（`w-[240px]` / `h-8`，因为现在仍是 detailed + 非 compact；全禁用用例因 Task 1 已通过）。

- [ ] **Step 2: 删 prop 并实现默认外观**

`prompt-composer.tsx`：删接口成员、解构项与不再需要的 `ModelSelectorProps` 类型引用（若仅此一处）；把 `{...modelSelectorProps}` 换成 `compact itemLayout="name-only"`。`showPicker` / `models.length === 0` 空态 / `disabledModes` / `noModelsLabel` 不变。

- [ ] **Step 3: 跑测试确认通过**

Run: `cd /Users/rodson/rodson/motet-ui/packages/motet-ui && pnpm exec vitest run tests/ai/prompt-composer.test.tsx`
Expected: PASS；`has no a11y violations with the declarative controls` 仍覆盖新 DOM。

- [ ] **Step 4: 库组件套件与 typecheck**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter motet-ui test && pnpm --filter motet-ui exec tsc --noEmit`
Expected: PASS（文档站 props 表此时仍红，由 Task 3 收口）。

---

### Task 3: 双语文档、预览、block 与 props 表同步

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/en/components/props/ai.ts`、`zh/components/props/ai.ts`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/previews/ai.tsx`
- Modify: `/Users/rodson/rodson/motet-ui/apps/docs/components/blocks/chat-page.tsx`
- Test: `/Users/rodson/rodson/motet-ui/apps/docs/tests/{props-sources,ai-previews,blocks}.test.tsx`（只读断言，必要时改 prose 相关断言）

**Interfaces:**
- Consumes: Task 2 的最终 `PromptComposerProps`（`props-sources` 会逐字核对源码接口与 PROPS 行）。
- Produces: 源码/文档/demo 三处都不再出现 `modelSelectorProps`；内置选择器默认 name-only + compact 的文案。

- [ ] **Step 1: 确认 RED**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs exec vitest run tests/props-sources.test.tsx`
Expected: FAIL（`PROPS.PromptComposer` 里 `modelSelectorProps` 行在源码接口中已不存在）。

- [ ] **Step 2: 删 props 行**

en/zh props 表删 `modelSelectorProps` 行，其余行不动；`models` 行描述补一句「内置选择器默认只显示名称、紧凑尺寸，且在没有可用选项时自动禁用」。

- [ ] **Step 3: 改双语 MDX**

两份 `prompt-composer.mdx`：删 demo 的 `modelSelectorProps={{ itemLayout: 'name-only', compact: true }}` 行；第 57 行 prose 改成「选择器只在同时传入 `models` 与 `onModelChange` 时渲染，默认紧凑、只显示名称」；第 82 行把「`modelSelectorProps={{ disabled: true }}` 表示加载态」改成「选项全部 `disabled` 时选择器自动禁用」。en 英文、zh 中文，标题 id 不变。

- [ ] **Step 4: 改预览与 block**

`previews/ai.tsx` 的 `PromptComposerControlsDemo` 删 `modelSelectorProps={{ itemLayout: 'name-only', compact: true }}`；`blocks/chat-page.tsx` 删 `modelSelectorProps={{ align: 'right', compact: true, itemLayout: 'name-only' }}`（不再有 align 覆盖）。其余 props 与状态不动。

- [ ] **Step 5: 文档站测试**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm --filter docs test`
Expected: PASS；`props-sources`、`ai-previews` 的选择器用例、`blocks.test.tsx` 的 `keeps the model select in the composer toolbar`（含 `queryByText('256K')` 为 null）与 `renders the picker through declarative props`（`models=` 有、`toolbar=` 无）仍绿。

---

### Task 4: changesets、registry 生成物、库侧完整 CI 与重建 `dist/`

**Files:**
- Modify: `/Users/rodson/rodson/motet-ui/.changeset/composer-controls.md`
- Create: `/Users/rodson/rodson/motet-ui/.changeset/composer-picker-defaults.md`
- Generated: `registry/public/r/prompt-composer.json`、`apps/docs/public/r/prompt-composer.json`、`packages/motet-ui/dist/`

**Interfaces:**
- Consumes: Task 1–3 的全部改动。
- Produces: 重建后 `dist/` 的 `ai.d.ts` 无 `modelSelectorProps`；catalog 仍 46 项；`out/` 静态导出一致。

- [ ] **Step 1: 改 changesets**

`composer-controls.md`：把「`modelSelectorProps` forwards ...」与「`modelSelectorProps={{ disabled: true }}` covers the loading state」改成「内置选择器默认紧凑、只显示名称；没有可用选项时自动禁用，`disabled` 生效时关闭已展开菜单」。新 changeset（`'motet-ui': minor`）说明：删除 `modelSelectorProps`，`ModelSelector` 从全禁用选项推导触发器禁用态，`PromptComposer` 内置选择器固定 `compact` + `itemLayout="name-only"`。

- [ ] **Step 2: 按 CI 顺序跑检查并重建**

Run: `cd /Users/rodson/rodson/motet-ui && pnpm typecheck && pnpm lint && pnpm test && pnpm --filter motet-ui test:packaging && pnpm --filter motet-ui build && pnpm registry:build && pnpm --filter docs build`
Expected: 全部 PASS；`check-export.mjs` 报 `out/ ok`。

- [ ] **Step 3: 核对生成物**

Run: `cd /Users/rodson/rodson/motet-ui && ! grep -q modelSelectorProps packages/motet-ui/dist/ai.d.ts && ! grep -q modelSelectorProps registry/public/r/prompt-composer.json && node -e "console.log(require('./registry/public/r/registry.json').items.length)"`
Expected: 输出 `46`（两条 `! grep` 静默通过）。

---

### Task 5: app 删配置行、同步文档与收尾验证

**Files:**
- Modify: `/Users/rodson/rodson/motet-chat/components/chat.tsx`
- Modify: `/Users/rodson/rodson/motet-chat/README.md`、`README.zh-CN.md`、`CLAUDE.md`
- Test: `/Users/rodson/rodson/motet-chat/components/chat.test.tsx`（不改）

**Interfaces:**
- Consumes: Task 4 重建的 `dist/`（`PromptComposerProps` 已无 `modelSelectorProps`）；`disables the selector while availability loads` 用例。
- Produces: `<PromptComposer>` 调用只剩 `modes` / `onModesChange` / `disabledModes` / `models` / `model` / `onModelChange` 这些宿主数据与状态。

- [ ] **Step 1: 确认 RED**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm typecheck`
Expected: FAIL（`modelSelectorProps` 不在 `PromptComposerProps` 上）。

- [ ] **Step 2: 删配置行**

删 [components/chat.tsx](components/chat.tsx) 的 `modelSelectorProps={{ disabled: availability === null, itemLayout: 'name-only', compact: true }}` 整行，其余 prop 不动。

- [ ] **Step 3: 同步文档**

两份 README 的「How motet-ui is wired in」/「motet-ui 怎么接进来的」与宿主控件段落，以及 `CLAUDE.md` 架构段/方向段：删掉 `modelSelectorProps` 的名字，把「加载中禁用触发器」改成「`availability` 为 null 时所有选项 `disabled`，库据数据自动禁用触发器」，把 `itemLayout="name-only"` 描述成内置选择器默认外观。保留 `SelectOption.disabled`、`^0.2.0` + link/rebuild、`clampWebMode`、Markdown、`useStickyScroll`、引用列表、头像、`toMotetParts` 等其余描述；`package.test.ts` 的 key/base URL/engines 描述不动。

- [ ] **Step 4: app 验证与范围核对**

Run: `cd /Users/rodson/rodson/motet-chat && pnpm test && pnpm typecheck && pnpm build && git status --short`
Run: `cd /Users/rodson/rodson/motet-ui && git status --short`
Expected: app 三命令 PASS（含 `package.test.ts`）、`disables the selector while availability loads` 与 7 option / `aria-disabled` / 「1 available」/ `Kimi K3` 等断言仍绿；两边状态只含既有未提交改动与本任务涉及文件 + 未跟踪 spec/plan 文档，无提交。
