# 输入框文件上传（最小接线）设计

**日期：** 2026-12-16
**状态：** 待用户批准（方案 C + 上传控件由库提供）

## 意图与为什么

用户要求「输入框增加文件上传」，并明确目标是**让模型读到文件内容并据此回答**，可选择纯文本、PDF、图片、Word/Excel/PPT 等 Office 文档。

现状：AI SDK 7 的 `sendMessage({ text, files })` 原生支持 `FileList | FileUIPart[]`，`convertToModelMessages` 会把 file part 转成模型 `file` 输入，`originalMessages` 也会把 file part 连同消息存进 SQLite。缺的只有两处：composer 没有选择文件的入口，库 `motet-ui/ai-sdk` 适配器明确跳过 `file` part（`step-start, source, file, data-* ... are not drawn`），`ChatMessagePart` 只有 `text` / `process` / `sources`，所以发出去的文件在气泡里与恢复历史后都看不见。

用户在三个方案里选了 **C：最小接线** —— 优先把 `sendMessage({ files })` 这条链路接通、控制改动面，接受「模型不支持的组合由 provider 报错」「Office 文档通常读不出内容」这两个代价。随后用户追加要求：**回形针上传按钮放到 `motet-ui` 里**。因此 `PromptComposer` 补一组声明式附件 prop，由库渲染按钮、隐藏 input 与附件条，host 只传数据和转换结果；这与 [CLAUDE.md](../../CLAUDE.md) 记录的「宿主侧绕路 → 通用库 API」闭环一致，也与库当前 0.5.0「宿主拥有数据与内容，控件由 `PromptComposer` 声明式渲染」的方向一致。

## 目标 / 非目标 / 反目标

- 目标：输入框能一次选多个上述四类文件并显示待发送附件（可移除）；上传按钮、隐藏 input 与附件条由库 `PromptComposer` 声明式渲染；发送时以原生 file part 一起提交；消息气泡和恢复的历史能显示携带的文件；两仓库测试、文档、类型检查与构建全绿；两份 README 与 `CLAUDE.md` 同步。
- 非目标：`/api/models` 能力表与按模型禁用附件；服务端文本抽取 / OCR；上传端点与文件存储；拖拽/粘贴上传；图片缩略图与文件预览；更改流式链路或 provider/key 逻辑。
- 反目标：用 CSS 选择器或 display:none 绕过库的内部 DOM；用 `toolbar` 在 host 里自绘上传控件或把附件状态拆成库/host 各一半；把抽取出的文本另存一份到 DB；吞掉 provider 的媒体类型错误；破坏现有发送、Enter、Stop、会话切换与历史恢复。

## 约束

- 沿用本仓库惯例：两仓库改动留在工作区，**不提交**；spec/plan 文档作为未跟踪文件放在 `docs/superpowers/{specs,plans}/`。
- 库 `exports` 指向 gitignored `dist/`；改 `src/` 必须 `pnpm --filter motet-ui build`。库模块 `'use client'`、颜色只用 `--mt-*` token；公开类型/prop 变更要 en/zh 双语文档 + 测试 + changeset，然后按 [CLAUDE.md](../../CLAUDE.md) 的 CI 顺序验证。
- `PromptComposer` 的 `canSend = value.trim().length > 0 && canSubmit` 由库决定，**只挂附件没有文字时 Send 与 Enter 不会生效**；方案 C 不改这个语义，因此本轮要求「文件随一段文字一起发送」。
- file part 的 `url` 是 data URL，整条 `UIMessage[]` 以 JSON 存进 `data/chat.db`；需要一个大小/数量上限，否则单个大文件会把历史写爆。
- 六个 provider 对媒体类型的支持不一致（PDF 只有 GPT / Claude / Gemini 明确支持，Office 基本没有原生支持）；不做能力门控时，错误由 `responseOptions.onError` 转成可读提示，属预期行为。
- 两份 README 是行为规格，`package.test.ts` 会校验它们与 `.env.example` / `package.json` 的一致性；改行为时两份一起改。
- 现有 `components/chat.test.tsx` 的 10 个用例与库侧 composer / chat-message / 适配器测试不得回归。

## 考虑过的方案

