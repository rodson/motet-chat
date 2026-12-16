# 2026-12-16 — 恢复 popover 版 ModelSelector（方案 2）

## 意图与为什么

上一轮按「恢复 `ModelSelector`」把 `bd9ae76^` 的**原生 `<select>`** 版加回库，并让 `motet-chat` 的 `modelControl` 换回用它。实际运行后，展开的菜单是 macOS 自己画的浅灰列表（勾选、灰色禁用项、不吃 `--mt-*` 主题），与深色 `obsidian` 界面不一致。用户选择方案 2：在库里恢复 `eff2f2d` 之前的 **portalled 弹层版** `ModelSelector`，让模型选择器重新是主题化的深色浮层；app 继续用库的 `ModelSelector`，不回到宿主自绘 `ModelPicker`。

要恢复的是 `af6535e`（`feat(ai): let hosts shape the composer and model picker`，即 0.3.0 引入的版本）里的组件，它与已发布 tag `motet-ui@0.5.0`（`281d4b9`）里的 `model-selector.tsx`、组件测试、en/zh 组件页**完全一致**。注意 `eff2f2d^` 实际是 `90de133`（「collapse ChatMessage parts and remove six components」），不要用它当版本号写进命令。

## 目标 / 非目标 / 反目标

- 目标：库的公开 `ModelSelector` 变回 portalled listbox 弹层（pill 按钮 + `aria-haspopup`、portal 到 body、主题随按钮的 `.motet` 祖先、`usePaintLayer` 层级、键盘导航跳过禁用项、"N available" 计数、详细/name-only 两种行布局、富 `AIModelOption`）；app 工具栏仍用库组件，未配 key 的模型「可见但不可选」、加载中禁用、无可用模型显示「未配置模型」；测试、双语文档/props、预览、block demo、changeset、README/CLAUDE.md 与实际行为一致；库侧 CI 顺序与 app `test`/`typecheck`/`build` 通过。
- 非目标：改服务端/API、主题、会话存储、`toMotetParts`；改动 `pnpm-workspace.yaml` 的 `overrides` / `minimumReleaseAgeExclude` 与 `^0.2.0` 声明；撤销 `SelectOption.disabled`、内置 Markdown、`useStickyScroll`、`ModeChips`、`MessageCitations`；改动 32 组件 / 46 registry 计数、manifest、meta、home-copy、install.ts 与 registry 生成器；处理 `origin/changeset-release/main` 版本 PR。
- 反目标：整体 revert `eff2f2d` 或照搬 `af6535e` / 0.5.0 的文档树——那会带回 7 个已删组件、旧的 8 类 `ChatMessagePart` 联合、`visibleModes` / `disabledModes`、deepSearch 模式和 38 页 manifest，必然打挂 `content-coverage`、`props-sources`、预览/block 测试与文档站构建；用 CSS 去画系统原生 `<select>` 弹层；把 app 的模型、provider、key 逻辑塞进库。

## 约束

