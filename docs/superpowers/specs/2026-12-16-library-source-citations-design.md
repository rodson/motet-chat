# 库默认渲染交互式引用（sources part）设计

**日期：** 2026-12-16
**状态：** 用户已批准（方案 1：ChatMessage 内建 sources part + 弹出层；favicon 来自 Tavily）

## 意图与为什么

用户看到参考截图里「N sources」触发按钮 + 带 favicon 的来源浮层，要求「页面引用改成类似这样的交互，在 motet-ui 默认支持，不需要在使用端添加代码」，并明确「需要获取截图的 favicon」。

当前库 `ChatMessagePart` 只有 `text` / `process`，历史 `sources` part 与 `SourceCitations` 在 `90de133` 被删（旧实现还是内联网格，不是浮层）。于是 app 自绘 [components/message-citations.tsx](../../components/message-citations.tsx) 并在 [chat.tsx](../../components/chat.tsx) 里手动挂一行，这正是 [CLAUDE.md](../../CLAUDE.md) 说的「宿主侧绕路」：应由库补通用能力，宿主只做数据映射。用户确认「按推荐」= 删掉宿主自绘 UI，库从 `sources` part 默认渲染，app 仅在 `toMotetParts` 里把 Tavily 结果映射成数据。

## 目标 / 非目标 / 反目标

- 目标：`ChatMessage` 对 assistant 消息默认渲染「N sources」触发按钮 + portalled、可键盘操作的来源浮层；条目含 favicon、标题、域名、安全外链；`motet-ui/ai-sdk` 适配器自动把 `source-url` 汇总成 `sources` part；app 删除自己的引用组件与 JSX；两仓库测试/CI/构建通过、行为规格文档同步。
- 非目标：改 32 组件 / 46 registry 项计数与 agent-facing 三处清单；新增 `@ai-sdk/*` 或图片依赖；改 `ProcessTimeline` / `PromptComposer`；历史 spec/plan 文档；模型/provider/路由逻辑。
- 反目标：新增独立组件源文件（会把 46 registry 项变 47 并牵动大量计数文档）；前端按域名拼第三方 favicon 服务；让库主动发网络请求；在 app 里保留自绘引用 UI。

## 约束

- 两仓库都**不提交**：`motet-ui`（main）与 `motet-chat`（dev）保留所有未提交改动；没有 Commit 步骤，用验证命令收口。
- 库 `exports` 指向 gitignored `dist/`；改源码必须 `pnpm --filter motet-ui build`；`pnpm registry:build` 重新生成，`apps/docs/public/r` 由 docs build 同步。
- 库模块带 `'use client'`，颜色只用 `--mt-*` token，样式作用域 `.motet`；每个模块渲染时不依赖 `window`/`document`；公开 API 改动要 en/zh 双语文档 + 测试 + changeset。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`；app 收尾 `pnpm test && pnpm typecheck && pnpm build`。
- `package.test.ts` 约束两份 README 的 engines / 六个 provider key + `TAVILY_API_KEY` / 三个 base URL；改 README 时两份一起。
- favicon 是「库无网络请求」约定的唯一例外，且必须由宿主数据驱动：只渲染 `favicon` 字段里的 http(s) URL，`referrerPolicy="no-referrer"`，加载失败退回域名首字母徽标；同步修正 AGENTS.md / 两份库 README 里的绝对表述。

## 考虑过的方案

1. **`ChatMessage` 内建 `sources` part + 弹出层（选定）**：`ChatMessagePart` 加 `{ type:'sources'; sources: CitationSource[] }`；浮层实现放在 `chat-message.tsx` 内部（复用 `MotetPortal` / `usePosition` / `useEscape` / `useOutsideClick` / `usePaintLayer`）；`ai.ts` 只多导 `CitationSource` 类型。无新源文件、无计数变化。
2. **新增 `SourceCitations` 组件文件**：组件边界更清晰，但 registry 是「一个源文件 = 一个 item」，46→47，需改 AGENTS.md / SKILL.md / llms.txt / 双语页面 / 计数测试。
3. **只做库组件、app 继续自绘**：不满足「默认支持」，排除。

**用户选择 1；favicon 取法选 Tavily `include_favicon: true`**（服务端已有请求里顺带返回 `results[].favicon`，浏览器只加载 provider 给的 URL），而非前端按域名拼 Google favicon 服务（每个域名多一次第三方请求、泄露域名）。

## 设计

**库 `motet-ui`（新能力）**

1. `chat-message.tsx`：导出 `CitationSource = { id: string; title: string; url: string; favicon?: string; domain?: string }`；`ChatMessagePart` 加 `{ type: 'sources'; sources: CitationSource[] }`。`ai.ts` barrel 导出该类型。
2. 同文件内实现 `SourcePopover`：`ChatMessage` 对 `role === 'assistant'`、非 `streaming`、`sources.length > 0` 的 part 渲染；触发按钮含最多 3 个 favicon 叠放（无 favicon 用域名首字母徽标）、`"N source(s)"` 文案与 chevron，`aria-expanded` / `aria-controls`；面板经 `MotetPortal themeFrom` + `usePosition`（左对齐、offset 8）+ `usePaintLayer` 渲染，`aria-label="Sources"`，`max-h-[min(50vh,320px)] overflow-y-auto`；条目为 `<a>`（`target="_blank"` + `rel="noreferrer noopener"`，仅 http(s)），显示 favicon `<img>`（失败退回徽标）、标题、`getCitationDomain()` 得到的域名；Escape / 点外部关闭并把焦点还给触发按钮，Tab 可进入链接。`streaming` 时不显示。
3. `adapters/ai-sdk/to-motet-parts.ts`：把 `source-url` parts 汇总去重、过滤非 http(s)，在结果末尾追加一个 `sources` part（`source-document` 等仍忽略）；`tests/ai-sdk` 覆盖。
4. 文档/生成物：en/zh `chat-message.mdx` 的 description / usage / part 类型说明与 `ChatMessageSourcesDemo` 预览、`ai-previews.test.tsx`、库 README 与根 README 的「无网络请求」表述、AGENTS.md 对应句子、changeset（minor）、`registry:build` 与 `dist/` 重建。

**app `motet-chat`（删绕路）**

- `lib/tavily.ts` 请求加 `include_favicon: true`，结果映射出 `favicon?: string`；`lib/tavily.test.ts` 覆盖。
- `lib/chat.ts` 的 `toMotetParts` 收集 Tavily 工具结果 `results[]` 与 `source-url` parts，按清理后 url 去重、只放行 http(s)、剥 `ws_call_id=` 片段，追加 `{ type:'sources', sources }`；删掉「库不再有 sources part」的注释及其用例改写。
- 删 `components/message-citations.tsx`、`components/message-citations.test.tsx` 与 `chat.tsx` 的 `<MessageCitations …>` 一行及 import。
- 两份 README 与 `CLAUDE.md`：把「库只有 text/process 两种 part、引用列表宿主自绘」改成「三种 part、库默认渲染交互式 sources 浮层、favicon 来自 Tavily `include_favicon`」；保留其余接线描述。

## 留给实现者的判断

- 弹出层作为 `chat-message.tsx` 的内部组件而非新的公开组件，避免 registry/计数文档扩散；`CitationSource` 是唯一新增的公开类型。
- `getCitationDomain` 保留历史语义：显式 `domain` 优先，否则 URL hostname 去掉 `www.`，解析失败退回原字符串。
- 设计/计划文档沿用两仓库 `docs/superpowers/{specs,plans}/` 未跟踪文件惯例，不提交。
