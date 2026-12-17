# PPT 附件图标独立配色 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `.ppt`/`.pptx` 在附件 chip 上有独立的橙色 `Presentation` 图标，不再复用 Word 文档的蓝色 `FileText`。

**Architecture:** 只在 `../motet-ui` 里扩展 `AttachmentKind` 的 `presentation` 分类、双主题 `--mt-file-presentation` token 与 `AttachmentChip` 的图标/颜色表；app 不改代码，靠 rebuild 后的 `dist/` 生效。

**Tech Stack:** React 19 / TypeScript / Tailwind v4 工具类 / `--mt-*` CSS token / lucide-react 1.89 / tsup + build-styles.mjs / Vitest / changesets / shadcn registry。

**Spec:** [docs/superpowers/specs/2026-12-17-ppt-icon-color-design.md](../specs/2026-12-17-ppt-icon-color-design.md)

## Global Constraints

- 库 `exports` 指向 gitignored `dist/`；改 `src/` 后必须 `pnpm --filter motet-ui build`，app 重启 dev 才看得见。
- 库约定：模块 `'use client'`、`.motet` 作用域、只用 `--mt-*` token、32 个组件分三组、React ≥ 18 peer、Tailwind 可选且必须 v4、user-facing 改动用 Conventional Commits + `pnpm changeset`（minor）、`pnpm registry:build` 重生成 registry。
- `data-mt-file-kind` 的取值由 `AttachmentKind` 决定，中英文文档、theming 表与测试必须与实现一致。
- 不动 `previewKind` / 预览查看器；不动 app 的上传、发送、历史；不改其它 4 个家族的分类、图标与颜色。
- 文档用中文（设计/计划文档），UI 文案保持英文；不自动 commit/push、不添加 Co-Authored-By（除非用户明确要求提交）。
- CI 顺序以 CONTRIBUTING.md 为准：`pnpm typecheck`、`pnpm lint`、`pnpm test`、`pnpm --filter motet-ui test:packaging`、`pnpm --filter motet-ui build`、`pnpm registry:build`、`pnpm --filter docs build`。

## Review Focus

1. `.ppt` 与 `.pptx`（含大小写）以及 `presentation` MIME → 新家族与橙图标 → Task 1 分类/图标测试。
2. 原有 5 类（pdf/sheet/doc/image/generic）分类不回归 → Task 1 现有 `file-kind` 用例保持通过。
3. 两套主题都有新 token 且取值合理 → Task 1 token 断言与 Task 2 theming 文档/构建。
4. `data-mt-file-kind` 新值在文档、theming 表、registry 与 `dist/` 中一致 → Task 2 docs 测试、registry、dist 校验。
5. app 真实 chip（composer 与历史消息 `file` part）显示橙色 `Presentation` 图标 → Task 3 浏览器验证。

## 文件结构

- `../motet-ui/packages/motet-ui/src/lib/file-kind.ts` — `AttachmentKind` 与 `EXTENSIONS`、`attachmentKind` 分类。
- `../motet-ui/packages/motet-ui/src/styles/tokens.css` — Obsidian / Paper 两套 `--mt-file-presentation`。
- `../motet-ui/packages/motet-ui/src/components/ai/attachment-chip.tsx` — `FILE_ICON` / `FILE_COLOR`。
- `../motet-ui/packages/motet-ui/tests/lib/file-kind.test.ts`、`../motet-ui/packages/motet-ui/tests/ai/attachment-chip.test.tsx` — 测试。
- `../motet-ui/apps/docs/content/{en,zh}/theming.mdx`、`../motet-ui/apps/docs/content/{en,zh}/components/ai/prompt-composer.mdx` — 文档。
- `../motet-ui/.changeset/<name>.md` — changeset；registry 产物（gitignored）由 `pnpm registry:build` 生成。

---

### Task 1: 新家族、token 与图标（TDD）

**Files:**
- Modify: `../motet-ui/packages/motet-ui/src/lib/file-kind.ts`
- Modify: `../motet-ui/packages/motet-ui/src/styles/tokens.css`
- Modify: `../motet-ui/packages/motet-ui/src/components/ai/attachment-chip.tsx`
- Test: `../motet-ui/packages/motet-ui/tests/lib/file-kind.test.ts`、`../motet-ui/packages/motet-ui/tests/ai/attachment-chip.test.tsx`