- 两个仓库都**不提交**：`motet-ui`（`main`）与 `motet-chat`（`dev`）目前都有上一轮的完整未提交改动；本任务在其之上做**增量替换**，不回滚、不覆盖、不重置工作树。仓库里有未跟踪的 spec/plan 文档是记录，保留。
- 库 `exports` 指向 gitignored `dist/`；改库源码后必须 `pnpm --filter motet-ui build`，app 才看得到。文档站 vitest 用 alias 指向库源码；`--filter docs build` 会自行 prebuild、跑 `registry:build` / `sync-registry.mjs` / `check-export.mjs`。
- 弹层版的所有依赖当前都在：`src/lib/{utils,scroll-into-view,portal,position,use-controllable-state,use-escape,use-paint-layer,use-outside-click}.ts(x)`、`src/components/foundation/badge.tsx`、`lucide-react` 与 `lib/position.ts` 的 `@floating-ui/react-dom`。console `Select` 仍用同一套 helper，所以 `registry/build.mjs` / `transforms.mjs` / `compile.test.mjs` / `build.test.mjs` 都不用改，只需 `pnpm registry:build` 重新生成 `r/model-selector.json`（会带 portal/position 等 registryDependencies）。
- 弹层版 API（`af6535e`）：`forwardRef<HTMLButtonElement, ModelSelectorProps>`；`AIModelOption = { id, name, description?, family?, tag?, contextWindow?, latency?, icon?: 'reasoning'|'fast'|'flagship'|'compute', disabled? }`；`DEFAULT_MODELS` 4 个富示例中立模型；`ModelSelectorProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'value'|'defaultValue'|'onChange'>` 加 `models?`、`value?`、`defaultValue?`、`onChange?`、`align?: 'left'|'right'`（默认 `'left'`）、`compact?: boolean`（默认 `false`）、`itemLayout?: 'detailed'|'name-only'`（默认 `'detailed'`）。`disabled` 由 button 属性继承，只禁用触发器。
- 语义变化（app 必须接受）：没有 `role="combobox"` / `<SELECT>` / 原生 `<option disabled>` / `name` 表单提交 / 宿主 `<label htmlFor>` / 缺省 `aria-label="Select model"`；按钮可访问名是其内容（模型名）；禁用项是 `aria-disabled="true"` 的 `role="option"`，只在 portal 打开时存在；`align` / `compact` / `itemLayout` 重新生效（316px detailed、240px name-only）；`models[selectedIndex >= 0 ? selectedIndex : 0]` 在 `value` 匹配不到时显示第一项，即使它是禁用项——app 加载态 `disabled` 的触发器会显示 `DeepSeek Flash`，这是已知的显示差异，不为此改库源码。
- 库约定：模块带 `'use client'`，颜色只用 `--mt-*` token，双语文档 en/zh 页面/标题 id/预览/props 一一对应；`PROPS.ModelSelector` 的 name/type/default/required 由 `props-sources.test.tsx` 按源码解构默认值与接口核对（`models = DEFAULT_MODELS`、`align = 'left'`、`compact = false`、`itemLayout = 'detailed'`）；registry 生成物绝不手改。
- app 侧 `package.test.ts` 约束两份 README 与 `.env.example` / `package.json` 的 engines、六个 provider key、三个 base URL 一致；依赖不变，不跑 `pnpm install`。

## 考虑过的做法

1. **A（选定）选择性换回弹层版**：从 `af6535e`（等价于 `motet-ui@0.5.0`）取回组件源码与组件测试，把上一轮为原生 select 写的文档页、props、预览、block、README、changeset 逐处改回弹层语义，app 测试与文档同步，重建库与 registry 后跑完整 CI。代价是跨两仓库约 25 个文件，但库的三处入口与精简后的 API 保持一致。
2. B 用库 `Select` 自绘宿主 picker（方案 1，回到上一版 `ModelPicker`）：改动更小，但库又不再拥有选择器，与「恢复 ModelSelector」的目标相反。排除。
3. C 保留原生 select 只调收起态胶囊：系统弹层不吃 CSS，无法解决截图里的浅灰菜单。排除。
4. D 整体 revert `eff2f2d` 或照搬 0.5.0 文档树：会把已删除组件与旧 part 模型带回来，打挂文档站与测试。排除。

## 已经定下的 how

### 库侧（`/Users/rodson/rodson/motet-ui`）

**源码与组件测试**
- 用 `git show af6535e:packages/motet-ui/src/components/ai/model-selector.tsx > packages/motet-ui/src/components/ai/model-selector.tsx` 覆盖当前原生 select 源码（379 行弹层版）。`src/ai.ts` 的两行导出保持不变（`export { ModelSelector, DEFAULT_MODELS } …` / `export type { ModelSelectorProps, AIModelOption } …`）；`src/index.ts`、package `exports`、tsup config 不动。
- `packages/motet-ui/tests/ai/model-selector.test.tsx` 用 `git show af6535e:<同路径>` 覆盖（18 个弹层用例：aria-haspopup/expanded、箭头/Home/End + `aria-activedescendant`、Enter 选中并回焦、点击选中、受控、onClick/preventDefault、Escape/外部点击、portal 主题与层级、富 `DEFAULT_MODELS`、禁用项跳过、"2 available" count、长列表滚动、name-only 布局与键盘、axe）。
- `tests/responsive-classes.test.tsx`：把 `it('ModelSelector has no responsive utility classes', …)` 换回 `af6535e` 的 `it('ModelSelector tag')`（渲染带 `description`/`tag` 的选项，断言 `.motet-reveal-inline-flex`），导入保持 `@/components/ai/model-selector`。
- `tests/ssr-smoke.test.tsx` 保持现状（期望挂载清单含 `ModelSelector`、其余 8 个已删组件仍不存在）：弹层版 portal 只在打开时挂，SSR 不受影响。
- `tests/console/paint-order.test.tsx`：可从 `af6535e` 取回 `it('paints a ModelSelector menu above the backdrop')`（`eff2f2d` 删掉的用例），作为弹层层级能力的回归；其余用例不动。

