[English](./README.md) | **简体中文**

# motet-chat

用 [motet-ui](https://github.com/rodson/motet-ui) 的 AI 组件 + AI SDK 7 的 `useChat` + 六个官方 `@ai-sdk/*` provider 搭的最小流式对话应用。没有客户端工具循环；只有一个聊天页、一个历史侧栏，以及几个以 SQLite 文件为存储的 API route。

## 跑起来

```bash
cp .env.example .env.local   # 填入你想用的模型对应的 key
pnpm install
pnpm dev
```

`GET /api/models` 每次请求时读取 key，返回可用模型 id；选择器会展示全部 7 个模型，**没配 key 的项禁用不可点**。往 `.env.local` 加 key 后重启服务即可生效，不需要重新构建。一个 key 都没有时，头部换成禁用的「未配置模型」按钮，对话区给出配置提示；绕过 UI 直接 `POST /api/chat` 指定未配置的模型会返回 400 并点名缺少的 key。

| 供应商 | key | 模型 id |
|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-flash`、`deepseek-v4-pro` |
| Moonshot（Kimi） | `MOONSHOT_API_KEY` | `kimi-k3` |
| 阿里云百炼（千问） | `DASHSCOPE_API_KEY` | `qwen-plus` |
| OpenAI（ChatGPT） | `OPENAI_API_KEY` | `gpt-5.6` |
| Anthropic（Claude） | `ANTHROPIC_API_KEY` | `claude-opus-5-5` |
| Google（Gemini） | `GOOGLE_GENERATIVE_AI_API_KEY` | `gemini-3.8-flash` |

Kimi 和千问走国内端点（`https://api.moonshot.cn/v1`、`https://dashscope.aliyuncs.com/compatible-mode/v1`）。OpenAI / Anthropic / Google 用各自 SDK 默认端点，需要代理或中转时可设 `OPENAI_BASE_URL`、`ANTHROPIC_BASE_URL`、`GOOGLE_BASE_URL`，国际端点的网络可达性由使用者保证。所有 key 只在服务端，浏览器只拿到模型 id 和布尔值。

打开 http://localhost:3000 。历史存储用 Node 内置的 `node:sqlite`，需要 Node ≥ 22.13（或 ≥ 23.4），不用装额外依赖；更旧的版本要加 `--experimental-sqlite`，而 chat route 在模块加载时就会引入存储层。

会话保存在 `data/chat.db`，首次请求时才创建，已加入 .gitignore；可用 `CHAT_DB_PATH` 改路径（测试可设 `:memory:`）。没有登录体系：能访问同一服务的人会看到同一份历史。SQLite 需要可写磁盘，因此适合本地开发和单实例部署，不适合 serverless。

其他命令：`pnpm test`（映射、存储层、route 与侧栏的单测）、`pnpm typecheck`、`pnpm build`。

## motet-ui 怎么接进来的

只有三步，都在仓库里：

1. `pnpm add motet-ui`，然后在 [app/globals.css](app/globals.css) 里 `@import 'motet-ui/styles.css'` 一次（放在 `@import 'tailwindcss'` 之后）。库不强制 Tailwind，但用了就必须是 v4。
2. 用 [MotetProvider](components/chat.tsx) 包住页面（等价于 `<div className="motet" data-mt-theme="obsidian">`）。所有 `--mt-*` 设计令牌和 `.motet` 作用域样式只在它内部生效。
3. 聊天组件从 `motet-ui` 引入：`ChatMessage`、`PromptComposer`，以及 `Select` / `Button` 原语和 `useStickyScroll`。`ChatMessage` 不接受一整段字符串，它接受 `parts`；当前本地构建只有两种 part：`text`（assistant 文本默认走库内置 Markdown）和 `process`（由 `ProcessTimeline` 渲染）。`PromptComposer` 同时给 `modes` 与 `onModesChange` 时会渲染自带的两个模式 chip，并有 `toolbar` 插槽；本项目用插槽放宿主自绘的 chip 和模型选择器，不给 `modes`。

库内置的 Markdown renderer 负责回答正文，围栏代码块交给 `CodeBlock`；app 不再带 `react-markdown` / `remark-gfm` / `@tailwindcss/typography`，也不再用 `renderText` 插槽。思考步骤正文退回纯文本，链接不再自动开新标签，图片被丢弃。[app/globals.css](app/globals.css) 只留两条 `@import` 和欢迎页的微光。

`useChat` 的 `UIMessage` 也是「parts 数组」，所以只需要一个映射函数就能接上：[lib/chat.ts](lib/chat.ts) 的 `toMotetParts(message, { streaming })` 把一轮消息转成 `ChatMessagePart[]`：思考过或调用过工具的 assistant 回合变成一个 `process` part（每个 reasoning 和工具 part 各是一个步骤，中间文本是 `note` 步骤），后面跟着回答。

> 已发布的 motet-ui 0.1.0 里，`.motet-animate-fade-in` 的 keyframes 动的是 `transform`，而 CSS 动画优先级高于行内样式，会盖掉 floating-ui 定位浮层用的行内 `transform`，导致弹层跑到页面左上角。库已改成动 `translate`（与 `transform` 叠加）根治，0.2.0 带上了这个修复，本项目不再需要 `motet-portal-fade-in` 临时修正。本地 0.5.0 构建删除了 `ModelSelector`，宿主选择器改用 console 组的 `Select`，它的 portal 菜单正依赖这个修复。项目声明 `^0.2.0`，同时用 link 本地构建继续验证尚未发布的变化。

### 宿主拥有的控件与尚存缺口

库这轮精简掉若干组件和 prop，宿主自己接管这些控件和内容，不改库内部 DOM：

- `ModelSelector` 被删除。[components/model-picker.tsx](components/model-picker.tsx) 用库的 `Select` 接 [lib/models.ts](lib/models.ts) 的宿主注册表。为了让没配 key 的模型「可见但不可选」，给库补了通用的 `SelectOption.disabled`（含测试、文档和 changeset）；改库后必须重新构建 `../motet-ui`。详细选项行（`description` / `tag` / `icon`）和「N available」计数已不存在，选择器只有模型名。
- `visibleModes` / `disabledModes` 被删除。[components/mode-chips.tsx](components/mode-chips.tsx) 在 `toolbar` 里用两个 `Button` 自绘 chip，带 `aria-pressed`，联网不可用时禁用 `Search`；[lib/chat-session.ts](lib/chat-session.ts) 的 `clampWebMode` 仍兜底，保证 `web` 不会出现在不允许的请求里。
- `sources` part、`CitationSource` 和 `SourceCitations` 被删除。`sendSources: true` 仍会发出 `source-url` part，[components/message-citations.tsx](components/message-citations.tsx) 在 assistant 消息后面渲染去重、只放行 http(s) 的「Sources」列表。
- `ChatMessage` 的头像改为 opt-in，宿主传入 `MotetChatMark`；`processLabels.formatDone` 把步数补回 `Worked for …s · N steps` 的头部。
- `useStickyScroll` 替掉了手写的 `scrollTop` effect：流式贴底，读者上滚超过默认 48px 阈值时暂停跟随，新回合或恢复会话用 `follow(true)` 强制贴底。
- 尚存缺口：库新增的 `motet-ui/ai-sdk` `toMotetParts()` 适配器是通用实现，没有 DeepSeek 联网搜索的 action 解析、中间叙述转 `note` 步骤、「最后一个非空 text 才是回答」这些规则，所以 [lib/chat.ts](lib/chat.ts) 继续用自己的映射函数；引用和步骤正文也是宿主渲染而非库的 part。

## 流式链路

```
PromptComposer → sendMessage() → POST /api/chat（请求体带 chatId、model）
  → streamText({ model: resolveLanguageModel(modelId) }) → toUIMessageStreamResponse({ onEnd })
  → useChat 增量更新 messages → toMotetParts() → <ChatMessage streaming />
```

- [app/api/chat/route.ts](app/api/chat/route.ts)：API key 只在服务端。[lib/providers.ts](lib/providers.ts) 把选中的 id（来自 [lib/models.ts](lib/models.ts) 注册表）映射成一个 `LanguageModel` 和该供应商专属的 thinking 选项，因此仍然只有一次 `streamText` 调用。用 `convertToModelMessages` 把 UI 消息转成模型消息，`toUIMessageStreamResponse` 输出 `useChat` 能读的 SSE 流；`onError` 把流式错误翻成可读提示，缺 key 则在流式开始前直接 400。请求体带 `chatId`，流结束时用 `onEnd` 保存更新后的消息列表（见[历史会话](#历史会话)）。系统提示词要求模型用提问的语言回答。
- [components/chat.tsx](components/chat.tsx)：`useChat()` 默认打 `/api/chat`。`status` 为 `submitted` / `streaming` 时给最后一条 assistant 消息加 `streaming`，`ChatMessage` 就会显示尾部光标并暂时收起操作栏；`stop()` 接 Stop 按钮。
- 过程块：`toMotetParts()` 在流式进行中给它 `status: 'running'`，结束后给 `'done'`，配合 `ChatMessage` 的 `streaming` 决定展开与收起。路由在 `start` 记录 `metadata.modelId`、`finish` 记录 `metadata.durationSeconds`；前者决定消息头部的模型名，切换选择器不会改写历史消息的名字；[lib/chat.ts](lib/chat.ts) 的 `formatDoneLabel()` 让后者显示为 `Worked for …s · N steps`（没有耗时时 `Done · N steps`）。
- 选择器的 7 个 id 来自 [lib/models.ts](lib/models.ts)，`resolveModel()` 在服务端做白名单校验，路由再检查对应 key 是否已配。`Search` chip 只有同时满足 `DEEPSEEK_API_KEY` 已配 **且** 选中的是 DeepSeek 模型时才真正生效（`webSearchAllowed` + `clampWebMode`）；切到别的供应商会自动关掉并禁用 chip。联网搜索仍走 DeepSeek Responses API 的 `deepseek-v4-pro`，所以该回合标成 "DeepSeek V4 Pro"。
- 模式 chip 是宿主用 `Button` 自绘的，放在 `PromptComposer` 的 `toolbar` 里、选择器旁边；不给 `modes`，库自带的 chip 就不会渲染，也没有「Deep search」chip 需要隐藏。
  - `Think` → 请求体 `think`，由 `providerOptionsFor()` 映射为各供应商自己的选项（`deepseek.thinking`、`moonshotai.reasoningEffort`、`alibaba.enableThinking`、`openai.reasoningEffort`、`anthropic.thinking`/`effort`、`google.thinkingConfig`）；Kimi K3 与 Claude Opus 5.5 无法关闭思考，关闭时只降低 effort。推理流实时进过程块，显示为 `Thought:` 步骤。
  - `Search` → 请求体 `web`，走 Responses API（`deepseek.responses()` + `deepseek.tools.webSearch()`），因为 chat 端点会丢弃服务端工具；工具调用经 `isToolUIPart` / `getToolName` 映射成过程块里的步骤（`Searched the web: …`、`Opened a page: …`）。`sendSources: true` 的 `source-url` 由宿主的引用列表渲染，不再走库的 part。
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

## 想扩展成真正的 agent

联网搜索已经是服务端工具（`webSearch`）了，[lib/chat.ts](lib/chat.ts) 也已有 `isToolUIPart` / `getToolName` 的 `tool` 映射。要接**自己定义的工具**，再按官方 [AI SDK 指南](https://rodson.github.io/motet-ui/zh/docs/ai-sdk/) 给 `streamText` 加 `tools` + `stopWhen: isStepCount(…)`，工具调用就会同样显示为过程块里的 `Ran <name>` 步骤。Markdown 由库负责：回答正文用内置 renderer，围栏代码块交给 `CodeBlock`，思考步骤正文是纯文本。`useStickyScroll` 让对话列表随流式内容贴底，并在读者上滚时暂停跟随。
