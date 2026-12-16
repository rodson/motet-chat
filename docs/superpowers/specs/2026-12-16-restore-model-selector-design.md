# 2026-12-16 — 恢复 ModelSelector 并让 motet-chat 用回库选择器

## 意图与为什么

`motet-chat` 是 `motet-ui` 的真实消费者与完备性验证场。上一轮「宿主拥有控件与内容」改造（库 `bd9ae76`、app `6f5b16c`）删掉了库的 `ModelSelector`，并让 app 用库 `Select` 自绘 `ModelPicker`（为此给库补了 `SelectOption.disabled`）。现在要把这个决定反过来：库重新提供 `ModelSelector`，app 的工具栏 `modelControl` 换回用它，宿主不再拥有模型选择器。

要恢复的是 **`bd9ae76^` 那个原生 `<select>` 版**：`models` / `value` / `defaultValue` / `onChange` / `disabled` 有效，`align` / `compact` / `itemLayout` 只是为兼容消费者而保留、不转发到 DOM 也不影响布局（库在更早的 `eff2f2d` 就已把弹层版简化成原生 select）。**不是** `eff2f2d` 之前带「N available」、描述行、图标和 `aria-haspopup="listbox"` 的弹层版；也不要顺带恢复那 7 个已删除组件。

上一轮其余成果全部保留：`ModeChips`、库内置 Markdown、`useStickyScroll`、`MessageCitations`、`MotetChatMark` 头像、`processLabels.formatDone`、以及库侧通用的 `SelectOption.disabled` 能力。

## 目标 / 非目标 / 反目标

- 目标：库的三处入口（公开导出、en/zh 文档、shadcn registry）一致地重新提供 `ModelSelector`，文档站 chat-page block 的 Code 页签也实际使用它，避免 shadcn 安装行与展示的代码不符；app 工具栏换回库选择器并保持可用性门控（加载中禁用、未配置 key 的模型可见但不可选、无可用模型时给出「未配置模型」）；两边测试、文档与约定里的计数同步；库侧 CI 顺序与 app 侧 `test` / `typecheck` / `build` 通过。
- 非目标：恢复旧弹层体验或 `AIModelOption` 的 `description` / `family` / `tag` 等字段；改服务端/API、主题、会话存储、`toMotetParts` 映射；改动 `pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude` 与 `package.json` 的 `^0.2.0` 声明；撤销 `SelectOption.disabled`；处理 `origin/changeset-release/main` 版本 PR。
- 反目标：整体 `git revert bd9ae76` 或 `6f5b16c`；照搬被删的文档页/props 表/预览测试（它们描述的是旧弹层，会与恢复的源码矛盾）；用脆弱 CSS 或内部 DOM 选择器把原生 select 伪装成旧弹层；把 app 的模型、provider、key 逻辑塞进库。

## 约束

- 两个仓库工作区目前都干净；两边都**不提交**。库侧 `HEAD=bd9ae76`，app 侧 `HEAD=6f5b16c`，历史可用 `git show <commit>^:<path>` 取回。
- 库 `exports` 指向 gitignored `dist/`；改库源码后必须 `pnpm --filter motet-ui build`，app 才看得到。`registry/public/r/*.json` 与 `apps/docs/public/r/*.json` 是生成物，按 `AGENTS.md` 规则只由 `pnpm registry:build` + 同步脚本产生，绝不手改。
- 库约定（`AGENTS.md` / `CONTRIBUTING.md`）：每个模块带 `'use client'`；颜色只用 `--mt-*` token；文档双语且 en/zh 的页面、标题 id、预览、链接一一对应；公开 API 用户可见改动要有双语文档、测试与 changeset；`AGENTS.md`、`skills/motet/SKILL.md`、`apps/docs/public/llms.txt` 三处 agent-facing 计数保持一致；CI 顺序为 `typecheck → lint → test → --filter motet-ui test:packaging → --filter motet-ui build → registry:build → --filter docs build`。
- **全量 revert 不可行**：`bd9ae76` 同时删了 7 对 en/zh 文档页、重写了 preview / home demo / block / props / 指南与测试，其中导入的是更早提交 `90de133` 就删掉的约 10 个组件（`CommandPalette`、`SourceCitations`、`StreamingText` 等）。整体回滚会让 `typecheck` 与 `--filter docs build` 直接失败；必须逐文件、逐 hunk 选择性恢复。
- **被删的文档内容是过时的**：`model-selector.mdx`、`PROPS.ModelSelector`、`ai-previews.test.tsx` 的 ModelSelector 段、`blocks/chat-page.mdx` 的 prose 都按弹层版写（列表框、"3 available"、`description` 等字段、`align` 默认 `'left'`）。`props-sources.test.tsx` 会用 `sourceDefault()` 从源码解构默认值核对 props 表，所以这些必须**重写**成原生 select 的真实形状，不能照搬。
- app 侧 `package.test.ts` 约束两份 README 与 `.env.example` / `package.json` 的 engines、provider key、base URL 描述一致；`package.json` 依赖不变，因此不需要 `pnpm install`。

