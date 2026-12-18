# 预览 tab 与文件类型图标重设计 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让预览 tab 带上可辨识的彩色文件类型图标，并把 tab 栏改成参考图的薄片式选中 pill。

**Architecture:** 库内新增共享 `FileKindIcon`（6 类形状 + `--mt-file-*` 颜色），`AttachmentChip`（composer 与 `ChatMessage` file part 共用）改为使用它；`FilePreviewPane` 的 tab 在按钮里加图标、改成栏内圆角淡底选中 pill。app 侧只同步两份 README 并做真实浏览器验证。

**Tech Stack:** React 19 / TypeScript、lucide-react、`--mt-*` token 与 `.motet` 作用域 CSS、Vitest + Testing Library、无头 Chrome 量布局、pnpm。

**Spec:** [docs/superpowers/specs/2026-12-18-preview-tab-icons-design.md](../specs/2026-12-18-preview-tab-icons-design.md)

## Global Constraints

- 颜色只用 `--mt-file-*`（pdf/sheet/doc/presentation/image/generic）与现有 `--mt-bg-*` / `--mt-border-*` / `--mt-text-*`；hover 在 `motet-states` 层，样式经 `build-styles.mjs` 作用域化到 `.motet`。
- 6 类形状可辨：PDF 红色 `PDF` 小字标、sheet 绿色网格、doc 蓝色带行线页面、presentation 橙色屏幕、image 紫色图、generic 灰色回形针；`data-mt-file-kind` 保留，图标 `aria-hidden`。
- tab 栏 48px（`min-h-12`）、`overflow-hidden` 无滚动条、`min-w-0` 比例收缩、名称 `truncate`、完整名在 `title`；roving tabindex / 方向键 / `aria-selected` / 关闭按钮 hover 显现不变；关闭按钮绝对定位、不占文件名宽度。
- 不做路径面包屑、不新增 `PreviewFile` 字段、不显示体积/计数、不恢复滚动/等宽/溢出菜单；UI 文案英文，`PDF` 是格式名。
- 库 `exports` 指向 gitignored 的 `dist/`，改 `src/` 必须 `pnpm --filter motet-ui build`；配套单测、en/zh 文档、changeset，app 两份 README 同步。
- 除非用户明确要求，不执行 `git commit` / `git push`。

## Review Focus

1. PDF 与 doc 必须靠形状区分，而不只是红/蓝 → Task 1 单测断言两者渲染不同节点且 `data-mt-file-kind` 正确。
2. 图标不能把 8 个 tab 的名字压到 0px → Task 4 无头 Chrome 断言 460px/8 tab 时每个 label 宽度 > 0。
3. 拥挤时 × 不越出自己的 tab/pill → Task 4 harness 的 `closeOutside === 0`。
4. 选中 pill 跟随 `activeId`，且不破坏 roving / `aria-selected` → Task 2 的 rerender 断言 + 既有方向键用例。
5. 新增图标/字标类被 `.motet` 作用域化且在两种主题可辨 → Task 4 检查 `dist/styles.css` 与 paper/obsidian harness 配色。

---

### Task 1: 共享 FileKindIcon 与 chip 接线

**Files:**
- Create: `../motet-ui/packages/motet-ui/src/components/ai/file-kind-icon.tsx`
- Create: `../motet-ui/packages/motet-ui/tests/ai/file-kind-icon.test.tsx`
- Modify: `../motet-ui/packages/motet-ui/src/components/ai/attachment-chip.tsx`（删本地 `FILE_ICON` / `FILE_COLOR`）

**Interfaces:**
- Consumes: `attachmentKind(mediaType?, name?) -> AttachmentKind`、`cn`、lucide 图标。
- Produces: `FileKindIcon({ name?, mediaType?, kind?, className? })` 渲染带 `data-mt-file-kind` 与颜色类的 `<span>`；PDF 为红色 `PDF` 字标，其余为 14px lucide 图标。

- [ ] **Step 1: 写先失败的测试**