**Interfaces:**
- Consumes: `lucide-react` 的 `Presentation`（1.89.0 已提供）。
- Produces: `AttachmentKind = 'pdf' | 'sheet' | 'doc' | 'presentation' | 'image' | 'generic'`；`--mt-file-presentation`（两套主题）；`data-mt-file-kind="presentation"` 与 `text-[var(--mt-file-presentation)]` class；`FILE_ICON.presentation = Presentation`。

- [ ] **Step 1: 写失败测试**
  - `tests/lib/file-kind.test.ts` 新增：`attachmentKind('application/vnd.ms-powerpoint', 'deck.PPT')`、`attachmentKind('application/vnd.openxmlformats-officedocument.presentationml.presentation', 'a.pptx')`、`attachmentKind('', 'deck.pptx')` → `'presentation'`；`attachmentKind('application/msword', 'a.doc')` 仍为 `'doc'`。
  - `tests/ai/attachment-chip.test.tsx` 新增：渲染 `name="deck.pptx"` 的 chip，断言 `[data-mt-file-kind="presentation"]` 存在且 className 含 `text-[var(--mt-file-presentation)]`；原有 pdf/sheet 用例不变。
- [ ] **Step 2: 跑测试确认失败** — `cd ../motet-ui && pnpm --filter motet-ui exec vitest run tests/lib/file-kind.test.ts tests/ai/attachment-chip.test.tsx`；Expected: FAIL（`'presentation'` 未定义 / 无新 class）。
- [ ] **Step 3: 实现** — `file-kind.ts` 的 `AttachmentKind` 加 `'presentation'`，`EXTENSIONS` 加 `presentation: ['ppt','pptx']` 并从 `doc` 移除两项；`attachmentKind` 在 `doc` 判断之前加 `type.includes('presentation') || EXTENSIONS.presentation.includes(ext)`；`previewKind` 不动。`tokens.css` 的 `.motet` 加 `--mt-file-presentation: #fb923c`，`.motet[data-mt-theme='paper']` 加 `#ea580c`。`attachment-chip.tsx` 导入 `Presentation`，`FILE_ICON` / `FILE_COLOR` 各加一行。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令；Expected: PASS；再 `pnpm typecheck`。

### Task 2: 文档、changeset、registry 与 rebuild

**Files:**
- Modify: `../motet-ui/apps/docs/content/en/theming.mdx`、`../motet-ui/apps/docs/content/zh/theming.mdx`
- Modify: `../motet-ui/apps/docs/content/en/components/ai/prompt-composer.mdx`、`../motet-ui/apps/docs/content/zh/components/ai/prompt-composer.mdx`
- Create: `../motet-ui/.changeset/presentation-file-kind.md`

- [ ] **Step 1:** 两份 `theming.mdx` 的 Files/文件 token 行加入 `--mt-file-presentation`，括号说明改为含 presentation。
- [ ] **Step 2:** 两份 `prompt-composer.mdx` 的 `data-mt-file-kind` 取值列表加入 `presentation`（英文 `pdf`, `sheet`, `doc`, `presentation`, `image` or `generic`；中文同理），并说明幻灯片用橙色 `Presentation` 图标。
- [ ] **Step 3:** 新建 changeset（`'motet-ui': minor`，Conventional Commits 风格，说明新家族、token、图标、文档与测试）。
- [ ] **Step 4:** 按 CI 顺序全跑并确认全绿，尤其 `pnpm --filter motet-ui build` 与 `pnpm registry:build`；检查 `dist/styles.css` 含两套 `--mt-file-presentation`、`dist/ai.d.ts` 类型无破坏、registry JSON 已更新。
- [ ] **Step 5:** `git -C ../motet-ui status --short` 确认改动都在、无意外覆盖。

### Task 3: app 侧真实验证与汇报

**Files:** 无（app 不改代码）

- [ ] **Step 1:** 重启 `pnpm dev`（当前 3000 在跑则 kill 端口后重启），确认 `localhost:3000` 200。
- [ ] **Step 2:** 用 Chrome headless + CDP 加载页面，上传/注入一个 `.ppt` 与一个 `.pptx` 附件，读取 chip 的 `[data-mt-file-kind]`、图标 class 与计算后的 `color`，确认是 `presentation` 与橙色（不是原来的蓝色）；同时确认 pdf/sheet/doc chip 颜色未变；记录 error / unhandledrejection。若环境无法完成，明确写为未验证。
- [ ] **Step 3:** `git status --short`（两个仓库）汇总，报告验证结果与跳过项；设计/计划文档留在 app 工作树，按用户后续指示决定是否提交。
