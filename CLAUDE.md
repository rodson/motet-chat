# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 仓库定位

这是一个能跑起来的流式 AI chat 应用，也是 motet-ui 的第一期 agent harness 验证场：Next.js 16 App Router + AI SDK 7（`ai`、`@ai-sdk/react`、六个 `@ai-sdk/*` provider）+ `motet-ui` 组件 + `node:sqlite` 会话存储 / 会话工作区（SQLite 虚拟文件）。

它同时是 **motet-ui 的真实消费者和完备性验证场**。写这个 app 的目的之一是暴露组件库缺失或别扭的 API：当某个需求只能靠 `display:none`、脆弱的 CSS 选择器、重复的状态兜底或大段宿主侧适配来实现时，先判断是不是库本身的缺口，优先去 `../motet-ui` 修库（补通用 prop、修可访问性、修主题/定位），然后回到这里用正常 API 接线并删掉 workaround。只有确实属于宿主布局或应用状态的部分（例如按日期分组的会话侧栏、主题持久化）才留在 app 侧。库侧的改动要能被其他消费者复用，不能把本 app 的模型、provider、路由逻辑塞进组件库。

`README.md` / `README.zh-CN.md` 是行为规格（流式链路、provider、agent harness、历史会话、motet-ui 接线、已发现的库问题），改行为时两份一起更新；`package.test.ts` 会断言两份 README、`.env.example`、`package.json` 的 engines/依赖/key 描述一致（keys 含 `AGENT_APPROVAL_SECRET`）。

## Commands

Node ≥ 22.13（或是 ≥ 23.4）才能无 flag 使用 `node:sqlite`；用 pnpm。

```bash
pnpm install
cp .env.example .env.local   # 只填需要的 key；key 只存在于服务端
pnpm dev                     # http://localhost:3000，加 key 后重启 dev server 即可，无需 rebuild
pnpm build                   # next build（Turbopack）
pnpm start
pnpm typecheck               # tsc --noEmit
pnpm test                    # vitest run，全量
pnpm test lib/chat.test.ts   # 单个测试文件
pnpm exec vitest run lib/chat.test.ts -t "sources"   # 单个用例
```

`pnpm test -- <file>` 里的 `--` 会被 vitest 忽略并跑全量，单文件不要加 `--`。本仓库没有 lint 脚本；ESLint 在库仓库（`pnpm lint`）。

测试与源码同目录，命名 `*.test.ts(x)`。Vitest 默认 node 环境，组件测试在文件第一行用 `// @vitest-environment jsdom` 开启；globals 关闭，[vitest.setup.ts](vitest.setup.ts) 负责 jest-dom 和 `afterEach(cleanup)`。DB 测试用 `vi.stubEnv('CHAT_DB_PATH', ':memory:')`，流式路由测试 `vi.mock('ai')` / `vi.mock('@ai-sdk/deepseek')`，主组件测试 `vi.mock('@ai-sdk/react')`。[vitest.config.mts](vitest.config.mts) 里的 `dedupe` / `alias` 是为了让链接进来的库用本仓库的 React 和 lucide-react，不要随手删。

## 修改 ../motet-ui 的闭环

`../motet-ui` 是独立的 pnpm monorepo（`packages/motet-ui` 是库、`apps/docs` 是文档站、`registry` 是 shadcn registry 生成器）。动手前先 `git -C ../motet-ui status --short && git -C ../motet-ui diff`：那里常有尚未提交的本地库修复，避免重复实现或覆盖。

1. 在 app 里复现问题，定位到 `../motet-ui/packages/motet-ui/src/components/{ai,foundation,console}/`，并确认属于库的通用能力缺口。
2. 改库源码 + `packages/motet-ui/tests/` 下的对应测试（新组件/新公开 prop 还要文档；user-facing 改动用 `pnpm changeset`，Conventional Commits）。库的约定：32 个组件分 Foundation / AI / Console 三组，导出 `motet-ui`、`motet-ui/ai`、`/console`、`/foundation`、`motet-ui/styles.css`；每个模块带 `'use client'`；样式经 `scripts/build-styles.mjs` 作用域化到 `.motet`，颜色只用 `--mt-*` token；`MotetProvider` 管 `obsidian` / `paper` 主题；React ≥ 18 peer，Tailwind 可选且必须 v4。
3. **必须重新构建库**：库 `package.json` 的 `exports` 全部指向 gitignored 的 `dist/`，只改 `src/` 不 rebuild 在 app 里看不到变化。

