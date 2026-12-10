[English](./README.md) | **简体中文**

# motet-chat

用 [motet-ui](https://github.com/rodson/motet-ui) 的 AI 组件 + AI SDK 7 的 `useChat` + `@ai-sdk/deepseek` 搭的最小流式对话应用。没有客户端工具循环、没有数据库、没有侧栏，只有一个聊天页和一个 API route。

## 跑起来

```bash
cp .env.example .env.local   # 填入 DEEPSEEK_API_KEY
pnpm install
pnpm dev
```

打开 http://localhost:3000 。缺少 key 时，界面会提示 "DEEPSEEK_API_KEY is not set…"。

其他命令：`pnpm test`（映射函数的单测）、`pnpm typecheck`、`pnpm build`。

## motet-ui 怎么接进来的

只有三步，都在仓库里：

1. `pnpm add motet-ui`，然后在 [app/globals.css](app/globals.css) 里 `@import 'motet-ui/styles.css'` 一次（放在 `@import 'tailwindcss'` 之后）。库不强制 Tailwind，但用了就必须是 v4。
2. 用 [MotetProvider](components/chat.tsx) 包住页面（等价于 `<div className="motet" data-mt-theme="obsidian">`）。所有 `--mt-*` 设计令牌和 `.motet` 作用域样式只在它内部生效。
3. 聊天组件从 `motet-ui` 引入：`ChatMessage`、`PromptComposer`、`ModelSelector`。关键是 `ChatMessage` 不接受一整段字符串，它接受 `parts`：`text` / `reasoning` / `tool` / `code` / `sources` / `file` / `data`，每种 part 由库里对应的组件渲染（`reasoning` → `ThinkingAccordion`、`tool` → `ToolCallCard`）。

`useChat` 的 `UIMessage` 也是「parts 数组」，所以只需要一个映射函数就能接上：[lib/chat.ts](lib/chat.ts) 的 `toMotetParts()` 把 `text` 和 `reasoning`（按 `state` 转成 `thinking` / `done`）转成 `ChatMessagePart[]`。

> 已知问题（motet-ui 0.1.0）：`.motet-animate-fade-in` 的 keyframes 动画改的是 `transform`，而 CSS 动画优先级高于行内样式，会盖掉 floating-ui 定位浮层用的行内 `transform`，导致 `ModelSelector` / `Select` 的菜单跑到页面左上角。[app/globals.css](app/globals.css) 里对 portal 浮层把动画换成 `translate`（与 `transform` 叠加）作为临时修正；库里根治要改 `base.css` 的 keyframes，或让 `usePosition` 改用 `left` / `top` 定位。

## 流式链路

```
PromptComposer → sendMessage() → POST /api/chat
  → streamText({ model: deepseek(...) }) → toUIMessageStreamResponse()
  → useChat 增量更新 messages → toMotetParts() → <ChatMessage streaming />
```

- [app/api/chat/route.ts](app/api/chat/route.ts)：服务端才拿得到 API key。用 `convertToModelMessages` 把 UI 消息转成模型消息，`toUIMessageStreamResponse` 输出 `useChat` 能读的 SSE 流；`onError` 把错误（含缺 key）翻成可读提示。系统提示词要求模型用提问的语言回答。
- [components/chat.tsx](components/chat.tsx)：`useChat()` 默认打 `/api/chat`。`status` 为 `submitted` / `streaming` 时给最后一条 assistant 消息加 `streaming`，`ChatMessage` 就会显示尾部光标并暂时收起操作栏；`stop()` 接 Stop 按钮。
- `ModelSelector` 里的两个 id 是 `deepseek-flash`（V4.x Flash 别名）和 `deepseek-v4-pro`（旧的 `deepseek-chat` / `deepseek-reasoner` 已下线）；`resolveModel()` 在服务端做白名单校验。联网搜索官方注明支持 V4 Pro，所以开 `Search` 时固定用它。
- 三个模式 chip 的处理：`PromptComposer` 固定渲染三个，`modes` 是必填 prop，库没有隐藏单个 chip 的开关。
  - `Think` → 请求体 `think`，控制 `providerOptions.deepseek.thinking`（chat 端点写 `thinking.type`，Responses 端点写 `reasoning.effort: none` 表示关闭）；推理流实时进 `ThinkingAccordion`。
  - `Search` → 请求体 `web`，走 Responses API（`deepseek.responses()` + `deepseek.tools.webSearch()`），因为 chat 端点会丢弃服务端工具；工具调用经 `isToolUIPart` / `getToolName` 映射成 `tool` part 交给 `ToolCallCard`，`sendSources: true` 的 `source-url` 交给 `SourceCitations`。
  - `Deep search` → DeepSeek 没有对应的「深度搜索」能力（`reasoningEffort` 只是思考强度），按「不支持就去掉」从页面移除：[app/globals.css](app/globals.css) 用 `display:none` 隐藏 chip 组的第一个按钮（同时移出 tab 顺序和无障碍树）。
- 主题切换：header 里的 `SegmentedControl` 改 `MotetProvider` 的 `theme`（`obsidian` / `paper`），存到 localStorage 的 `motet-chat-theme`。服务端固定渲染 Obsidian，hydration 后才同步，避免属性不匹配；portal 浮层会自动复制根的主题。

## 想扩展成真正的 agent

联网搜索已经是服务端工具（`webSearch`）了，[lib/chat.ts](lib/chat.ts) 也已有 `isToolUIPart` / `getToolName` 的 `tool` 映射。要接**自己定义的工具**，再按官方 [AI SDK 指南](https://rodson.github.io/motet-ui/zh/docs/ai-sdk/) 给 `streamText` 加 `tools` + `stopWhen: isStepCount(…)`，工具调用就会同样显示在 `ToolCallCard`；`source-url` → `SourceCitations` 已经接好。Markdown 渲染用 `ChatMessage` 的 `renderText` 插槽自己传（库不内置 Markdown renderer）。
