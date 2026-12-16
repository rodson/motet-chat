# 输入框文件上传（库声明式附件 + 原生 files）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `motet-ui` 的 `PromptComposer` 声明式渲染回形针上传按钮与附件条、`ChatMessage` 与 `motet-ui/ai-sdk` 适配器支持 `file` part；`motet-chat` 用 `sendMessage({ text, files })` 把四类文件原样提交给模型。

**Architecture:** 库侧新增 `ComposerAttachment` 与 4 个 props、`ChatMessagePart` 的 `file` 分支和适配器映射，附带双语文档/预览/测试/changeset 并 rebuild `dist/`；app 侧新增 `lib/attachments.ts` 做 `File[] → FileUIPart[]` 与上限，`components/chat.tsx` 只传数据。服务端 `convertToModelMessages` + `originalMessages` 已覆盖 file part，不改。

**Tech Stack:** pnpm 10.34.3 / TypeScript / React 19 / Next.js 16 / AI SDK 7 `UIMessage`·`FileUIPart` / Vitest 5（库）·4（app）/ Vitest + jsdom / lucide-react / Fumadocs MDX / tsup / @changesets/cli。

**Spec:** `docs/superpowers/specs/2026-12-16-composer-file-upload-design.md`

## Global Constraints

- 两仓库都**不提交**：改动留在 `../motet-ui`（main）与 `motet-chat`（dev）工作区；本计划没有 Commit 步骤，用验证命令收口。spec/plan 文档是 `docs/superpowers/` 下的未跟踪文件。
- 库的公开 API（逐字，用于 `props-sources.test.tsx` 的 `normalize()` 校验）：`export interface ComposerAttachment { id: string; name: string; size?: number; mediaType?: string }`；`PromptComposerProps` 新增 `attachments?: ComposerAttachment[]`、`onAttach?: (files: File[]) => void`、`onRemoveAttachment?: (id: string) => void`、`accept?: string`。`motet-ui/ai` 导出 `ComposerAttachment` 类型。
- 渲染条件：`attachments` 与 `onAttach` **同时**给出才渲染回形针按钮、隐藏 `<input type="file" multiple>` 与附件条；移除按钮只在 `onRemoveAttachment` 给出时渲染。按钮 `aria-label="Attach files"`，每个移除按钮 `aria-label={`Remove ${name}`}`；选完清空 `input.value`。`toolbar` 保留为逃生口，本 app 不用；不引入新依赖、不改库内部 DOM 的 CSS 绕路。
- `ChatMessagePart` 新分支：`{ type: 'file'; mediaType: string; filename?: string; url?: string }`；库只画文件图标 + 文件名（缺省用 `mediaType`）+ 类型徽标，**不**自动加载任意 URL，不渲染 `<img>` / `<a>`。user 角色的早退分支也要画 file part。
- 适配器把 `UIMessage` 的 `file` part 映成 `file` part，放在 `process` / `text` / `sources` 之前；不改变现有 `text` / `process` / `sources` 组装、`rules` 或导出。
- 文字必填：库 `canSend = value.trim().length > 0 && canSubmit` 不变，不做 files-only 发送。app 上限 `MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5`，超限整批拒绝并给可读提示。
- 不做能力门控、不做文本抽取/OCR、不加上传端点/文件存储、不做拖拽粘贴、不做缩略图；PDF/Office 在多数模型上报 provider 错误是预期行为，由 `responseOptions.onError` 转可读提示。
- 库 `exports` 指向 gitignored `dist/`；改源码后必须 `pnpm --filter motet-ui build`，app 才看得到。库模块 `'use client'`、颜色只用 `--mt-*` token；公开 prop / part 变更要 en/zh 双语文档 + 测试 + changeset。
- 库 CI 顺序：`pnpm typecheck` → `pnpm lint` → `pnpm test` → `pnpm --filter motet-ui test:packaging` → `pnpm --filter motet-ui build` → `pnpm registry:build` → `pnpm --filter docs build`；文档站另有 `pnpm --filter docs test`。app 收尾 `pnpm test && pnpm typecheck && pnpm build`。
- app 依赖不变（`motet-ui: ^0.2.0` + `link:` override），不跑 `pnpm install`；`package.test.ts` 约束两份 README 的 engines / provider key / base URL，改 README 时两份一起。
- 现有 `components/chat.test.tsx` 10 个用例（尤其 `keeps Search on when switching to another model` 断言 `sendMessage` 首参恰为 `{ text: 'hello' }`）与库侧 composer / chat-message / mapper 测试不得回归。