**双语文档与 props**
- `apps/docs/content/{en,zh}/components/ai/model-selector.mdx`：用 `af6535e` 的页面覆盖当前原生 select 版（标题 id 序列 `preview, usage, variants, install, props, accessibility, notes` 与当前一致，不影响 heading-id 对照）；内容描述 `<button>` 属性、富选项字段、`icon` 取值、`compact` / `align` / `itemLayout`、316/240px portal 菜单、固定英文 "Select model" / "N available"、无焦点陷阱。
- `apps/docs/content/{en,zh}/components/props/ai.ts`：**只**替换 `PROPS.ModelSelector` 的 7 行（`models` 默认 `DEFAULT_MODELS` 且选项是富 `AIModelOption`、`value`、`defaultValue`、`onChange`、`align` 默认 `'left'`、`compact` 默认 `'false'`、`itemLayout` 默认 `'detailed'`，描述各自语言），取 `af6535e` 对应块。不要整文件恢复——父版本还文档化了 7 个已删组件、`renderData`、`onVoteChange`、`visibleModes` 等，`props-sources` 会失败。
- `README.md:106` / `README.zh-CN.md:106` 的 AI 组件列表里 `ModelSelector` 描述改回弹层版措辞（结合 `af6535e` 的行与现有文案）；`apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx:66` 把「一个可以放在这里的原生 select」改成弹层版说法；`apps/docs/content/{en,zh}/blocks/chat-page.mdx` 中「宿主用 `<label>` 包住 `ModelSelector`」及安装行相关规定按实际 demo 调整（安装行保留）。
- 不动：`page-manifest.ts`（`// AI (6)`）、`{en,zh}/components/ai/meta.json`、`home-copy.ts`、`install.ts`、`content-coverage.test.tsx`（32 页、`RULINGS_INVENTORY` 6 个 AI、`NOT_PAGES.DEFAULT_MODELS`）、`AGENTS.md` / `skills/motet/SKILL.md` / `llms.txt` 的 32 组件 / 46 registry 计数、README 的 `<summary>All 32 components…`、npm 包 README、`index.mdx` / `getting-started.mdx` 的组件名列表。

**预览、block demo 与文档测试**
- `apps/docs/components/previews/ai.tsx`：只替换 ModelSelector 段——恢复 `ZH_MODEL_TEXT`（4 条中文描述）、`useModels(): AIModelOption[]`、`ModelSelectorDemo`（`data-testid="model-value"`）与 `ModelSelectorVariants`（3 个按钮：`compact`、`align="right"`、自定义列表）；import 段补 `ModelSelector` / `DEFAULT_MODELS` / `type AIModelOption`，去掉为原生版写的 `compact`/`align` 注释口径。`PromptComposerDemo` 的按钮组与其注释保持现状。
- `apps/docs/tests/ai-previews.test.tsx`：把当前 4 个原生 select 用例换成 `af6535e` 的 3 个 `describe('ModelSelector')` 用例（鼠标切换并关闭、键盘 + Escape、3 个 variant 触发器展开 listbox）。
- `apps/docs/components/blocks/chat-page.tsx`：把 `useId` + `<label htmlFor>` + `<ModelSelector id=… models={string[] 映射}>` 换回弹层版用法（在 `toolbar` 里传 `<ModelSelector models={MODELS} value={model} onChange={setModel} align="right" compact />`，`MODELS` 需要改成 `AIModelOption[]` 或保持字符串数组并映射成富选项），删掉 `useId`；保留 `text | process` parts、CodeBlock、streaming、chips 与当前 `PromptComposer` API。`apps/docs/tests/blocks.test.tsx` 的 4 个 chat-page 用例改回弹层语义（`aria-haspopup`、`role="option"` 点击、"N available"，不要 `combobox` / `fireEvent.change` / `LABEL` parent），其余 trimmed-API 断言不动。