## 考虑过的做法

1. **A（选定）库侧按约定完整恢复**：从 `bd9ae76^` 取回源码/导出/测试，重写 en/zh 文档页与 props 表以匹配原生 select，补齐 manifest、预览与文档测试、registry 生成项与计数、agent-facing 计数、changeset，跑完库侧 CI；app 侧只改 `modelControl` 与相关测试/文档。代价是跨两仓库约 30 个文件并要重建库，但三处入口一致，`check-export.mjs` 才不会发现页面宣告了 `r/model-selector.json` 却没有生成物。
2. B 只恢复可运行部分（源码 + 导出 + 组件测试）：最快，但 `ssr-smoke` 的导出清单、`content-coverage` / `props-sources` 的 manifest 对照、registry 计数与文档页都会不一致，留下测试红着的半成品。排除。
3. C 不恢复旧 API，按当前 0.5.0 风格重新设计 `ModelSelector`：与「使用原来的模型选择」冲突，排除。

## 已经定下的 how

### 库侧（`/Users/rodson/rodson/motet-ui`）

**源码与导出（可从 `bd9ae76^` 原样取回）**
- 恢复 `packages/motet-ui/src/components/ai/model-selector.tsx`（85 行，原生 `<select>`，`forwardRef<HTMLSelectElement, ModelSelectorProps>`，`AIModelOption = { id, name, disabled? }`，`DEFAULT_MODELS`；兼容 props 解构为 `_align` / `_compact` / `_itemLayout` 且不带默认值）。
- `packages/motet-ui/src/ai.ts` 补回两行：`export { ModelSelector, DEFAULT_MODELS } from './components/ai/model-selector'` 与 `export type { ModelSelectorProps, AIModelOption } from './components/ai/model-selector'`。`src/index.ts` 的 `export * from './ai'` 不变，根入口自动跟着恢复；`package.json` 的 `exports` / `tsup.config.ts` 是入口级的，无需改。
- 不需要恢复 `eff2f2d` 之前的弹层实现或 `AIModelOption` 的额外字段。

**测试**
- 从 `bd9ae76^` 原样恢复 `packages/motet-ui/tests/ai/model-selector.test.tsx`（158 行，按 `combobox` / `<SELECT>` 断言，含 a11y 与 `DEFAULT_MODELS`）。这份与原生 select 源码一致。
- `tests/responsive-classes.test.tsx`：补回 import 和 `ModelSelector has no responsive utility classes` 用例。
- `tests/ssr-smoke.test.tsx`：把 `'ModelSelector'` 从「已移除导出」断言移回预期挂载清单（清单由 `Object.entries(api)` 派生，所以导出必须先恢复）。

