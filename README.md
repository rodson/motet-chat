**English** | [简体中文](./README.zh-CN.md)

# motet-chat

A minimal streaming chat app built with the AI components from [motet-ui](https://github.com/rodson/motet-ui), `useChat` from AI SDK 7, and six official `@ai-sdk/*` providers. No client-side tool loop; just a chat page, a history sidebar, and a few API routes backed by a SQLite file.

## Run it

```bash
cp .env.example .env.local   # fill in the keys for the models you want
pnpm install
pnpm dev
```

`GET /api/models` reads the keys on every request and returns the model ids that are available; the selector shows all seven models and **disables those without a key**. Add a key to `.env.local` and restart the server — no rebuild needed. With no keys at all, the selector is replaced by a disabled "No models configured" button and the thread shows a configuration hint; a direct `POST /api/chat` for an unconfigured model returns 400 naming the missing key.

| Provider | Key | Model id |
|---|---|---|
| DeepSeek | `DEEPSEEK_API_KEY` | `deepseek-flash`, `deepseek-v4-pro` |
| Moonshot (Kimi) | `MOONSHOT_API_KEY` | `kimi-k3` |
| Alibaba (Qwen) | `DASHSCOPE_API_KEY` | `qwen-plus` |
| OpenAI (ChatGPT) | `OPENAI_API_KEY` | `gpt-5.6` |
| Anthropic (Claude) | `ANTHROPIC_API_KEY` | `claude-opus-5-5` |
| Google (Gemini) | `GOOGLE_GENERATIVE_AI_API_KEY` | `gemini-3.8-flash` |

Web search is a server-side AI SDK tool that calls Tavily (`https://api.tavily.com/search`) with `TAVILY_API_KEY`; it works with all seven models and does not depend on the model provider. Without that key the `Search` chip is disabled and a direct web request returns 400 naming the key.

Kimi and Qwen use the China endpoints (`https://api.moonshot.cn/v1`, `https://dashscope.aliyuncs.com/compatible-mode/v1`). OpenAI / Anthropic / Google use their SDK defaults, optionally overridden with `OPENAI_BASE_URL`, `ANTHROPIC_BASE_URL`, `GOOGLE_BASE_URL` for proxies or regional endpoints; you are responsible for their network reachability. All keys stay on the server — only model ids and booleans reach the browser.

Open http://localhost:3000 . Requires Node ≥ 22.13 (or ≥ 23.4) for the built-in `node:sqlite` used by the history store (no extra dependency to install); older Node needs `--experimental-sqlite`, and the chat route imports the storage layer at module load.

Conversations are stored in `data/chat.db`, created lazily on the first request and gitignored; override the path with `CHAT_DB_PATH` (`:memory:` works for tests). There is no login: everyone who can reach the same server sees the same history. The SQLite file needs a writable filesystem, so this setup targets local dev or a single-instance deployment, not serverless.

Other commands: `pnpm test` (unit tests for the mapper, storage layer, routes and sidebar), `pnpm typecheck`, `pnpm build`.

## How motet-ui is wired in

Three steps, all in this repo:

1. `pnpm add motet-ui`, then `@import 'motet-ui/styles.css'` once in [app/globals.css](app/globals.css), after `@import 'tailwindcss'`. Tailwind is optional, but if you use it, it must be v4.
2. Wrap the page in [MotetProvider](components/chat.tsx) (equivalent to `<div className="motet" data-mt-theme="obsidian">`). All `--mt-*` design tokens and `.motet`-scoped styles only apply inside it.
3. Import the chat components from `motet-ui`: `ChatMessage`, `PromptComposer` and `useStickyScroll`. `ChatMessage` takes `parts` rather than a string, and the current local build has three part types: `text` (Markdown by default for assistant messages), `process` (rendered by `ProcessTimeline`), and `sources` (an interactive "N sources" popover with favicons, titles and domains). `PromptComposer` renders its two mode chips and the library's `ModelSelector` itself from the declarative `modes` / `disabledModes` / `models` / `model` / `onModelChange` props; a `toolbar` slot remains as an escape hatch, but this app does not use it.

The library's built-in Markdown renderer handles answer text and hands fenced blocks to its `CodeBlock`; the app no longer ships `react-markdown` / `remark-gfm` / `@tailwindcss/typography` or a `renderText` slot. Thinking-step bodies now render as plain text, links do not open in a new tab, and images are dropped. [app/globals.css](app/globals.css) keeps only the two `@import`s and the welcome glow.

`UIMessage` from `useChat` is also an array of parts, so one mapping function connects them: `toMotetParts(message, { streaming })` in [lib/chat.ts](lib/chat.ts) turns a turn into `ChatMessagePart[]`. An assistant turn that thought or called tools becomes one `process` part (every reasoning and tool part as a step, narration text as `note` steps), followed by the answer.

> Published motet-ui 0.1.0 animated `transform` in `.motet-animate-fade-in`; a CSS animation outranks floating-ui's inline `transform`, so popover menus landed in the top-left corner. The library fixed it by animating `translate` instead, and 0.2.0 ships that fix — no `motet-portal-fade-in` workaround is needed here. The local 0.5.0 build keeps `ModelSelector` as a portalled listbox, so this picker does rely on that fix, as do portalled menus in the library's `Select`. This app declares `^0.2.0` and still links the local build to verify changes that are not released yet.

### Composer controls and remaining gaps

The library trimmed several components and props, so the host owns the data and content behind the controls while `PromptComposer` renders the controls; `ModelSelector` is back in the local build and powers the model picker. Nothing here patches the library's internal DOM:

- [components/chat.tsx](components/chat.tsx) feeds `PromptComposer` with `models` / `model` / `onModelChange`, so the library renders its `ModelSelector` (a pill button opening a portalled listbox) over the host registry in [lib/models.ts](lib/models.ts), mapping each model to `{ id, name, disabled }`; `disabled` keeps unconfigured models visible but unselectable as `aria-disabled` options, the built-in picker defaults to `compact` + `itemLayout="name-only"`, narrowing the menu to names with the "1 available" count; when availability is still loading every option is `disabled`, so the library disables the trigger from the data itself. The app passes no picker configuration. With no key at all, `models={[]}` makes the composer render its default disabled "No models configured" button (`noModelsLabel` is not overridden). `SelectOption.disabled` remains a generic library capability (added here with tests, docs and a changeset), but this app no longer uses it. Rebuild `../motet-ui` before running this app; the menu takes the theme of the nearest `.motet` ancestor, and richer option fields (`description` / `tag` / `icon`) are available to hosts that pass them.
- `visibleModes` is gone, but `disabledModes` is back as a `PromptComposer` prop: the composer renders the two `aria-pressed` chips itself, and `disabledModes={{ web: !searchAllowed }}` disables `Search` when `TAVILY_API_KEY` is missing. The app only supplies the `MODELS` registry and `/api/models` availability; `clampWebMode` in [lib/chat-session.ts](lib/chat-session.ts) stays in the `onModesChange` callback and availability effect, so `web` cannot go out in a request it is not allowed in.
- The library renders the `sources` part itself: `ChatMessage` shows an interactive "N sources" trigger and a portalled, scrollable panel; `ChatMessagePart` has `text` / `process` / `sources`, and `CitationSource` is exported from `motet-ui/ai`. [lib/chat.ts](lib/chat.ts) only maps `source-url` parts and Tavily `results[]` into a deduplicated, http(s)-only `sources` part; favicons come from Tavily's `include_favicon` and are browser-loaded only as http(s) URLs, with a letter badge as fallback. The host no longer renders any citation UI.
- `ChatMessage`'s avatar is opt-in, so the host passes `MotetChatMark`; `processLabels.formatDone` restores the step count to the `Worked for …s · N steps` header.
- `useStickyScroll` replaced the hand-written `scrollTop` effect: the thread follows the stream, pauses when the reader scrolls up past 48px, and `follow(true)` pins a new or restored turn.
- Remaining gap: the library's `motet-ui/ai-sdk` `toMotetParts()` adapter is generic — no tool-action parsing, narration-as-`note` steps or "last non-empty text is the answer" rule — so [lib/chat.ts](lib/chat.ts) keeps its own mapper. Step bodies are host-rendered (`renderStepDetail`), while the `sources` popover is the library's default part.

## The streaming path

```
PromptComposer → sendMessage() → POST /api/chat (chatId, model in body)
  → streamText({ model: resolveLanguageModel(modelId) }) → toUIMessageStreamResponse({ onEnd })
  → useChat updates messages incrementally → toMotetParts() → <ChatMessage streaming />
```

- [app/api/chat/route.ts](app/api/chat/route.ts): the API keys only exist on the server. [lib/providers.ts](lib/providers.ts) maps the selected id from the [lib/models.ts](lib/models.ts) registry to one `LanguageModel` and that provider's thinking options, so there is still a single `streamText` call. `convertToModelMessages` turns UI messages into model messages, and `toUIMessageStreamResponse` emits the SSE stream that `useChat` reads; `onError` turns stream failures into a readable message, while a missing key is rejected with a 400 before streaming. The request body carries a `chatId`, and `onEnd` saves the updated message list after the stream ends (see [Conversation history](#conversation-history)). The system prompt asks the model to reply in the language of the question.
- [components/chat.tsx](components/chat.tsx): `useChat()` posts to `/api/chat` by default. While `status` is `submitted` / `streaming`, the last assistant message gets `streaming`, so `ChatMessage` shows a trailing cursor and holds back its action bar; `stop()` is wired to the Stop button.
- The process block: `toMotetParts()` gives it `status: 'running'` while the turn streams and `'done'` after, so it stays open during the turn and closes itself when the turn finishes.
- The route records `metadata.modelId` at `start` and `metadata.durationSeconds` at `finish`; the model id becomes the message's model-name header, so switching the picker does not relabel earlier messages. `formatDoneLabel()` in [lib/chat.ts](lib/chat.ts) puts both the duration and the step count in the process header (`Worked for …s · N steps`, or `Done · N steps`).
- The seven ids in the picker come from [lib/models.ts](lib/models.ts); `resolveModel()` validates them on the server, and the route checks that the provider's key is set. The `Search` chip is effective only when `TAVILY_API_KEY` is set; it works with all seven models, so switching model never turns it off (`clampWebMode` only guards the callback state). The request always uses the selected model id and its normal chat endpoint; with `web` on, the route attaches the Tavily `webSearch` tool plus `stopWhen: stepCountIs(5)` and lets the model continue after the tool returns.
- The mode chips are the composer's own: [components/chat.tsx](components/chat.tsx) passes `modes` / `onModesChange` plus `disabledModes`, so it renders exactly Think and Search — no host `toolbar` and no "Deep search" chip to hide.
  - `Think` → `think` in the request body, mapped by `providerOptionsFor()` to each provider's own option (`deepseek.thinking`, `moonshotai.reasoningEffort`, `alibaba.enableThinking`, `openai.reasoningEffort`, `anthropic.thinking`/`effort`, `google.thinkingConfig`); Kimi K3 and Claude Opus 5.5 always think, so "off" only lowers their effort. Reasoning streams into the process block as `Thought:` steps.
  - `Search` → `web` in the request body; [lib/tavily.ts](lib/tavily.ts) calls Tavily `/search` and returns `{ action: { type: 'search', queries }, results }`. [lib/chat.ts](lib/chat.ts) maps the action to `Searched the web: …` steps and turns `results[].url` / `favicon` into the `sources` part that `ChatMessage` renders by default. `sendSources: true` stays in case a future provider emits real `source-url` parts.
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

Web search is a server-side AI SDK tool (`webSearch` → Tavily) with `stopWhen: stepCountIs(5)`, and [lib/chat.ts](lib/chat.ts) already maps tool parts with `isToolUIPart` / `getToolName`. To add **your own tools**, follow the official [AI SDK guide](https://rodson.github.io/motet-ui/en/docs/ai-sdk/): add `tools` to `streamText`, and those calls show up as `Ran <name>` steps in the process block the same way. Markdown comes from the library: assistant text is rendered by its built-in renderer, fenced blocks by `CodeBlock`, and thinking-step bodies as plain text. `useStickyScroll` keeps the thread pinned while a reply grows and pauses following when the reader scrolls up.
