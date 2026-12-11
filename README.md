**English** | [简体中文](./README.zh-CN.md)

# motet-chat

A minimal streaming chat app built with the AI components from [motet-ui](https://github.com/rodson/motet-ui), `useChat` from AI SDK 7, and `@ai-sdk/deepseek`. No client-side tool loop; just a chat page, a history sidebar, and a few API routes backed by a SQLite file.

## Run it

```bash
cp .env.example .env.local   # fill in DEEPSEEK_API_KEY
pnpm install
pnpm dev
```

Open http://localhost:3000 . Without a key, the UI shows "DEEPSEEK_API_KEY is not set…". Requires Node ≥ 22.13 (or ≥ 23.4) for the built-in `node:sqlite` used by the history store (no extra dependency to install); older Node needs `--experimental-sqlite`, and the chat route imports the storage layer at module load.

Conversations are stored in `data/chat.db`, created lazily on the first request and gitignored; override the path with `CHAT_DB_PATH` (`:memory:` works for tests). There is no login: everyone who can reach the same server sees the same history. The SQLite file needs a writable filesystem, so this setup targets local dev or a single-instance deployment, not serverless.

Other commands: `pnpm test` (unit tests for the mapper, storage layer, routes and sidebar), `pnpm typecheck`, `pnpm build`.

## How motet-ui is wired in

Three steps, all in this repo:

1. `pnpm add motet-ui`, then `@import 'motet-ui/styles.css'` once in [app/globals.css](app/globals.css), after `@import 'tailwindcss'`. Tailwind is optional, but if you use it, it must be v4.
2. Wrap the page in [MotetProvider](components/chat.tsx) (equivalent to `<div className="motet" data-mt-theme="obsidian">`). All `--mt-*` design tokens and `.motet`-scoped styles only apply inside it.
3. Import the chat components from `motet-ui`: `ChatMessage`, `PromptComposer`, `ModelSelector`. The key idea is that `ChatMessage` takes `parts` rather than a string: `text` / `reasoning` / `tool` / `process` / `code` / `sources` / `file` / `data`, each rendered by the matching library component (`reasoning` → `ThinkingAccordion`, `tool` → `ToolCallCard`, `process` → `ProcessTimeline`).

The library ships no Markdown renderer; [components/markdown.tsx](components/markdown.tsx) plugs `react-markdown` + `remark-gfm` into `renderText`, sends fenced blocks to `CodeBlock`, and `.motet .markdown` maps Typography's prose colours to `--mt-*` so both themes stay native.

`UIMessage` from `useChat` is also an array of parts, so one mapping function connects them: `toMotetParts(message, { streaming })` in [lib/chat.ts](lib/chat.ts) turns a turn into `ChatMessagePart[]`. An assistant turn that thought or called tools becomes one `process` part (every reasoning and tool part as a step, narration text as `note` steps), followed by the answer.

> Published motet-ui 0.1.0 animates `transform` in `.motet-animate-fade-in`; a CSS animation outranks floating-ui's inline `transform`, so `ModelSelector` / `Select` menus land in the top-left corner. Fixed in the library source by animating `translate` instead. This app links the local library while verifying the fix — on published 0.1.0, the `motet-portal-fade-in` workaround in `app/globals.css` is needed again.

## The streaming path

```
PromptComposer → sendMessage() → POST /api/chat (chatId in body)
  → streamText({ model: deepseek(...) }) → toUIMessageStreamResponse({ onEnd })
  → useChat updates messages incrementally → toMotetParts() → <ChatMessage streaming />
```

- [app/api/chat/route.ts](app/api/chat/route.ts): the API key only exists on the server. `convertToModelMessages` turns UI messages into model messages, and `toUIMessageStreamResponse` emits the SSE stream that `useChat` reads; `onError` turns failures (including a missing key) into a readable message. The request body carries a `chatId`, and `onEnd` saves the updated message list after the stream ends (see [Conversation history](#conversation-history)). The system prompt asks the model to reply in the language of the question.
- [components/chat.tsx](components/chat.tsx): `useChat()` posts to `/api/chat` by default. While `status` is `submitted` / `streaming`, the last assistant message gets `streaming`, so `ChatMessage` shows a trailing cursor and holds back its action bar; `stop()` is wired to the Stop button.
- The process block: `toMotetParts()` gives it `status: 'running'` while the turn streams and `'done'` after, so it stays open during the turn and closes itself when the turn finishes. The route records `metadata.durationSeconds` at `finish`, which its header shows as `Worked for … · N steps`; a turn stopped before it finished shows the step count alone.
- The two ids in `ModelSelector` are `deepseek-flash` (alias for the current V4.x Flash release) and `deepseek-v4-pro` (the old `deepseek-chat` / `deepseek-reasoner` aliases are retired); `resolveModel()` validates them on the server. Web search is documented as supported on V4 Pro, so `Search` always uses that model.
- The three mode chips: `PromptComposer` always renders all three, `modes` is a required prop, and the library has no switch to hide an individual chip.
  - `Think` → `think` in the request body, controlling `providerOptions.deepseek.thinking` (`thinking.type` on the chat endpoint, `reasoning.effort: none` to disable it on the Responses endpoint); reasoning streams into the process block as `Thought:` steps.
  - `Search` → `web` in the request body, using the Responses API (`deepseek.responses()` + `deepseek.tools.webSearch()`), because the chat endpoint drops provider-executed tools. Tool calls are mapped through `isToolUIPart` / `getToolName` into steps of the process block (`Searched the web: …`, `Opened a page: …`), and `source-url` from `sendSources: true` goes to `SourceCitations`.
  - `Deep search` → DeepSeek has no matching "deep search" capability (`reasoningEffort` is thinking strength, not search), so it is removed from the page: [app/globals.css](app/globals.css) uses `display:none` on the first button in the chip group (also removing it from the tab order and the accessibility tree).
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