1. **A（推荐过）：原生 file part + 宿主抽取 + 能力门控** —— 图片/PDF 原生、文本/Office 服务端抽成文本、`/api/models` 给能力表、库补 `attachments` prop 与 file part 渲染。保真且 7 个模型都能用，但要动库 + 服务端 + host + 两份 README，还要引入 Office/PDF 抽取依赖。
2. **B：服务端统一转文本 + 上传端点** —— 所有模型收到同一份文本、不需要能力表，但图片进纯文本模型要 OCR 服务，原生视觉/PDF 版式理解丢失，还要管文件生命周期，等于绕开 AI SDK 的 files 链路。
3. **C：最小接线（用户选择，随后追加「按钮放到 motet-ui」）** —— 库补声明式附件 prop（按钮 + 隐藏 input + 附件条）与 file part 渲染，host 用 `sendMessage({ files })` 接线，不支持的组合让 provider 报错误显示出来。保持最小链路、不做能力门控与抽取，但比原 C 多一组库公开 prop 的文档/测试/changeset 工作，同时消掉 host 自绘控件这一库缺口。

## 设计

**库 `../motet-ui`**

1. `PromptComposer` 增加一组声明式附件 prop（沿用 `modes` / `models` 那种「两者齐备才渲染」的模式）：`attachments?: ComposerAttachment[]`（`id` / `name` / `size?` / `mediaType?`）、`onAttach?: (files: File[]) => void`、`onRemoveAttachment?: (id: string) => void`、可选 `accept?: string`。库自己渲染带 `aria-label` 的回形针按钮、隐藏的 `<input type="file" multiple>`、textarea 上方的附件条（文件名、大小、单独移除），颜色只用 `--mt-*` token，不改内部 DOM 的 CSS 绕路。库不认识 AI SDK、不读文件为 data URL、不定义文件大小上限语义（由 host 在 `onAttach` 里筛）。
2. `ChatMessagePart` 增加 `file` 分支（至少 `mediaType`、`filename`、可选 `url`），`ChatMessage` 的 `renderPart` 渲染一个紧凑附件行：文件图标 + 文件名 + 类型徽标；**不自动加载任意 URL 的图片/内容**（与 `Markdown` 已有的安全策略一致），data URL 图片是否给缩略图由实现者定（本轮倾向不做）。
3. `adapters/ai-sdk/to-motet-parts.ts` 把 `UIMessage` 的 `file` part 映射成 `file` part，保持原有 `text` / `process` / `sources` 的组装与顺序语义不变；`MotetPartRules` 不必新增规则。
4. 补 `tests/ai/prompt-composer.test.tsx`（回形针打开选文件、`onAttach` 上报、附件条与移除）、`tests/ai/chat-message.test.tsx` 与适配器测试（file part 渲染、文件名/类型、非 Web URL 不加载、与 text/sources 共存）；同步 en/zh props 表、composer 文档 demo/prose、part 表与 changeset；按 CI 顺序跑测试并 rebuild `dist/`。

**app `motet-chat`**

1. [components/chat.tsx](../../components/chat.tsx)：给 `PromptComposer` 传 `attachments` / `onAttach` / `onRemoveAttachment` / `accept`（accept 覆盖四类文件的常见 MIME 与扩展名），不再用 `toolbar`。用 `FileReader` 把 `File[]` 转成 `FileUIPart[]` 存成待发送附件状态；超过大小或数量上限时给行内错误提示，不把它塞进请求。
2. `send()` 把 `files` 一并传给 `sendMessage({ text, files }, { body: … })`，成功后清空附件；`newChat()` / `selectChat()` 也清空。
3. `components/chat.test.tsx` 补用例：选文件后出现附件条并带进 `sendMessage` 的参数、移除、发送后清空、超限被拒绝。
4. 两份 README 与 `CLAUDE.md` 补一小节：上传控件由库声明式渲染、附件走 AI SDK 原生 files、库新增 `file` part 渲染、已知限制（无能力门控/抽取、Office 多数模型读不出、data URL 存 DB 的上限）。
5. 收尾 `pnpm test && pnpm typecheck && pnpm build`，并检查两仓库 `git status --short` 范围。

**服务端**：不改。[app/api/chat/route.ts](../../app/api/chat/route.ts) 的 `convertToModelMessages` 与 `toUIMessageStreamResponse({ originalMessages })` 已覆盖 file part。

## 留给实现者的判断（我的默认选择，可在批准时纠正）

- 文字是必填（沿用库 `canSend`），附件只是随消息一起走，不做 files-only 发送。
- 上限默认每文件 10 MB、每轮 5 个；超限提示用现有 `role="alert"` 样式，不新增组件。
- `accept` 具体清单、`ComposerAttachment` 字段名、回形针按钮与附件行的视觉细节由实现者按库现有风格定；不引入新依赖。
- 附件条整块归库（按钮 + input + chips + 移除），host 不做半套自绘；`toolbar` 保留为库给其他消费者的逃生口，本 app 不用。