## Review Focus

1. 只给 `attachments` 不给 `onAttach`（或反之）时不应出现半个上传控件 → Task 1 的 `does not render attachments without both attachments and onAttach`。
2. 再次选择同一个文件时 `<input type="file">` 的 change 仍应上报 → Task 1 的 `re-selecting the same file reports it again`。
3. user 消息只画 text 的早退分支会吞掉附件 → Task 2 的 `renders file parts for a user message`。
4. `file` part 的 `url` 是 data URL 或任意 URL，不应作为 `<img>` / `<a>` 自动加载 → Task 2 的 `never loads a file url`。
5. 超过 10 MB / 5 个的附件不应进入 `sendMessage`，并给可读错误 → Task 5 的 `addAttachments` 用例、Task 6 的 `refuses an oversized attachment`。

---

### Task 1: `PromptComposer` 声明式附件 props 与组件测试

**Files:**
- Modify: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/src/components/ai/prompt-composer.tsx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/src/ai.ts`
- Test: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/tests/ai/prompt-composer.test.tsx`

**Interfaces:**
- Consumes: 现有 `cn`（`../../lib/utils`）、`ComposerModes`、`ModeChip`、`PromptComposerProps`；lucide-react 的 `Paperclip` / `X`。
- Produces: `ComposerAttachment`（导出自 `motet-ui/ai` 与 `motet-ui` 根入口）、4 个新 props 与渲染规则；Task 3 文档、Task 6 app 接线依赖这些名字。

- [ ] **Step 1: 写失败的组件测试（RED）**

在 `describe('PromptComposer')` 内新增 6 个用例（沿用现有 `Harness`；隐藏 input 用 `container.querySelector('input[type="file"]')` 取，`userEvent.upload`）：

- `renders an attach button and attachment chips from props`：`attachments={[{ id: 'f1', name: 'notes.txt', size: 2048, mediaType: 'text/plain' }]}` + `onAttach={vi.fn()}` + `onRemoveAttachment={vi.fn()}`，断言 `getByRole('button', { name: 'Attach files' })`、`getByText('notes.txt')`、`getByText('2.0 KB')`、`getByText('text/plain')`、`getByRole('button', { name: 'Remove notes.txt' })`；`user.click(getByRole('button', { name: 'Remove notes.txt' }))` 后 `onRemoveAttachment` 收到 `'f1'`。
- `reports the selected files and resets the input`：上传 `new File(['hello'], 'a.txt', { type: 'text/plain' })`，断言 `onAttach` 收到长度为 1、元素 `name === 'a.txt'` 的 `File[]`，且 `input.value === ''`。
- `re-selecting the same file reports it again`：连续两次 `user.upload(input, 同一个 File)`，断言 `onAttach` 调用 2 次（钉住清空 `input.value` 的效果）。
- `forwards accept to the file input`：`accept="image/*,.docx"`，断言 input 的 `accept` 属性、`multiple` 存在、`className` 含 `hidden`。
- `does not render attachments without both attachments and onAttach`：分别只传 `attachments` 与只传 `onAttach`，断言 `queryByRole('button', { name: 'Attach files' })` 与 `container.querySelector('input[type="file"]')` 都为 null；只给 `attachments` + `onAttach`（无 `onRemoveAttachment`）时无 `Remove notes.txt` 按钮。
- `has no a11y violations with attachments`：`<Harness value="hello" modes={modes} attachments={[{ id:'f1', name:'a.txt', size: 12, mediaType: 'text/plain' }]} onAttach={() => {}} onRemoveAttachment={() => {}} />`，`expect(await axe(container)).toHaveNoViolations()`。

