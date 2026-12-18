# 把 motet-chat 改造成真正的 agent — 设计文档

日期：2026-12-18
来源：审核 [tmp.md](../../../tmp.md) 后按用户目标重新设计
参考能力：Claude Code 这类 agent（官方能力文档见文末）
仓库：`/Users/rodson/rodson/motet-chat`（app，`dev`）、`/Users/rodson/rodson/motet-ui`（组件库 monorepo，`main`，工作树干净）
状态：**用户已选方案 A（自建 provider-中性 harness + 会话工作区）；本设计文档仍待批准**

## 意图与为什么

用户要把这个流式 chat **扩展成真正的 agent**，能力参考 Claude Code，并明确"现有设计的问题可以改，按目标进行重新设计"。

对照下来，决定性的差距不是提示词或工具数量，而是**没有 harness**：Claude Code 这类产品的核心是一层围绕模型的执行环境——有状态的工作区、可门控的专用工具面、确定性的权限规则、计划/任务状态、可中断与续跑的循环、分层指令与记忆、可见的 diff 与产物。UI 展示的是"动作、证据、交付物"，不只是聊天气泡。

当前 app 是：一次 `streamText`、一个 `webSearch` 工具、一行 `SYSTEM`、整条 `UIMessage[]` JSON 历史、[lib/chat.ts](../../../lib/chat.ts) 把工具映射成 `process` 步骤、预览面板只看上传的 `data:` 文件。此前那份设计（注册表 + 动态提示词 + `openPage` + 审批 + 三期能力清单）让聊天更诚实、工具更多，但**没有给模型任何可以改变或交付的状态**，因此按目标看重心错了，本文件整体重写它。

**成功长什么样**：给一句任务，agent 拆成可见的计划，读取工作区文件，编辑/生成文件并显示 diff，危险动作先问人，产物能预览/下载；刷新或断线后从已提交的步骤继续而不重跑；用户能在过程中打断、纠正、给一句新要求；跨会话记得项目约定。能力文档里的原则同样要成立："权限弹窗不是安全边界"、"能验证就别相信模型的自述"。

本设计参考的是**能力形态**，不换成 Anthropic SDK；项目仍是 AI SDK 7 + 七个模型 + provider-中性的实现。

## 目标 / 非目标 / 反目标

- **目标**：在现有 Next.js 16 + AI SDK 7 + motet-ui 栈上，建一个 provider-中性的 agent harness：会话工作区（虚拟文件存储 + 快照）、专用工具面、权限与审批、计划/进度、循环与上下文管理、分层指令与记忆、产物/diff 呈现；由 app 暴露的库缺口按 [CLAUDE.md](../../../CLAUDE.md) 闭环去 `../motet-ui` 补通用 part/组件。分期以**端到端可验证的任务**为单位，不以能力清单打勾为单位。
- **非目标**：换框架或换 provider 抽象；改成单一 Anthropic 栈；引入登录/多用户；把 SQLite 换成别的数据库；追求 serverless；第一期实现任意 shell 执行、后台无人值守长任务、完整 durability runtime、语音/图片生成。
- **反目标**：把 `MODELS` / provider / 路由逻辑塞进 `motet-ui`；用 `display:none`、脆弱选择器、`toolbar` 逃生口或 app 侧 CSS workaround 拼 agent UI；在提示词里承诺未挂载的能力；把工具结果、附件或抓来的网页正文当成指令；**把审批弹窗当作安全边界**；让模型直接写宿主真实文件系统或拿到 shell；用 `dangerouslySetInnerHTML` 渲染产物内容。

## 约束

