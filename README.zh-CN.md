[English](./README.md) | **简体中文**

# motet-chat

用 [motet-ui](https://github.com/rodson/motet-ui) 的 AI 组件 + AI SDK 7 的 `useChat` + `@ai-sdk/deepseek` 搭的最小流式对话应用。没有客户端工具循环；只有一个聊天页、一个历史侧栏，以及几个以 SQLite 文件为存储的 API route。

## 跑起来

```bash
cp .env.example .env.local   # 填入 DEEPSEEK_API_KEY
pnpm install
pnpm dev
```

打开 http://localhost:3000 。缺少 key 时，界面会提示 "DEEPSEEK_API_KEY is not set…"。历史存储用 Node 内置的 `node:sqlite`，需要 Node ≥ 22.13（或 ≥ 23.4），不用装额外依赖；更旧的版本要加 `--experimental-sqlite`，而 chat route 在模块加载时就会引入存储层。

会话保存在 `data/chat.db`，首次请求时才创建，已加入 .gitignore；可用 `CHAT_DB_PATH` 改路径（测试可设 `:memory:`）。没有登录体系：能访问同一服务的人会看到同一份历史。SQLite 需要可写磁盘，因此适合本地开发和单实例部署，不适合 serverless。

其他命令：`pnpm test`（映射、存储层、route 与侧栏的单测）、`pnpm typecheck`、`pnpm build`。

## motet-ui 怎么接进来的

只有三步，都在仓库里：

1. `pnpm add motet-ui`，然后在 [app/globals.css](app/globals.css) 里 `@import 'motet-ui/styles.css'` 一次（放在 `@import 'tailwindcss'` 之后）。库不强制 Tailwind，但用了就必须是 v4。
2. 用 [MotetProvider](components/chat.tsx) 包住页面（等价于 `<div className="motet" data-mt-theme="obsidian">`）。所有 `--mt-*` 设计令牌和 `.motet` 作用域样式只在它内部生效。
3. 聊天组件从 `motet-ui` 引入：`ChatMessage`、`PromptComposer`、`ModelSelector`。关键是 `ChatMessage` 不接受一整段字符串，它接受 `parts`：`text` / `reasoning` / `tool` / `process` / `code` / `sources` / `file` / `data`，每种 part 由库里对应的组件渲染（`reasoning` → `ThinkingAccordion`、`tool` → `ToolCallCard`、`process` → `ProcessTimeline`）。

库不内置 Markdown renderer；[components/markdown.tsx](components/markdown.tsx) 把 `react-markdown` + `remark-gfm` 接到 `renderText`，围栏代码块交给 `CodeBlock`，`.motet .markdown` 把 Typography 的 prose 颜色映射到 `--mt-*`，两个主题都保持原生观感。

`useChat` 的 `UIMessage` 也是「parts 数组」，所以只需要一个映射函数就能接上：[lib/chat.ts](lib/chat.ts) 的 `toMotetParts(message, { streaming })` 把一轮消息转成 `ChatMessagePart[]`：思考过或调用过工具的 assistant 回合变成一个 `process` part（每个 reasoning 和工具 part 各是一个步骤，中间文本是 `note` 步骤），后面跟着回答。

> 已发布的 motet-ui 0.1.0 里，`.motet-animate-fade-in` 的 keyframes 动的是 `transform`，而 CSS 动画优先级高于行内样式，会盖掉 floating-ui 定位浮层用的行内 `transform`，导致 `ModelSelector` / `Select` 的菜单跑到页面左上角。库源码已改成动 `translate`（与 `transform` 叠加）根治；本项目目前链接本地库验证这个修复，若回到已发布的 0.1.0，需要恢复 `app/globals.css` 里的 `motet-portal-fade-in` 临时修正。

## 流式链路

```
PromptComposer → sendMessage() → POST /api/chat（请求体带 chatId）
  → streamText({ model: deepseek(...) }) → toUIMessageStreamResponse({ onEnd })
  → useChat 增量更新 messages → toMotetParts() → <ChatMessage streaming />
```

- [app/api/chat/route.ts](app/api/chat/route.ts)：服务端才拿得到 API key。用 `convertToModelMessages` 把 UI 消息转成模型消息，`toUIMessageStreamResponse` 输出 `useChat` 能读的 SSE 流；`onError` 把错误（含缺 key）翻成可读提示。请求体带 `chatId`，流结束时用 `onEnd` 保存更新后的消息列表（见[历史会话](#历史会话)）。系统提示词要求模型用提问的语言回答。
- [components/chat.tsx](components/chat.tsx)：`useChat()` 默认打 `/api/chat`。`status` 为 `submitted` / `streaming` 时给最后一条 assistant 消息加 `streaming`，`ChatMessage` 就会显示尾部光标并暂时收起操作栏；`stop()` 接 Stop 按钮。
- 过程块：`toMotetParts()` 在流式进行中给它 `status: 'running'`，结束后给 `'done'`，所以它在一轮进行中保持展开，结束后自行收起。路由在 `finish` 时记录 `metadata.durationSeconds`，头部显示为 `Worked for … · N steps`；中途被 Stop 的回合只显示步数。
- `ModelSelector` 里的两个 id 是 `deepseek-flash`（V4.x Flash 别名）和 `deepseek-v4-pro`（旧的 `deepseek-chat` / `deepseek-reasoner` 已下线）；`resolveModel()` 在服务端做白名单校验。联网搜索官方注明支持 V4 Pro，所以开 `Search` 时固定用它。
- 三个模式 chip 的处理：`PromptComposer` 固定渲染三个，`modes` 是必填 prop，库没有隐藏单个 chip 的开关。
  - `Think` → 请求体 `think`，控制 `providerOptions.deepseek.thinking`（chat 端点写 `thinking.type`，Responses 端点写 `reasoning.effort: none` 表示关闭）；推理流实时进过程块，显示为 `Thought:` 步骤。
  - `Search` → 请求体 `web`，走 Responses API（`deepseek.responses()` + `deepseek.tools.webSearch()`），因为 chat 端点会丢弃服务端工具；工具调用经 `isToolUIPart` / `getToolName` 映射成过程块里的步骤（`Searched the web: …`、`Opened a page: …`），`sendSources: true` 的 `source-url` 交给 `SourceCitations`。
  - `Deep search` → DeepSeek 没有对应的「深度搜索」能力（`reasoningEffort` 只是思考强度），按「不支持就去掉」从页面移除：[app/globals.css](app/globals.css) 用 `display:none` 隐藏 chip 组的第一个按钮（同时移出 tab 顺序和无障碍树）。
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

联网搜索已经是服务端工具（`webSearch`）了，[lib/chat.ts](lib/chat.ts) 也已有 `isToolUIPart` / `getToolName` 的 `tool` 映射。要接**自己定义的工具**，再按官方 [AI SDK 指南](https://rodson.github.io/motet-ui/zh/docs/ai-sdk/) 给 `streamText` 加 `tools` + `stopWhen: isStepCount(…)`，工具调用就会同样显示为过程块里的 `Ran <name>` 步骤；`source-url` → `SourceCitations` 已经接好。Markdown 已经接好：[components/markdown.tsx](components/markdown.tsx) 用 `react-markdown` + `remark-gfm` 配合 `@tailwindcss/typography`，通过 `ChatMessage` 的 `renderText` 插槽传 `renderMarkdown` 渲染回答，通过 `renderStepDetail` 渲染思考步骤的正文，围栏代码块交给 `CodeBlock`，并在 `app/globals.css` 里把 prose 颜色映射到 `--mt-*`。库本身不内置 Markdown renderer。