大小格式在本任务固定为：`size < 1024` → `${size} B`；`< 1024 * 1024` → `${(size / 1024).toFixed(1)} KB`；否则 `${(size / (1024 * 1024)).toFixed(1)} MB`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodsoncode/motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/prompt-composer.test.tsx`
Expected: FAIL（新 props/按钮尚未实现；原有用例仍通过）。

- [ ] **Step 3: 实现 `ComposerAttachment`、4 个 props 与渲染**

`prompt-composer.tsx`：导出 `ComposerAttachment`（字段与类型见 Global Constraints）；`PromptComposerProps` 加 4 个成员；解构它们；`const showAttachments = attachments !== undefined && onAttach !== undefined`；`inputRef` 指向隐藏 input；`onAttach` 回调取 `Array.from(event.currentTarget.files ?? [])` 并把 `event.currentTarget.value = ''`。`<textarea>` 之前渲染附件条（`flex flex-wrap gap-1.5`，每个 chip 用 `Paperclip` 图标、文件名、可选大小与 `mediaType` 徽标、`X` 移除按钮，样式只用 `--mt-*` token）；底部控件行在 chips / picker 之后、`{toolbar}` 之前放回形针按钮（复用 `ModeChip` 的高度/边框风格，`h-8 w-8`），点击 `inputRef.current?.click()`。隐藏 input 用 `className="hidden"`、`tabIndex={-1}`、`aria-hidden="true"`、`multiple`、`accept={accept}`。不改 `canSend` / Enter / Send / Stop 逻辑。

`src/ai.ts`：`PromptComposer` 的 type 导出行追加 `ComposerAttachment`（根 `src/index.ts` 已 `export * from './ai'`，无需改）。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter motet-ui exec vitest run tests/ai/prompt-composer.test.tsx`
Expected: PASS（原有用例 + 新增 6 个；`keeps the toolbar slot` 不变）。

- [ ] **Step 5: 组件测试套件与类型**

Run: `pnpm --filter motet-ui test && pnpm --filter motet-ui typecheck`
Expected: PASS（库的 `tests/` 不含文档站的 `props-sources.test.tsx`；新 props 的 en/zh 行在 Task 4 补齐并单独验证）。

---

### Task 2: `ChatMessage` 的 `file` part

**Files:**
- Modify: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/src/components/ai/chat-message.tsx`
- Test: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/tests/ai/chat-message.test.tsx`

**Interfaces:**
- Consumes: `ChatMessagePart`、`renderPart`、`renderPartText`、user 角色早退分支；lucide-react `Paperclip`。
- Produces: 新 `file` 分支与共享的附件行渲染，供 Task 3 文档、Task 4/7 验证、Task 6 app 的历史显示使用。

- [ ] **Step 1: 写失败的组件测试（RED）**

在 `describe('ChatMessage')` 内新增 3 个用例：