- 技术栈固定：Next.js 16.5.1 / `ai@7.1.4` / `@ai-sdk/react@4.0.199` / 六个 `@ai-sdk/*` provider / `motet-ui@0.5.0`（本地 link，`exports` 指向 gitignored `dist/`）/ `node:sqlite`，Node ≥ 22.13，pnpm，`data/` 可写且 gitignored，目标本地开发或单实例部署。
- 保持服务端单入口 [app/api/chat/route.ts](../../../app/api/chat/route.ts) 的唯一 `streamText`，以及 `useChat` → `toUIMessageStreamResponse` → `motet-ui/ai-sdk` 适配器这条流式链路；`originalMessages`、`generateMessageId`、`messageMetadata`、`sendSources: true`、`onEnd` → `saveChat(finalizeMessages(...))` 保留并扩展，不推翻。
- 无登录、同服务的人共享历史：一切 agent 状态按 `chatId`（UUID v4，`parseChatId` 校验）分区；"记住"默认指**工作区**，不是用户身份。
- 权限规则是**确定性中间件**（deny → ask → allow，先匹配先生效），在工具执行前判定；`toolApproval` 是 `streamText` 顶层配置（`needsApproval` 在 7 已废弃），客户端走 `addToolApprovalResponse`；`experimental_toolApprovalSecret` 防伪造。安全边界是服务端的路径校验、工作区隔离与网络白名单，不是 UI 的 Allow 按钮。
- 工具调用并发：只读工具可并行，写入/外部调用串行；`toolCallConcurrency` / `prepareStep` / `activeTools` 由服务端决定，不暴露给浏览器。
- motet-ui 侧每个新公开 part/prop 都要 `src/` + 测试 + en/zh 文档 + changeset + `pnpm --filter motet-ui build`（`dist/` 才生效）；颜色只用 `--mt-*` token，组件只渲染传入 props，`'use client'`，键盘/ARIA 不退化。app 只传数据、不用 `toolbar`、不写 CSS workaround。
- 提示词英文、UI 文案英文、文档中文；行为变更同步 `README.md` / `README.zh-CN.md` / `CLAUDE.md`，`package.test.ts` 约束两份 README 的 engines、六个 provider key、`TAVILY_API_KEY`、三个 base URL 一致；新 env 必须进 `.env.example` 与两份 README。
- 验证收口：库完整 CI 顺序（`pnpm typecheck` → `pnpm lint` → `pnpm test` → `test:packaging` → `--filter motet-ui build` → `registry:build` → `--filter docs build`），app `pnpm test && pnpm typecheck && pnpm build`，两仓库都不提交，历史 spec/plan 不改写。

## 考虑过的方案

1. **A（用户选定）自建 provider-中性 harness + 会话工作区**：`lib/agent/` 提供工作区、专用工具、权限、循环/上下文、计划与记忆；motet-ui 按 app 暴露的缺口补 `plan` / `artifact`（含 diff/下载）/审批相关通用 part 与组件，适配器扩展 `rules`。保留七模型注册表、`useChat`、现有适配器与 `CLAUDE.md` 的验证闭环。代价：要自己定工作区/快照/权限/上下文的实现与 DB schema，库要改+rebuild，工作量大。
2. B 直接接入现成 harness（Claude Agent SDK 本机跑，或 Managed Agents 托管）：一夜之间有内建工具、权限、hooks、subagents、session、沙箱。代价：把"七模型 provider-中性"翻成单一 Anthropic 栈，`useChat` / `streamText` / `toUIMessageStreamResponse` / 适配器链路基本重写或旁路，与"参考能力"而非"换成它"冲突。排除。
3. C 能力清单式扩展（`tmp.md` 与此前一版设计的方向）：注册表 + 动态提示词 + 更多只读工具 + 审批，不做工作区与执行环境。产出的仍是文本答案，没有可编辑状态、diff 或交付物，达不到目标。排除——**这是用户要求重新设计所否定的方向**。

调研支撑：AI SDK 7 自带 `ToolLoopAgent`、memory（自定义工具）、subagents、policy tool approvals、durability（等人工审批、重连）、`experimental_steering`（仅 `ToolLoopAgent` / `createAgentUIStream` 支持）、sandbox selection、`prepareStep`（可改 `messages` / `system` / `activeTools`）；`@ai-sdk/mcp@2.0.113` 已在依赖树里。也就是说 provider-中性 harness 不必换 SDK 就能建。

## 参考能力 → 本仓库落点

| Claude Code 的能力形态 | 本仓库落点 | 需要替代的部分 |
|---|---|---|
| 循环阶段 gather context → take action → verify results；`tool_use` / `tool_result` 结构化事件 | `streamText` 多步循环 + `UIMessage` parts + `motet-ui/ai-sdk` 适配器 | 现在只有"一次回复 + 可选 5 步搜索"，要常驻循环与预算 |
| `Read` / `Write` / `Edit` / `Glob` / `Grep` 专用工具，只读并行、写入串行 | `lib/agent/tools.ts` 的 typed 工具 + 工作区 | 真实 cwd → **SQLite 虚拟文件存储**（无登录、便于快照） |
| `Bash` 与 OS 级沙箱 | 第一期**不提供**；第三期要真实容器/VM 才有资格谈 | 权限弹窗不是安全边界 |
| permission modes、allow/ask/deny 规则、作用域化的"不再问"、拒绝理由回传模型 | `lib/agent/permissions.ts` + `toolApproval` + grants 表 + `Modal` 审批 UI | 无登录 → grant 作用域到会话/工作区 |
| plan mode、`TaskCreate/TaskUpdate`、长回合进度、Esc 中断与排队消息 | `updatePlan` 工具 + 库 `plan` part；`abortSignal` / `stop()`；第二期 steering | `experimental_steering` 需 `ToolLoopAgent` / `createAgentUIStream` |
| `CLAUDE.md` 分层指令、auto memory、compaction、session resume/checkpoint | 工作区内 `AGENTS.md` + `MEMORY.md` 索引/主题文件 + `prepareStep` 压缩 + 快照表 | JSONL 会话日志 → SQLite 行；git rewind → 快照 |
| skills / hooks / subagents / MCP / plugins | 第三期服务端注册表与生命周期回调 | shell hooks、`.claude/` 文件 → 服务端 registry |
| diff、`Artifact`、checkpoint/rewind、后台任务 | 库 `artifact` part（diff/预览/下载）、`workspace_snapshots`、`agent_jobs` | 文件系统产物 → 工作区记录 + 下载路由 |

