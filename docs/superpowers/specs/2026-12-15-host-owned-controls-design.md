# 2026-12-15 — 宿主拥有控件 + 采用库新能力

## 意图与为什么

`motet-chat` 是 `motet-ui` 的真实消费者与完备性验证场。本地库（0.5.0 开发线）刚完成一轮精简：`ModelSelector`、`SourceCitations` 等组件被删除，`ChatMessagePart` 收缩成 `text | process`，`disabledModes` / `visibleModes` 取消，`ChatMessage` 的 assistant 文本改为内置 Markdown，并新增 `useStickyScroll` 与 `motet-ui/ai-sdk` 适配器。库未提交的 `.changeset/remove-model-selector.md` 明确写下方向：模型选择器由宿主用 `Select` 接自己的模型列表，宿主拥有控件与内容。

目标：让 app 编译、测试、构建重新通过，并**顺着这个方向**把宿主该拥有的控件接好，同时采用库新增的 `useStickyScroll` 与内置 Markdown 以删掉宿主重复实现。上一轮列出的缺口按「宿主实现」或「补一个通用库 prop」解决，而不是把删掉的组件加回库。

## 目标 / 非目标 / 反目标

- 目标：恢复编译；宿主自绘模型选择器、引用列表、可禁用的模式 chip；恢复过程块步数与头像；采用 sticky scroll 与内置 Markdown；删掉宿主 Markdown renderer 及其依赖；库侧补一个通用 `SelectOption.disabled`；同步测试、两份 README、CLAUDE.md。
- 非目标：改服务端/API 行为；改主题与会话存储；用 `motet-ui/ai-sdk` 的通用适配器替换 app 的 `toMotetParts`；改动库已未提交的重构内容。
- 反目标：在 app 里用脆弱 CSS/内部 DOM 选择器绕过库；把 app 的模型、provider、路由逻辑塞进库；悄悄丢掉联网引用或让 `web` 在不可用模型上生效。

## 约束

- `../motet-ui` 工作区有大量未提交改动（删除 `ModelSelector`、文档更新、`.changeset/remove-model-selector.md`）。只做**增量**修改，不回滚、不覆盖、不提交。
- 库 `exports` 指向 gitignored `dist/`；改库源码必须 `pnpm --filter motet-ui build`，app 才会看到。
- 库约定：模块带 `'use client'`，颜色只用 `--mt-*` token，样式作用域 `.motet`，新公开 prop 要有测试与文档，user-facing 改动写 changeset。
- app 侧 `package.test.ts` 约束两份 README 与 `.env.example` / `package.json` 的 engines、key、base URL 描述一致；删依赖后要跑 `pnpm install` 更新 lockfile，但 `pnpm-workspace.yaml` 的 `overrides` 与 `minimumReleaseAgeExclude` 不能动。
- 不提交任何仓库。

## 考虑过的做法

1. **A（选定）完整宿主化 + 一处通用库补丁**：库 `Select` 补 `SelectOption.disabled`，app 用 `Select` 做选择器、自绘引用与模式 chip、恢复步数/头像，并采用两项新能力。符合仓库「宿主侧绕路 → 通用库 API」闭环；代价是跨两个仓库、要重建库并跑库侧检查。
2. B 纯宿主侧：模型选择器用原生 `<select>`，零库改动；代价是丢掉 `Select` 的浮层与键盘体验，且没有验证库 `Select` 的通用能力。
3. C 最小改动：只修编译 + 采用两项新能力；缺口继续记着。改动最小但 chip 仍点了没效果、引用仍不显示。
4. 回补被删的 `disabledModes` / sources part / `ModelSelector`：与库当前未提交的重构和精简方向正面冲突，排除。

## 已经定下的 how

**库侧（`/Users/rodson/rodsoncode/motet-ui`）**

- `packages/motet-ui/src/components/console/select.tsx`：`SelectOption` 加 `disabled?: boolean`。渲染时给该项 `aria-disabled`，视觉变弱且不进入高亮/悬停；点击、Enter/Space、ArrowUp/Down、Home/End、鼠标 hover 都跳过禁用项；初始 `activeIndex` 落在第一个可用项；`choose()` 拒绝禁用项。
- 测试加在 `packages/motet-ui/tests/console/console-a.test.tsx` 的 `describe('Select')`：禁用项可见但不可点、键盘跳过、`aria-disabled`、首个可用项高亮、全部禁用时无高亮。
- 文档：`apps/docs/content/{en,zh}/components/props/console.ts` 的 `options` 描述补 `disabled?`；如存在 `components/console/select.mdx` 也补一句。新增 `.changeset/select-disabled-option.md`（minor）。
- 重建 `pnpm --filter motet-ui build`，再跑 `pnpm --filter motet-ui test`、`pnpm typecheck`、`pnpm lint`；按 CONTRIBUTING.md 顺序补跑 `pnpm --filter motet-ui test:packaging`、`pnpm registry:build`、`pnpm --filter docs build`。

**app 侧（`/Users/rodson/rodsoncode/motet-chat`）**

