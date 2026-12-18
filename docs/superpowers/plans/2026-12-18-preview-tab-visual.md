# 预览 tab 视觉边界 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `FilePreviewPane` 每个 tab 成为可见的圆角色块，一眼能看出它占多大，同时保持无滚动条的比例收缩。

**Architecture:** 改动集中在库 `file-preview-pane.tsx` 的 tab 外层容器与按钮 class；背景/边框用现有 `--mt-*` token，由 `build-styles.mjs` 作用域化到 `.motet`。app 侧只同步两份 README 并做真实浏览器验证，不写覆盖样式。

**Tech Stack:** React 19 / TypeScript、Tailwind v4 作用域化工具类、Vitest + Testing Library（class 断言，jsdom 无布局）、无头 Chrome 量真实布局、pnpm。

**Spec:** [docs/superpowers/specs/2026-12-18-preview-tab-visual-design.md](../specs/2026-12-18-preview-tab-visual-design.md)

## Global Constraints

- 颜色只用 `--mt-bg-subtle` / `--mt-bg-hover` / `--mt-bg-surface` / `--mt-border-subtle` / `--mt-text-primary` / `--mt-text-tertiary`；无硬编码色值，样式作用域是 `.motet`。
- tab 栏保持 `overflow-hidden` 无滚动条、48px 高（`min-h-12`）、`min-w-0` 比例收缩、名称 `max-w-[160px] truncate`、完整名在 `title`。
- `[role="tablist"]` / `[role="tab"]` / `aria-selected` / roving tabindex / 方向键 / 关闭按钮 hover 显现逻辑不变；不新增 `PreviewFile` 字段或展示数据。
- 不做等宽 `flex-1`，不恢复横向滚动，不在 app 侧加 CSS workaround；UI 文案保持英文。
- 库的 `exports` 指向 gitignored 的 `dist/`：`pnpm --filter motet-ui build` 之后 app 才能看到变化；app 用 `turbopackAdditionalRoots` 跟随链接库产物。
- 库改动配套单元测试、en/zh 文档、changeset；app 两份 README 一起更新。Node ≥ 22.13，用 pnpm。
- 除非用户明确要求，不执行 `git commit` / `git push`。

## Review Focus

1. 只有 1 个 tab 时色块不应铺满整栏 → Task 3 的浏览器断言：460px 面板下单 tab 宽度 < 250px。
2. 8 个 tab 的极窄色块仍不溢出、不出滚动条 → Task 3：`scrollWidth === clientWidth` 且 `overflowX === 'hidden'`。
3. 关闭按钮仍在色块内、仍是 `shrink-0`，且 hover/focus 才显现 → Task 1 单测断言按钮父元素就是色块并含既有显现 class。
4. 切换 `activeId` 后色块的选中态要跟着走 → Task 1 单测用 `rerender` 断言激活块从 a 移到 b。
5. 新增底色工具类确实被作用域化、没有裸颜色 → Task 3 检查 `dist/styles.css` 中 `:where(.motet)` 作用域类存在。

---

### Task 1: 库的 tab 色块与回归测试

**Files:**
- Modify: `../motet-ui/packages/motet-ui/src/components/ai/file-preview-pane.tsx:75-123`（tablist / tab 容器 / tab 按钮）
- Test: `../motet-ui/packages/motet-ui/tests/ai/file-preview-pane.test.tsx`

**Interfaces:**
- Consumes: `FilePreviewPaneProps`（`tabs` / `activeId` / `onSelect` / `onClose` / `onCloseAll` 均不变）、`cn`、`useRovingIndex`。
- Produces: 无新 API；tab 外层容器 class 新增可见色块工具类（未选中 `bg-[var(--mt-bg-subtle)]`、hover `hover:bg-[var(--mt-bg-hover)]`、选中 `bg-[var(--mt-bg-surface)]`、圆角 `rounded-md`、`border border-[var(--mt-border-subtle)]`），tab 按钮 `min-w-0` 收缩与 `title` / `truncate` 不变。