```bash
cd ../motet-ui
pnpm --filter motet-ui build   # tsup（含 dts / 'use client' banner）+ build-styles.mjs → dist/
pnpm --filter motet-ui test
pnpm typecheck && pnpm lint
# 提交前按 CONTRIBUTING.md 的 CI 顺序补跑：
# pnpm --filter motet-ui test:packaging && pnpm registry:build && pnpm --filter docs build
```

4. 回到这里重启 `pnpm dev`，用真实交互验证，再跑 `pnpm test && pnpm typecheck && pnpm build`；删掉 app 侧绕路代码，并同步两份 README 里"库还有哪些限制"的描述。

第一期的闭环决定：**审批 UI 用库 `Modal` + `Button` 由宿主组合**（`size="sm"` + `footer` 里 Approve / Deny / Always allow，另加一个 `askUser` 的 `Modal`，库文档明确过程块不提供审批控件，因此不补库组件、不用 `toolbar`、不写 CSS workaround）；**产物/diff/待办补通用 part**：库给 `ChatMessagePart` 加 `plan` / `artifact` 分支与内部 `PlanList` / `ArtifactCard`（有界纯文本 unified diff、只上报 `onOpenArtifact` / `onDownloadArtifact`），给 `motet-ui/ai-sdk` 的 `ToolPartMapping` 加 `parts?: ChatMessagePart[]`，由适配器合并成每回合一个 `plan` / `artifact` part（排在 `file` 之后、`process` 之前），app 的 [lib/chat.ts](lib/chat.ts) 只填宿主 `rules.tool.parts`。这些改动都带测试、en/zh 文档、预览与 changeset，且必须 rebuild。第一期边界：无 shell/exec、无 steering / 排队消息、无 rewind（只存快照）、挂起审批不能跨刷新续跑、无常驻文件树 UI、无压缩摘要与分层指令重注入、无 `openPage`、无后台 jobs。

库仓库的 `.mise.toml` 固定 Node 22 / pnpm 10.34.3；本机全局 pnpm 可能更新，遇到工具链差异优先遵循它的 `packageManager`。

### 链接与构建配置（改动前要读懂）

[pnpm-workspace.yaml](pnpm-workspace.yaml) 的 `overrides: motet-ui: link:../motet-ui/packages/motet-ui` 让 `package.json` 里声明的 `^0.2.0` 实际解析到本地库源码目录，`minimumReleaseAgeExclude` 是 pnpm 对该 link 与新 AI SDK 版本的放行名单。改动前要留意：本地库源码常带有尚未发布的新 prop，`dist/` 里才有；一旦去掉 override 改用 npm 版本，需确认发布版本包含这些 prop（0.x 的 `^` 不会跨 minor 升级）。[next.config.ts](next.config.ts) 的 `experimental.turbopackAdditionalRoots: '../motet-ui'` 让 Turbopack 跟随链接读到 `dist/styles.css`；[app/globals.css](app/globals.css) 必须先 `@import 'tailwindcss'` 再 `@import 'motet-ui/styles.css'`。

`AGENTS.md` 里由 `next dev` 自动写入、自动重建的块不要删：本项目是 Next.js 16.5.1，API 与训练数据里的 Next.js 有破坏性差异，写代码前查 `node_modules/next/dist/docs/`（有 `llms.txt`），并留意 deprecation 提示。

## 架构（需要跨文件才能看清的部分）

