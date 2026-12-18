[English](./README.md) | **简体中文**

# motet-chat

用 [motet-ui](https://github.com/rodson/motet-ui) 的 AI 组件 + AI SDK 7 的 `useChat` + 六个官方 `@ai-sdk/*` provider 搭的最小流式对话应用。没有客户端工具循环；只有一个聊天页、一个历史侧栏，以及几个以 SQLite 文件为存储的 API route。

## 跑起来

```bash
cp .env.example .env.local   # 填入你想用的模型对应的 key
pnpm install
pnpm dev
```

`GET /api/models` 每次请求时读取 key，返回可用模型 id；选择器会展示全部 7 个模型，**没配 key 的项禁用不可点**。往 `.env.local` 加 key 后重启服务即可生效，不需要重新构建。一个 key 都没有时，头部换成禁用的 "No models configured" 按钮，Send 保持禁用，对话区给出配置提示；绕过 UI 直接 `POST /api/chat` 指定未配置的模型会返回 400 并点名缺少的 key。

| 供应商 | key | 模型 id |
|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-flash`、`deepseek-v4-pro` |
| Moonshot（Kimi） | `MOONSHOT_API_KEY` | `kimi-k3` |
| 阿里云百炼（千问） | `DASHSCOPE_API_KEY` | `qwen-plus` |
| OpenAI（ChatGPT） | `OPENAI_API_KEY` | `gpt-5.6` |
| Anthropic（Claude） | `ANTHROPIC_API_KEY` | `claude-opus-5-5` |
| Google（Gemini） | `GOOGLE_GENERATIVE_AI_API_KEY` | `gemini-3.8-flash` |

联网搜索是服务端的 AI SDK 工具，用 `TAVILY_API_KEY` 调 Tavily（`https://api.tavily.com/search`），对 7 个模型通用，与模型供应商无关。没配这个 key 时 `Search` chip 禁用，直接发 web 请求会返回 400 并点名该 key。

Kimi 和千问走国内端点（`https://api.moonshot.cn/v1`、`https://dashscope.aliyuncs.com/compatible-mode/v1`）。OpenAI / Anthropic / Google 用各自 SDK 默认端点，需要代理或中转时可设 `OPENAI_BASE_URL`、`ANTHROPIC_BASE_URL`、`GOOGLE_BASE_URL`，国际端点的网络可达性由使用者保证。所有 key 只在服务端，浏览器只拿到模型 id 和布尔值。

打开 http://localhost:3000 。历史存储用 Node 内置的 `node:sqlite`，需要 Node ≥ 22.13（或 ≥ 23.4），不用装额外依赖；更旧的版本要加 `--experimental-sqlite`，而 chat route 在模块加载时就会引入存储层。

会话保存在 `data/chat.db`，首次请求时才创建，已加入 .gitignore；可用 `CHAT_DB_PATH` 改路径（测试可设 `:memory:`）。没有登录体系：能访问同一服务的人会看到同一份历史。SQLite 需要可写磁盘，因此适合本地开发和单实例部署，不适合 serverless。

其他命令：`pnpm test`（映射、存储层、route 与侧栏的单测）、`pnpm typecheck`、`pnpm build`。

## motet-ui 怎么接进来的

只有三步，都在仓库里：

1. `pnpm add motet-ui`，然后在 [app/globals.css](app/globals.css) 里 `@import 'motet-ui/styles.css'` 一次（放在 `@import 'tailwindcss'` 之后）。库不强制 Tailwind，但用了就必须是 v4。
2. 用 [MotetProvider](components/chat.tsx) 包住页面（等价于 `<div className="motet" data-mt-theme="obsidian">`）。所有 `--mt-*` 设计令牌和 `.motet` 作用域样式只在它内部生效。
3. 聊天组件从 `motet-ui` 引入：`ChatMessage`、`PromptComposer`、`FilePreviewPane`、`SlideOverDrawer` 和 `useStickyScroll`。`ChatMessage` 不接受一整段字符串，它接受 `parts`；当前本地构建有四种 part：`text`（assistant 文本默认走库内置 Markdown）、`process`（由 `ProcessTimeline` 渲染）、`sources`（带 favicon、标题与域名的可交互「N sources」浮层）和 `file`（与 composer 相同的带边框附件 chip：彩色类型图标 + 截断文件名；本地 `data:image/*` 显示缩略图，远程 URL 不加载）。用户消息里同一个气泡上方是图片缩略图一行，下面是带共享文件类型图标与主色文件名的淡底圆角 chip 引用，与文字一起流式换行。`PromptComposer` 用 `modes` / `disabledModes` / `models` / `model` / `onModelChange` 这些声明式 props 自己渲染两个模式 chip 和库的 `ModelSelector`，也用 `attachments` / `onAttach` / `onRemoveAttachment` / `accept` 自己渲染回形针按钮、隐藏的 `<input type="file" multiple>`、附件条与移除按钮（宿主只提供 `ComposerAttachment[]`）；`toolbar` 插槽仍保留为逃生口，本项目不再使用。

库内置的 Markdown renderer 负责回答正文，围栏代码块交给 `CodeBlock`；app 不再带 `react-markdown` / `remark-gfm` / `@tailwindcss/typography`，也不再用 `renderText` 插槽。思考步骤正文退回纯文本，链接不再自动开新标签，图片被丢弃。[app/globals.css](app/globals.css) 只留两条 `@import`、欢迎页的微光及其入场动画。

`useChat` 的 `UIMessage` 也是「parts 数组」，所以只需要一个映射函数就能接上：[lib/chat.ts](lib/chat.ts) 把库 `motet-ui/ai-sdk` 的 `toMotetParts()` 适配器与本 app 的内容规则绑定，把一轮消息转成 `ChatMessagePart[]`。思考过或调用过工具的 assistant 回合变成一个 `process` part（每个 reasoning 和工具 part 各是一个步骤，中间文本是 `note` 步骤），后面跟着回答。

> 已发布的 motet-ui 0.1.0 里，`.motet-animate-fade-in` 的 keyframes 动的是 `transform`，而 CSS 动画优先级高于行内样式，会盖掉 floating-ui 定位浮层用的行内 `transform`，导致弹层跑到页面左上角。库已改成动 `translate`（与 `transform` 叠加）根治，0.2.0 带上了这个修复，本项目不再需要 `motet-portal-fade-in` 临时修正。本地 0.5.0 构建保留了 `ModelSelector` 的 portalled 弹层版，选择器与库的 `Select` 浮层都依赖该修复。项目声明 `^0.2.0`，同时用 link 本地构建继续验证尚未发布的变化。

### 输入框控件与适配器规则

库这轮精简掉若干组件和 prop，宿主接管控件背后的数据与内容，控件本身由 `PromptComposer` 声明式渲染；本地构建已恢复 `ModelSelector`，模型选择器由库提供。不改库内部 DOM：

- [components/chat.tsx](components/chat.tsx) 给 `PromptComposer` 传 `models` / `model` / `onModelChange`，由库用 `ModelSelector`（胶囊按钮展开 portalled listbox）渲染 [lib/models.ts](lib/models.ts) 的宿主注册表，映射成 `{ id, name, disabled }`：`disabled` 让没配 key 的模型以 `aria-disabled` 选项「可见但不可选」，内置选择器默认 `compact` + `itemLayout="name-only"`，把菜单收成只有名称加「1 available」计数；可用性仍在加载时所有选项都是 `disabled`，库据数据自动禁用触发器，app 不再传选择器配置。一个 key 都没配时传 `models={[]}`，composer 渲染默认的禁用 "No models configured" 按钮（不覆盖 `noModelsLabel`）。为此给库补过的通用 `SelectOption.disabled`（含测试、文档和 changeset）仍是库能力，但本 app 不再使用；改库后必须重新构建 `../motet-ui`。菜单取最近的 `.motet` 祖先主题，宿主若传 `description` / `tag` / `icon` 也能显示详细选项行。
- `visibleModes` 仍被删除，但 `disabledModes` 作为 `PromptComposer` 的 prop 回来了：composer 自己渲染两个带 `aria-pressed` 的 chip，`disabledModes={{ web: !searchAllowed }}` 在缺 `TAVILY_API_KEY` 时禁用 `Search`。app 只提供 `MODELS` 注册表与 `/api/models` 可用性；[lib/chat-session.ts](lib/chat-session.ts) 的 `clampWebMode` 留在 `onModesChange` 回调与可用性 effect 里兜底，保证 `web` 不会出现在不允许的请求里。`canSubmit={isModelEnabled(model, availability?.available ?? null)}` 把宿主 `send()` 用的同一套有效性交给 composer：没有已配置模型时 Send 禁用、Enter 无效，但输入框、chip 和选择器仍可用。
- 库自己渲染 `sources` part：`ChatMessage` 显示可交互的「N sources」触发按钮与 portalled、可滚动的面板；`ChatMessagePart` 有 `text` / `process` / `sources` / `file` 四种，`CitationSource` 从 `motet-ui/ai` 导出。[lib/chat.ts](lib/chat.ts) 只把 `source-url` part 和 Tavily `results[]` 映射成去重、只放行 http(s) 的 `sources` part；favicon 来自 Tavily 的 `include_favicon`，仅 http(s) URL 会由浏览器加载，加载失败退回字母徽标。宿主不再渲染任何引用 UI。
- 文件附件同样是声明式的：[components/chat.tsx](components/chat.tsx) 传 `attachments`（`ComposerAttachment[]`：`id` / `name` / `mediaType` / `url`）、`onAttach`、`onRemoveAttachment` 和 `accept`，由库渲染回形针按钮（`Attach files`）、隐藏的 file input、textarea 上方的附件条以及每个附件一个移除按钮；宿主只保管列表。[lib/attachments.ts](lib/attachments.ts) 用 `FileReader` 把每个 `File` 读成 data URL 的 `FileUIPart`，并执行 `MAX_FILE_BYTES = 10 * 1024 * 1024` 与 `MAX_FILES = 5` 上限：超限的一批整体拒绝，用行内 `role="alert"` 提示。`ACCEPT` 覆盖纯文本（`text/*`、`.txt`、`.md`、`.csv`、`.json`、`.log`、`.xml`、`.yaml`、`.yml`）、PDF、图片与常见 Office 类型和扩展名。`send()` 有附件时传 `sendMessage({ text, files })`，无附件时仍传 `{ text }`；文字依然必填（不支持只发文件，`PromptComposer` 的 `canSend` 不变）。服务端 route 不变：`convertToModelMessages` 把 file part 交给模型，`onEnd` 把它连同整条 `UIMessage[]` 存进 `data/chat.db`。已知限制：不做按模型的能力门控，也不做文本抽取/OCR，所以 PDF 与 Office 文件在多数模型上会报 provider 错误（由 `onError` 转成可读提示）；在面板里打开 Office 与模型能否读懂它是两回事（见[文件预览面板](#文件预览面板)）。data URL 存在历史 JSON 里，所以宿主对文件大小和数量设了上限。发送、新建会话和切换会话时都会清空附件。本轮只把 composer 控制行改成内容优先顺序（`📎 │ DeepSeek Flash … │ Think Search`）：组间用更大的间距、组内 chip 保持更紧的间距，没有分隔线也没有额外文字标签。改动在库侧（含测试、中英文文档与 changeset），改库后必须重新构建 `../motet-ui`。宿主把 `FileReader` 得到的 data URL 作为 `url` 传入，图片因此在上方一行显示缩略图，文档在下方一行显示带彩色类型图标（`pdf` / `sheet` / `doc` / `presentation` / `image` / `generic`）的 chip；库只加载 `data:image/*` URL；幻灯片（`.ppt` / `.pptx`）通过 `--mt-file-presentation` 得到独立的橙色 `FileChartColumn` 字形。chip 仍保持 240px 上限、长名截断（完整名在 `title`），不显示体积与媒体类型徽标；宿主的 `PendingAttachment` 仍保留 `size` / `mediaType`，用于上传上限与 `FileUIPart`。`ChatMessage` 的助手 `file` 分段仍复用同一个 chip 与缩略图；用户消息改成单气泡：上方缩略图、下方是内联引用（`--mt-bg-subtle` 淡底圆角 chip + 共享 14px `File*` 图标 + `--mt-text-primary` 文件名按钮，点击走 `onOpenFile`），与纯文本一起换行。点击输入框或消息里的缩略图都会打开大图预览（Escape、点遮罩或关闭按钮可关闭）。
- `ChatMessage` 的头像改为 opt-in，本 app 不传（库已按无头像做左对齐），`MotetChatMark` 只用于头部、欢迎页与侧栏页脚；`processLabels.formatDone` 把步数补回 `Worked for …s · N steps` 的头部。
- `useStickyScroll` 替掉了手写的 `scrollTop` effect，也接管了内容变化 effect：`deps: [messages, status, error]` 任一变化就跟随，读者上滚超过默认 48px 阈值时暂停跟随；新回合或恢复会话用 `follow(true)` 强制贴底。app 不再有滚动 effect。
- 适配器现在接受宿主自己的 `rules`，app 不再有第二套 mapper：[lib/chat.ts](lib/chat.ts) 提供 `reasoning`（`Thought: …` 标签与完整详情）、`tool`（工具 action 解析成步骤，外加 Tavily `results[]` 引用）、`answer`（最后一个非空 text 是回答，之前的文本变 `note` 步骤）、`url`（去掉遗留的 `ws_call_id` 片段）和 `duration`（读取 `metadata.durationSeconds`）。库仍负责组装：一个 `process` part、一个去重且只放行 http(s) 的 `sources` part、URL/favicon 校验，以及由 `ChatMessage` 的 `streaming` 覆盖的 `done` 状态。适配器把 AI SDK 的 `file` part 映射成 `file` part（文件名 + 媒体类型，不加载 URL），并排在 `process` / `text` / `sources` 之前。宿主只负责填 `ProcessStep.detail`，步骤正文由库 `ProcessTimeline` 以纯文本渲染（不传 `renderStepDetail`），来源浮层则是库默认渲染的 `sources` part。

### 文件预览面板

点击输入框里的文档 chip 或历史消息里的内联文件名，会在右侧打开预览区，每个文件一个 tab，类似聊天旁的文档查看器。库拥有该面板，也只负责上报点击（`onOpenAttachment(id)` / `onOpenFile(part)`）；tab 与面板位置由 app 决定：

- 面板本身是库的 `FilePreviewPane`（`motet-ui/ai`，根入口也有）：`tablist` / `tabpanel`、与库 `Tabs` 相同的 roving-index 键盘行为、焦点环和 `--mt-*` token；库内置查看器把 PDF 用 `<iframe>`、图片按比例展示、文本文件解码成 `<pre>`，库和宿主都无法展示的类型给可读占位；只有本地 `data:` URL 会进入查看器，`unsupportedLabel` / `closeAllLabel` 可本地化。通用 prop `renderPreview(file, kind)` 在本地 URL 校验之后、内置查看器之前调用：返回节点即作为面板内容，`null` / `undefined` 回落，宿主因此能补查看器而不必让库承担解析依赖（`PreviewKind` 从 `motet-ui/ai` 导出）。tab 栏不出滚动条：空间够时保持自然宽度，tab 变多时各 tab 按比例收缩、长文件名省略显示（完整名称在 `title` 里）。tab 是薄片式：图标在文件名左侧、tab 之间只留小间距（没有分隔线），选中项为圆角 `--mt-bg-elevated` 淡底 pill（hover 用 `--mt-bg-hover`），没有下划线；关闭按钮在 hover / 焦点时覆盖在 pill 内，文字会为它预留空间（触屏下 24px 点击区域），因此不会盖住名称。六类图标统一为 14px 折角 `File*` 轮廓，仅用不同颜色与内部字形区分（`FileType` 红、`FileSpreadsheet` 绿、`FileText` 蓝、`FileChartColumn` 橙、`FileImage` 紫、`File` 灰），由库内共享的 `FileKindIcon` 提供给 composer chip、消息 `file` part 与这里的 tab。[lib/file-preview.ts](lib/file-preview.ts) 只保留 `openTab` / `closeTab`（按 data URL 去重、关闭时激活相邻 tab）。
- PDF 页面由宿主渲染：[components/pdf-preview.tsx](components/pdf-preview.tsx) 经 `renderHostPreview` 接管 `kind === 'pdf'`，动态 import `pdfjs-dist`（`6.5.438`），把每页画到 `<canvas>`，缩放由 [lib/pdf-preview.ts](lib/pdf-preview.ts) 的 `fitPageScale` 按面板宽度计算。页面纵向堆叠、用 `IntersectionObserver` 懒渲染、靠 `ResizeObserver` 跟随可拖拽的面板宽度，文档按 data URL 缓存。这替掉了浏览器内置 PDF 插件的深色工具栏、缩略图栏和固定 100% 缩放，页面在当前主题下铺满面板。Turbopack 从 `new URL(..., import.meta.url)` 把 PDF worker 作为带 hash 的静态资源产出，不依赖 CDN。上限：`MAX_PDF_PAGES = 50`、`MIN_PDF_SCALE = 0.25`、`MAX_PDF_SCALE = 6`、`MAX_PDF_PIXELS = 16_777_216`、`MAX_PDF_DIMENSION = 8192`、`MAX_PDF_DOCUMENTS = 5`（淘汰时 destroy 最旧文档），超限时显示 "Preview truncated."。缩放按 pdf.js 的 scale-1 viewport 计算，`/UserUnit` 无法绕过像素预算。已知限制：没有文字选择层、页内搜索、批注、打印、缩放按钮和缩略图导航，需要 CMaps/CID 字体的 PDF 也没配 `cMapUrl`；图片、文本 / CSV 以及旧版 `.doc` / `.ppt` 仍走库内置查看器或占位。
- Office 文件改成 Quick Look 式兜底，不再展示走样的内容预览：[components/office-preview.tsx](components/office-preview.tsx) 把 `renderHostPreview` 交给 `renderPreview`，[lib/office-preview.ts](lib/office-preview.ts) 只判断宿主接管哪些 `.xls` / `.xlsx` / `.docx` / `.pptx` 文件名，并由 base64 长度推算体积（不解码）。面板只显示文件名、体积与 `Preview not supported.`，不放下载链接或按钮：浏览器无法启动系统默认应用（`window.open(data:)` 会被拦，Office MIME 的 `blob:` URL 也只是下载），再放「用默认应用打开」只会误导。不解析 Office 内容、不把任何来自文件的内容当 HTML 插入，也不还原公式、样式和版式。只接管扩展名受支持的 `unsupported` 类型：图片、文本 / CSV 以及旧版 `.doc` / `.ppt` 仍走库内置查看器或占位，PDF 仍走宿主的 pdf.js 查看器。`xlsx` / `mammoth` / `fflate` 依赖、Office 解析缓存与 DOM 上限都不再存在，库的 `renderPreview` 扩展点不变（改库后依然必须重新构建 `../motet-ui` 才能用到该 prop）。
- [components/chat.tsx](components/chat.tsx) 把 `previewTabs` / `activePreviewId` 与其它聊天状态放在一起。`lg` 及以上面板占内容行可拖拽的比例（默认 45%，由 [lib/file-preview.ts](lib/file-preview.ts) 的 `clampPreviewWidth` 限制在 25–70%）：接缝上的 `role="separator"` 把手支持指针拖拽与 ArrowLeft / ArrowRight，聊天列随之缩放；窄屏改为无把手的固定覆盖层。聊天 header 与库 tab 栏同为 48px 高，交接处用一条 `--mt-border-subtle` 边线。面板内不放整体关闭按钮，改由聊天 header 的 `PanelRightClose` / `PanelRightOpen` 图标隐藏与重新打开；图片缩略图仍走库的大图 lightbox，不进该面板。

## 流式链路

```
PromptComposer → sendMessage({ text, files? }) → POST /api/chat（请求体带 chatId、model）
  → streamText({ model: resolveLanguageModel(modelId) }) → toUIMessageStreamResponse({ onEnd })
  → useChat 增量更新 messages → toMotetParts() → <ChatMessage streaming />
```

- [app/api/chat/route.ts](app/api/chat/route.ts)：API key 只在服务端。[lib/providers.ts](lib/providers.ts) 把选中的 id（来自 [lib/models.ts](lib/models.ts) 注册表）映射成一个 `LanguageModel` 和该供应商专属的 thinking 选项，因此仍然只有一次 `streamText` 调用。用 `convertToModelMessages` 把 UI 消息转成模型消息，`toUIMessageStreamResponse` 输出 `useChat` 能读的 SSE 流；`onError` 把流式错误翻成可读提示，缺 key 则在流式开始前直接 400。请求体带 `chatId`，流结束时用 `onEnd` 保存更新后的消息列表（见[历史会话](#历史会话)）。系统提示词要求模型用提问的语言回答。
- [components/chat.tsx](components/chat.tsx)：`useChat()` 默认打 `/api/chat`。`send()` 只在确实有附件时加上 `files`（待发送附件对应的 data URL `FileUIPart`），否则仍发 `{ text }`；发送后和切换会话时都会清空附件。`status` 为 `submitted` / `streaming` 时给最后一条 assistant 消息加 `streaming`，`ChatMessage` 就会显示尾部光标并暂时收起操作栏；`stop()` 接 Stop 按钮。
- 过程块：适配器输出 `status: 'done'`，是否进行中由 `ChatMessage` 的 `streaming` 决定，配合它展开与收起。路由在 `start` 记录 `metadata.modelId`、`finish` 记录 `metadata.durationSeconds`；前者随消息存盘留作所用模型的记录，本 app 不渲染模型名头部，切换选择器也不会改写历史消息；[lib/chat.ts](lib/chat.ts) 的 `formatDoneLabel()` 让后者显示为 `Worked for …s · N steps`（没有耗时时 `Done · N steps`）。
- 选择器的 7 个 id 来自 [lib/models.ts](lib/models.ts)，`resolveModel()` 在服务端做白名单校验，路由再检查对应 key 是否已配。`Search` chip 只在 `TAVILY_API_KEY` 已配时生效，对 7 个模型通用，切换模型不会关掉它（`clampWebMode` 只兜底回调状态）。请求始终使用所选的 model id 和常规 chat 端点；`web` 打开时挂 Tavily 的 `webSearch` 工具和 `stopWhen: stepCountIs(5)`，让模型拿到结果后继续作答。
- 模式 chip 由库渲染：[components/chat.tsx](components/chat.tsx) 传 `modes` / `onModesChange` 加 `disabledModes`，只有 Think 与 Search 两个 chip；宿主不再传 `toolbar`，也没有「Deep search」chip 需要隐藏。
  - `Think` → 请求体 `think`，由 `providerOptionsFor()` 映射为各供应商自己的选项（`deepseek.thinking`、`moonshotai.reasoningEffort`、`alibaba.enableThinking`、`openai.reasoningEffort`、`anthropic.thinking`/`effort`、`google.thinkingConfig`）；Kimi K3 与 Claude Opus 5.5 无法关闭思考，关闭时只降低 effort。推理流实时进过程块，显示为 `Thought:` 步骤。
  - `Search` → 请求体 `web`；[lib/tavily.ts](lib/tavily.ts) 调 Tavily `/search` 并返回 `{ action: { type: 'search', queries }, results }`。[lib/chat.ts](lib/chat.ts) 把 action 映射成 `Searched the web: …` 步骤，并把 `results[].url` / `favicon` 变成由 `ChatMessage` 默认渲染的 `sources` part。`sendSources: true` 保留给将来发真实 `source-url` 的 provider。
- 主题切换：侧边栏底部卡片里的太阳/月亮按钮切换 `MotetProvider` 的 `theme`（`obsidian` / `paper`），存到 localStorage 的 `motet-chat-theme`。服务端固定渲染 Obsidian，hydration 后才同步，避免属性不匹配；portal 浮层会自动复制根的主题。

## 历史会话

```
send(chatId) → POST /api/chat → onEnd → saveChat() → chats 表
GET /api/chats → 侧栏列表 → GET /api/chats/[id] → setMessages() → 继续对话
```

- [lib/db.ts](lib/db.ts) 懒加载打开一个 SQLite 文件；[lib/history-store.ts](lib/history-store.ts) 把整段 `UIMessage[]` 以 JSON 形式 upsert 到 `chats` 表的一行里。[lib/history.ts](lib/history.ts) 放纯函数：校验、列表摘要，以及取第一条用户消息首个 text part 作标题（截断 40 字符，回退 "New chat"）。
- [app/api/chat/route.ts](app/api/chat/route.ts) 校验 `chatId`（客户端 `crypto.randomUUID()` 生成），传 `originalMessages` 开启持久化模式，并在 `onEnd` 落库——用户按 Stop 时也会保存。会话在第一次回复时隐式产生，没有单独的创建接口。
- `GET /api/chats` 返回不含消息正文的摘要，`GET /api/chats/[id]` 返回一条完整会话，`DELETE /api/chats/[id]` 删除它。损坏的行会被跳过，不会让整个列表崩掉。
- [components/chat-history.tsx](components/chat-history.tsx) 渲染侧栏；[components/chat.tsx](components/chat.tsx) 保持单个 `useChat` 实例，用 `stop()` + `setMessages()` 切换会话，流结束后刷新列表。下一次 `sendMessage` 会把恢复出的历史一起发出去，模型因此能看到之前的对话。
- 当前会话写在 `?chat=<id>` 里（客户端 `crypto.randomUUID()` 的 UUID v4）。切换会话或首次发送时 push 带 id 的 URL，新建会话清掉参数；刷新和浏览器前进/后退时 [components/chat.tsx](components/chat.tsx) 通过 `GET /api/chats/[id]` 恢复对应会话，id 无效或会话已删除时退回 `/`。纯函数 `chatIdFromSearch` / `chatUrl` 在 [lib/chat-session.ts](lib/chat-session.ts)，用原生 `history.pushState` / `replaceState` 保持 `/` 静态预渲染（不需要 `useSearchParams` 或 Suspense 边界）。预渲染看不到 query，所以首帧与 hydration 后的对话区都先留空；首帧 URL 带 chat id 时才显示无底色、无边框的 `ChatLoading`（`role="status"` + 旋转 `Loader2` + 库 `motet-text-shimmer`）直到请求结束；从侧栏或浏览器前进/后退切换会话时保留当前消息、不显示 loading，也不闪欢迎语，历史页不会闪出新对话提示，新对话也不会有 loading。新建对话直接挂载带库 `motet-animate-fade-in`、微光淡入与标题/副标题轻微错峰动画的 `ChatWelcome`。
- 桌面端侧栏在页面流内；移动端把同一个元素放进库的 `SlideOverDrawer`，用 `side="left"`、`hideHeader`、`backdropClassName` 和面板的 `className` 让遮罩与面板在 `md` 断点一起隐藏。`title="Conversation history"` 是对话框的无障碍名称；portal、主题继承、焦点陷阱、Escape 与点遮罩关闭都由库提供，app 不再自己写浮层逻辑。

## 想扩展成真正的 agent

联网搜索已是服务端 AI SDK 工具（`webSearch` → Tavily），带 `stopWhen: stepCountIs(5)`，[lib/chat.ts](lib/chat.ts) 的 `tool` 规则也已处理工具 part（由库适配器用 `isToolUIPart` 识别）。要接**自己定义的工具**，再按官方 [AI SDK 指南](https://rodson.github.io/motet-ui/zh/docs/ai-sdk/) 给 `streamText` 加 `tools`，工具调用就会同样显示为过程块里的 `Ran <name>` 步骤。Markdown 由库负责：回答正文用内置 renderer，围栏代码块交给 `CodeBlock`，思考步骤正文是纯文本。`useStickyScroll` 通过 `deps` 让对话列表随流式内容贴底，并在读者上滚时暂停跟随。