**Registry 与 changeset**
- 只跑 `pnpm registry:build`（`--filter docs build` 会自己再跑并同步）；生成的 `r/model-selector.json` 会带 `dependencies: ['lucide-react']` 与 portal/position/badge 等 registryDependencies。`registry/tests/build.test.mjs` 里新加的 `keeps DEFAULT_MODELS inside its component file` 与 `>=30` cn-files 断言继续成立，不编辑。
- **删除** `.changeset/restore-model-selector.md`（它声称「变成原生 select、删掉富字段、三个布局 props 被忽略」，相对已发布 0.5.0 全是错的：0.5.0 本来就是弹层版）。把其中第三条「AI-group trim」内容单独写进 `.changeset/ai-group-trim.md`（`'motet-ui': minor`）：7 个组件被删、`ChatMessagePart` 收缩为 `'text' | 'process'`、`PromptComposer` 不再有 `visibleModes` / `disabledModes`。其余 changeset（`markdown-default` / `process-duration-label` / `select-disabled-option` / `sticky-scroll-hook`）不动；不要恢复 `remove-model-selector.md` 的删除声明。
- 相对 0.5.0，ModelSelector 本身**没有变化**，发布说明不应提到它。

### app 侧（`/Users/rodson/rodson/motet-chat`）

- `components/chat.tsx` 的 `modelControl` 保持上一轮的形状（`models={MODELS.map(... disabled)}` / `value` / `onChange` / `disabled={availability === null}` / `itemLayout="name-only"` / `compact`）：这些 prop 弹层版都接受，`provider` / `keyEnv` 额外字段结构兼容，`disabled` 落到触发按钮。`lib/models.ts`、`ModeChips`、`MessageCitations`、`useStickyScroll` 等不动。
- `components/chat.test.tsx` 改回弹层语义，参照 `6f5b16c^` 的查询方式但保留当前宿主 chip 用例：`getByRole('button', { name: /DeepSeek Flash/ })` 作触发器、展开后 `findAllByRole('option')` 7 项、后 6 项 `aria-disabled="true"`、可见 "1 available" 计数；加载态断言 `findByRole('button', { name: /DeepSeek Flash/ })` 为 `toBeDisabled()`；无可用模型用例断言「未配置模型」按钮且没有 `aria-haspopup="listbox"` 的触发器；切换模型用 `user.click(trigger)` + `user.click(screen.getByRole('option', { name: /Kimi K3/ }))`，断言触发器名变为 `Kimi K3` 与 `sendMessage` 的 `{ model: 'kimi-k3', web: false }`。
- `components/chat-scroll.test.tsx:57` 把 `findByRole('combobox')).toHaveValue('deepseek-flash')` 换回等待弹层触发器（`findByRole('button', { name: /DeepSeek Flash/ })` 或用 `waitFor` 断言，避免只检查一次）。
- 两份 README 的 `How motet-ui is wired in` / `motet-ui 怎么接进来的`、`Host-owned controls and remaining gaps` / `宿主拥有的控件与尚存缺口` 与 `CLAUDE.md` 架构段/闭环段/「当前本地库方向」段：把「原生 `<select>`」「`{ id, name, disabled }`」「描述行/图标/N available 已不存在」「`itemLayout` / `compact` 被忽略」改成弹层版事实（富选项字段可用、`itemLayout="name-only"` 生效、portal 菜单走 `translate` 修复、禁用项用 `aria-disabled`、计数回来）；保留 `^0.2.0` + link 本地构建、rebuild 提示、以及 `SelectOption.disabled` 是库里的通用能力但 app 不再使用。历史 spec/plan 文档不改。

## 留给实施者的判断

- 文档页与预览的具体措辞（英文页英文、中文页中文），只要与弹层源码、`props-sources` 核对规则、双语对照一致即可。
- block demo 里 `MODELS` 是保留字符串数组再映射，还是改成 `AIModelOption[]`，以让 Code 页签示例最清楚为准；`blocks.test.tsx` 的断言随选择调整。
- 是否把 `paint-order.test.tsx` 的那条历史用例一并恢复（推荐恢复，用来钉住主题化弹层的层级行为）。

## 验证顺序

1. 库侧按 `CONTRIBUTING.md` 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`（含 `check-export.mjs`）。任一失败按输出修，不改无关文件。
2. 库 `dist/` 重建后 app 侧 `pnpm test` → `pnpm typecheck` → `pnpm build`（依赖不变，不跑 `pnpm install`）。
3. 两仓库 `git status --short` 只应包含本任务与上一轮涉及的文件，没有提交；不改写历史 spec/plan 文档。
4. **需要用户自己处理的对外状态**：`origin/changeset-release/main` 的 0.6.0 版本 PR 仍写着「删除 ModelSelector」。本任务不碰它；弹层版落地后由用户决定关闭或更新，避免发布说明与实际不符。
