# Office 预览改为「无法显示 + 用默认应用打开」实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 `.xls/.xlsx/.docx/.pptx` 的预览面板不再展示走样的纯表格 / 文本，改成 Quick Look 风格的「无法显示 + 用默认应用打开」占位，并删掉不再使用的解析链路。

**Architecture:** 宿主 `renderHostPreview` 仍通过库的 `renderPreview` 接管这些扩展名（PDF 继续走 pdf.js），但返回的是一个纯展示组件：文件名、由 base64 长度推算的体积、提示文案与 `<a href={file.url} download={file.name}>`。`lib/office-preview.ts` 缩成「扩展名判断 + 体积计算」两个纯函数，`xlsx` / `mammoth` / `fflate` 及其缓存、上限、测试一并移除。

**Tech Stack:** Next.js 16 App Router / React 19 / TypeScript / Tailwind v4 工具类与 `--mt-*` token / Vitest + @testing-library/react (jsdom) / pnpm。

**Spec:** [docs/superpowers/specs/2026-12-17-office-open-with-default-app-design.md](../specs/2026-12-17-office-open-with-default-app-design.md)

## Global Constraints

- 不自动 commit / push（用户未要求）；改动留在工作树。
- UI 文案用英文：`Preview is not available for this file.` 与 `Open with default app`；设计 / 计划 / 文档用中文。
- 只用本地 `data:` URL；库已保证 `isLocalDataUrl` 先于 `renderPreview`，不要把文件内容当 HTML 插入。
- 不改上传上限（`MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5`）、发送 / 历史链路、tab 状态、拖拽宽度、库的 `renderPreview` 与 `unsupportedLabel`；`../motet-ui` 这轮不改代码、不 rebuild。
- 两份 README 与 `.env.example` / `package.json` 的一致性由 `package.test.ts` 校验；文档改行为时两份 README 一起改。
- 组件测试首行 `// @vitest-environment jsdom`；测试与源码同目录 `*.test.ts(x)`；单文件用 `pnpm test <file>`（不要加 `--`）。
- 验证命令：`pnpm test`、`pnpm typecheck`、`pnpm build`。

## Review Focus

1. **非受支持扩展名**：`.doc` / `.ppt` / `.pdf` / `.png` / `.txt` 不能进入新占位，PDF / 图片 / 文本仍回落库查看器 → Task 1 的 `renderHostPreview` 分派测试。
2. **`download` 属性**：没有 `download={file.name}` 时浏览器会按 data URL 的 MIME 存成无扩展名文件，默认应用打不开 → Task 1 断言 `href` 与 `download`。
3. **体积边界**：空 / 极小 / 10 MB 级 base64 与 `=` padding 不能被错算或为显示体积解码整段 → Task 1 的 `dataUrlSize` 单测。
4. **旧解析器残留**：`xlsx` / `mammoth` / `fflate` 留在 `package.json` 或锁文件里等于死依赖 → Task 2 的 `package.json` / lock 检查与 `pnpm install`。
5. **文档与实现漂移**：README / CLAUDE.md 仍声称有纯表格预览、`MAX_ROWS` 等上限或 `Preview truncated.` → Task 3 的文案同步与 `package.test.ts`。

---

### Task 1: 占位组件、体积函数与分派

**Files:**
- Modify: `lib/office-preview.ts`（保留 `officeExtension`，删解析实现，新增 `dataUrlSize` / `formatFileSize`）
- Modify: `components/office-preview.tsx`（删缓存 / `OfficePreviewBody` / `Sheets` / `Text`，新增 `OfficeOpenPrompt`，`renderHostPreview` 改返回它）
- Test: `lib/office-preview.test.ts`（重写为两个纯函数的测试）
- Test: `components/office-preview.test.tsx`（重写为占位与链接行为）
- Delete: `components/office-preview-cache.test.ts`

**Interfaces:**
- Consumes: `PreviewFile` / `PreviewKind`（`motet-ui`）、`officeExtension(name: string): OfficeExtension | null`。
- Produces: `dataUrlSize(url: string): number | null`（base64 载荷字节数，非 data URL 返回 `null`）；`formatFileSize(bytes: number): string`（`B` / `KB` / `MB`）；`OfficeOpenPrompt({ file }: { file: PreviewFile })`；`renderHostPreview(file, kind): ReactNode | null` 签名不变。