**要照抄的设计原则**：确定性与非确定性分离（规则/hooks 强制执行，指令文件只是上下文）；"告诉模型它看不见什么"；渐进披露（技能描述常驻、正文按需，工具 schema 按需）；大工具结果存起来只给句柄；给出可运行、能 pass/fail 的验证；有界自治（步数、时间、预算上限）；"模型的自述不是证据，transcript 与产物才是"。

## 设计

### L0 — 工作区与状态（第一期的地基）

- 新增 `lib/agent/workspace.ts`：**SQLite 虚拟文件存储**，表 `workspace_files(chat_id, path, content, media_type, version, updated_at)`，主键 `(chat_id, path)`。路径只允许工作区相对路径（拒绝 `..`、绝对路径、空段、超长名），`readFile` 返回 `{ content, version }`，`editFile` 带 `expectedVersion` 做 read-before-write 的 staleness 检查；单个文件与整个工作区都有大小上限，内容不做 HTML 注入渲染。
- `workspace_snapshots(chat_id, prompt_id, files_json, created_at)`：每个用户回合**开始前**存一次快照（`prompt_id` 用该回合用户消息 id，保留最近 N 份），提供 rewind 的数据基础；`agent_runs(chat_id, status, step_count, plan_json, compaction_json, updated_at)` 存循环状态；`agent_grants(chat_id, tool, specifier, scope, created_at)` 存"不再问"授权。Stop **不自动回滚**（中断前的已完成工作保留，与 Claude Code 的 Esc 一致），rewind 是第二期能力。
- `GET /api/chats/[id]` 恢复消息时一并返回工作区文件摘要与计划，用于给预览面板播种；刷新后 `useChat` 的 `setMessages()` 与工作区摘要都从服务端状态恢复，不从浏览器本地状态猜。**未决审批的跨刷新续跑是第二期**，第一期不返回、也不重放审批队列。
- 无登录，所以工作区＝会话；不引入用户表，不做跨用户隔离，也不把**工作区生成的文件**塞进 `UIMessage[]` JSON（那是现有 10MB/5 个附件上限的根因）。上传附件的处理见 L1。
- 产物走 `GET /api/workspaces/[chatId]/files/[path]`（校验 chatId 与路径、返回内容；`?download=1` 时带 `Content-Disposition`）；**不**让模型生成的 URL 直接被浏览器加载。

### L1 — 工具面

- `lib/agent/tools.ts` 是唯一注册表，条目形如 `{ id, description, capability, kind: 'read'|'write'|'external'|'state'|'interaction', parallelSafe, permission, requires, create }`。`kind` 决定权限策略，`parallelSafe` 是供将来调度器/UI 用的元数据（第一期并发见 L2）；`capability` 一行喂给 `<capabilities>`；`description` 写详细（官方文档：工具描述要极其明确、合并同类操作、高信号返回、稳定 id）。
- 第一期工具：`listFiles`、`readFile`、`writeFile`、`editFile`、`grepFiles`（工作区，`read`/`write`）、`updatePlan`（`state`，自动批准）、`askUser`（`interaction`，客户端工具）、复用 `webSearch`（`external`）。第二期加 `openPage`（Tavily `/extract`，返回 `{ action: { type:'open_page', url }, results[] }` 以复用 [lib/chat.ts](../../../lib/chat.ts) 的 `Opened a page` 步骤与 `sources` 浮层）。
- **不提供 `Bash`**：官方文档明确 Bash 沙箱不是安全边界，且本项目无登录、任何人可访问同一服务；任意命令执行要等第三期有真实容器/VM 隔离与网络白名单。第三方工具结果（网页正文、附件）一律是数据，不进 system prompt。
- **上传附件在第一期被"复制进工作区"**：`POST /api/chat` 接收现有 `FileUIPart` 后，把每份文件按清洗过的 `attachments/<name>` 写一份到 `workspace_files`（文本类存 UTF-8 文本，图片/PDF/Office 存 base64 并保留 `media_type`），过程沿用 [lib/attachments.ts](../../../lib/attachments.ts) 的 `MAX_FILE_BYTES` / `MAX_FILES` 上限；`convertToModelMessages` 与 composer/adapter 的 `file` part 不变，模型仍看得到原始附件，agent 工具则从工作区读同一份内容。这是**有意的临时双份存储**（受现有上限约束）；第二期把附件改成工作区引用、消息里只留名字与 id，并同步 README 与 `package.test.ts` 的描述。
- **状态传输口径**：第一期不引入 `data-*` UI parts、不新增轮询端点。计划与产物由**工具输出 parts** 经 `motet-ui/ai-sdk` 适配器的 `rules` 扩展映射成 `plan` / `artifact` part（见 L6）；因此 `writeFile` / `updatePlan` 的输出必须带**有界**的 `plan` 数组或 `diff: { before, after }` 片段（"大结果只回句柄"对这两类有意放宽），其余大结果仍只回句柄。这样 `toUIMessageStreamResponse` 的 `originalMessages` / `generateMessageId` / `messageMetadata` / `sendSources` / `onEnd` 链路不变，也不必在本期迁移已 deprecated 的独立流 helper。
- **并发口径**：`toolCallConcurrency: 1` 串行执行一回合内的所有工具调用（`parallelSafe` 只作元数据）。理由：该选项是整次调用的静态上限，设为 1 才能同时保证写入串行与 `editFile` 的 `expectedVersion` 不冲突；`decide` 在 `toolApproval` 里执行，路径/版本校验再在工具 `execute` 里做一遍（纵深防御）。第二期若要并行只读，再引入自定义调度器。