`file-kind-icon.test.tsx` 覆盖 6 类：渲染 `<FileKindIcon name="a.pdf" mediaType="application/pdf" />` 等，断言 `[data-mt-file-kind="pdf"]` 含 `text-[var(--mt-file-pdf)]` 且文本为 `PDF`；`doc` 含 `text-[var(--mt-file-doc)]` 且其 `svg`/节点不同于 pdf（断言 pdf 无 `svg`、doc 有 `svg`）；sheet/presentation/image/generic 各自 `data-mt-file-kind` 与颜色类正确；`kind` prop 优先于 name/mediaType；图标 `aria-hidden`。另在 `attachment-chip.test.tsx` 加一条：pdf chip 内 `data-mt-file-kind="pdf"` 元素文本为 `PDF`。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-kind-icon.test.tsx tests/ai/attachment-chip.test.tsx`
Expected: FAIL（模块不存在 / 找不到 `PDF` 字标）。

- [ ] **Step 3: 实现 FileKindIcon 并让 AttachmentChip 使用它**

`FILE_ICON` / `FILE_COLOR` 从 `attachment-chip.tsx` 移到 `file-kind-icon.tsx`；pdf 映射为 `PDF` 字标（`font-mono text-[9px] font-bold`，`aria-hidden`），doc 用 `FileText`，sheet `FileSpreadsheet`，presentation `Presentation`，image `FileImage`，generic `Paperclip`。`AttachmentChip` 改用 `<FileKindIcon name={name} mediaType={mediaType} />`，其余 DOM / 类名 / `data-mt-attachment-chip` / 打开与移除按钮保持。

- [ ] **Step 4: 跑相关测试确认通过**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-kind-icon.test.tsx tests/ai/attachment-chip.test.tsx tests/ai/chat-message.test.tsx`
Expected: PASS，既有 chip 的 `data-mt-file-kind` / 打开 / 移除 / 无媒体类型徽章断言不回归。

### Task 2: 薄片式 tab + 图标

**Files:**
- Modify: `../motet-ui/packages/motet-ui/src/components/ai/file-preview-pane.tsx:75-128`
- Test: `../motet-ui/packages/motet-ui/tests/ai/file-preview-pane.test.tsx`

**Interfaces:**
- Consumes: Task 1 的 `FileKindIcon`、`PreviewFile`（`name` / `mediaType` 已存在）、`cn`、`useRovingIndex`。
- Produces: 无新 API；tab 按钮含 `<FileKindIcon name={tab.name} mediaType={tab.mediaType} />`，选中项是圆角淡底 pill，激活下划线移除。

- [ ] **Step 1: 改先失败的测试**

把现有 `it('draws full-height separated tab regions in the library Tabs style')` 改为 `it('draws a pill-shaped active tab with a coloured file-kind icon')`：断言每个 `[role="tab"]` 内有 `[data-mt-file-kind]`（pdf 的字标文本 `PDF`、txt 的 `doc`）；未激活 tab 的 pill 容器含 `rounded-md` 与 `group-hover:bg-[var(--mt-bg-hover)]`，激活 pill 含 `bg-[var(--mt-bg-elevated)]` 且不再有 `bg-[var(--mt-text-primary)]` 下划线 span；tablist 仍 `items-stretch` + 无 `overflow-x-auto`；关闭按钮仍 `absolute`、父元素是激活 pill、含 `opacity-0` / `group-hover:opacity-100`；`rerender(activeId="b")` 后 pill 跟着移动；`Close preview panel` 仍在。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-preview-pane.test.tsx -t "pill-shaped active tab"`
Expected: FAIL（tab 内找不到 `[data-mt-file-kind]` 或 pill 的 `rounded-md`）。

- [ ] **Step 3: 实现**

tablist 保持 `min-h-12 items-stretch overflow-hidden ... px-2`；wrapper 保持 `group relative flex min-w-0 items-center` + `border-l`（index>0），加 `px-1`；wrapper 内新增 pill `div`：`flex h-9 min-w-0 flex-1 items-center rounded-md transition-colors`，激活 `bg-[var(--mt-bg-elevated)]`、未激活 `group-hover:bg-[var(--mt-bg-hover)]`；按钮移入 pill：`relative flex h-full min-w-0 flex-1 items-center gap-1.5 rounded-sm px-2 ...`，内含 `<FileKindIcon name mediaType />` 与 `min-w-0 max-w-[160px] truncate` 名称，删掉激活下划线 span；关闭按钮绝对定位在 pill 内（原显现类保留）；`onCloseAll` 不动。

- [ ] **Step 4: 跑该组件全量**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-preview-pane.test.tsx`
Expected: PASS（含既有 `aria-selected` / 方向键 / 关闭回调 / 收缩与 title 用例）。

