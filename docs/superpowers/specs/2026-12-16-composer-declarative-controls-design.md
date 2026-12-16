# 2026-12-16 — PromptComposer 声明式控件（库接管 chip 与选择器）

## 意图与为什么

`motet-chat` 的 [chat.tsx](components/chat.tsx) 目前要自己拼一段 `toolbar` JSX：宿主自绘的 `ModeChips` + `modelControl`（`ModelSelector` 或「未配置模型」按钮），再塞进 `PromptComposer` 的 `toolbar` 插槽。用户希望**通过参数**让库直接支持这类 UI 渲染，app 不再传 `toolbar`，组件用起来更简单。

这正是 [CLAUDE.md:9](CLAUDE.md#L9) 写的闭环：宿主侧出现大段适配时，先判断是不是库的通用能力缺口，优先在 `../motet-ui` 补通用 prop，再回 app 用正常 API 接线并删掉 workaround。历史也支持这个判断——`af6535e` 加 `visibleModes` / `disabledModes` / `toolbar` 就是为了避免宿主用 CSS 隐藏 "Deep search"；`eff2f2d` 为精简把前两个连同 `ModeChip.disabled` 删掉，于是 app 才自己画了 `ModeChips`。

选定做法 A：在 `PromptComposer` 上加一组**扁平、中性、声明式** props，由组件自己渲染模式 chip 的禁用态与模型选择器；`toolbar` 保留为其他消费者的逃生口，但 app 不再使用。

## 目标 / 非目标 / 反目标

- 目标：`PromptComposer` 通过 `modes` / `onModesChange` / `disabledModes` 渲染两个 chip（含可禁用），通过 `models` / `model` / `onModelChange` / `modelSelectorProps` / `noModelsLabel` 渲染 `ModelSelector`（含加载中禁用与「无可用模型」空态）；app 删掉 `toolbar`、`ModeChips` 与其测试、`modelControl` 这段 JSX，只传数据；库的三处入口（公开 API、en/zh 文档、registry）与 changeset 一致；两边 CI 与 app 构建通过。
- 非目标：改服务端/API、主题、会话存储、`toMotetParts`；改动 `pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude` 与 `^0.2.0` 声明；删除 `toolbar` prop；新增第 33 个组件或改 32 组件 / 46 registry 计数；撤销内置 Markdown、`useStickyScroll`、`MessageCitations` 等其余宿主化成果；处理 `origin/changeset-release/main` 版本 PR。
- 反目标：把 `MODELS` 注册表、`Provider` / `KeyEnv`、`/api/models` 可用性、`webSearchAllowed` / `clampWebMode` / `isModelEnabled`、「未配置模型」中文文案或任何 app 状态搬进库（[CLAUDE.md:9](CLAUDE.md#L9) 明确禁止）；在 core entries 加 runtime / 网络 / AI SDK 依赖（[AGENTS.md](../motet-ui/AGENTS.md) 硬规则）；用嵌套配置对象或新建组合组件替代扁平 props；用手写 CSS patched 库内部 DOM。

## 约束

- 两个仓库都**不提交**：`motet-ui`（`main`）与 `motet-chat`（`dev`）保留前两轮的完整未提交改动；本任务在其之上增量修改。历史 spec/plan 文档是记录，不改写。
- 库 `exports` 指向 gitignored `dist/`；改库源码后必须 `pnpm --filter motet-ui build`，app 才看得到。文档站 vitest alias 到库源码；`--filter docs build` 自行 prebuild + `registry:build` + `sync-registry.mjs` + `check-export.mjs`。
- `AGENTS.md` 约定：组件只渲染传入的 props；公开 prop 改动要 en/zh 双语文档 + 测试 + changeset；每个模块 `'use client'`、颜色只用 `--mt-*` token、键盘/ARIA 行为保留、user-facing 文案简短英文；`props-sources.test.tsx` 按源码接口与解构默认值核对 `PROPS` 的 name / type / default / required，en/zh 形状须一致。
- `registry/build.mjs` 从 `src/index.ts` 顺着 import 图收集；`prompt-composer.tsx` 一旦 import `./model-selector`，生成的 `r/prompt-composer.json` 会自动多一条 `registryDependencies: …/r/model-selector.json`（catalog 仍是 46 项，计数不变）。生成物绝不手改。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`。
- app 的 `package.test.ts` 约束两份 README 与 `.env.example` / `package.json` 的 engines、六个 provider key、三个 base URL 一致；依赖不变，不跑 `pnpm install`。
- **正式翻转既有决定**：两份 app README 的 "Host-owned controls" / 「宿主拥有的控件」、库 en/zh `prompt-composer.mdx` 与 `props/ai.ts`、`blocks/chat-page.mdx`、`.changeset/ai-group-trim.md` 里「`toolbar` 是宿主控件的位置」「不再接受 `disabledModes`」「宿主拥有控件与内容」等表述都要按新 API 改写，并新增一个描述这次能力的 changeset。不能留下互相矛盾的说明。

## 考虑过的做法

1. **A（选定）扁平声明式 props 加在 `PromptComposer` 上**：`models` / `model` / `onModelChange` / `modelSelectorProps` / `disabledModes` / `noModelsLabel`，组件内部 import `ModelSelector` 并在 chip 之后渲染。改动面最小、贴合库现有扁平 props 风格、「通过参数」的字面要求，也让 `CLAUDE.md` 的验证闭环走通。代价：`prompt-composer.json` 新增 registryDependency，`keeps the toolbar slot` 测试的无 `[aria-haspopup]` 断言要保留在「未传 models」场景，双语文档/props/预览/block/changeset/README/CLAUDE.md 都要翻转「宿主拥有控件」的措辞。
2. B 单个 `picker?: ModelSelectorProps` 配置对象：API 面更小但风格突兀、`props-sources` 要文档化嵌套类型，chip 禁用态仍需独立 prop，app 只是把 JSX 换成对象字面量。排除。
3. C 新建组合组件 `ChatComposer`：`PromptComposer` 边界不动，但要新增第 33 个组件（32→33、46→47 registry、一对 en/zh 页面与 props/预览/测试），且不符合「通过参数」。排除。

## 已经定下的 how

### 库侧（`/Users/rodson/rodson/motet-ui`）

**`packages/motet-ui/src/components/ai/prompt-composer.tsx`**
- `PromptComposerProps` 新增 6 个可选成员（保持 `Omit<HTMLAttributes<HTMLDivElement>, 'onChange'|'onSubmit'|'children'>` 基座）：
  - `models?: AIModelOption[]`（从 `./model-selector` import 类型）— 与 `onModelChange` 同时给出时才渲染选择器；
  - `model?: string`；`onModelChange?: (id: string) => void`；
  - `modelSelectorProps?: Omit<ModelSelectorProps, 'models' | 'value' | 'defaultValue' | 'onChange'>` — 透传 `disabled` / `compact` / `itemLayout` / `align` / `className` / `aria-label` 等，落到内部 `<ModelSelector>`；
  - `disabledModes?: Partial<Record<keyof ComposerModes, boolean>>`；
  - `noModelsLabel?: string`，解构默认 `'No models configured'`（英文默认，符合 UI 文案约定，宿主可覆盖）。
- 渲染：底部同一 flex 行里，先两个 `ModeChip`（`showModes` 规则不变），再：
  - `models` 与 `onModelChange` 都给出且 `models.length > 0` → `<ModelSelector {...modelSelectorProps} models={models} value={model} onChange={onModelChange} />`；
  - `models` 与 `onModelChange` 都给出且 `models.length === 0` → 一个禁用的 `<button type="button">`，文案 `noModelsLabel`，沿用现有 chip 的 `--mt-*` 边框/文字样式（不再渲染空选择器）；
  - 最后仍渲染 `{toolbar}`。
- `ModeChip` 加回 `disabled = false`（`opacity-45 cursor-not-allowed`，`aria-pressed` 不变）；`toggleMode(key)` 在 `disabledModes?.[key]` 为真时提前返回。chip 文案仍固定英文 "Think" / "Search"，`noModelsLabel` 是唯一可本地化的新文案。

**测试**
- `packages/motet-ui/tests/ai/prompt-composer.test.tsx` 保留 `keeps the toolbar slot`（未传 `models` 时仍断言 `container.querySelector('[aria-haspopup]')` 为 null），新增：`renders a model selector from models, model and onModelChange`（触发器 `aria-haspopup="listbox"`、展开后 option 及 `onModelChange` 回调）、`passes modelSelectorProps through`（`disabled` 触发器、`itemLayout="name-only"` 的窄菜单）、`shows a disabled no-models label for an empty list`、`disables a mode chip with disabledModes and does not toggle it`、`has no a11y violations` 覆盖新 DOM。
- `ssr-smoke.test.tsx` / `responsive-classes.test.tsx` / `console/paint-order.test.tsx` 不需语义改动；如 SSR smoke 的 `requiredProps.PromptComposer` 仍是 `{ value: '' }`，新 prop 全可选，保持。

**双语文档与 props**
- `apps/docs/content/{en,zh}/components/props/ai.ts`：`PROPS.PromptComposer` 增 6 行，type 文本与源码接口逐字一致（`AIModelOption[]`、`string`、`(id: string) => void`、`Omit<ModelSelectorProps, 'models' | 'value' | 'defaultValue' | 'onChange'>`、`Partial<Record<keyof ComposerModes, boolean>>`、`string`），`noModelsLabel` 的 `default: "'No models configured'"` 要与 `sourceDefault` 读到的解构默认一致；en/zh 形状相同、只有 description 翻译。
- `apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx`：description、Usage、Props、Accessibility、Notes 改写——`modes` / `disabledModes` 驱动 chip，`models` / `model` / `onModelChange` 驱动选择器，`models={[]}` 显示 `noModelsLabel` 禁用按钮，`toolbar` 仍是「再放自己的控件」的可选插槽； Accessibility 补禁用 chip 与 portalled listbox 的关系；标题 `[#id]` 序列 en/zh 保持一致。
- `apps/docs/components/previews/ai.tsx`：保留 `PromptComposerDemo` 的宿主按钮组（演示 `toolbar` 逃生口仍可用），新增 `PromptComposerControlsDemo`（用 `DEFAULT_MODELS` 或中性示例、`disabledModes`、`models={[]}` 切换展示空态）；`apps/docs/tests/ai-previews.test.tsx` 增对应用例（内置 chip 禁用、选择器 option 点击、`noModelsLabel`）。
- `apps/docs/components/blocks/chat-page.tsx` 改用声明式 props（删 `toolbar` 里的 `<ModelSelector>`，把 `MODELS` 映射、`value` / `onChange`、`itemLayout="name-only"` 等移到 props），`apps/docs/tests/blocks.test.tsx` 的父元素/角色断言随之更新；`apps/docs/content/{en,zh}/blocks/chat-page.mdx` 的「host-owned `toolbar` slot」措辞改掉，安装行不变。
- `AGENTS.md` / `skills/motet/SKILL.md` / `llms.txt` 的 32 组件 / 46 registry 计数与「components render the props they are given」不变，无需改；`apps/docs/public/llms.txt` 若含固定英文标签说明，按新 `noModelsLabel` 补一句（en/zh 文档为准）。

**Registry 与 changeset**
- 只跑 `pnpm registry:build`（docs build 会自己再跑并同步）；`r/prompt-composer.json` 自动带 `r/model-selector.json` 依赖，`registry/tests/build.test.mjs` 的传递依赖/绝对 URL/生成内容一致性断言应继续通过，registry 测试文件不编辑。
- 改 `.changeset/ai-group-trim.md` 第三条：不再写「`toolbar` 是宿主控件的位置」「不再接受 `disabledModes`」，改成如实记录 `visibleModes` / `deepSearch` / `attachments` / `onVoiceTrigger` 的删除与 `toolbar` 仍保留。
- 新增 `.changeset/composer-controls.md`（`'motet-ui': minor`）：从消费者角度写 `PromptComposer` 新增 `models` / `model` / `onModelChange` / `modelSelectorProps` / `disabledModes` / `noModelsLabel`，可声明式渲染模式 chip 的禁用态与 `ModelSelector`（含空列表空态），`toolbar` 仍可选；强调模型列表与可用性仍由宿主提供、组件不发请求。

### app 侧（`/Users/rodson/rodson/motet-chat`）

- [components/chat.tsx](components/chat.tsx)：删 `ModeChips` import、`modelControl` 整段、`toolbar={…}`；`PromptComposer` 改为传：
  - `modes={modes}`、`onModesChange={(next) => setModes(clampWebMode(next, searchAllowed))}`、`disabledModes={{ web: !searchAllowed }}`；
  - `models={availability?.available.length === 0 ? [] : MODELS.map((item) => ({ ...item, disabled: !isModelEnabled(item.id, availability?.available ?? null) }))}`；
  - `model={model}`、`onModelChange={(id) => { setModel(id); setModes((current) => clampWebMode(current, webSearchAllowed(id, availability?.webSearch ?? false))) }}`；
  - `modelSelectorProps={{ disabled: availability === null, itemLayout: 'name-only', compact: true }}`。
  `noModelsLabel` 不传，用库默认英文 "No models configured"；`placeholder` / `className="motet-chat-composer"` 保留。`MODELS`、`isModelEnabled`、`webSearchAllowed`、`clampWebMode`、`availability` 全部留在 app。
- 删除 [components/mode-chips.tsx](components/mode-chips.tsx) 与 `components/mode-chips.test.tsx`。
- `components/chat.test.tsx`：chip 断言改为库内置 chip（`Think` / `Search` 的 `aria-pressed` / `disabled`）、选择器断言保持弹层语义（触发器 `aria-haspopup`、`aria-disabled` option、"1 available"），「未配置模型」用例断言改为 `"No models configured"` 的禁用按钮；`components/chat-scroll.test.tsx` 的等待触发器查询不变。
- 两份 README 的 `How motet-ui is wired in` / `motet-ui 怎么接进来的`、`Host-owned controls and remaining gaps` / `宿主拥有的控件与尚存缺口` 与 `CLAUDE.md` 架构段/闭环段/方向段：把「宿主用 `Button` 自绘 chip、选择器放 `toolbar`」改成「`PromptComposer` 用 `modes` / `disabledModes` / `models` 等声明式 props 渲染控件，app 只提供模型注册表与可用性」；保留 `SelectOption.disabled` 是库通用能力但 app 不再使用、`^0.2.0` + link 本地构建 / rebuild 提示、以及其余宿主化成果（Markdown、sticky scroll、引用列表、头像）的描述。

## 留给实施者的判断

- 预览 demo 的具体中性示例数据与 en/zh 文案，只要不与 `props-sources`、双语对照、固定英文标签规则冲突。
- `noModelsLabel` 禁用按钮的精确 class：复用现有 `ModeChip` 的 `--mt-*` 边框/文字样式即可，不要引入新 token。
- `modelSelectorProps` 在 `props-sources` 里的 type 文本较长，按源码逐字填写；若解析出的类型带别名或空白差异，以 `normalize()` 结果为准。

## 验证顺序

1. 库侧按 `CONTRIBUTING.md` 顺序跑完 CI（含 `--filter docs build` 的 `check-export.mjs`），确认 `r/prompt-composer.json` 带 `r/model-selector.json` 依赖且 catalog 仍 46 项。
2. 库 `dist/` 重建后 app 侧 `pnpm test` → `pnpm typecheck` → `pnpm build`（依赖不变，不跑 `pnpm install`）。
3. 两仓库 `git status --short` 只应包含前三轮与本任务涉及的文件，没有提交；不改写历史 spec/plan 文档。
4. **需要用户自己处理的对外状态**：`origin/changeset-release/main` 的 0.6.0 版本 PR 仍写着「删除 ModelSelector」；本任务不碰它，由用户决定关闭或更新。
