**English** | [简体中文](./README.zh-CN.md)

# motet-chat

A minimal streaming chat app built with the AI components from [motet-ui](https://github.com/rodson/motet-ui), `useChat` from AI SDK 7, and six official `@ai-sdk/*` providers. No client-side tool loop; just a chat page, a history sidebar, and a few API routes backed by a SQLite file.

## Run it

```bash
cp .env.example .env.local   # fill in the keys for the models you want
pnpm install
pnpm dev
```

`GET /api/models` reads the keys on every request and returns the model ids that are available; the selector shows all seven models and **disables those without a key**. Add a key to `.env.local` and restart the server — no rebuild needed. With no keys at all, the selector is replaced by a disabled "未配置模型" button and the thread shows a configuration hint; a direct `POST /api/chat` for an unconfigured model returns 400 naming the missing key.

| Provider | Key | Model id |
|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-flash`, `deepseek-v4-pro` |
| Moonshot (Kimi) | `MOONSHOT_API_KEY` | `kimi-k3` |
| Alibaba (Qwen) | `DASHSCOPE_API_KEY` | `qwen-plus` |
| OpenAI (ChatGPT) | `OPENAI_API_KEY` | `gpt-5.6` |
| Anthropic (Claude) | `ANTHROPIC_API_KEY` | `claude-opus-5-5` |
| Google (Gemini) | `GOOGLE_GENERATIVE_AI_API_KEY` | `gemini-3.8-flash` |

Kimi and Qwen use the China endpoints (`https://api.moonshot.cn/v1`, `https://dashscope.aliyuncs.com/compatible-mode/v1`). OpenAI / Anthropic / Google use their SDK defaults, optionally overridden with `OPENAI_BASE_URL`, `ANTHROPIC_BASE_URL`, `GOOGLE_BASE_URL` for proxies or regional endpoints; you are responsible for their network reachability. All keys stay on the server — only model ids and booleans reach the browser.

Open http://localhost:3000 . Requires Node ≥ 22.13 (or ≥ 23.4) for the built-in `node:sqlite` used by the history store (no extra dependency to install); older Node needs `--experimental-sqlite`, and the chat route imports the storage layer at module load.

Conversations are stored in `data/chat.db`, created lazily on the first request and gitignored; override the path with `CHAT_DB_PATH` (`:memory:` works for tests). There is no login: everyone who can reach the same server sees the same history. The SQLite file needs a writable filesystem, so this setup targets local dev or a single-instance deployment, not serverless.

Other commands: `pnpm test` (unit tests for the mapper, storage layer, routes and sidebar), `pnpm typecheck`, `pnpm build`.

## How motet-ui is wired in

Three steps, all in this repo:

1. `pnpm add motet-ui`, then `@import 'motet-ui/styles.css'` once in [app/globals.css](app/globals.css), after `@import 'tailwindcss'`. Tailwind is optional, but if you use it, it must be v4.
2. Wrap the page in [MotetProvider](components/chat.tsx) (equivalent to `<div className="motet" data-mt-theme="obsidian">`). All `--mt-*` design tokens and `.motet`-scoped styles only apply inside it.
3. Import the chat components from `motet-ui`: `ChatMessage`, `PromptComposer`, `ModelSelector`. The key idea is that `ChatMessage` takes `parts` rather than a string: `text` / `reasoning` / `tool` / `process` / `code` / `sources` / `file` / `data`, each rendered by the matching library component (`reasoning` → `ThinkingAccordion`, `tool` → `ToolCallCard`, `process` → `ProcessTimeline`).

The library ships no Markdown renderer; [components/markdown.tsx](components/markdown.tsx) plugs `react-markdown` + `remark-gfm` into `renderText`, sends fenced blocks to `CodeBlock`, and `.motet .markdown` maps Typography's prose colours to `--mt-*` so both themes stay native.

`UIMessage` from `useChat` is also an array of parts, so one mapping function connects them: `toMotetParts(message, { streaming })` in [lib/chat.ts](lib/chat.ts) turns a turn into `ChatMessagePart[]`. An assistant turn that thought or called tools becomes one `process` part (every reasoning and tool part as a step, narration text as `note` steps), followed by the answer.

> Published motet-ui 0.1.0 animated `transform` in `.motet-animate-fade-in`; a CSS animation outranks floating-ui's inline `transform`, so `ModelSelector` / `Select` menus landed in the top-left corner. The library fixed it by animating `translate` instead, and 0.2.0 ships that fix — no `motet-portal-fade-in` workaround is needed here. This app declares `^0.2.0` and still links the local library to verify fixes that are not released yet.

## The streaming path

```
PromptComposer → sendMessage() → POST /api/chat (chatId, model in body)
  → streamText({ model: resolveLanguageModel(modelId) }) → toUIMessageStreamResponse({ onEnd })
  → useChat updates messages incrementally → toMotetParts() → <ChatMessage streaming />
```

- [app/api/chat/route.ts](app/api/chat/route.ts): the API keys only exist on the server. [lib/providers.ts](lib/providers.ts) maps the selected id from the [lib/models.ts](lib/models.ts) registry to one `LanguageModel` and that provider's thinking options, so there is still a single `streamText` call. `convertToModelMessages` turns UI messages into model messages, and `toUIMessageStreamResponse` emits the SSE stream that `useChat` reads; `onError` turns stream failures into a readable message, while a missing key is rejected with a 400 before streaming. The request body carries a `chatId`, and `onEnd` saves the updated message list after the stream ends (see [Conversation history](#conversation-history)). The system prompt asks the model to reply in the language of the question.
- [components/chat.tsx](components/chat.tsx): `useChat()` posts to `/api/chat` by default. While `status` is `submitted` / `streaming`, the last assistant message gets `streaming`, so `ChatMessage` shows a trailing cursor and holds back its action bar; `stop()` is wired to the Stop button.
- The process block: `toMotetParts()` gives it `status: 'running'` while the turn streams and `'done'` after, so it stays open during the turn and closes itself when the turn finishes.
- The route records `metadata.modelId` at `start` and `metadata.durationSeconds` at `finish`; the model id becomes the message's model-name header, so switching the selector does not relabel earlier messages. Its process header shows `Worked for … · N steps`; a turn stopped before it finished shows the step count alone.
- The seven ids in `ModelSelector` come from [lib/models.ts](lib/models.ts); `resolveModel()` validates them on the server, and the route checks that the provider's key is set. The `Search` chip is enabled only with `DEEPSEEK_API_KEY` **and** a DeepSeek model selected; switching to another provider turns it off and disables the chip (`webSearchAllowed` + `disabledModes`). Web search still uses the DeepSeek Responses API with `deepseek-v4-pro`, so a search turn is labelled "DeepSeek V4 Pro".
- The mode chips: `modes` is a required prop; `visibleModes={{ deepSearch: false }}` leaves out the chip this demo cannot support, `disabledModes` disables `Search` when it is unavailable, and `toolbar` places `ModelSelector` beside the chips. The library renders only the chips the host asks for, so nothing here depends on its internal DOM.
  - `Think` → `think` in the request body, mapped by `providerOptionsFor()` to each provider's own option (`deepseek.thinking`, `moonshotai.reasoningEffort`, `alibaba.enableThinking`, `openai.reasoningEffort`, `anthropic.thinking`/`effort`, `google.thinkingConfig`); Kimi K3 and Claude Opus 5.5 always think, so "off" only lowers their effort. Reasoning streams into the process block as `Thought:` steps.
  - `Search` → `web` in the request body, using the Responses API (`deepseek.responses()` + `deepseek.tools.webSearch()`), because the chat endpoint drops provider-executed tools. Tool calls are mapped through `isToolUIPart` / `getToolName` into steps of the process block (`Searched the web: …`, `Opened a page: …`), and `source-url` from `sendSources: true` goes to `SourceCitations`.
  - `Deep search` → DeepSeek has no matching "deep search" capability (`reasoningEffort` is thinking strength, not search), so `visibleModes` removes the chip from the DOM, the tab order and the accessibility tree.
- Theme switch: the sun/moon button in the sidebar footer toggles `MotetProvider`'s `theme` (`obsidian` / `paper`) and stores it under `motet-chat-theme` in localStorage. The server always renders Obsidian and syncs after hydration to avoid an attribute mismatch; portalled overlays copy the root's theme automatically.

## Conversation history

```
send(chatId) → POST /api/chat → onEnd → saveChat() → chats table
GET /api/chats → sidebar list → GET /api/chats/[id] → setMessages() → continue the chat
```

- [lib/db.ts](lib/db.ts) opens one SQLite file lazily; [lib/history-store.ts](lib/history-store.ts) upserts the whole `UIMessage[]` as JSON in a single `chats` row. [lib/history.ts](lib/history.ts) holds the pure helpers: validation, list summaries, and the title taken from the first user message's first text part (truncated to 40 characters, falling back to "New chat").
- [app/api/chat/route.ts](app/api/chat/route.ts) validates `chatId` (a client-generated `crypto.randomUUID()`), passes `originalMessages` for persistence mode, and saves from `onEnd` — including when the user pressed Stop. A conversation appears implicitly on that first response; there is no create endpoint.
- `GET /api/chats` returns summaries without message bodies, `GET /api/chats/[id]` returns one full conversation, and `DELETE /api/chats/[id]` removes it. Corrupt rows are skipped rather than crashing the list.
- [components/chat-history.tsx](components/chat-history.tsx) renders the sidebar; [components/chat.tsx](components/chat.tsx) keeps one `useChat` instance, switching conversations with `stop()` + `setMessages()`, and refreshes the list when a stream settles. The next `sendMessage` posts the restored history, so the model sees the earlier turns.

## Extending it into a real agent

Web search is already a server-side tool (`webSearch`), and [lib/chat.ts](lib/chat.ts) already maps tool parts with `isToolUIPart` / `getToolName`. To add **your own tools**, follow the official [AI SDK guide](https://rodson.github.io/motet-ui/en/docs/ai-sdk/): add `tools` + `stopWhen: isStepCount(…)` to `streamText`, and those calls show up as `Ran <name>` steps in the process block the same way; `source-url` → `SourceCitations` is already wired. Markdown is already wired: `components/markdown.tsx` uses `react-markdown` + `remark-gfm` with `@tailwindcss/typography`, passes `renderMarkdown` through `ChatMessage`'s `renderText` slot for the answer and `renderStepDetail` for thinking-step bodies, hands fenced blocks to `CodeBlock`, and maps prose colours to `--mt-*` in `app/globals.css`. The library itself bundles no Markdown renderer.
