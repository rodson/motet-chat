# 用户消息内联文件引用 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 带附件的用户消息改成参考图的单气泡样式：缩略图在上，`PDF` 类型标签 + 蓝色文件名与文字一起内联换行。

**Architecture:** 库 `ChatMessage` user 分支改用一个气泡；新增内部 `FileReference`（三字母类型标签 + 文件名按钮），沿用 `attachmentKind`、`--mt-file-*` 与 `onOpenFile(part)`。composer chip、assistant 的 `file` part 与适配器不变；app 只同步两份 README 并跑全量验证。

**Tech Stack:** React 19 / TypeScript、`--mt-*` token 与 `.motet` 作用域 CSS、Vitest + Testing Library、无头 Chrome（可选布局核对）、pnpm。

**Spec:** [docs/superpowers/specs/2026-12-18-inline-file-references-design.md](../specs/2026-12-18-inline-file-references-design.md)

## Global Constraints

- 颜色只用 `--mt-file-*`（标签）、`--mt-file-doc`（蓝色文件名）及既有气泡/文字/边框 token；无 `<a>`、无远程 URL 加载、无新 `ChatMessagePart` / `PreviewFile` 字段或公开导出。
- user 分支仍是右对齐 `max-w-[82%]` 气泡，`--mt-bg-user-bubble` 圆角；缩略图仍是 `AttachmentThumbnail`（lightbox 不变），文档引用是 `<button>` 且 `aria-label` 为 `Open <name>`。
- composer 的 `AttachmentChip`、assistant 的 `file` part 渲染、复制按钮、streaming 光标、`processLabels`、适配器 part 顺序、上传/发送/历史链路全不变。
- 库 `exports` 指向 gitignored 的 `dist/`，改 `src/` 必须 `pnpm --filter motet-ui build`；配套单测、en/zh 文档、changeset，app 两份 README 同步；UI 文案英文。
- 除非用户明确要求，不执行 `git commit` / `git push`。

## Review Focus

1. 用户消息只有文档、只有图片、两者都有时都要正常渲染 → Task 2 单测覆盖三种组合。
2. 点击内联文件名仍调用 `onOpenFile(part)` 且 accessible name 不变 → Task 1/2 单测 + app `components/chat.test.tsx` 既有用例。
3. 远程 URL 不得产生 `<a>` / `<img src>` → Task 2 单测断言无 `a[href]` 且远程图片不渲染。
4. 气泡内顺序为缩略图 → 文件引用 → 文字，且 assistant 消息仍用 chip → Task 2 单测断言 DOM 顺序与 `data-slot`。
5. 长文件名不撑破气泡、两主题颜色可辨 → Task 4 无头 Chrome 量气泡宽度与引用色，Task 1 单测断言 `truncate` / `title`。

---

### Task 1: 内部 FileReference 组件

**Files:**
- Create: `../motet-ui/packages/motet-ui/src/components/ai/file-reference.tsx`
- Create: `../motet-ui/packages/motet-ui/tests/ai/file-reference.test.tsx`

**Interfaces:**
- Consumes: `attachmentKind(mediaType?, name?) -> AttachmentKind`、`cn`。
- Produces: `FileReference({ name, mediaType?, onOpen? })`, 渲染带 `data-mt-file-kind` 的 inline `<span>`/`<button>`；标签为 `PDF`/`XLS`/`DOC`/`PPT`/`IMG`/`FILE` 且 `aria-hidden`，文件名按钮 `aria-label="Open <name>"`。

- [ ] **Step 1: 写先失败的测试**

`file-reference.test.tsx` 覆盖六类标签文本与 `--mt-file-*` 颜色类；断言文件名是 `[role="button"]` 且 `aria-label` 为 `Open <name>`、`title` 为全名、`className` 含 `truncate` 与 `text-[var(--mt-file-doc)]`、无 `a[href]`；`onOpen` 只在给出时成为按钮（不给时纯文本）；点击触发 `onOpen`；标签 `aria-hidden`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-reference.test.tsx`
Expected: FAIL（模块不存在）。

- [ ] **Step 3: 实现**

`FILE_LABEL: Record<AttachmentKind, string>` 和颜色类映射；`<span data-mt-file-reference data-mt-file-kind>` 内先放 `aria-hidden` 的小号加粗 mono 标签（`text-[10px]`），再放 `<button>`：蓝色 `--mt-file-doc`、`hover:underline`（或现有 hover 约定）、`truncate`、`title`、`aria-label`、焦点环 `--mt-border-strong`。不读 `url`。

- [ ] **Step 4: 跑测试确认通过**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-reference.test.tsx`
Expected: PASS。

### Task 2: ChatMessage user 分支单气泡