### L2 — 循环、上下文与续跑

- 第一期继续用 [app/api/chat/route.ts](../../../app/api/chat/route.ts) 的单个 `streamText`（`ToolLoopAgent` / `createAgentUIStream` 留给第二期 steering 决策）：`stopWhen: [isStepCount(N), budgetExceeded]`（`StopCondition` 只在步边界且最后一步有工具结果时求值）、`timeout: { totalMs, stepMs, toolMs, tools: {...} }`、`abortSignal: req.signal`、`consumeSseStream: consumeStream`（保证 abort 时 `onEnd` 仍落库）、`toolApproval`、`experimental_toolApprovalSecret`、`prepareStep`（第一期只做工具裁剪/消息压缩，不改 `system`）。
- 循环阶段显式化：gather context（读工作区/指令/搜索）→ take action（写入/编辑）→ verify results（读回或内置校验）；`process` part 展示真实步骤；`ChatMessage.streaming` 决定过程块开合。
- 上下文管理：第一期 `prepareStep` 只做**上下文编辑**（清掉旧的大工具结果）；第二期再加压缩摘要事件（`agent_runs.compaction_json`）与恢复时的分层指令重注入（工作区 `AGENTS.md`、`MEMORY.md` 索引、计划）；不依赖 provider 专属 compaction（七模型通用）。
- `onEnd` 同时持久化 `UIMessage[]`、`agent_runs` 与回合开始快照；`finalizeMessages` 现有的"过滤无结果工具 part"行为**保留**，意味着 `approval-requested` / `approval-responded` 不会进历史：第一期挂起审批时保存的是"不含该调用"的会话，刷新后从已提交状态继续，不重放半审批请求，`lib/history.ts` 不改。断线/刷新靠 chatId + 已提交消息恢复，**不承诺跨进程后台长跑**。

### L3 — 权限与审批（确定性）

- `lib/agent/permissions.ts` 导出纯函数 `decide({ tool, input, grants, mode })` → `'approved' | 'user-approval' | 'denied'`，规则顺序 deny → ask → allow，先匹配先生效。`mode` 第一期取**服务端常量** `'default'`（不新增 composer 选项或库 prop）：`read` / `state` / `interaction` 默认 approved，`write` / `external` 默认 user-approval；硬 deny 只针对**虚拟工作区之外与保留前缀**（`..`、绝对路径、`.motet/` 保留前缀、宿主配置名），`AGENTS.md` / `MEMORY.md` 不 deny（模型要用工作区工具维护它们），虚拟工作区里本来就没有宿主配置文件可泄。
- 汇总成 `streamText` 的 `toolApproval` 映射/函数；`experimental_toolApprovalSecret` 只从服务端 env 读。拒绝理由作为工具结果回给模型，让它换方案（`output-denied` 由适配器的宿主规则显示 `Denied by the user.`）。
- "Always allow" 的 grant **由服务端从已签名的审批响应与实际工具输入派生**（`(chatId, tool, specifier)` 写入 `agent_grants`，只在会话内有效），不接受客户端直接给路径/specifier 字符串；`experimental_toolApprovalSecret` 校验在先。
- 客户端 `useChat` 增 `addToolApprovalResponse({ id: part.approval.id, approved, reason? })`；`sendAutomaticallyWhen` 用**组合条件**：`lastAssistantMessageIsCompleteWithApprovalResponses({ messages }) && lastAssistantMessageIsCompleteWithToolCalls({ messages })`，让审批与 `askUser` 的客户端工具结果都完成后自动继续。审批队列从末条 assistant 的 `approval-requested` parts 派生、一次一个库 `Modal`（`size="sm"` + `footer` 里 `Button` 的 Approve / Deny / Always allow），Escape/关闭等同 Deny。库 AI SDK 指南明确"过程块没有 approve/deny 控件，宿主自己画"，所以这里**不补库**，也不走 `toolbar`。
- 权限弹窗不是安全边界：路径校验、工作区隔离、无 shell、网络白名单才是；所有 key 只在服务端。