**文档站 en/zh 成对**
- 新建 `apps/docs/content/{en,zh}/components/ai/model-selector.mdx`：**以 `bd9ae76^` 的页面为骨架重写**，把弹层描述换成原生 `<select>`：受控/非受控 `value` / `defaultValue`（默认第一个模型）、`onChange(id)`、`disabled` 选项可见不可选、可访问名 `Select model` 可被宿主 `label` / `aria-labelledby` / `aria-label` 覆盖、`DEFAULT_MODELS` 是中性示例数据、三个兼容 props 被接受但不影响布局。保留安装命令、标题 id、预览组件引用与双语一一对应。
- `apps/docs/content/{en,zh}/components/ai/meta.json`：只在 `pages` 里加回 `"model-selector"`（顺序必须与 manifest 一致）。
- `apps/docs/content/{en,zh}/components/props/ai.ts`：补 `PROPS.ModelSelector`，但**按源码重写**：`models` 类型 `AIModelOption[]`、默认 `DEFAULT_MODELS`、选项只有 `{ id, name, disabled? }`；`value` / `defaultValue` / `onChange`；`align` / `compact` / `itemLayout` 不写 `default`（源码解构无默认值，`props-sources.test.tsx` 会核对），描述为「为兼容保留、被忽略」。en/zh 的 name、type、default、required 必须完全一致，只有 description 用各自语言。
- `apps/docs/lib/page-manifest.ts`：加回 `page('ModelSelector', 'ai')`，`// AI (5)` → `// AI (6)`；`apps/docs/lib/home-copy.ts` 的 `AI` 数组加回 `'ModelSelector'`（其余改写过的字符串保持）。
- `apps/docs/content/{en,zh}/blocks/chat-page.mdx`：加回 ModelSelector 的说明与 `https://rodson.github.io/motet-ui/r/model-selector.json` 安装行；其余 `process-timeline` / `code-block` 等新 API 内容不动。
- 计数同步：`README.md` / `README.zh-CN.md` 的 AI 列表与「31 components — 16 foundation, 5 AI, 10 console」→ 32 / 6 AI；`apps/docs/content/{en,zh}/index.mdx` 的组说明与 AI 组件列表；`apps/docs/content/{en,zh}/getting-started.mdx` 的 `motet-ui/ai` 行与「45 items」→ 46；`AGENTS.md`（31→32、5 AI→6 AI、45→46 registry items）；`skills/motet/SKILL.md`；`apps/docs/public/llms.txt`（45→46）。`SECURITY.md` 那次改动属于 `renderStepDetail` 措辞，与本任务无关，不动。
- **预览与文档测试（要重写而非照搬）**：`apps/docs/components/previews/ai.tsx` 补回 `ModelSelectorDemo` / `ModelSelectorVariants`（可参照 `bd9ae76^` 370–420 行的 `ZH_MODEL_TEXT` / `useModels`，但断言和文案改成原生 select 语义），`apps/docs/tests/ai-previews.test.tsx` 补回 `describe('ModelSelector')` 并改成 `combobox` + `option[disabled]` 断言（旧版断言 `listbox` / "3 available" / 316px 菜单，必然失败）。`apps/docs/tests/content-coverage.test.tsx`：`RULINGS_INVENTORY.ai` 加 `'ModelSelector'`，`NOT_PAGES` 加回 `DEFAULT_MODELS: 'a constant, documented on ModelSelector'`，`expect(COMPONENT_PAGES).toHaveLength(31)` → 32；其 `no strays` 与 `the final contract` 用例会要求 en/zh 两个 MDX 都存在。`apps/docs/tests/props-sources.test.tsx` 不用改（数据驱动），但要求 `PROPS` 的 key 与 AI manifest 完全相等、en/zh 形状相同。
- 不恢复 `apps/docs/components/blocks/chat-page.tsx`、`components/home/chat-demo.tsx`、`components/home/component-groups.tsx`、`tests/home.test.tsx`、`tests/blocks.test.tsx`、`tests/home-locale.test.tsx` 的**父版本**——它们会带回 `reasoning` / `tool` / `sources` parts、`InlineCitation`、`CommandPalette` 等已删除能力，与当前 demo 的 `text | process` 模型冲突。其中 block 组件与 `blocks.test.tsx` 按下节做选择性修改。