- [ ] **Step 1: 写先失败的测试**

在 `file-preview-pane.test.tsx` 的 `describe` 内加一个 `it('draws a visible block for every tab and follows the active tab')`：渲染 `<Harness tabs={[pdf, txt]} activeId="a" onClose={() => {}} onCloseAll={() => {}} />`，断言：
  - 未激活块（`screen.getByRole('tab', { name: 'notes.txt' }).parentElement`）含 `bg-[var(--mt-bg-subtle)]`、`hover:bg-[var(--mt-bg-hover)]`、`rounded-md`、`border-[var(--mt-border-subtle)]`、`min-w-0`，且不含 `shrink-0`；
  - 激活块含 `bg-[var(--mt-bg-surface)]`；
  - `screen.getByRole('tablist').className` 不含 `overflow-x-auto`；
  - `screen.getByRole('button', { name: 'Close a.pdf' }).parentElement` 就是激活块，且其 class 含 `shrink-0`、`opacity-0`、`group-hover:opacity-100`；
  - `screen.getByRole('button', { name: 'Close preview panel' })` 存在；
  - `rerender(<Harness tabs={[pdf, txt]} activeId="b" … />)` 后，激活块变成 `notes.txt` 的父元素且含 `bg-[var(--mt-bg-surface)]`，`a.pdf` 的父元素含 `bg-[var(--mt-bg-subtle)]`。

再加一个 `it('still shrinks truncating labels with a full name in title')`（若上一轮同名断言已覆盖则复用）：断言每个 `[role="tab"]` 含 `min-w-0`、其 `span` 含 `truncate`、且有 `title` 属性。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-preview-pane.test.tsx -t "draws a visible block"`
Expected: FAIL，报未激活块 class 中找不到 `bg-[var(--mt-bg-subtle)]`。

- [ ] **Step 3: 实现色块**

只在 tab 容器 `div` 的 class 上用 `cn(...)` 按 `isActive` 加：`h-9 min-w-0 items-center gap-1 rounded-md border border-[var(--mt-border-subtle)] px-1`，未激活 `bg-[var(--mt-bg-subtle)] hover:bg-[var(--mt-bg-hover)]`、激活 `bg-[var(--mt-bg-surface)]`；tab 按钮补 `flex-1 h-full min-w-0` 让可见块基本等于点击范围，保留 `title`、下划线 span 与 `max-w-[160px] truncate`。关闭按钮与 `onCloseAll` 按钮不动，`tablist` 的 `overflow-hidden` 不动。

- [ ] **Step 4: 跑测试确认通过，并跑该组件全量**

Run: `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/ai/file-preview-pane.test.tsx`
Expected: PASS（原有用例 + 新增用例），且 `aria-selected` / 方向键 / 关闭回调相关用例不回归。

### Task 2: 文档、changeset 与 README 同步

**Files:**
- Modify: `../motet-ui/apps/docs/content/en/components/ai/file-preview-pane.mdx`（"The tab bar follows…" 段）
- Modify: `../motet-ui/apps/docs/content/zh/components/ai/file-preview-pane.mdx`（对应中文段）
- Create: `../motet-ui/.changeset/file-preview-tab-blocks.md`
- Modify: `README.md` / `README.zh-CN.md`（"File preview pane" / "文件预览面板" 第一节）

**Interfaces:**
- Consumes: Task 1 的实际 class 决定（未选中/选中/hover 底色、圆角、边框、无滚动条与比例收缩保持）。
- Produces: en/zh 文档、patch changeset、两份 README 对新视觉的一致描述。

- [ ] **Step 1: 更新 en/zh 文档**

在 tab 栏那段补一句：每个 tab 是有底色、圆角与边框的可见色块；未选中 subtle、hover 用 hover 色、选中 surface，宽度仍随 tab 数量收缩、长名省略（`title` 保留全名）。中文版写对应中文。

- [ ] **Step 2: 写 changeset**

`'motet-ui': patch`，说明 `FilePreviewPane` tab 从平文本+下划线改为可见色块、只用 `--mt-*` token、不改滚动/键盘/关闭行为，并注明含单测与 en/zh 文档更新。

- [ ] **Step 3: 同步两份 README**

各自"File preview pane" / "文件预览面板"首条里，在上一轮"tab 栏不出滚动条…"那句后补一句色块视觉（未选中/选中/hover 底色、圆角边框、宽度仍可辨），保持两份描述一致；不改其它条目。

### Task 3: 重建与完整验证（含真实布局）

**Files:**
- Test/verify only（不改产品代码）；临时 harness 放 `/tmp/motet-tab-check/` 新目录。

**Interfaces:**
- Consumes: Task 1 的 class 字符串、Task 2 的文档；`../motet-ui/packages/motet-ui/dist/styles.css` 与 dev server 产出的 chunk。
- Produces: 验证结论（宽度、边界、无溢出、作用域化 CSS、全绿命令）。

- [ ] **Step 1: 重建库并跑库侧 CI 顺序**

Run: `cd ../motet-ui && pnpm --filter motet-ui build && pnpm --filter motet-ui test && pnpm typecheck && pnpm lint && pnpm --filter motet-ui test:packaging && pnpm registry:build && pnpm --filter docs build`
Expected: 全绿；`build` 输出 `styles: …/dist/styles.css`。

- [ ] **Step 2: 跑 app 侧验证**

Run: `pnpm test && pnpm typecheck && pnpm build`
Expected: 221 tests 通过、`tsc --noEmit` 无错误、`next build` 成功。

- [ ] **Step 3: 浏览器量真实布局**

把 `/tmp/motet-tab-check/harness.html` 的 class 更新为 Task 1 的实现，量 1/2/4/6/8 个 tab（460px 面板）：每条输出 `containerWidth` / `contentWidth` / `overflowX` / 各 tab 宽度 / 每块 `getComputedStyle` 的 `backgroundColor` / `borderTopWidth` / `borderRadius`。断言：单 tab 宽度 < 250px；所有 case `contentWidth === containerWidth` 且 `overflowX === 'hidden'`；4 个以上 tab 宽度递减；非激活块背景非透明且不同于激活块；`borderTopWidth !== '0px'` 且 `borderRadius !== '0px'`。
Run: `"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --no-first-run --user-data-dir=/tmp/motet-tab-check/chrome-profile3 --allow-file-access-from-files --virtual-time-budget=3000 --dump-dom file:///tmp/motet-tab-check/harness.html | rg "RESULT"`