### L4 — 计划、进度与可干预

- `updatePlan` 工具写 `agent_runs.plan_json`（`{ id, label, status }[]`），流式链路把它映射成库的 **`plan` part**（新通用 `ChatMessagePart` 变体 + `PlanList` 组件，声明式渲染，风格对齐 `ProcessTimeline`）；`TaskCreate/TaskUpdate` 那套交互形态由这一个 typed 工具 + 一个 part 覆盖。
- `askUser` 是**客户端工具**（服务端不注册 `execute`）：AI SDK 遇到它就把调用停在 UI 消息流里，宿主用另一个 `Modal` + `Button`/输入框收一句自由文本，通过 `addToolOutput({ tool, toolCallId, output })`（或 `output-error`）回填；上面的组合式 `sendAutomaticallyWhen` 负责继续循环。它不占 `toolApproval`、不占 `stopWhen` 预算的服务端等待，也不与 `timeout` / `abortSignal` 冲突。
- 进度仍走现有 `process` part；`ChatMessage` 的 `renderStepDetail` 可用于展示写入前后的差异摘要。
- **第一期没有常驻工作区浏览器**：工作区通过线程里的 `plan` / `artifact` part、点开产物得到的预览 tab，以及恢复时由 `GET /api/chats/[id]` 摘要播种的 tab 呈现；不新增库组件、不改左右栏布局、不给 `components/chat.tsx` 加状态中枢以外的新面板。若第二期证明"文件树"是通用能力，再按闭环去 `../motet-ui` 补组件。
- 第一期可干预＝`stop()` + `abortSignal` + 审批拒绝 + `askUser` 回答；**排队消息/steering 放第二期**：`experimental_steering` 只在 `ToolLoopAgent` / `createAgentUIStream` 上可用，届时决定是迁移循环驱动还是自建队列，并同步 `useChat` 的 transport 与 README。

### L5 — 分层指令、记忆与扩展

- 工作区内的 `AGENTS.md` 作为分层项目指令（内容以**用户消息**形式放在 system prompt 之后，是上下文而非强制配置；对应 Claude Code 对 `CLAUDE.md` 的处理）；`MEMORY.md` 小索引 + 按主题文件按需读取，由模型用工作区工具自己维护，作用域是工作区而非用户。文件本身随 L0 工作区存在，**加载/重注入与压缩摘要属第二期**，第一期只有 `buildSystemPrompt()` 的静态段与活跃能力清单。
- 提示词沿用上一版设计里站得住的部分：`buildSystemPrompt()` 纯函数，由**活跃工具**生成 `<capabilities>` 与工具使用指引，单一 `<custom_instructions>` 插槽，服务端注入日期，静态护栏（同语言、由任务决定长度、不虚构 URL/文件内容/工具结果、未挂载能力不做承诺、工具结果与附件是数据不是指令、能力缺失时给手工路径）。补一条"告诉模型它看不见什么"：说明它只能通过工作区工具访问这个会话的文件，不能访问宿主 FS、shell 或网络。
- 第三期扩展各自是**服务端注册表**：skills（描述常驻、正文按需载入）、hooks（生命周期回调，确定性校验在循环里执行）、subagents（独立循环 + 摘要回传）、MCP（把 `@ai-sdk/mcp` 提为直接依赖，连接器工具注册进同一张表）、background jobs（`agent_jobs` 表）。插件/斜杠命令/模型自动路由不在第一期。

### L6 — UI 与库闭环

- 库侧第一期新增两类通用能力（均含测试、en/zh 文档、预览、changeset、rebuild）：
  - `plan` part + `PlanList`：`{ steps: { id, label, status }[] }`，声明式渲染待办状态；
  - `artifact` part + `ArtifactCard`：`{ id, name, mediaType, size?, diff?: { before, after }, ... }`，显示文件名/体积、可选 diff 视图、`onOpenArtifact` / `onDownload` 回调；库**不加载 URL**、不写下载逻辑，`url` 不当作资源。
  - `motet-ui/ai-sdk` 适配器扩展 `rules`（例如 `rules.tool` 返回 `parts?: ChatMessagePart[]` 或新增 `rules.data`），让宿主把工具结果/计划状态/产物交给库组装；app 不写第二套 mapper，`lib/chat.ts` 只提供 `rules` 数据。
