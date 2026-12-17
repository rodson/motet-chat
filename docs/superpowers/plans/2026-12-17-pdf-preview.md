# PDF 预览改为宿主渲染页面 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 app 的 PDF 预览从浏览器内置插件界面变成按面板宽度铺满、无插件工具栏/缩略图栏的干净文档视图。

**Architecture:** 库不改；宿主通过既有 `renderPreview(file, kind)` 接管 `pdf`，用动态加载的 `pdfjs-dist` 把每页画到 canvas，按容器宽度（ResizeObserver）算缩放、多页纵向堆叠懒渲染，并按 data URL 缓存文档。

**Tech Stack:** Next.js 16 App Router / React 19 / TypeScript / Vitest（组件测试 jsdom）/ `pdfjs-dist`（6.x，engines `>=22.13.0 || >=24`）/ `--mt-*` token。

**Spec:** [docs/superpowers/specs/2026-12-17-pdf-preview-design.md](../specs/2026-12-17-pdf-preview-design.md)

## Global Constraints

- 不改库源码、不 rebuild `../motet-ui`；当前工作树里 Office 预览的改动尚未提交，本次叠加其上。
- `renderPreview` 对每个本地 `data:` 文件都会调用；宿主回调只对 `pdf` 与四种 Office 扩展名返回节点，其余返回 `null`。
- 只有本地 `data:` URL 会进入查看器；不可信 PDF 内容不得当作 HTML 渲染；复用 [lib/office-preview.ts](lib/office-preview.ts) 的 `dataUrlBytes`，不写第二套解码。
- 解析器动态 import，不进首屏 bundle；页数、缩放、像素数都要有上限，不做一次性全量渲染。
- 上传上限 `MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5` 不变；PDF data URL 存在 SQLite 历史 JSON 里。
- Node ≥ 22.13、pnpm、Vitest 默认 node 环境（组件测试首行 `// @vitest-environment jsdom`）、测试同目录 `*.test.ts(x)`、`package.test.ts` 断言两份 README 一致。
- 面板可拖拽调宽（现有 `role="separator"`）；文档用中文、UI 文案保持英文；不自动 commit/push、不添加 Co-Authored-By。

## Review Focus

1. 远程 / 非 `data:` URL 的 PDF：库先拦截，宿主不应调用 `pdfjs-dist` → Task 3 分派测试与库既有守卫。
2. 面板拖拽调宽：`ResizeObserver` 触发后 canvas 宽度跟随，不超过容器 → Task 2 resize 测试 + Task 4 浏览器交互。
3. 多页 / 超大 PDF：页数上限与 "Preview truncated." 提示生效，视口外页面不一次性渲染 → Task 2 多页与懒渲染测试。
4. 损坏 / 加密 PDF 与高 DPR / 极窄容器：解析失败给可读错误、缩放被 `MIN_PDF_SCALE` / `MAX_PDF_SCALE` / 像素上限钳住 → Task 1 缩放测试、Task 2 错误与 node 环境缓存测试。
5. 流式重渲染与切 tab：同一 data URL 不重复 `getDocument` → Task 2 缓存测试 + Task 4 浏览器交互。

## 文件结构

- `package.json` / `pnpm-lock.yaml` — 只加 `pdfjs-dist`。
- `lib/pdf-preview.ts` + `lib/pdf-preview.test.ts` — 纯缩放/上限函数。
- `components/pdf-preview.tsx` + `components/pdf-preview.test.tsx`（jsdom）+ `components/pdf-preview-cache.test.ts`（node 环境拒绝路径）。
- `components/office-preview.tsx` + `components/office-preview.test.tsx` — 回调改名 `renderHostPreview` 并分派 PDF。
- `components/chat.tsx` — 只改 import 与 prop 名称；`components/chat.test.tsx` 接线断言不变。
- `README.md`、`README.zh-CN.md` — 同步 "File preview pane" / "文件预览面板" 一节。

---

### Task 1: 依赖与缩放纯函数

**Files:**
- Modify: `package.json`
- Create: `lib/pdf-preview.ts`
- Create/Test: `lib/pdf-preview.test.ts`

**Interfaces:**
- Consumes: 无（Task 2 另用 `lib/office-preview.ts` 的 `dataUrlBytes`）。
- Produces:
```ts
export const MAX_PDF_PAGES = 50
export const MIN_PDF_SCALE = 0.25
export const MAX_PDF_SCALE = 2
export const MAX_PDF_PIXELS = 16_777_216
export function fitPageScale(page: { width: number; height: number }, containerWidth: number, dpr = 1): number
```
按 `containerWidth * dpr / page.width` 算缩放，钳到 `[MIN_PDF_SCALE, MAX_PDF_SCALE]`，再用 `MAX_PDF_PIXELS` 按面积降缩放；`containerWidth <= 0` 或 `page.width <= 0` 返回 `MIN_PDF_SCALE`。

- [ ] **Step 1:** `pnpm add pdfjs-dist`（`minimumReleaseAgeExclude` 只在安装被拒时补）。
- [ ] **Step 2: 写失败测试** — 覆盖：600pt 宽页面 / 600px 容器 / dpr 1 → 1；dpr 2 → 2（触到 MAX）；极宽容器 → MAX_PDF_SCALE；极窄或 0 容器 → MIN_PDF_SCALE；巨大页面尺寸使面积超 `MAX_PDF_PIXELS` 时缩放被面积上限压低；高 DPR 下也不超过上限。
- [ ] **Step 3: 跑测试确认失败** — `pnpm test lib/pdf-preview.test.ts`；Expected: FAIL（模块不存在）。
- [ ] **Step 4: 实现** `lib/pdf-preview.ts`，只用纯算术，不 import `pdfjs-dist`。
- [ ] **Step 5: 跑测试确认通过** — 同 Step 3 命令；Expected: PASS；再 `pnpm typecheck`。