- [ ] **Step 4: 检查作用域化 CSS 与 dev 产物**

断言 `../motet-ui/packages/motet-ui/dist/styles.css` 含 `:where(.motet)` 作用域的 `rounded-md` / `border-\[var\(--mt-border-subtle\)\]` / `bg-\[var\(--mt-bg-subtle\)\]` / `hover\:bg-\[var\(--mt-bg-hover\)\]` 规则；`curl -s http://localhost:3000/` 拿到的 JS chunk 与 CSS 里含 Task 1 的新 class（dev server 已自动跟随库 rebuild 时只需刷新页面）。

- [ ] **Step 5: 汇总**

在回复里列出全部验证命令结果、浏览器量到的宽度/底色/无溢出证据，并说明两个仓库的改动文件；不提交。

## 设计修正（最终复查后，用户指令）

用户看到首轮"浏览器标签式色块"的实际效果后否决："这个样式太丑了，要符合motet-ui的设计样式风格"。
Task 1 的色块实现因此改为库 `Tabs` 语言：48px 全高 tab + `--mt-border-subtle` 竖线分隔 + hover
`--mt-bg-hover` / 选中 `--mt-bg-elevated` 淡底 + 绝对定位的关闭按钮；Task 2 的文档/changeset/README 同步改写，
spec 已重写。修复了最终复查的"文件名被压没""关闭按钮越界""文档措辞夸大""hover 过渡不一致"；
"极窄面板裁切"按 spec 的禁止滚动/溢出菜单约束留作用户决策。详见 ledger 的 `Final:` 行。