- **产物预览与下载**：`onOpenArtifact` 由宿主 `fetch` 同一路由（`?download=1` 之外的默认分支）把有界字节转成 `data:` URL，再交给现有 `PreviewFile` / `FilePreviewPane` 的 `renderPreview(file, kind)`（PDF 走 pdf.js、图片/文本用库内 viewer）；`onDownload` 让浏览器请求 `?download=1` 的版本拿 `Content-Disposition`。库仍只接本地 `data:` URL、仍不加载远程 URL，因此不需要第三个库 prop。
- **[components/office-preview.tsx](../../../components/office-preview.tsx) 的既有决定不翻转**：上传的 Office 附件继续只显示文件名/体积 + `Preview not supported.`、不给下载按钮。新增的下载能力只针对**工作区生成/编辑的产物**，走上面的路由；两份 README 与 `CLAUDE.md` 要写清"附件不可下载、产物可下载"这个区别，而不是把旧决定改口。
- `ChatMessagePart` 仍是 `text` / `process` / `sources` / `file` + 新增两类；`PromptComposer` 的声明式 props（`modes` / `disabledModes` / `canSubmit` / `models` / `attachments` 等）不动；审批 UI 用 `Modal` + `Button` 宿主组合。
- `/api/models` 从注册表派生 capability 列表（按 env 可挂载的 id），供 `disabledModes` / `canSubmit` 复用；`clampWebMode` 与 `send()` 守卫保留。

### 端到端数据流

```
PromptComposer → sendMessage({text, files?}, {body:{chatId, model, think, web}})
  → POST /api/chat：resolveActiveTools + buildSystemPrompt(活跃能力 + 工作区指令)
  → streamText（stopWhen / timeout / abortSignal / toolApproval / prepareStep）
  → 工具读写 workspace_files / 写 plan_json / 请求审批
  → UI message stream（tool steps、plan part、artifact part、approval-request）
  → useChat → motet-ui/ai-sdk 适配器（宿主 rules）→ ChatMessage 渲染
  → 用户批准/拒绝/停止 → addToolApprovalResponse / stop()
  → onEnd：saveChat(finalizeMessages) + agent_runs + 快照
  → 产物：预览面板 / GET /api/workspaces/[chatId]/files/[path]
```

## 分期与验收

| 期 | 名称与内容 | 完成判据（端到端任务） |
|---|---|---|
| 一 | **能改东西**：L0 工作区/快照、L1 typed 工具、L2 循环与上下文编辑、L3 权限审批、L4 `plan` part、L6 `plan`/`artifact` part 与下载、动态提示词、能力元数据、两份 README/CLAUDE.md 同步 | 给"把上传的 3 个 CSV 汇总成一份 Markdown 报告"：出现计划 → 读取 → 写入 → diff 可见 → 产物可下载 → 刷新后工作区与消息一致、不重跑工具；写操作弹审批、拒绝后可继续；关 Search 时提示词不含搜索能力；库 CI 与 app `test`/`typecheck`/`build` 全过 |
| 二 | **能长跑与被干预**：steering/排队消息（决定 `ToolLoopAgent` + `createAgentUIStream` 与否）、压缩摘要与重注入、分层指令与 auto memory、授权作用域扩展、审批跨刷新续跑、`openPage` + 引用浮层、checkpoint/rewind | 20+ 步任务中途打断并继续；审批挂着去刷新页面再回来仍能继续；长会话不炸上下文；网页读取给出 `Opened a page` 步骤与真实来源；rewind 能回到上一回合的文件状态 |
| 三 | **能扩展**：MCP 连接器、skills、hooks（确定性生命周期回调）、subagents、真实容器/VM 隔离下的 `exec` 工具、后台 jobs/定时任务、`/goal` 式独立验收 | 新增一个连接器不改 chat UI 代码；subagent 只回摘要；`exec` 沙箱有明确网络白名单与凭据隔离；后台任务有 id/状态/停止/通知；"完成"由可验证条件判定而非模型自述 |

每期的"完成"都必须包含：库改动走完整 CI + rebuild、app `pnpm test && pnpm typecheck && pnpm build`、两份 README 与 `CLAUDE.md` 同步、真实交互验证、`git -C ../motet-ui status` 与 app `git status` 符合预期且不提交。

## 测试与文档同步