- `renders a file part with its name and media type`（assistant）：`parts={[{ type: 'file', mediaType: 'application/pdf', filename: 'report.pdf' }, { type: 'text', text: 'Done' }]}`，断言 `getByText('report.pdf')`、`getByText('application/pdf')`、`getByText('Done')`，且 file 行在 `Done` 之前（复用文件顶部的 `before`）；无 `filename` 时显示 `mediaType` 作文件名。
- `renders file parts for a user message`：`role="user"`，`parts=[{ type:'file', mediaType:'image/png', filename:'shot.png', url:'data:image/png;base64,AAAA' }, { type:'text', text:'What is this?' }]`，断言 `getByText('shot.png')` 与 `getByText('What is this?')` 同时存在。
- `never loads a file url`：`url` 给 `https://example.com/a.png` 与 `data:image/png;base64,AAAA` 两种，断言 `container.querySelector('img')` 与 `container.querySelector('a')` 都为 null，且 Copy 文案只含 text part（`copyText` 已只取 `type === 'text'`，用 `getByRole('button', { name: /Copy/ })` 点击后断言剪贴板写入 `'Done'` 之类现有断言风格）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter motet-ui exec vitest run tests/ai/chat-message.test.tsx`
Expected: FAIL（`ChatMessagePart` 无 `file` 分支、user 分支过滤掉非 text part）。

- [ ] **Step 3: 实现 `file` 分支与共享附件行**

`ChatMessagePart` 加 `{ type: 'file'; mediaType: string; filename?: string; url?: string }`；抽一个模块内 `<FileChip part>`（或 `renderFile`），画 `Paperclip` 图标 + `part.filename ?? part.mediaType` + `mediaType` 徽标，只用 `--mt-*` token；**不**把 `url` 写进任何 `src` / `href`。user 早退分支在 text 气泡之前渲染 `parts.filter(p => p.type === 'file')` 的附件行；assistant 的 `renderPart` 加 `case 'file'`。`copyText` 与 `lastTextIndex` 逻辑不变。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter motet-ui exec vitest run tests/ai/chat-message.test.tsx`
Expected: PASS（含原有用例与 axe 检查）。

---

### Task 3: `motet-ui/ai-sdk` 适配器映射 file part

**Files:**
- Modify: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/src/adapters/ai-sdk/to-motet-parts.ts`
- Test: `/Users/rodson/rodsoncode/motet-ui/packages/motet-ui/tests/ai-sdk/mapper.test.ts`

**Interfaces:**
- Consumes: AI SDK `UIMessage` / `UIMessagePart` 的 `file` part（`{ type:'file', mediaType, filename?, url }`）、`ChatMessagePart`（Task 2）、现有 `parts` / `steps` / `sources` 组装。
- Produces: `toMotetParts()` 输出中的 `file` part；Task 7 的 `lib/chat.test.ts` 集成断言依赖其字段。

- [ ] **Step 1: 写失败的适配器测试（RED）**

在 `describe('toMotetParts')` 内新增 3 个用例：

- `maps file parts before text`：`message({ type:'file', mediaType:'image/png', filename:'shot.png', url:'data:image/png;base64,AAAA' }, { type:'text', text:'What is this?' })` → `toEqual([{ type:'file', mediaType:'image/png', filename:'shot.png', url:'data:image/png;base64,AAAA' }, { type:'text', text:'What is this?' }])`。
- `maps a file part with only mediaType and url`：无 `filename` → 输出不含 `filename` 键（`toEqual` 精确钉住）。
- `keeps file parts alongside process and sources`：file + reasoning + text + `source-url` 混合，断言第 1 项是 file，后面 `process` / `text` / `sources` 的形状与顺序跟现有用例一致（沿用 `mapper.test.ts` 里已有的 source 构造方式）。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm --filter motet-ui exec vitest run tests/ai-sdk/mapper.test.ts`
Expected: FAIL（switch 注释里 `file` 仍被跳过）。

- [ ] **Step 3: 实现映射**

`to-motet-parts.ts`：新增 `const files: ChatMessagePart[] = []`（或 `Extract<ChatMessagePart, {type:'file'}>[]`）；`message.parts.forEach` 的 `switch` 加 `case 'file':`，把 `mediaType`、`filename`（有值才带）、`url`（有值才带）压入 `files`，更新那行注释；组装开头（process 之前）`parts.push(...files)`。不动 `rules`、`texts`、`steps`、`sources` 的其余逻辑与 `src/ai-sdk.ts` 导出。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm --filter motet-ui exec vitest run tests/ai-sdk/mapper.test.ts && pnpm --filter motet-ui test`
Expected: PASS（库组件/适配器/样式等全套）。

---

### Task 4: 库的双语文档、预览、changeset 与 CI/rebuild

**Files:**
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/en/components/props/ai.ts`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/zh/components/props/ai.ts`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/en/components/ai/prompt-composer.mdx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/zh/components/ai/prompt-composer.mdx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/en/components/ai/chat-message.mdx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/zh/components/ai/chat-message.mdx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/en/ai-sdk.mdx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/content/zh/ai-sdk.mdx`
- Modify: `/Users/rodson/rodsoncode/motet-ui/apps/docs/components/previews/ai.tsx`
- Test: `/Users/rodson/rodsoncode/motet-ui/apps/docs/tests/ai-previews.test.tsx`
- Create: `/Users/rodson/rodsoncode/motet-ui/.changeset/composer-attachments.md`