**状态中枢**：[app/page.tsx](app/page.tsx) 只渲染 [components/chat.tsx](components/chat.tsx)。后者是唯一的 `useChat()` 实例，同时持有 model、modes、theme、availability、activeId、会话列表、sidebar/dialog、审批与 `askUser` 状态（`sendAutomaticallyWhen` 用 `lastAssistantMessageIsCompleteWithApprovalResponses(...) || lastAssistantMessageIsCompleteWithToolCalls(...)`，`||` 而非 `&&`）；`MotetProvider`（等价于 `.motet` + `data-mt-theme`）把所有 `--mt-*` token 与库样式限定在内部。纯状态判定（何时刷新列表、能否删除、切换会话是否安全、模式钳制）抽在 [lib/chat-session.ts](lib/chat-session.ts)。服务端固定渲染 Obsidian，hydration 后才从 `localStorage` 同步主题，避免属性不匹配；portalled 浮层自行复制根主题。右侧文件预览用库的 `FilePreviewPane`（`motet-ui/ai`，含 tab 语义、hover 才显现的关闭按钮、查看器与 `--mt-*` 样式），tab 状态、宽度拖拽、显示/隐藏的 header 图标与分屏布局仍由 [components/chat.tsx](components/chat.tsx) 持有，纯的 `openTab` / `closeTab` 在 [lib/file-preview.ts](lib/file-preview.ts)；库通过 `onOpenAttachment` / `onOpenFile` 上报点击，图片缩略图仍用库内 lightbox。宿主经库的 `renderPreview` 扩展点自己供内容：PDF 由 [components/pdf-preview.tsx](components/pdf-preview.tsx) 用 pdf.js 画到 canvas；Office 附件（`.xls/.xlsx/.docx/.pptx`）不解析内容，只由 [components/office-preview.tsx](components/office-preview.tsx) 显示文件名、体积与 `Preview not supported.` 提示，不提供下载按钮（浏览器无法启动系统默认应用）；这个决定在第一期**不翻转**：上传的附件没有下载按钮 / UI，只有工作区生成的产物可经 `app/api/workspaces/[chatId]/files/[...path]/route.ts` 下载（`?download=1`，预览响应带 CSP sandbox）；被复制进 `attachments/` 的文件同样是工作区文件、理论上也能由该路由返回，但 UI 只在 `artifact` part 上给 Open / Download。桌面侧栏在页面流内，移动端复用同一元素作为库 `SlideOverDrawer`（`side="left"` / `hideHeader` / `backdropClassName`）的内容，portal、焦点陷阱、Escape 与关闭遮罩都归库，app 只留 `sidebarOpen` 状态。

**流式链路**：
```
PromptComposer → sendMessage({text, files?}, {body: {chatId, model, think, web}})
  → POST /api/chat（ingestAttachments / snapshotWorkspace / buildSystemPrompt）
  → streamText（单一入口：活跃 tools、stopWhen / timeout / abortSignal / toolCallConcurrency: 1 / prepareStep / toolApproval / experimental_toolApprovalSecret）
  → toUIMessageStreamResponse({sendSources: true})
  → useChat 增量更新（addToolApprovalResponse / addToolOutput 续跑）→ toMotetParts() → <ChatMessage processLabels />（库自己渲染 sources / plan / artifact part）
```
库 `motet-ui/ai-sdk` 的 `toMotetParts()` 是 AI SDK `UIMessage.parts` 与 motet-ui `ChatMessagePart[]` 之间唯一的映射，[lib/chat.ts](lib/chat.ts) 只绑定宿主 `rules`（`reasoning` / `tool` / `answer` / `url` / `duration`），不再自己组装（当前本地库有 `text` / `process` / `sources` / `file` / `plan` / `artifact` 六种 part；`sources` 由库默认渲染成带 favicon 的交互式浮层，`file` part 由库画与 composer 共用的彩色类型图标 chip / 本地 `data:image/*` 缩略图、远程 URL 不加载（用户消息里图片一行、文件一行），适配器把 `file` part 排在 `process` / `text` / `sources` 之前，`plan` / `artifact` 由 `rules.tool.parts` 声明、适配器汇总后排在 `file` 与 `process` 之间（每个 `plan` 是完整快照、最后一个生效，artifact 按 id 后到覆盖））：reasoning / tool 部分和一个 assistant 回合里的过程叙述合成一个 `process` part（`ProcessStep[]`），最后一个非空 text 是答案，之前的 text 变 `note`；`ChatMessage` 的 `streaming` 决定 process 的展开状态与尾部光标/操作栏。answer 正文用库内置 Markdown（围栏块交给 `CodeBlock`），思考步骤正文是 `ProcessTimeline` 的纯文本；`formatDoneLabel()` 给 process 头部补回步数；`avatar` 是 opt-in，本 app 不传，`MotetChatMark` 只用于头部、欢迎页和侧栏页脚。`source-url` 与 Tavily 工具结果的 `results[].url`（`include_favicon` 提供 favicon）由 [lib/chat.ts](lib/chat.ts) 的 `tool` 规则交给库适配器去重、校验后汇成 `sources` part，交给 `ChatMessage` 默认渲染；[app/globals.css](app/globals.css) 只留两条 `@import` 和欢迎页微光。`useStickyScroll` 用 `deps: [messages, status, error]` 自己跟随内容变化，`follow(true)` 用于新回合与恢复会话；app 不再写滚动 effect。