- 新增 `lib/agent/workspace.test.ts`（路径校验、版本冲突、大小上限、回合开始快照与 Stop 不回滚）、`lib/agent/tools.test.ts`（活跃工具与 capability 一致、kind / parallelSafe、缺 key 工厂不构造、附件复制进工作区）、`lib/agent/permissions.test.ts`（deny→ask→allow、grant 由服务端派生、拒绝理由、保留前缀）、`lib/prompt.test.ts`（无活跃工具不含工具指引、单一自定义指令插槽、静态护栏）、`lib/agent/loop.test.ts`（stopWhen 数组/预算条件只在步边界、`toolCallConcurrency: 1`、prepareStep 上下文编辑）；DB 测试统一 `vi.stubEnv('CHAT_DB_PATH', ':memory:')`。
- 改 [app/api/chat/route.test.ts](../../../app/api/chat/route.test.ts)（`vi.mock('ai')` 捕获 `system` / `tools` / `stopWhen` / `timeout` / `abortSignal` / `toolApproval` / `prepareStep`，`captured` 断言 `consumeSseStream`）、`app/api/models/route.test.ts`（capabilities）、`lib/chat.test.ts`（新 part 与步骤形状）、`lib/history.test.ts`（审批挂起 part 被过滤）、`components/chat.test.tsx`（`vi.mock('@ai-sdk/react')` 补 `addToolApprovalResponse` / `addToolOutput`，断言两个 Modal 与计划/产物 part 接线）、`app/api/chats/routes.test.ts`（恢复时返回工作区摘要）、新增产物路由的下载与预览字节测试。
- 库侧：`packages/motet-ui/tests/ai/` 覆盖新 part 与组件（键盘/ARIA/主题）、`tests/ai-sdk/mapper.test.ts` 覆盖 `rules` 扩展与 part 顺序、`apps/docs` 的 en/zh `props/ai.ts` / `ai-sdk.mdx` / 预览 / blocks、`props-sources.test.tsx` 的类型文本一致、registry 生成物不手改、changeset。
- 两份 README：`Extending it into a real agent` / `想扩展成真正的 agent` 改写成 harness 分层与端到端流程；`The streaming path` / `流式链路`、`Composer controls and adapter rules` / `输入框控件与适配器规则`、`File preview pane` / `文件预览面板` 补工作区、权限、plan/artifact part、下载与 rewind；`CLAUDE.md` 架构段补 `lib/agent/` 与库侧新 part，闭环段记录"审批 UI 用 `Modal` + `Button`、产物/diff/待办补通用 part"的决定；若引入新 env，`.env.example` 与 `package.test.ts` 的 `keys` 同步。

## 本次设计做出的判断（非用户逐项决定，供批准时核对）

1. 工作区用 **SQLite 虚拟文件存储 + 快照表**，不写宿主真实 FS；产物通过校验过的路由下载。理由：无登录、便于路径隔离与 rewind。
2. 第一期**不提供 Bash/exec**；沙箱是第三期的前置条件而非 UI 开关。理由：官方文档明确权限弹窗与 Bash 沙箱都不是安全边界。
3. 保留 `streamText` + `useChat` 单入口；`ToolLoopAgent` / `createAgentUIStream` 的迁移留到第二期 steering 决策，不现在推翻流式链路。
4. 库侧第一期只新增 `plan` 与 `artifact` 两类 part 及适配器 `rules` 扩展；审批 UI 用现有 `Modal` + `Button`，不新增审批组件（库文档明确它是宿主责任）。
5. "记住"默认作用域是工作区/会话，不引入登录与用户身份；分层指令与 auto memory 都是工作区文件。
6. 分期按端到端任务验收，不按能力清单打勾；`tmp.md` 的 P0/P1/P2 清单被重排进上面三层，能力门控的元数据基础并入第一期工具注册表。

reviewer 以"实现者能否照此排期"的角度读完初稿后，以下原需猜测的口径也由本次设计定下（同上，均非用户逐项决定）：