### Task 2: PDF 页面渲染组件

**Files:**
- Create: `components/pdf-preview.tsx`
- Create/Test: `components/pdf-preview.test.tsx`（jsdom）、`components/pdf-preview-cache.test.ts`（node 环境）

**Interfaces:**
- Consumes: Task 1 的 `fitPageScale` / `MAX_PDF_PAGES`；`lib/office-preview.ts` 的 `dataUrlBytes`；`motet-ui` 的 `PreviewFile`。
- Produces: `export function PdfPreviewBody({ file }: { file: PreviewFile })`；模块级 `Map<string, Promise<PDFDocumentProxy>>` 缓存与 `export function loadPdfDocument(file: PreviewFile): Promise<PDFDocumentProxy>`（供 node 环境失败路径测试）。

- [ ] **Step 1: 写失败测试** — jsdom 文件里 `vi.mock('pdfjs-dist', () => ({ getDocument: vi.fn(...), GlobalWorkerOptions: { workerSrc: '' } }))`，stub `HTMLCanvasElement.prototype.getContext`、`ResizeObserver`、`IntersectionObserver`；断言：loading `role="status"`；两页文档渲染两个 `<canvas>` 且 `getViewport` 收到 `fitPageScale` 算出的 scale；容器宽度变化后重新渲染、canvas 宽度跟随；`numPages > MAX_PDF_PAGES` 时只画 `MAX_PDF_PAGES` 页并出现 "Preview truncated."；视口外页面在未进入视口前不调用 `render`。node 环境文件断言 `getDocument` 失败时 `loadPdfDocument` 拒绝并清掉缓存条目（避免 jsdom 的 rejected-promise 报告问题）。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test components/pdf-preview.test.tsx`；Expected: FAIL（模块不存在）。
- [ ] **Step 3: 实现** — `PdfPreviewBody` 在 effect 里 `await import('pdfjs-dist')`、设置 worker（具体接线以 `pnpm build` 与真实浏览器为准，可用 `new URL(...)` 或把 worker 放到 `public/`），`loadPdfDocument` 用 `dataUrlBytes(file.url)` 得到字节并 `getDocument({ data })`；`ResizeObserver` 观察容器宽度，逐页 `PdfPage` 用 `IntersectionObserver` 懒渲染 `page.getViewport({ scale: fitPageScale(page.view, width, devicePixelRatio) })` 与 `page.render(...)`；loading / error / 截断提示用英文短句与 `--mt-*` token；卸载时忽略过期结果并 `destroy()` 文档。
- [ ] **Step 4: 跑测试确认通过** — `pnpm test components/pdf-preview.test.tsx components/pdf-preview-cache.test.ts`；Expected: PASS；`pnpm typecheck`。

### Task 3: 宿主分派与接线

**Files:**
- Modify: `components/office-preview.tsx`、`components/chat.tsx`
- Test: `components/office-preview.test.tsx`、`components/chat.test.tsx`

**Interfaces:**
- Consumes: Task 2 的 `PdfPreviewBody`；既有 `OfficePreviewBody` / `officeExtension`。
- Produces: `export function renderHostPreview(file: PreviewFile, kind: PreviewKind): ReactNode | null`；`FilePreviewPane` 收到该回调。

- [ ] **Step 1: 写失败测试** — 在 `components/office-preview.test.tsx` 把 `renderOfficePreview` 改成 `renderHostPreview`，新增断言：`kind: 'pdf'` + `.pdf` 文件返回非 null（用 `vi.mock('@/components/pdf-preview', ...)` 提供可识别的 `PdfPreviewBody`），`kind: 'image'` / `'text'` 返回 `null`，Office 分支与现有断言不变。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test components/office-preview.test.tsx`；Expected: FAIL（导出不存在 / pdf 分支返回 null）。
- [ ] **Step 3: 实现** — `renderOfficePreview` 改名 `renderHostPreview`，`if (kind === 'pdf') return <PdfPreviewBody key={file.id} file={file} />` 放在 Office 分支之前，其余返回 `null`；`components/chat.tsx` 的 import 与 `renderPreview` prop 改成新名字，其它一行不动。
- [ ] **Step 4: 跑测试确认通过** — `pnpm test components/office-preview.test.tsx components/chat.test.tsx`；Expected: PASS（chat 既有接线断言仍成立）。

### Task 4: 文档同步与全量验证

**Files:**
- Modify: `README.md`、`README.zh-CN.md`

- [ ] **Step 1:** 两份 README 的 "File preview pane" / "文件预览面板" 一节写明：PDF 由宿主经 `renderPreview` 用 `pdfjs-dist` 画 canvas、按面板宽度适配、多页堆叠懒渲染、随拖拽调宽重算；不再用浏览器插件界面；列出上限（`MAX_PDF_PAGES`、缩放/像素上限）与已知限制（无文字选择层 / 页内搜索 / 批注 / 打印 / 缩放按钮 / 缩略图导航）、新依赖与 worker；Office 预览描述保留。
- [ ] **Step 2:** `pnpm test && pnpm typecheck && pnpm build` 全绿（`package.test.ts` 检查两份 README 的关键描述）。
- [ ] **Step 3:** 在 `pnpm dev`（已在 3000 运行则重启）下用 Chrome headless + CDP 上传一个真实多页 PDF，确认：页面按面板宽度铺满、无深色插件工具栏/缩略图栏、滚动到后续页、拖拽调宽后跟随、切 tab 不重复加载；记录浏览器 error / unhandledrejection。若环境无法完成，明确写为未验证。
- [ ] **Step 4:** `git status --short` 汇总改动，报告验证结果与跳过项。