**Files:**
- Modify: `../motet-ui/packages/motet-ui/src/components/ai/chat-message.tsx:144-182`（user 分支）、import 区
- Test: `../motet-ui/packages/motet-ui/tests/ai/chat-message.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `FileReference`、`FilePart`、`onOpenFile?: (part: FilePart) => void`、`AttachmentThumbnail`、`defaultRenderText`。
- Produces: user 消息单一气泡，内含 `[data-slot="file-previews"]` 缩略图行与 `[data-slot="file-references"]` 内联引用行 + 文字；`data-slot="file-chips"` 在 user 分支消失。

- [ ] **Step 1: 改先失败的测试**

把 `it('puts image previews in one row and document chips in the next')` 改成 `it('puts thumbnails and inline file references inside one user bubble')`：断言 `[data-slot="file-previews"]` 有 2 个 `img`、`[data-slot="file-references"]` 有 2 个 `[data-mt-file-kind]`（pdf / sheet）、二者与文字都在同一个 `bg-[var(--mt-bg-user-bubble)]` 气泡内且顺序为 previews → references → text、`[data-slot="file-chips"]` 不存在。补三条：只有文档（无缩略图行）、只有图片（无引用行）、远程 `image/*` URL 不产生 `<img>` 也不产生 `<a>`。`reports a file part open` 的 `Open report.pdf` 断言保持不变。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/chat-message.test.tsx -t "one user bubble"`
Expected: FAIL（找不到 `[data-slot="file-references"]`）。

- [ ] **Step 3: 实现**

user 分支返回原来外层 `flex flex-col items-end`，内部只渲染一个 `max-w-[82%] rounded-[22px] … bg-[var(--mt-bg-user-bubble)]` 气泡：先 `previews` 行（`data-slot="file-previews"`，类不变），再一个 `flex flex-wrap items-center justify-end gap-x-2 gap-y-1` 的内联区，依次放 `documents.map(FileReference)` 和 `texts.map(defaultRenderText)`；`data-slot="file-references"` 放在包住所有引用的容器上或每个引用上，保证单测可查。没有文件时文字仍在同一气泡里。`renderPart` 的 assistant 分支与 `FileChip` 保持不动。

- [ ] **Step 4: 跑相关测试**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/chat-message.test.tsx tests/ai/file-reference.test.tsx`
Expected: PASS（`reports a file part open`、assistant chip、图片 lightbox、复制按钮用例不回归）。

### Task 3: 文档、changeset 与 README 同步

**Files:**
- Modify: `../motet-ui/apps/docs/content/en/components/ai/chat-message.mdx`（描述、Parts、Accessibility 段）
- Modify: `../motet-ui/apps/docs/content/zh/components/ai/chat-message.mdx`
- Create: `../motet-ui/.changeset/user-inline-file-references.md`
- Modify: `README.md` / `README.zh-CN.md`（第 42 行 part 描述与第 57 行附件段）

**Interfaces:**
- Consumes: Task 1 的标签/颜色、Task 2 的单气泡结构与 `data-slot`。
- Produces: en/zh 文档、patch changeset、两份 README 一致描述。

- [ ] **Step 1: 更新 en/zh 文档与 changeset**

把"user 消息图片一行、文档 chip 一行"改成"同一气泡内缩略图在上、内联类型标签 + 蓝色文件名按钮与文字流式换行"；说明标签 `aria-hidden`、`aria-label="Open <name>"`、无 `<a>`、远程 URL 不加载，assistant 的 `file` part 仍用 chip。changeset 写 `'motet-ui': patch`。

- [ ] **Step 2: 同步两份 README**

各自第 42 行 part 描述与第 57 行附件段改成同一套表述：composer chip 不变，`ChatMessage` 的 user 分支改为单气泡内联引用；保留其它已知限制与链路描述。

- [ ] **Step 3: 检查 README 一致性**

Run: `pnpm test package.test.ts`
Expected: 7 tests PASS。

### Task 4: 重建与完整验证

**Files:**
- Test/verify only；临时 harness 放 `/tmp/motet-tab-check/` 新目录。

**Interfaces:**
- Consumes: Task 1/2 的 class 与 DOM、`dist/styles.css`、dev server chunk、Task 3 文档。
- Produces: 全绿命令与（可选）布局/配色证据。

- [ ] **Step 1: 库完整 CI 链**

Run: `cd ../motet-ui && pnpm --filter motet-ui build && pnpm --filter motet-ui test && pnpm typecheck && pnpm lint && pnpm --filter motet-ui test:packaging && pnpm registry:build && pnpm --filter docs build`
Expected: 全绿。

- [ ] **Step 2: app 验证**

Run: `pnpm test && pnpm typecheck && pnpm build`
Expected: 221 tests、typecheck、`next build` 通过；`components/chat.test.tsx` 的 `Open report.pdf` 用例不回归。

- [ ] **Step 3: 作用域 CSS 与 dev 产物**

断言 `dist/styles.css` 含 `:where(.motet)` 作用域的引用类（`text-[10px]`、`font-mono`、`text-[var(--mt-file-doc)]`、六类 `--mt-file-*` 颜色类、`flex-wrap`、`gap-x-2`）；`curl -s http://localhost:3000/` 的 JS chunk 含 `[data-slot="file-references"]` / `FileReference` 相关 class。若需要，用 `/tmp` 静态 harness + 无头 Chrome 量气泡宽度、换行与两主题颜色。

- [ ] **Step 4: 汇总**

回复里列出验证命令结果、两仓库改动文件；不提交。