**附件上传**：[lib/attachments.ts](lib/attachments.ts) 是宿主侧的文件读取与上限——用 `FileReader` 把 `File[]` 转成 data URL 的 `FileUIPart`，`ACCEPT` 覆盖纯文本 / PDF / 图片 / 常见 Office 类型与扩展名，`MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5`，超限整批拒绝并给可读提示。[components/chat.tsx](components/chat.tsx) 只持有 `PendingAttachment[]` 与行内错误，把 `attachments` / `onAttach` / `onRemoveAttachment` / `accept` 交给 `PromptComposer`（回形针按钮、隐藏 input、附件条与移除都归库）；`send()` 有附件时传 `sendMessage({ text, files })`，无附件时仍是 `{ text }`，发送、新建和切换会话都清空附件，文字仍必填（库 `canSend` 不变）。服务端单入口与 `convertToModelMessages` 不变，`onEnd` 持久化照旧；但 `POST /api/chat` 在回合开始前会用 `ingestAttachments` 把 file part 复制一份到 `attachments/<清洗名>` 的工作区文件（受同样上限约束的有意双份存储），再由 `snapshotWorkspace` 存快照。data URL 随 `UIMessage[]` 以 JSON 存进 `data/chat.db`，所以必须保留大小/数量上限。不做能力门控、不做文本抽取/OCR，PDF 与 Office 在多数模型上报 provider 错误是预期行为，由 `responseOptions.onError` 转成可读提示。

**服务端单入口**：[app/api/chat/route.ts](app/api/chat/route.ts) 只有一个 `streamText` 调用。[lib/models.ts](lib/models.ts) 是 7 个模型的宿主注册表（id / name / provider / keyEnv），[components/chat.tsx](components/chat.tsx) 用 `PromptComposer` 的 `models` / `model` / `onModelChange` 把它映射成 `{ id, name, disabled }`（内置选择器默认 `compact` + `itemLayout="name-only"`；`SelectOption.disabled` 仍是本项目给库补过的通用能力，但 app 不再使用）；[lib/providers.ts](lib/providers.ts) 用纯函数解析配置、可用模型 id 与 provider 专属 thinking 选项（`providerOptionsFor`），再产出 `LanguageModel`。`Think` 是各 provider 不同选项；`Search` 走 [lib/tavily.ts](lib/tavily.ts) 的 AI SDK `webSearch` 工具（Tavily `/search`，由 `resolveActiveTools` 与工作区工具一起按 env/模式挂载），对 7 个模型通用、模型仍是所选 id，`providerOptionsFor` 始终负责 thinking 选项；系统提示词由 [lib/prompt.ts](lib/prompt.ts) 的 `buildSystemPrompt()` 从活跃能力生成，关掉 Search 就不含该能力；中文提问默认北京时间（UTC+8，服务端日期 +8h 推算出的北京时钟，无 DST / ICU 依赖），英文提问仍用 UTC 日期。历史统一过滤旧 DeepSeek `providerExecuted` 的 tool parts，否则 chat 端点会留下未回答的 function call。`toUIMessageStreamResponse` 的 `originalMessages` 开启持久化模式，`messageMetadata` 在 `start` / `finish` 写入 `modelId` / `durationSeconds`（前者随消息存盘记录所用模型、后者用于 process 头部耗时；本 app 不渲染模型名标题），`onEnd` 在流结束或用户 Stop 后存盘。`GET /api/models` 用 `force-dynamic` 每次请求读 env，把可用性降到 `ModelSelector` 的 `aria-disabled` 选项（全禁用时库自动禁用触发器）、`webSearch`（只看 `TAVILY_API_KEY`）、`capabilities`（同一工具注册表里按 env 可挂载的 id）、`PromptComposer` 的 `disabledModes` 与 `onModesChange`/可用性 effect 里的 `clampWebMode` 兜底，并用 `canSubmit` 把同一套可用性传给 composer（无可用模型时 Send 禁用、Enter 无效，宿主 `send()` 仍保留守卫）。缺模型 key、或 `web` 打开却缺 `TAVILY_API_KEY` 时 `POST /api/chat` 直接 400 报出 key 名，浏览器只拿到 model id 和 boolean。可选 `OPENAI_BASE_URL` / `ANTHROPIC_BASE_URL` / `GOOGLE_BASE_URL`；Kimi / Qwen 固定中国端点。