**Interfaces:**
- Consumes: Task 1 的 `ComposerAttachment` / 4 props；Task 2 的 `file` part；Task 3 的映射规则；`PROPS` 表与 `props-sources.test.tsx` 的源码核对；`apps/docs/tests/ai-previews.test.tsx` 的 `Object.entries(previews)` 双 locale 冒烟。
- Produces: 文档与 `dist/` 构建产物（Task 6 的 app 接线必须在此之后）。

- [ ] **Step 1: 写失败的文档/预览测试（RED）**

在 `apps/docs/tests/ai-previews.test.tsx` 加一个用例：`render(<previews.PromptComposerAttachmentsDemo />)`，断言 `getByRole('button', { name: 'Attach files' })` 存在；`fireEvent`/`userEvent` 上传 `new File(['x'], 'brief.md', { type: 'text/markdown' })` 后断言 `getByText('brief.md')` 与 `getByRole('button', { name: 'Remove brief.md' })`，点击移除后消失。另跑一次 `pnpm --filter docs test` 让 `props-sources.test.tsx` 的「public props with no row」失败暴露出来。

Run: `pnpm --filter docs test`
Expected: FAIL（`PromptComposerAttachmentsDemo` 未导出、4 个 prop 无 en/zh 行）。

- [ ] **Step 2: 补 `PROPS` 行（en/zh 同名同类型）**

两个 `props/ai.ts` 的 `PROPS.PromptComposer` 各加 4 行：`attachments` 类型 `ComposerAttachment[]`、`onAttach` 类型 `(files: File[]) => void`、`onRemoveAttachment` 类型 `(id: string) => void`、`accept` 类型 `string`；description 写清「两者齐备才渲染」「宿主拥有列表与文件读取」「`accept` 透传给 input」「`toolbar` 仍是逃生口」。把 `PROPS.ChatMessage.parts` 的 description 与 `ChatMessage` 的 `parts` 示例补上 `file` 分支（`{ type: 'file', mediaType, filename?, url? }`），en/zh 形状一致（`props-sources.test.tsx` 会逐字核对 name/type/default/required）。

- [ ] **Step 3: 补四份 MDX 的 prose 与示例**

`prompt-composer.mdx` en/zh：description / prose / Usage 片段加上 `attachments` / `onAttach` / `onRemoveAttachment` / `accept`，新增 `<Preview title="…"><PromptComposerAttachmentsDemo /></Preview>`；说明按钮、隐藏 input、附件条与移除都由库渲染，宿主只传 `ComposerAttachment[]`。
`chat-message.mdx` 与 `ai-sdk.mdx` en/zh：补 `file` part 的说明（图标 + 文件名 + 类型徽标、不加载 URL、user 消息也显示）与适配器「file part 排在其他 part 之前」的映射。

- [ ] **Step 4: 补预览 demo**

`apps/docs/components/previews/ai.tsx`：导出 `PromptComposerAttachmentsDemo`，用 `useState<ComposerAttachment[]>` 持有数据，`onAttach` 把 `File[]` 映成 `{ id, name, size, mediaType }`（`id` 用递增计数或 `crypto.randomUUID()`，不读 data URL），`onRemoveAttachment` 按 id 过滤；import `ComposerAttachment` 类型。保持现有 demo 与导出不变。

