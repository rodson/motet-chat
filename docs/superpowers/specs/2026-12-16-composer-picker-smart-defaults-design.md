# PromptComposer 选择器智能默认值设计

**日期：** 2026-12-16
**状态：** 用户已批准（方案 3）

## 意图与为什么

用户选中 [components/chat.tsx](../../components/chat.tsx) 里的 `modelSelectorProps` 一行，问它能否不传、作为默认表现。明确的取舍标准是：**只考虑 app 调用是否易用简洁**，不考虑对其他消费者的影响，也不考虑未来扩展/兼容性。

上一轮「宿主侧绕路 → 通用库 API」的闭环把 `toolbar` + `ModeChips` + `modelControl` 换成了 `PromptComposer` 的声明式 props，但留下了一行配置模板：

```tsx
modelSelectorProps={{ disabled: availability === null, itemLayout: 'name-only', compact: true }}
```

三个字段都不是 app 的业务数据：`itemLayout` / `compact` 是纯外观，`disabled` 表达「`/api/models` 还在加载」。关键发现：**加载态已经编码在 `models` 里**——`availability === null` 时 `isModelEnabled(id, null)` 为 false，7 个选项全部 `disabled`。库只需判断「非空列表里没有任何可用项」，就能自己禁用触发器，不必让 app 再传一个布尔值。

## 目标 / 非目标 / 反目标

- 目标：app 的 `PromptComposer` 调用不再有任何选择器配置项；库的公开 API 不留没人用的逃生口；加载态、排版与视觉效果不退化；两边 CI 与构建全绿。
- 非目标：改流式链路、provider/key 逻辑、`MODELS` 注册表、`clampWebMode`、其他消费者适配、历史 spec/plan 文档。
- 反目标：新增 `loading` / `autoCompact` 之类的新 prop（只是把一行换个名字）；让库认识 `/api/models`、API key 或加载中的语义；用 `models={[]}` 顶替加载态（那会显示 "No models configured"，语义错）。

## 约束

- 两仓库依旧不提交：改动留在 `motet-ui`（main）与 `motet-chat`（dev）工作区。
- 库 `exports` 指向 gitignored `dist/`；改源码必须 `pnpm --filter motet-ui build`。
- 库模块 `'use client'`、颜色只用 `--mt-*` token；公开 prop 改动要 en/zh 双语文档 + 测试 + changeset。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`；app 收尾 `pnpm test && pnpm typecheck && pnpm build`。
- `package.test.ts` 约束两份 README 的 engines / 六个 provider key / 三个 base URL；改 README 时两份一起。
- 现有测试要保持：`components/chat.test.tsx` 的「disables the selector while availability loads」不改，用它钉住从数据推导出来的行为；7 个 option、`aria-disabled`、「1 available」、切到 `Kimi K3` 与 `web: false` 等断言不动。
- 复用上一轮评审修好的 `ModelSelector` 禁用逻辑：有效禁用态变为 true 时关闭已展开菜单、拦截 `choose` 与键盘、不为已禁用的触发器恢复焦点。

## 考虑过的方案

1. **保留 `modelSelectorProps`，只传 `disabled`**：少两项但仍有一行配置，「加载态」概念仍漏在 app 侧。不够简洁。
2. **删 app 那一行，库设外观默认值并从 `models` 推导 disabled，`modelSelectorProps` 留作覆盖**：app 已无配置，但库 API 仍带一个无人使用的逃生口。
3. **连 `modelSelectorProps` 一起从库删掉**：app 与库的 API 都最简；代价是同步删 en/zh props 表、demo 与 prose、相关测试、changeset 文案，以及两份 README / CLAUDE.md 的接线描述。

**用户选择 3，理由：** 只看易用简洁，兼容性与未来扩展不算约束；库里已经没用的 prop 不该留。

## 设计

**库 `motet-ui`**

1. `PromptComposerProps` 删除 `modelSelectorProps?: Omit<ModelSelectorProps, ...>`，同时删掉解构/未用的 `ModelSelectorProps` 类型引用（若仅此一处）。
2. 内置选择器固定写成 `<ModelSelector models={models} value={model} onChange={onModelChange} compact itemLayout="name-only" />`：紧凑尺寸与「仅名称」布局成为 composer 内选择器的默认表现，`ModelSelector` 作为独立组件自己的默认值（`compact = false` / `itemLayout = 'detailed'`）不动。
3. `ModelSelector` 计算有效禁用态 `pickerDisabled = disabled || (models.length > 0 && models.every((option) => option.disabled))`，并让它贯穿现有的 `disabled` 逻辑：render 期关闭已展开菜单、`openMenu` / `choose` / `handleTriggerKeyDown` / `handleListKeyDown` 早退、`closeMenu` 不恢复焦点、触发按钮 `disabled`。空列表不算（那是 composer 的空态）。
4. 删除 `modelSelectorProps` 的公开痕迹：en/zh `PROPS.PromptComposer` 行、en/zh `prompt-composer.mdx` 的 demo 与 prose、props 源校验相关断言、`passes modelSelectorProps through` 用例；把「toggles disabled while open」的回归测试搬到 `model-selector.test.tsx` 用 `disabled` prop 表达；新增「非空但全禁用 ⇒ 触发器禁用、不能展开、无 onChange」与「内置选择器默认 name-only + compact」两个测试；`.changeset/composer-controls.md` 文案改为描述数据驱动的禁用态与内置选择器默认外观，并补一个 changeset 说明删除该 prop。
5. 按 CI 顺序验证并重建 `dist/`。

**app `motet-chat`**

- 删除 [components/chat.tsx](../../components/chat.tsx) 的 `modelSelectorProps` 整行；其余 `modes` / `onModesChange` / `disabledModes` / `models` / `model` / `onModelChange` 不动——它们是真实的宿主数据与状态。
- 两份 README 与 `CLAUDE.md` 的接线描述改成「`PromptComposer` 从 `models` 自行判断无可用项并禁用选择器，内置选择器默认 name-only + compact，app 不再传选择器配置」；保留 `SelectOption.disabled`、`^0.2.0` + link/rebuild、Markdown、`useStickyScroll`、引用列表、头像、`toMotetParts` 等其余描述。
- 跑 `pnpm test && pnpm typecheck && pnpm build`，并检查两仓库 `git status --short` 范围。

## 留给实现者的判断

- 有效禁用态放在 `ModelSelector` 内推导（数据在哪里就在哪里判断），而不是在 composer 里算好再传下去。
- 不新增任何 prop；`modelSelectorProps` 的删除按「公开 prop 变更」走文档 + 测试 + changeset 的完整闭环。
- 设计文档与计划文档沿用本仓库 `docs/superpowers/{specs,plans}/` 的未跟踪文件惯例，不提交。