**会话历史**：[lib/db.ts](lib/db.ts) 懒打开 `data/chat.db`（`CHAT_DB_PATH` 可覆盖，`:memory:` 用于测试），[lib/history.ts](lib/history.ts) 放纯函数（UUID v4 校验、标题、损坏 JSON 容错、把 streaming part 收尾、按日期分组），[lib/history-store.ts](lib/history-store.ts) 把整条 `UIMessage[]` 以 JSON upsert 到单行。`GET /api/chats`、`GET|DELETE /api/chats/[id]`（`GET` 另返回 `workspace` 文件摘要与 `plan`，用于给预览 tab 播种）配合 [components/chat-history.tsx](components/chat-history.tsx) / [components/delete-chat-dialog.tsx](components/delete-chat-dialog.tsx)；`chatId` 由客户端 `crypto.randomUUID()` 生成，第一次回复时会话隐式出现，没有 create 端点。切换会话是 `stop()` + `setMessages()`，下一次 `sendMessage` 会把恢复的历史一起 POST 回去。当前会话 id 写在 `?chat=<id>`，用原生 `history.pushState` / `replaceState` 维护（不用 `useSearchParams`，`/` 保持静态预渲染），刷新与 popstate 由 [components/chat.tsx](components/chat.tsx) 按 URL 恢复会话，纯函数 `chatIdFromSearch` / `chatUrl` 在 [lib/chat-session.ts](lib/chat-session.ts)。无登录，能访问同一服务的人看到同一份历史；SQLite 需要可写文件系统，目标是本地开发或单实例部署，不是 serverless。

**Agent harness（第一期）**：`lib/agent/` 是 provider-中性的服务端分层，仍走上面那个唯一 `streamText` 入口。