- [ ] **Step 1: 写失败测试** — `lib/office-preview.test.ts` 保留「只认 4 个扩展名」用例，新增：
  ```ts
  expect(dataUrlSize('data:application/octet-stream;base64,YWJj')).toBe(3)
  expect(dataUrlSize('data:application/octet-stream;base64,YQ==')).toBe(1)
  expect(dataUrlSize('https://example.com/a.xlsx')).toBeNull()
  expect(formatFileSize(0)).toBe('0 B')
  expect(formatFileSize(22 * 1024)).toBe('22 KB')
  expect(formatFileSize(2 * 1024 * 1024)).toBe('2.0 MB')
  ```
  `components/office-preview.test.tsx` 保留 `renderHostPreview` 分派用例（改动断言名以匹配新行为），新增：渲染 `renderHostPreview(file('data:application/octet-stream;base64,YWJj', 'a.xlsx'), 'unsupported')` 后
  ```ts
  expect(screen.getByText('a.xlsx')).toBeInTheDocument()
  expect(screen.getByText('Preview is not available for this file.')).toBeInTheDocument()
  const link = screen.getByRole('link', { name: 'Open with default app' })
  expect(link).toHaveAttribute('href', 'data:application/octet-stream;base64,YWJj')
  expect(link).toHaveAttribute('download', 'a.xlsx')
  expect(screen.getByText(/\d+ (B|KB|MB)/)).toBeInTheDocument()
  ```
  再断言 `.doc` / `.ppt` / `pdf` / `image` / `text` 分派不变（PDF 返回非 null，其余 null）。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test lib/office-preview.test.ts components/office-preview.test.tsx`；Expected: FAIL（`dataUrlSize` 未定义 / 无 `Open with default app` 链接）。
- [ ] **Step 3: 实现** — `lib/office-preview.ts` 用 `^data:[^,]*;base64,([\s\S]*)$` 取载荷，扣掉尾部 `=` 后按 `len * 3 / 4` 取整算字节数（不 `atob`），`formatFileSize` 按 `1024` 分档（`MB` 保留 1 位小数）。`components/office-preview.tsx` 的占位用 `--mt-*` token 居中显示文件名、`<p>` 里的体积与提示、带 `CONTROL_STYLES` 风格的 `<a>`；`renderHostPreview` 仍先 `if (kind === 'pdf') return <PdfPreviewBody ... />`，再 `if (kind !== 'unsupported' || !officeExtension(file.name)) return null`，最后 `return <OfficeOpenPrompt key={file.id} file={file} />`。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令；Expected: PASS。
- [ ] **Step 5: 删除缓存测试** — 删 `components/office-preview-cache.test.ts`（`loadOfficePreview` 已不存在）。

### Task 2: 清掉解析依赖与锁文件

**Files:**
- Modify: `package.json`（删 `fflate` / `mammoth` / `xlsx` 三行）
- Modify: `pnpm-lock.yaml`（由 `pnpm install` 更新）

- [ ] **Step 1: 移除依赖** — 从 `package.json` 的 `dependencies` 删除 `fflate: 0.8.4`、`mammoth: 1.13.1`、`xlsx: 0.18.5`。
- [ ] **Step 2: 更新锁文件** — `pnpm install`；确认 `pnpm-lock.yaml` 不再含这三个包（允许残留间接依赖，但不能出现在 importer 的 dependencies 里）。
- [ ] **Step 3: 全量测试** — `pnpm test`；Expected: 全绿（测试数会因删除三份旧测试而减少），`pnpm typecheck` 无未解析导入。

### Task 3: 文档同步与真实验证

**Files:**
- Modify: `README.md:68`、`README.zh-CN.md:68`、`README.md:57` 与 `README.zh-CN.md:57` 里提到 Office 预览的片段、`CLAUDE.md` 架构段落后半（预览面板描述）
- Test: `package.test.ts`（不改，作为一致性校验运行）

- [ ] **Step 1: 同步文档** — 两份 README 的「Office 内容归宿主」条改成：宿主对四个扩展名只显示文件名、体积、无法显示提示与 `Open with default app` 下载链接；不解析内容、不还原样式；删掉 `MAX_SHEETS` 等上限、`Preview truncated.`、`xlsx@0.18.5` 公告与「四个依赖只在 app 侧」等已失效描述；`CLAUDE.md` 里相关的预览描述同步（保留 `renderPreview` 扩展点的说明）。
- [ ] **Step 2: 全量验证** — `pnpm test && pnpm typecheck && pnpm build`；Expected: 全绿，尤其 `package.test.ts` 通过。
- [ ] **Step 3: 浏览器验证** — 重启 `pnpm dev`（若 3000 已在跑），用 headless Chrome + CDP 上传一个 `.xlsx` 并打开预览 tab，确认面板显示文件名 / 体积 / `Preview is not available for this file.` / `Open with default app`，且链接的 `download` 属性与 `href` 正确；设置 `Browser.setDownloadBehavior` 后点击链接，确认下载得到同名 `.xlsx` 文件。PDF tab 仍显示 canvas 查看器。记录 error / unhandledrejection；无法完成时明确写为未验证。
- [ ] **Step 4: 汇总** — `git status --short` 与 `git diff --stat` 确认删除范围没有误伤，报告验证结果与跳过项。

## 文件结构

- `lib/office-preview.ts` — 只保留文件名扩展名判断与 data URL 体积 / 格式化两个纯函数。
- `components/office-preview.tsx` — `renderHostPreview` 分派 PDF 与 Office 占位，不再有状态 / 缓存 / 异步解析。
- `components/office-preview.test.tsx`、`lib/office-preview.test.ts` — 覆盖分派、占位文案、下载链接与体积边界。
- `README.md`、`README.zh-CN.md`、`CLAUDE.md` — 行为规格与架构描述。