### Task 3: 文档、changeset 与 README 同步

**Files:**
- Modify: `../motet-ui/apps/docs/content/en/components/ai/file-preview-pane.mdx`（tab 栏段 + Accessibility 段）
- Modify: `../motet-ui/apps/docs/content/zh/components/ai/file-preview-pane.mdx`
- Create: `../motet-ui/.changeset/file-preview-tab-icons.md`
- Modify: `README.md` / `README.zh-CN.md`（"File preview pane" / "文件预览面板" 第一节）

**Interfaces:**
- Consumes: Task 1 的 6 类图标与共享组件、Task 2 的 pill / 图标 / 去下划线决定。
- Produces: en/zh 文档、patch changeset、两份 README 一致描述。

- [ ] **Step 1: 更新 en/zh 文档与 changeset**

tab 栏段改写为：每个 tab 有彩色类型图标（PDF 字标 / 网格 / 页面 / 屏幕 / 图 / 回形针），选中项是圆角淡底 pill，细线分隔、无下划线；图标 `aria-hidden`、完整名在 `title`。changeset 写 `'motet-ui': patch`，说明共享 `FileKindIcon` 的 6 类形状、chip/消息/ pane tab 共用、薄片式 tab，并注明含单测与 en/zh 文档。

- [ ] **Step 2: 同步两份 README**

各自首条里替换上一版的"细线 / hover 淡染 / 选中淡底 + 下划线"描述为图标 + pill 版本，并写明图标在 composer chip、消息 file part 与 pane tab 间共用；保持两份一致，不改其它条目。

- [ ] **Step 3: 检查 README 一致性**

Run: `pnpm test package.test.ts`
Expected: 7 tests PASS。

### Task 4: 重建与完整验证

**Files:**
- Test/verify only；临时 harness 放 `/tmp/motet-tab-check/` 新目录。

**Interfaces:**
- Consumes: Task 1/2 的 class 与图标结构、`dist/styles.css`、dev server chunk、Task 3 文档。
- Produces: 全绿命令与浏览器几何/配色证据。

- [ ] **Step 1: 库完整 CI 链**

Run: `cd ../motet-ui && pnpm --filter motet-ui build && pnpm --filter motet-ui test && pnpm typecheck && pnpm lint && pnpm --filter motet-ui test:packaging && pnpm registry:build && pnpm --filter docs build`
Expected: 全绿，含 `styles: …/dist/styles.css` 与 `check-export: out/ ok`。

- [ ] **Step 2: app 验证**

Run: `pnpm test && pnpm typecheck && pnpm build`
Expected: 221 tests、typecheck、`next build` 通过。

- [ ] **Step 3: 无头 Chrome 量布局与主题**

更新 `/tmp/motet-tab-check/harness-icons.html`：按 Task 2 的结构渲染 1/2/4/6/8 个 tab（460px 与 280px），图标用真实 `data-mt-file-kind` 形状；输出 icon 是否存在、label 宽度、`closeOutside`、pill `backgroundColor` / `borderRadius`、tablist `scrollWidth` / `overflowX`；paper 与 obsidian 各跑一遍。断言：每个 tab 有图标；460px/8 tab label 宽度 > 0；`closeOutside === 0`；激活 pill 底色不同于未激活且有圆角；`contentWidth === containerWidth`；两主题图标颜色不同但都不是透明。
Run: `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --no-first-run --user-data-dir=/tmp/motet-tab-check/chrome-icons --allow-file-access-from-files --virtual-time-budget=3000 --dump-dom file:///tmp/motet-tab-check/harness-icons.html | rg "RESULT"`

- [ ] **Step 4: 作用域 CSS 与 dev 产物**

断言 `dist/styles.css` 含 `:where(.motet)` 作用域的图标/字标/pill 类（`font-mono`、`text-[9px]`、`rounded-md`、`bg-[var(--mt-bg-elevated)]`、`hover\:bg-\[var\(--mt-bg-hover\)\]`、六类 `--mt-file-*` token）；`curl -s http://localhost:3000/` 的 JS chunk 与 CSS 含 Task 2 的新 class。

- [ ] **Step 5: 汇总**

回复里列出验证命令结果、浏览器量到的图标/宽度/无溢出/两主题证据、两个仓库的改动文件；不提交。