7. **状态传输**：第一期用工具输出 parts 经适配器 `rules` 映射成 `plan` / `artifact` part，不引入 `data-*` parts、不新增轮询端点、不迁移 `toUIMessageStreamResponse`；`writeFile` / `updatePlan` 的有界输出是"大结果只回句柄"的有意例外。
8. **附件**：上传的 `FileUIPart` 保留（模型仍看得到），同时在 `POST /api/chat` 复制一份进 `workspace_files` 供工具读取；受现有 10MB/5 个上限约束的临时双份存储，第二期改成引用。
9. **工作区 UI**：第一期没有常驻文件树，只有线程里的 part、产物预览 tab 与恢复时的摘要播种；不新增第三个库组件、不改布局。
10. **产物预览/下载**：宿主把路由返回的字节转成 `data:` URL 交给 `FilePreviewPane`，下载走同一路由的 `?download=1`；`office-preview` 的"不给下载"决定**不翻转**，新能力只针对工作区产物。
11. **`askUser`**：客户端工具 + `addToolOutput` + 第二个 `Modal`，`sendAutomaticallyWhen` 用审批响应与客户端工具结果两个 helper 的组合条件；不占服务端等待。
12. **权限输入**：`mode` 是服务端常量 `'default'`（不新增 UI 选项）；`updatePlan` 是 `state`（自动批准）、`askUser` 是 `interaction`；硬 deny 只针对工作区之外的路径与保留前缀，`AGENTS.md` / `MEMORY.md` 不 deny；"Always allow" 由服务端从已签名审批与实际工具输入派生 grant。
13. **审批与刷新**：第一期保持 `finalizeMessages` 过滤挂起审批 part，刷新后从已提交状态继续；挂起审批跨刷新续跑是第二期。
14. **快照**：回合**开始前**存快照（`prompt_id` 用用户消息 id），Stop 不自动回滚，rewind 是第二期能力。
15. **并发**：第一期 `toolCallConcurrency: 1` 串行，`parallelSafe` 只作元数据；`decide` 在 `toolApproval` 执行，路径/版本校验在 `execute` 再做一遍。

## 留给实现者的判断

- `isStepCount` 的 N、预算阈值、`timeout` 毫秒数、工作区文件/快照数量上限：服务端常量，默认值与现有 `stepCountIs(5)` 体验相近即可，不暴露成宿主参数。
- `plan` / `artifact` part 的精确字段与组件命名，只要声明式、`--mt-*` token、不加载远程 URL、能让 `props-sources` 与 en/zh 文档对齐；diff 视图可以先做纯文本 unified diff，不引入编辑器依赖。
- 库适配器 `rules` 扩展的具体形状（`rules.tool` 返回 `parts` 还是新增 `rules.data`）：以"app 不写第二套 mapper"为准，配套测试与文档。
- `AGENTS.md` 与 `MEMORY.md` 的注入位置与压缩策略（用户消息 vs `prepareStep` 消息修改），以"压缩后重新注入"和七模型通用为准。
- `experimental_toolApprovalSecret` 的 env 名与缺省行为；若新增 env，必须同步 `.env.example`、两份 README 与 `package.test.ts`。
- 第二期 steering 选 `ToolLoopAgent` + `createAgentUIStream` 还是自建队列：到时按 `useChat` transport 的接线成本决定，并把结论写进 README。

## 验证顺序

1. 库侧按 `CONTRIBUTING.md` 顺序跑完整 CI，确认 `r/*.json` 生成物、catalog 计数、`check-export.mjs` 与 `props-sources` 都过，`dist/` 已重建。
2. app `pnpm test` → `pnpm typecheck` → `pnpm build`；不跑 `pnpm install`（第一期零新依赖）。
3. `pnpm dev` 真实交互：跑一遍第一期的端到端任务、审批批准/拒绝/关对话框、`askUser` 回答、Stop 后刷新、产物预览与下载；确认无 CSS workaround、无 `toolbar`。rewind 与挂起审批续跑留到第二期验证。
4. 两仓库 `git status --short` 只应包含本任务涉及的文件与未跟踪的 `tmp.md`、本文档；不提交；历史 spec/plan 不改写。
5. 用户批准本设计后，进入 `superpowers:writing-plans` 生成第一期实施计划。

## 参考能力文档

- 循环与工具：https://code.claude.com/docs/en/how-claude-code-works.md · https://code.claude.com/docs/en/tools-reference.md · https://code.claude.com/docs/en/agent-sdk/agent-loop.md
- 权限与安全：https://code.claude.com/docs/en/permission-modes.md · https://code.claude.com/docs/en/permissions.md · https://code.claude.com/docs/en/sandboxing.md
- 计划/进度/中断：https://code.claude.com/docs/en/goal.md · https://code.claude.com/docs/en/interactive-mode.md
- 记忆/上下文/会话：https://code.claude.com/docs/en/memory.md · https://code.claude.com/docs/en/context-window.md · https://code.claude.com/docs/en/sessions.md
- 扩展：https://code.claude.com/docs/en/skills.md · https://code.claude.com/docs/en/sub-agents.md · https://code.claude.com/docs/en/mcp.md · https://code.claude.com/docs/en/hooks-guide.md
- 工作区/产物：https://code.claude.com/docs/en/checkpointing.md · https://code.claude.com/docs/en/artifacts.md
- 工具与上下文设计原则：https://platform.claude.com/docs/en/agents-and-tools/tool-use/define-tools.md · https://platform.claude.com/docs/en/agents-and-tools/tool-use/manage-tool-context.md