**文档站 demo 与「宿主自绘」措辞（已选定甲）**
- `apps/docs/components/blocks/chat-page.tsx`：把 `toolbar` 里宿主自绘的 `<select>` 换成 `<ModelSelector models={MODELS.map((name) => ({ id: name, name }))} value={model} onChange={setModel} />`，保留外层 `<label>` + sr-only `Model`（这样可访问名与父元素结构断言不变），删掉「No model picker ships with the library」注释；`MODELS` 仍是那 3 个名字，`Atlas Deep` 仍是首项。其余 `text | process` part、CodeBlock、streaming 逻辑不动。
- `apps/docs/tests/blocks.test.tsx`：`combobox` / `tagName === 'SELECT'` / 无 `aria-haspopup` / 3 个 option / 首项 `Atlas Deep` / `picker.parentElement!.parentElement` 与 chip 同行 / `fireEvent.change` 切到 `Atlas Fast` 这些断言原则上都成立，只在 DOM 形状确有差异处调整；用例名可去掉「native」字样。
- `apps/docs/components/previews/ai.tsx` 的 `PromptComposerDemo` 保留按钮组，作为「`toolbar` 插槽由宿主放自己的控件」的示例；只改掉那句「No model picker component ships with the library」注释。`ai-previews.test.tsx` 的 `hosts a host-owned toolbar and keeps the mode chips working` 用例因此不用改。
- `apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx` 里「a model picker or any other control of yours」的说法仍成立，可各补一句指向 `model-selector` 页面（双语成对），不改其它内容。

**Registry 与 changeset**
- `registry/build.mjs` 从 `src/index.ts` 顺着 barrel 收集模块，恢复源码 + `ai.ts` 导出后 `pnpm registry:build` 会自动重新生成 `r/model-selector.json` 与 `registry.json` 条目；`apps/docs/scripts/sync-registry.mjs` 由 `--filter docs build` 负责同步，`check-export.mjs` 会在页面宣告了 URL 但 `out/r/` 缺文件时报错。
- `registry/tests/build.test.mjs`：把标题/断言恢复成同时检查 `items['model-selector'].files[0].content` 含 `export const DEFAULT_MODELS`，并把 `expect(files.length).toBeGreaterThanOrEqual(29)` → 30。其余计数 guard（>40 / >30 / >30）不变。
- 删除 `.changeset/remove-model-selector.md`，新增 `.changeset/restore-model-selector.md`（`'motet-ui': minor`），从消费者角度写：`ModelSelector` 与 `DEFAULT_MODELS` 重新从 `motet-ui` / `motet-ui/ai` 导出，原生 `<select>`，`{ id, name, disabled? }`，旧的三个布局 props 仅兼容。两个互相矛盾的 changeset 不能同时留在同一版本里。历史 CHANGELOG 里的旧条目是记录，不动。

### app 侧（`/Users/rodson/rodson/motet-chat`）