- `components/model-picker.tsx`（新）：用库 `Select`，`options` 由 `MODELS` 映射成 `{ value, label, disabled: !isModelEnabled(id, available) }`，`value` / `onChange` 接原来的 `setModel` 与 `clampWebMode`；`available.length === 0` 时仍显示「未配置模型」按钮。宽度与工具栏排布由宿主 `className` 处理。
- `components/mode-chips.tsx`（新）：`PromptComposer` 不再传 `modes` / `onModesChange`（不给就不渲染内置 chip），改由 `toolbar` 传入宿主 chip。用库 `Button`（`size="sm"` `pill`）或等价 `--mt-*` 样式，`aria-pressed` 表达 `think` / `web`，`web` 不可用时带 `disabled`；`clampWebMode` 继续做状态兜底。
- `components/message-citations.tsx`（新）：从 `UIMessage.parts` 的 `source-url` 收集 `sourceId` / `title` / `url`，去重后渲染链接列表，接在 assistant 的 `<ChatMessage>` 后面；外部链接 `target="_blank"` + `rel="noreferrer noopener"`，只用 `--mt-*` token。`sendSources: true` 保留，`app/api/chat/route.ts` 的注释改成「宿主渲染引用」。
- `components/chat.tsx`：`avatar={<MotetChatMark size={18} />}`；`processLabels.formatDone` 用 `durationSeconds` 与 `stepCount` 恢复 `Worked for …s · N steps`（无耗时时 `Done · N steps`）；采用 `useStickyScroll<HTMLDivElement>()`，把 `ref` 挂到现有滚动容器，`useLayoutEffect(() => follow(), [messages, status, error, follow])` 替掉手写 `useEffect(… scrollTop …)`，`send()` 与恢复会话后 `follow(true)`。
- 内置 Markdown：去掉 `renderText` / `renderStepDetail`；删除 `components/markdown.tsx` 与 `components/markdown.test.tsx`、`react-markdown` / `remark-gfm` / `@tailwindcss/typography` 依赖、`app/globals.css` 的 `@plugin` 与 `.motet .markdown*` 规则（保留 `.motet-chat-welcome`）。思考步骤正文由 `ProcessTimeline` 以 `whitespace-pre-line` 纯文本渲染；链接不再自动开新标签；`<img>` 被库丢弃；围栏代码块仍交给库 `CodeBlock`。
- 测试：`components/chat.test.tsx` 改为 `Select`/宿主 chip 的可访问性查询（禁用 chip、禁用选项、选择切换后 `web: false`）；新增 `message-citations` 的渲染测试；`lib/*` 测试保持，`lib/chat.test.ts` 继续断言 `source-url` 不进入 `ChatMessagePart[]`；`package.test.ts` 无需改断言。
- 文档：两份 README 的「Library gaps」改写为「宿主实现 + 尚存缺口」，更新 motet-ui 接线、流式链路、Markdown、模型选择器、滚动与依赖描述；CLAUDE.md 同步架构段与当前缺口段。

## Builder 检查后定下的细节（实施者按此执行）

这些都是实施者可以自行决定的细节，已定稿，无需再问：

- **选择器的可访问名**：`Select` 的触发器是 `<button aria-haspopup="listbox">`，`...props` 落在外层 `<div>`，`placeholder` 命名的是展开后的 listbox。用 `placeholder="Select model"`，不加可见的 `label`（那会在工具栏里多出一行）；触发器读到的是当前选中模型名。测试按 `getByRole('button', { name: /DeepSeek Flash/ })` 之类查询，展开后用 `getByRole('option')`；原测试里的 `combobox` / `selectOptions` 语义作废。
- **引用列表的位置与时机**：`ChatMessage` 没有额外内容插槽，引用作为 `messages.map` 里的兄弟节点渲染，宿主自带一个「Sources」标题与链接列表，用 `--mt-*` token，全宽、不缩进、不靠库内部 DOM 对齐。`source-url` 一到就显示（增量），无需等流结束。`sendSources: true` 保留。
- **禁用项的键盘与初始焦点**：库补丁加一个「第一个可用项下标」helper，供 `openMenu()`、ArrowUp/Down、Home/End、鼠标 hover 与 `choose()` 共用；`aria-activedescendant` 与 `scrollOptionIntoView` 只在有可用项时指向它。全部禁用时 `activeIndex` 为 -1，菜单仍可打开但没有任何高亮/可选中项。app 在 `availability === null`（加载中）时给 `Select` 传 `disabled`，避免出现「七项全灰」的菜单。
- **引用数据规则**：去重键 `sourceId ?? url`；`title` 缺失时显示 `url`；只渲染 `http(s)` 的 `href`（其他一律跳过）；DeepSeek 的 `#ws_call_id=…` 片段只在展示/去重时剥掉，用引用组件自己的小 helper，不动 `lib/chat.ts` 里的私有 `cleanUrl()`。外部链接 `target="_blank"` + `rel="noreferrer noopener"`。

## 留给实施者的判断

- `Select` 触发器是 `h-10 w-full`，放进工具栏时用宿主 `className` 约束宽度；不要改库内部 DOM。
- 宿主 chip 的具体图标/文案沿用库原来的 "Think" / "Search"，保证已有测试语义可复用。
- 引用列表的文案与英文/中文表现按 app 现有风格（界面英文、错误提示中文）处理。
- 若库侧 CI 步骤因既有未提交重构而失败，报告失败与原因，不要擅自改那些文件来「修绿」。

## 验证

app：`pnpm install`、`pnpm typecheck`、`pnpm test`、`pnpm build`。
库：`pnpm --filter motet-ui build` 后 `pnpm --filter motet-ui test`、`pnpm typecheck`、`pnpm lint`，以及上文 CI 顺序里的补跑命令。
最后 `git status --short` 核对两个仓库的改动清单，确认未提交、未覆盖既有未提交改动。