Run: `pnpm --filter docs test`
Expected: PASS（含 Step 1 的新预览用例、`props-sources.test.tsx` 的 en/zh 源码核对，以及 `Object.entries(previews)` 双 locale 冒烟）。

- [ ] **Step 5: 补 changeset**

新建 `.changeset/composer-attachments.md`，frontmatter `'motet-ui': minor`，正文三段：`PromptComposer` 的声明式附件 props、`ChatMessage` 的 `file` part（不加载 URL）、`motet-ui/ai-sdk` 的 file 映射；说明默认不传 props 时外观不变。

- [ ] **Step 6: 跑 CI 顺序验证并 rebuild**

Run: `pnpm typecheck && pnpm lint && pnpm test && pnpm --filter motet-ui test:packaging && pnpm --filter motet-ui build && pnpm registry:build && pnpm --filter docs build`
Expected: 全 PASS；`apps/docs/public/r/*.json` 由 `registry:build` 生成，不手改；`dist/` 已含新 props 与 `file` part。

---

### Task 5: app 的 `lib/attachments.ts` 与上限

**Files:**
- Create: `/Users/rodson/rodsoncode/motet-chat/lib/attachments.ts`
- Test: `/Users/rodson/rodsoncode/motet-chat/lib/attachments.test.ts`

**Interfaces:**
- Consumes: AI SDK `FileUIPart`；jsdom 的 `File` / `FileReader`。
- Produces: 后续 Task 6 使用的 exact 名字：`ACCEPT`、`MAX_FILE_BYTES`、`MAX_FILES`、`PendingAttachment`、`readAttachment`、`addAttachments`。

- [ ] **Step 1: 写失败的测试（RED）**

`lib/attachments.test.ts` 首行 `// @vitest-environment jsdom`，新增 5 个用例：