- `components/chat.tsx`：import 加回 `ModelSelector`，移除 `ModelPicker` 的 import；把 `modelControl` 换回 `6f5b16c^` 的形状——`availability?.available.length === 0` 时仍是那个禁用的「未配置模型」按钮，否则 `<ModelSelector models={MODELS.map((item) => ({ ...item, disabled: !isModelEnabled(item.id, availability?.available ?? null) }))} value={model} onChange={...} disabled={availability === null} itemLayout="name-only" compact />`，`onChange` 继续 `setModel` + `clampWebMode(..., webSearchAllowed(...))`。`disabled` 由 `SelectHTMLAttributes` 透传，用来保留现有加载态门控：否则 `/api/models` 返回前会是一个可聚焦但空白、七项全灰的 select。`toolbar` 里的 `ModeChips` + `modelControl` 排布不动。
- 删除 `components/model-picker.tsx` 与 `components/model-picker.test.tsx`。`lib/models.ts` 不需要恢复 `AIModelOption` import：映射出来的对象结构满足 `AIModelOption[]`，多出的 `provider` / `keyEnv` 是结构兼容的。
- `components/chat.test.tsx`：把 `button` + `aria-disabled` 的 `Select` 语义改成原生 select 语义——`getByRole('combobox')` 且 `document.querySelector('.motet-chat-composer')` 包含它；`getAllByRole('option')` 7 项、第一项 `DeepSeek Flash`、后 6 项 `disabled`（只有 1 个可用模型），不再有「1 available」文案；「turns Search off when a non-DeepSeek model is selected」用 `user.selectOptions(combobox, 'kimi-k3')`，断言 `combobox` 的 `toHaveValue('kimi-k3')`、`Search` 的 `aria-pressed` 为 `'false'`，并保留 `sendMessage` 的 `{ model: 'kimi-k3', web: false }` 断言。其余原有用例（两个 chip、删除对话框、Escape）不动，另把 `model-picker.test.tsx` 的两个门控用例搬进来：`available === null` 时 `combobox` 禁用（用延迟/不返回 `/api/models` 的 fetchMock 实现），`available === []` 时显示禁用的「未配置模型」按钮且没有 `combobox`。
- 文档：两份 README 的「motet-ui 怎么接进来的」「宿主实现 + 尚存缺口」等段落把「宿主用 `Select` 自绘模型选择器、`SelectOption.disabled` 由此而来」改成「工具栏用库 `ModelSelector` +宿主 `MODELS` 注册表」；`CLAUDE.md` 同步架构段、`修改 ../motet-ui 的闭环` 段与「当前本地库方向」段中关于 `ModelSelector` 被删除的表述。`package.test.ts` 的断言不涉及选择器，无需改。

## Builder 检查后定下的细节（实施者按此执行）

- **文档站 demo 跟随恢复（选定甲）**：按上一节改 `blocks/chat-page.tsx` 与其测试，并改掉两处「库不带模型选择器」的说法；`PromptComposerDemo` 的按钮组保留，仍是 `toolbar` 插槽示例。这样 shadcn 安装行、Code 页签与组件页三者一致。
- **app 保留加载态门控**：`modelControl` 传 `disabled={availability === null}`，两个门控用例搬进 `chat.test.tsx`。这是相对 `6f5b16c^` 形状的唯一有意增量，目的是不降低现有可访问性与测试覆盖。
- **不改无关文件**：`SECURITY.md`（`renderStepDetail` 措辞）、历史 CHANGELOG、已有 spec/plan 文档、`SelectOption.disabled` 的实现与测试、`origin/changeset-release/main` 版本 PR，全部保持原样。
- **不提交**：两个仓库都只在各自工作区留下改动，用户自行决定何时提交与如何处理版本 PR。

## 留给实施者的判断

- 文档页与预览的具体措辞（英文页面英文、中文页面中文），只要与原生 select 的真实行为、`props-sources.test.tsx` 的核对规则和双语对照规则一致即可。
- 原生 `<select>` 放进工具栏时的宽度/间距：用宿主 `className` 或现有 toolbar 容器约束，不改库组件内部 DOM 与样式。
- `apps/docs/tests/ai-previews.test.tsx` 的 ModelSelector 段可以比父版本更精简，但必须覆盖受控选择、`disabled` 选项与默认数据。

## 验证顺序

1. 库侧改完后 `pnpm --filter motet-ui test`，再按 `CONTRIBUTING.md` 顺序：`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm --filter motet-ui test:packaging`、`pnpm --filter motet-ui build`、`pnpm registry:build`、`pnpm --filter docs build`（其中含 `sync-registry.mjs` 与 `check-export.mjs`）。任何失败按具体输出修，不改无关文件。
2. 库 `dist/` 重建后 app 侧跑 `pnpm test`、`pnpm typecheck`、`pnpm build`（app 依赖不变，不需要 `pnpm install`）。
3. 两仓库都不提交；`git -C ../motet-ui status --short` 与 `git status --short` 用于核对改动范围，历史 spec / plan 文档作为记录保留，不改写。
4. **需要用户自己处理的对外状态**：`origin/changeset-release/main`（`de6678f Version Packages`）已把「0.6.0 删除 ModelSelector」写进 changelog 并删掉删除用的 changeset。本任务不碰这个版本 PR；恢复落地后由用户决定关闭或更新它，避免发布出去的版本说明与实际不符。