- [lib/agent/workspace.ts](lib/agent/workspace.ts) 是 SQLite 虚拟文件存储，[lib/db.ts](lib/db.ts) 新增四张表：`workspace_files(chat_id, path, content, media_type, version, updated_at)`、`workspace_snapshots`（回合开始快照，最近 5 份且每会话快照负载不超过 8 MB，超上限跳过 / 淘汰旧快照；Stop 不回滚、第一期不 rewind）、`agent_runs`（status / step_count / plan_json）、`agent_grants`（会话级授权），全部按 `chatId` 分区；路径规范化只放行工作区相对路径，文本 UTF-8、二进制 base64，单文件与整个工作区都有体积上限（`MAX_WORKSPACE_FILES = 50`、`MAX_WORKSPACE_BYTES = 64 MB`），`editFile` / `writeFile` 支持 `expectedVersion` 过期检查。`ingestAttachments` 把上传文件复制进 `attachments/`，`snapshotWorkspace` 只在最后一条 UI 消息是 user 的回合开始时存快照，审批 / 提问续跑不写快照。[lib/agent/run.ts](lib/agent/run.ts) 读写计划、步数与授权。产物由 `app/api/workspaces/[chatId]/files/[...path]/route.ts` 返回原始字节（预览分支带 CSP `sandbox; default-src 'none'` 与 `nosniff`，`?download=1` 加 `Content-Disposition`）；`GET /api/chats/[id]` 附 `workspace` / `plan` 给预览 tab 播种，没有常驻文件树面板。**上传的附件没有下载按钮 / UI、工作区产物可下载**，`office-preview` 的 `Preview not supported.` + 无下载按钮的决定不翻转。
- [lib/agent/tools.ts](lib/agent/tools.ts) 是唯一注册表（8 个 id：`listFiles` / `readFile` / `writeFile` / `editFile` / `grepFiles` / `updatePlan` / `askUser` / `webSearch`，`openPage` 属第二期），带描述、一行 capability、`kind`（`read` / `write` / `external` / `state` / `interaction`）、`parallelSafe` 与 `requires` 门控；`resolveActiveTools` 只挂载 key/模式允许的工具，`/api/models` 的 `capabilities` 与 [lib/prompt.ts](lib/prompt.ts) 的 `buildSystemPrompt()`（活跃能力、静态护栏、单一 `<custom_instructions>` 插槽、服务端日期）都由同一注册表派生。大结果只回有界句柄（`readFile(path, offset, limit)` 用从 0 开始的字符范围与 `nextOffset` 可续读完整文件），`write_file` / `update_plan` 的有界输出例外地携带 `diff` / `artifact` / `plan`，供 [lib/chat.ts](lib/chat.ts) 的 `rules.tool.parts` 映射成库的新 `plan` / `artifact` part（每个 `plan` 是完整快照、最后一个生效，产物仍按 id 后到覆盖）。
- [lib/agent/permissions.ts](lib/agent/permissions.ts) 的 `decide()` 是 deny → ask → allow、先匹配先生效，`mode` 是服务端常量：read/state/interaction 批准、write/external 问人、虚拟工作区之外的路径硬拒绝；`buildToolApproval` 把它接到 `streamText` 的 `toolApproval`。`AGENT_APPROVAL_SECRET` 只从服务端 env 读进 `experimental_toolApprovalSecret`：**未设置时审批流程本身仍然工作，但不会写入持久化的 "Always allow" 授权（没有签名可验证）**。"Always allow" 发的是 `reason: 'Always allow'` 的签名审批响应，[app/api/chat/route.ts](app/api/chat/route.ts) 先用 `ai/internal` 的 `verifyToolApprovalSignature` 验 SDK HMAC，再以 `grantSpecifier` 从绑定的工具输入派生会话级授权，绝不用客户端给的路径/specifier。权限弹窗不是安全边界；路径校验、工作区隔离、无 shell、无任意网络、key 只在服务端才是。
- [lib/agent/loop.ts](lib/agent/loop.ts) 的 `budgetExceeded` / `prepareAgentStep` 接 `stopWhen: [isStepCount(20), budgetExceeded]` 与 `prepareStep`（只做上下文编辑），配 `timeout`、`abortSignal`、`consumeSseStream`、`toolCallConcurrency: 1`；`onEnd` 在 `saveChat(finalizeMessages(...))` 之外还更新 `agent_runs`。[components/chat.tsx](components/chat.tsx) 用库 `Modal` + `Button` 组合审批与 `askUser` 两个对话框（不用 `toolbar`、无 CSS workaround），经 `addToolApprovalResponse` / `addToolOutput` 与 `sendAutomaticallyWhen` 的 `||` 条件续跑，并把 `onOpenArtifact` / `onDownloadArtifact` 接到工作区路由与 `FilePreviewPane`。`finalizeMessages` 仍过滤挂起审批 part，刷新后从已提交状态继续、不重放审批。第一期边界：无 shell/exec、无 steering / 排队消息、无 rewind、无挂起审批跨刷新续跑、无常驻文件树 UI、无压缩摘要/分层 `AGENTS.md`+`MEMORY.md` 重注入、无 `openPage`、无后台 jobs、不承诺跨进程后台长跑。

**已通过验证反推掉的库缺口**（README 记录了细节）：0.1.0 的 `.motet-animate-fade-in` 动画 `transform`，会盖掉 floating-ui 的内联 `transform` 使下拉菜单跑到左上角——库改为动画 `translate`，0.2.0 已发布该修复；后来 `PromptComposer` 固定渲染三个模式 chip，app 只能用 CSS 隐藏 "Deep search"，库提供了 `visibleModes` / `disabledModes` / `toolbar` 后 app 改用 prop 并删掉 CSS。这类"宿主侧绕路 → 通用库 API"就是这个仓库的验证闭环。后来 `eff2f2d` 精简掉 `disabledModes` / `ModeChip.disabled`，app 又在 `toolbar` 里自绘 `ModeChips`；本轮库给 `PromptComposer` 补了 6 个声明式 props，app 删掉 `toolbar` 与 `ModeChips`，只传数据。