- `readAttachment builds a FileUIPart`：对 `new File(['hello'], 'notes.txt', { type: 'text/plain' })` 断言返回 `{ id: expect.any(String), name: 'notes.txt', size: 5, mediaType: 'text/plain', part: { type: 'file', mediaType: 'text/plain', filename: 'notes.txt', url: expect.stringMatching(/^data:/) } }`。
- `readAttachment falls back to application/octet-stream`：`new File(['x'], 'a.bin', { type: '' })` → `mediaType === 'application/octet-stream'`。
- `addAttachments appends a batch`：先有一项再传两个文件 → `attachments` 长度 3、`error === null`。
- `addAttachments rejects an oversized batch`：`Object.defineProperty(file, 'size', { value: MAX_FILE_BYTES + 1 })` → 返回原 `current`、`error === 'Each file must be 10 MB or smaller.'`。
- `addAttachments rejects more than MAX_FILES`：已有 4 项再传 2 个 → 原数组不变、`error === 'You can attach up to 5 files.'`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd /Users/rodson/rodsoncode/motet-chat && pnpm test lib/attachments.test.ts`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现纯模块**

`lib/attachments.ts` 导出：
`ACCEPT`（`text/*,.txt,.md,.csv,.json,.log,.xml,.yaml,.yml,application/pdf,image/*,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,.docx,.xlsx,.pptx,.doc,.xls,.ppt`）、`MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5`、
`export interface PendingAttachment { id: string; name: string; size: number; mediaType: string; part: FileUIPart }`、
`export function readAttachment(file: File): Promise<PendingAttachment>`（`FileReader.readAsDataURL`，`id: crypto.randomUUID()`，`mediaType: file.type || 'application/octet-stream'`，失败 reject Error）、
`export function addAttachments(current: PendingAttachment[], files: File[]): Promise<{ attachments: PendingAttachment[]; error: string | null }>`（先整批校验 `files.some(f => f.size > MAX_FILE_BYTES)` 与 `current.length + files.length > MAX_FILES`，返回两条固定文案；再 `Promise.all(files.map(readAttachment))` 追加）。不引入新依赖。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test lib/attachments.test.ts`
Expected: PASS（5 个用例）。

---

### Task 6: app 接线（上传 → `sendMessage` → 显示）

**Files:**
- Modify: `/Users/rodson/rodsoncode/motet-chat/components/chat.tsx`
- Test: `/Users/rodson/rodsoncode/motet-chat/components/chat.test.tsx`
- Test: `/Users/rodson/rodsoncode/motet-chat/lib/chat.test.ts`

**Interfaces:**
- Consumes: Task 1 的 `attachments` / `onAttach` / `onRemoveAttachment` / `accept` props；Task 2/3 的 `file` part 渲染；Task 5 的 `ACCEPT` / `addAttachments` / `PendingAttachment`。
- Produces: 完整可测的上传链路；Task 7 的文档描述据此写。

- [ ] **Step 1: 写失败的组件测试与集成测试（RED）**

`components/chat.test.tsx` 新增 5 个用例（沿用 `userEvent.setup()`、`fetchMock`、`sendMessageMock`；隐藏 input 用 `container.querySelector('input[type="file"]')`）：

- `sends selected files with the message`：上传 `new File(['hello'], 'notes.txt', { type:'text/plain' })`，断言 `getByText('notes.txt')` 与 `getByRole('button', { name:'Remove notes.txt' })`；`user.type(textbox, 'summarize{Enter}')` 后断言 `sendMessageMock` 首参为 `{ text:'summarize', files:[{ type:'file', mediaType:'text/plain', filename:'notes.txt', url: expect.stringMatching(/^data:/) }] }`，第二参仍是 `expect.objectContaining({ body: expect.objectContaining({ model:'deepseek-flash' }) })`；发送后 `queryByText('notes.txt')` 为 null。
- `removes a pending attachment`：`user.click(getByRole('button', { name:'Remove notes.txt' }))` 后 chip 消失；再输入文字 Enter，断言首参恰为 `{ text:'hello' }`（钉住「无附件时不带空 files」）。
- `refuses an oversized attachment`：用 `Object.defineProperty` 把 `size` 设成 `MAX_FILE_BYTES + 1`，断言 `getByRole('alert')` 含 `'Each file must be 10 MB or smaller.'`、无 chip、输入文字 Enter 后 `sendMessageMock` 首参无 `files`。
- `clears attachments on a new chat` 与 `clears attachments when restoring a chat`：分别点 `New chat` / 侧栏会话后断言 chip 消失（恢复会话用现有 `history` 与 `response({})` 的 GET 分支）。
- `does not send a files-only message`：上传文件但不输入文字，断言 `getByRole('button', { name:'Send message' })` 为 `disabled`，`user.keyboard('{Enter}')` 后 `sendMessageMock` 未调用。

`lib/chat.test.ts` 加 1 个用例 `keeps a file part in a user turn through the host rules`：`toMotetParts` 对含 `{ type:'file', mediaType:'application/pdf', filename:'report.pdf', url:'data:application/pdf;base64,AAAA' }` 与 `text('summarize')` 的 user 消息 → `toEqual([{ type:'file', ... }, { type:'text', text:'summarize' }])`。

- [ ] **Step 2: 跑测试确认失败**

Run: `pnpm test components/chat.test.tsx lib/chat.test.ts`
Expected: FAIL（`components/chat.test.tsx` 的新用例因 composer 无附件入口、`send()` 未带 files 失败；`lib/chat.test.ts` 的新用例随 Task 4 的 rebuild 已能通过）。

- [ ] **Step 3: 接线 `components/chat.tsx`**

加 `attachments` / `attachmentError` 两个 state；`attach(files: File[])` 调 `addAttachments` 并 `setAttachments` / `setAttachmentError`；`send()` 在守卫通过后构造 `const message = attachments.length > 0 ? { text, files: attachments.map((item) => item.part) } : { text }`，传给 `sendMessage(message, { body: { chatId, model, think: modes.think, web: modes.web } })`，成功后 `setInput('')` / `setAttachments([])` / `setAttachmentError(null)`；`newChat()` 与 `selectChat()` 成功分支同样清空两者。`PromptComposer` 加 4 个 props（`attachments` 从 `PendingAttachment[]` 映成 `ComposerAttachment[]`：`id` / `name` / `size` / `mediaType`），`accept={ACCEPT}`，**不用** `toolbar`。在 composer 所在的 `div` 内、`PromptComposer` 之前，用 `<p role="alert" className="text-sm text-[var(--mt-status-danger)]">{attachmentError}</p>` 显示错误。

- [ ] **Step 4: 跑测试确认通过**

Run: `pnpm test components/chat.test.tsx lib/chat.test.ts && pnpm test`
Expected: PASS；原 10 个 `chat.test.tsx` 用例（含 `keeps Search on when switching to another model` 的 `{ text: 'hello' }` 精确断言）保持通过。

- [ ] **Step 5: 类型检查**

Run: `pnpm typecheck`
Expected: PASS（`ComposerAttachment` / `FileUIPart` 类型与库 `dist/` 一致）。

---

### Task 7: 两份 README、CLAUDE.md 与最终验证

**Files:**
- Modify: `/Users/rodson/rodsoncode/motet-chat/README.md`
- Modify: `/Users/rodson/rodsoncode/motet-chat/README.zh-CN.md`
- Modify: `/Users/rodson/rodsoncode/motet-chat/CLAUDE.md`

**Interfaces:**
- Consumes: Task 6 的实际接线；`package.test.ts` 对两份 README 的一致性断言。
- Produces: 行为规格与架构说明同步，供后续维护与验证。

- [ ] **Step 1: 更新两份 README 的行为规格**

在「输入框控件与适配器规则」一节（en: `### Composer controls and adapter rules`；zh: `### 输入框控件与适配器规则`）与导入组件那段（en 约 42 行 / zh 约 54 行）补：
`PromptComposer` 新增 `attachments` / `onAttach` / `onRemoveAttachment` / `accept` 声明式 props，回形针按钮、隐藏 input、附件条与移除由库渲染，host 只传 `ComposerAttachment[]`；`lib/attachments.ts` 负责 `FileReader` → `FileUIPart`、`ACCEPT`（纯文本/PDF/图片/Office 扩展名）、10 MB / 5 个上限；`send()` 有附件时传 `files`，无附件时仍是 `{ text }`；`ChatMessagePart` 现在是 `text` / `process` / `sources` / `file` 四种，适配器把 file part 排在其余之前、不加载 URL；流式链路图里 `sendMessage()` 补上 `files`。明确写已知限制：不做能力门控/抽取，PDF 与 Office 在多数模型上报 provider 错误，data URL 随 `UIMessage[]` 存进 `data/chat.db`，所以有上限。两份 README 内容对应一致。

- [ ] **Step 2: 更新 CLAUDE.md**

在「架构 / 流式链路」与「当前本地库（0.5.0）的方向」补同样一小节：本轮库新增 `ComposerAttachment` 与 4 个声明式 props、`file` part 与适配器映射（含测试/文档/changeset/rebuild），app 删掉 `toolbar` 用法；`lib/attachments.ts` 是宿主侧的文件读取与上限，服务端单入口不变；保留原有 `toolbar` 逃生口的描述（本 app 不用）。

- [ ] **Step 3: 最终验证**

Run: `pnpm test && pnpm typecheck && pnpm build`，再 `git status --short` 与 `git -C ../motet-ui status --short`
Expected: 全 PASS；两仓库只有本计划涉及的工作区改动 + 未跟踪 spec/plan 文档，无提交、无 `dist/` / registry 生成物被误纳入 app 仓库。

- [ ] **Step 4: 真实交互冒烟（可选但建议）**

按 `CLAUDE.md` 重启 `pnpm dev`，在浏览器里选一个 `.txt` + 一段文字发送，确认附件条、气泡里的文件名、刷新后历史里的文件名；再选一个 `.docx` 看错误提示是否可读。记录结果，不改动代码。