**当前本地库（0.5.0）的方向：宿主拥有数据与内容，控件由 `PromptComposer` 声明式渲染**。库删掉了 `SourceCitations` 等组件，本轮又把 `sources` part 与 `CitationSource` 以交互式浮层形式加回 `ChatMessage`，`avatar` 改成 opt-in，并新增内置 Markdown、`useStickyScroll` 和 `motet-ui/ai-sdk` 适配器；`eff2f2d` 同时精简掉 `visibleModes` / `disabledModes` 与 `ModeChip.disabled`，本轮在 `PromptComposer` 上补回 5 个声明式 props（`models` / `model` / `onModelChange` / `disabledModes` / `noModelsLabel`），内置选择器自己决定紧凑外观与无可用项时的禁用态，让库自己渲染弹层版 `ModelSelector`、两个模式 chip 与默认英文 "No models configured" 空态，`toolbar` 只作为其他消费者的逃生口。本项目的接线：[components/chat.tsx](components/chat.tsx) 删掉 `modelControl`、`ModeChips` 与 `toolbar`，只传 `modes` / `onModesChange` / `disabledModes={{ web: !searchAllowed }}` / `models`（`MODELS` 注册表加 `/api/models` 可用性映射成 `aria-disabled` 选项与「1 available」计数，`models={[]}` 走空态）/ `model` / `onModelChange`（加载中全选项 `disabled`，库据数据禁用触发器；内置选择器默认紧凑、只显示名称，菜单随 `.motet` 主题）；联网搜索由 Tavily 工具提供、不再按模型区分，旧的按 provider 判断已删除；`clampWebMode` 留在 `onModesChange` 与可用性 effect 里，`noModelsLabel` 不覆盖。`SelectOption.disabled` 仍是库里的通用能力，本 app 不再使用，改库后必须 rebuild；引用浮层由库 `ChatMessage` 默认渲染，app 只映射 `sources` part；`processLabels.formatDone` 补回步数（`avatar` 不再传入）；采用内置 Markdown、`useStickyScroll`，删掉 app 的 `react-markdown` / `remark-gfm` / `@tailwindcss/typography` 与 prose CSS；app 改用库 `motet-ui/ai-sdk` 适配器 + `rules`，删掉自己的 mapper 组装逻辑。本轮又给 `SlideOverDrawer` 补了 `side` / `hideHeader` / `backdropClassName` 三个通用 prop、给 `PromptComposer` 补了 `canSubmit`、给 `useStickyScroll` 补了 `deps`、给 `motet-ui/ai-sdk` 适配器补了 `rules`（均含测试、文档与 changeset），app 因此删掉自绘的 backdrop、Escape effect、响应式 wrapper、滚动 effect 与第二套 mapper 组装逻辑，并让 composer 自己表达提交有效性；改库后必须 rebuild。文件上传这一轮，库新增 `ComposerAttachment`（导出自 `motet-ui/ai`）与 `PromptComposer` 的 4 个声明式 props（`attachments` / `onAttach` / `onRemoveAttachment` / `accept`），`ChatMessagePart` 新增 `file` 分支（与 composer 共用的类型色图标 chip / 本地缩略图、远程 URL 不加载，user 与 assistant 消息都画），`motet-ui/ai-sdk` 适配器把 `file` part 排在 `process` / `text` / `sources` 之前（均含 en/zh 文档、预览、测试与 changeset，已 rebuild）；app 继续不用 `toolbar` 逃生口，只传数据给 composer，`lib/attachments.ts` 负责宿主侧读取与上限。两份 README 的 "Composer controls and adapter rules" 一节记录全部决定，改这些行为前先看那里。agent harness 这一轮补的是通用 `plan` / `artifact` part（`PlanList` / `ArtifactCard` 内部组件、有界纯文本 unified diff、`onOpenArtifact` / `onDownloadArtifact` 只上报点击）、`ToolPartMapping.parts` 与适配器合并规则；审批 / 提问 UI 故意**不补库组件**，用现有 `Modal` + `Button` 宿主组合，因为库文档明确 approve/deny 控件是宿主职责。改库后必须 rebuild。
