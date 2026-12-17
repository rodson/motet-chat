# Office 附件预览实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让 app 右侧预览面板能显示 Office 附件的可读内容，方式是库加一个通用 `renderPreview` 扩展点、宿主提供解析与渲染。

**Architecture:** 库侧 `FilePreviewPane` 在计算 `previewKind` 后、内置查看器之前调用可选的 `renderPreview(file, kind)`，返回非 null 就作为 `tabpanel` 内容；app 侧用一个客户端组件在 effect 里动态 import 解析器、缓存结果并渲染表格/文本。`chat.tsx` 只多传一个 prop。

**Tech Stack:** Next.js 16 App Router / React 19 / TypeScript / Vitest（jsdom 需首行声明）；库：tsup + Tailwind v4 + `--mt-*` token + changesets + shadcn registry；新增 app 依赖 `xlsx@0.18.5`、`mammoth@1.13.1`、`fflate@0.8.4`。

**Spec:** [docs/superpowers/specs/2026-12-17-office-preview-design.md](../specs/2026-12-17-office-preview-design.md)

## Global Constraints

- 库 `exports` 指向 gitignored `dist/`；改 `src/` 后必须 `pnpm --filter motet-ui build`，再重启 app dev server 才看得见。
- 库约定：模块 `'use client'`, 样式作用域 `.motet`、只用 `--mt-*` token、React ≥ 18 peer、Tailwind 可选且必须 v4、user-facing 改动需 `pnpm changeset`（minor）、`pnpm registry:build` 重生成 registry。
- app 约定：Node ≥ 22.13、pnpm、Vitest 默认 node 环境（组件测试首行 `// @vitest-environment jsdom`）、测试同目录 `*.test.ts(x)`、`package.test.ts` 断言两份 README / `.env.example` / `package.json` 一致、无 lint 脚本。
- 上传上限不变：`MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5`；data URL 存在 SQLite 历史 JSON 里。
- 「只有本地 `data:` URL 会进入查看器」不变；不可信文件内容不得当作 HTML 渲染。
- 文档用中文，但 UI 文案保持英文；代码、API 名、命令保留英文。
- 不自动 `git commit` / `push`（用户未要求）；不添加 Co-Authored-By。

## Review Focus

1. 远程 / 非 `data:` URL 的 Office 文件：库必须先拦截，宿主解析器不应被调用，显示 `unsupportedLabel` 占位 → Task 1「remote URL 不进入扩展点」测试、Task 3 `dataUrlBytes` 测试。
2. MIME 与扩展名不一致（`application/octet-stream` + `.xlsx`）：扩展名优先，仍应解析；库的 `kind` 仅用于快速排除 → Task 3 `officeExtension` 测试、Task 4 `renderOfficePreview` 测试。
3. 旧版 `.doc` / `.ppt` 与 PDF/图片/CSV：宿主返回 `null`，内置查看器与占位保持权威 → Task 1「返回 null 回落」测试、Task 4 断言测试。
4. 超大或多 sheet 工作簿：行/列/sheet 上限生效并有截断提示，不静默丢 sheet → Task 3 双 sheet 超限 fixture 测试、Task 4 截断提示测试。
5. 损坏 / 加密的 Office 文件与流式 token 重渲染：解析失败给可读错误；切 tab 与重渲染不重复解析 → Task 4 error 与 cache 测试。

## 文件结构

库（`/Users/rodson/rodson/motet-ui`）：
- `packages/motet-ui/src/components/ai/file-preview-pane.tsx` — 新增 prop 与 `PreviewBody` 调用点。
- `packages/motet-ui/src/ai.ts` — 导出 `PreviewKind` 类型（根入口靠 `export * from './ai'` 自动带上）。
- `packages/motet-ui/tests/ai/file-preview-pane.test.tsx` — 扩展点行为测试。
- `apps/docs/content/{en,zh}/components/props/ai.ts` — 两份 prop 表新增 `renderPreview` 行（类型文本必须与源码接口一致，`props-sources.test.tsx` 会比对）。
- `apps/docs/content/{en,zh}/components/ai/file-preview-pane.mdx` — description / Notes / Accessibility / Usage。
- `apps/docs/components/previews/ai.tsx` — `FilePreviewPaneDemo` 演示扩展点（`ai-previews.test.tsx` 会渲染所有 demo）。
- `.changeset/file-preview-render-slot.md` + `pnpm registry:build` 生成的 `apps/docs/public/r/file-preview-pane.json`。

app（`/Users/rodson/rodson/motet-chat`）：
- `package.json` — 三个新依赖；`pnpm install`。
- `lib/office-preview.ts` — 纯函数与解析调度：扩展名判断、data URL 解码、xlsx/xls/docx/pptx 解析、上限常量。
- `lib/office-preview.test.ts` — 上述纯函数/解析的单测（jsdom）。
- `components/office-preview.tsx` — `OfficePreviewBody`（loading/error/cache/渲染）与 `renderOfficePreview` 扩展点回调。
- `components/office-preview.test.tsx` — 组件测试（jsdom）。
- `components/chat.tsx` — 只加一处 `renderPreview={renderOfficePreview}`。
- `components/chat.test.tsx` — 接线断言。
- `README.md`、`README.zh-CN.md` — 同步行为与已知限制。

---

### Task 1: 库侧 `renderPreview` 扩展点

**Files:**
- Modify: `../motet-ui/packages/motet-ui/src/components/ai/file-preview-pane.tsx`
- Modify: `../motet-ui/packages/motet-ui/src/ai.ts`
- Test: `../motet-ui/packages/motet-ui/tests/ai/file-preview-pane.test.tsx`

**Interfaces:**
- Consumes: `previewKind` / `isLocalDataUrl`（`src/lib/file-kind.ts`，已存在）。
- Produces: `FilePreviewPaneProps.renderPreview?: (file: PreviewFile, kind: PreviewKind) => ReactNode | null | undefined`；`motet-ui/ai` 导出 `type PreviewKind`（`'pdf' | 'image' | 'text' | 'unsupported'`）。

- [ ] **Step 1: 写失败测试**（追加到既有 `file-preview-pane.test.tsx` 的 describe）

```tsx
it('renders a custom body for unsupported kinds', () => {
  render(<Harness tabs={[xlsx]} activeId="c" renderPreview={() => <p>Custom spreadsheet</p>} />)
  expect(screen.getByText('Custom spreadsheet')).toBeInTheDocument()
  expect(screen.queryByText(/Preview is not available/)).toBeNull()
})

it('passes the file and preview kind, and falls back when the viewer returns null', () => {
  const renderPreview = vi.fn(() => null)
  const { rerender } = render(<Harness tabs={[xlsx]} activeId="c" renderPreview={renderPreview} />)
  expect(renderPreview).toHaveBeenCalledWith(xlsx, 'unsupported')
  expect(screen.getByText(/Preview is not available/)).toBeInTheDocument()

  rerender(<Harness tabs={[pdf]} activeId="a" renderPreview={renderPreview} />)
  expect(renderPreview).toHaveBeenLastCalledWith(pdf, 'pdf')
  expect(screen.getByRole('tabpanel').querySelector('iframe')).toHaveAttribute('src', pdf.url)
})

it('never offers a remote URL to the custom viewer', () => {
  const renderPreview = vi.fn(() => <p>Custom</p>)
  render(<Harness tabs={[{ ...xlsx, url: 'https://example.com/c.xlsx' }]} activeId="c" renderPreview={renderPreview} />)
  expect(renderPreview).not.toHaveBeenCalled()
  expect(screen.getByText(/Preview is not available/)).toBeInTheDocument()
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `cd ../motet-ui && pnpm --filter motet-ui test -- tests/ai/file-preview-pane.test.tsx`（按库 vitest 配置取最简单文件路径参数）
Expected: FAIL（`renderPreview` 不在 props 上，自定义内容未渲染）。

- [ ] **Step 3: 实现**

在 `FilePreviewPaneProps` 加 `renderPreview`（JSDoc 写明「可选自定义查看器；返回 null/undefined 回落到内置查看器；只有本地 data: URL 会被传入」）；`FilePreviewPane` 解构并传给 `PreviewBody`；`PreviewBody` 保持 `isLocalDataUrl` 守卫在最前，再 `const kind = previewKind(file)`、`const custom = renderPreview?.(file, kind)`、`if (custom != null) return custom`，之后是原 switch。导入 `type ReactNode` 与 `type PreviewKind`。在 `src/ai.ts` 加 `export type { PreviewKind } from './lib/file-kind'`。

- [ ] **Step 4: 跑测试确认通过**

Run: 同 Step 2；Expected: PASS（含原有 7 个用例）。

- [ ] **Step 5: 库类型检查**

Run: `cd ../motet-ui && pnpm typecheck`；Expected: 无错误。

### Task 2: 库文档、changeset、registry 与 rebuild

**Files:**
- Modify: `../motet-ui/apps/docs/content/{en,zh}/components/props/ai.ts`
- Modify: `../motet-ui/apps/docs/content/{en,zh}/components/ai/file-preview-pane.mdx`
- Modify: `../motet-ui/apps/docs/components/previews/ai.tsx`
- Create: `../motet-ui/.changeset/file-preview-render-slot.md`
- Generated: `../motet-ui/apps/docs/public/r/file-preview-pane.json`

**Interfaces:**
- Consumes: Task 1 的 `renderPreview` / `PreviewKind`。
- Produces: 可被 app 链接解析的 `dist/`（含新 prop 与类型）。

- [ ] **Step 1:** 两份 prop 表在 `FilePreviewPane` 数组追加 `renderPreview` 行，`type` 文本写 `(file: PreviewFile, kind: PreviewKind) => ReactNode | null | undefined`，中文描述为中文，其余字段（name/type/default/required）与英文一致（`props-sources.test.tsx` 会比对源码接口类型文本与双语言一致性）。
- [ ] **Step 2:** 两份 mdx：description 提到可注入 viewer；Usage 代码块加 `renderPreview` 示例；Notes 写明调用时机（本地 `data:` 守卫之后、内置查看器之前）、返回 `null` 回落、内置查看器保持权威；Accessibility 写明自定义内容由宿主负责语义。
- [ ] **Step 3:** `FilePreviewPaneDemo` 对现有 xlsx fixture 传 `renderPreview`，返回一个用 `--mt-*` token 的小段落（英文短句），不引入新依赖；确认 `ai-previews.test.tsx` 全部仍通过。
- [ ] **Step 4:** 新建 changeset：`'motet-ui': minor`，Conventional Commits 风格描述通用 viewer 扩展点、测试、文档。
- [ ] **Step 5:** 按 CONTRIBUTING.md 的 CI 顺序跑并确认全绿：`pnpm typecheck`、`pnpm lint`、`pnpm test`（root 递归，含 `props-sources` / `ai-previews` / `content-coverage` 等 docs 测试）、`pnpm --filter motet-ui test:packaging`、`pnpm --filter motet-ui build`、`pnpm registry:build`、`pnpm --filter docs build`。**`pnpm --filter motet-ui build` 必须成功**，否则 app 看到的是旧 `dist/`。
- [ ] **Step 6:** `git -C ../motet-ui status --short` 确认生成的 registry 文件与文档改动都在，无意外覆盖（两步之前都应先看过 diff）。

### Task 3: app 依赖与纯解析模块

**Files:**
- Modify: `package.json`
- Create: `lib/office-preview.ts`
- Create/Test: `lib/office-preview.test.ts`（首行 `// @vitest-environment jsdom`）

**Interfaces:**
- Consumes: `PreviewFile`（`lib/file-preview.ts` 转出）仅在 Task 4 用到；本任务只依赖 `data:` URL 与文件名。
- Produces:
```ts
export type OfficeExtension = 'xls' | 'xlsx' | 'docx' | 'pptx'
export type OfficeSheet = { name: string; rows: string[][]; truncated: boolean }
export type OfficeSection = { label: string; text: string }
export type OfficePreview =
  | { type: 'sheets'; sheets: OfficeSheet[]; truncated: boolean }
  | { type: 'text'; sections: OfficeSection[]; truncated: boolean }
export const MAX_SHEETS = 20
export const MAX_ROWS = 200
export const MAX_COLS = 50
export const MAX_SLIDES = 100
export const MAX_TEXT_CHARS = 200_000
export function officeExtension(name: string): OfficeExtension | null
export function dataUrlBytes(url: string): Uint8Array | null
export function slidesFromPptx(files: Record<string, Uint8Array>): OfficeSection[]
export async function parseOfficeFile(file: { name: string; url: string }): Promise<OfficePreview>
```
`parseOfficeFile` 按扩展名 `await import()` 对应解析器；解析失败抛错，交给 Task 4 显示错误。

- [ ] **Step 1:** `pnpm add xlsx@0.18.5 mammoth@1.13.1 fflate@0.8.4`（`pnpm-workspace.yaml` 的 `minimumReleaseAgeExclude` 只在安装被拒时才补条目）。
- [ ] **Step 2: 写失败测试** — 覆盖：`officeExtension` 大小写/`.doc`/`.ppt`/`.pdf` → null；`dataUrlBytes` base64 往返与非 `data:` → null；`parseOfficeFile` 用测试内 `XLSX.write` 生成的双 sheet xlsx（其中一个 sheet 行数 > `MAX_ROWS`）断言 sheet 名齐全、行/列被截、`truncated: true`；`slidesFromPptx` 用 `fflate.zipSync` 造 `ppt/slides/slide1.xml` / `slide2.xml` 断言 `['Slide 1','Slide 2']` 与 `<a:t>` 文本；`vi.mock('mammoth')` 的 docx 用例断言 `extractRawText` 被调用、返回 `{type:'text'}`。不往 git 里放二进制 fixture。
- [ ] **Step 3: 跑测试确认失败** — `pnpm test lib/office-preview.test.ts`（不加 `--`）；Expected: FAIL（模块不存在）。
- [ ] **Step 4: 实现** — `officeExtension` 扩展名优先（只认四种）；`dataUrlBytes` 只解 `data:...;base64,` 用 `atob`；`xlsx` 用 `XLSX.read(bytes, { type: 'array' })` + `SheetNames` 全 sheet + `sheet_to_json(sheet, { header: 1, raw: false })` 转字符串、`MAX_SHEETS`/`MAX_ROWS`/`MAX_COLS` 截断；`docx` 用 `mammoth.extractRawText({ arrayBuffer })` 得 `value`，按 `MAX_TEXT_CHARS` 截断成单个 `OfficeSection`；`pptx` 用 `fflate.unzipSync` + `slidesFromPptx`（`DOMParser` 取 `<a:t>`，按文件名数字排序，`MAX_SLIDES` 上限）。所有单元格/文本都当字符串渲染，绝不拼 HTML。
- [ ] **Step 5: 跑测试确认通过** — 同 Step 3 命令；Expected: PASS；再 `pnpm typecheck` 确认 `mammoth` 的 Node/browser 类型在 Next 项目里不报错。

### Task 4: 宿主渲染组件与扩展点回调

**Files:**
- Create: `components/office-preview.tsx`
- Create/Test: `components/office-preview.test.tsx`（首行 `// @vitest-environment jsdom`）

**Interfaces:**
- Consumes: Task 3 的 `parseOfficeFile`、`officeExtension`、`OfficePreview`；`motet-ui` 的 `PreviewFile`、`PreviewKind`。
- Produces: `export function renderOfficePreview(file: PreviewFile, kind: PreviewKind): ReactNode | null`；内部 `OfficePreviewBody({ file }: { file: PreviewFile })`。

- [ ] **Step 1: 写失败测试** — `vi.mock('@/lib/office-preview', async (importOriginal) => ({ ...await importOriginal(), parseOfficeFile: vi.fn() }))`；断言：loading 时 `role="status"`；resolve 后显示 sheet 名与单元格文本、`truncated` 时有截断提示；reject 时 `role="alert"` 显示英文错误文案且不抛未捕获异常；同一 `url` 渲染两次 `parseOfficeFile` 只调用一次（模块级 Map 缓存）；`renderOfficePreview` 对 `kind: 'pdf'` 和 `.ppt` 返回 `null`，对 `mediaType: 'application/octet-stream'` + `name: 'a.xlsx'` + `kind: 'unsupported'` 返回非 null。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test components/office-preview.test.tsx`；Expected: FAIL（模块不存在）。
- [ ] **Step 3: 实现** — `OfficePreviewBody` 在 `useEffect` 中按 `file.url` 查缓存 / `parseOfficeFile` / 写入缓存，持有 loading / error / data 状态并在卸载时忽略过期结果；`{type:'sheets'}` 渲染带 sheet 名标题的多个 `<table>`（`--mt-*` token + 现有 Tailwind 工具类、可横向滚动、截断提示），`{type:'text'}` 渲染带 label 的 `<pre>`；`renderOfficePreview` 仅在 `kind === 'unsupported' && officeExtension(file.name) !== null` 时返回 `<OfficePreviewBody file={file} key={file.id} />`，否则 `null`。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令；Expected: PASS。

### Task 5: 接线 `chat.tsx`

**Files:**
- Modify: `components/chat.tsx:7-21`、`:457-464`
- Test: `components/chat.test.tsx`

**Interfaces:**
- Consumes: Task 4 的 `renderOfficePreview`；Task 2 rebuild 后的 `FilePreviewPaneProps.renderPreview`。
- Produces: `FilePreviewPane` 收到同一个 `renderOfficePreview` 回调；其余预览状态不变。

- [ ] **Step 1: 写失败测试** — 在 `components/chat.test.tsx` 顶部用 `vi.mock('motet-ui', async (importOriginal) => ...)` 只替换 `FilePreviewPane`，令其渲染 `<div data-testid="preview-pane" data-has-renderer={String(typeof props.renderPreview === 'function')} />`，其余导出沿用真实模块；用 `messagesMock.current` 填一条带 `file` part 的 user 消息（`application/vnd.ms-excel` / `成绩表.xls` / `data:...;base64,QUJD`），点击该文件 chip 打开 tab，断言 `data-has-renderer="true"`。
- [ ] **Step 2: 跑测试确认失败** — `pnpm test components/chat.test.tsx`；Expected: FAIL（新用例失败，既有用例仍通过）。
- [ ] **Step 3: 实现** — `import { renderOfficePreview } from '@/components/office-preview'`；在 `<FilePreviewPane ...>` 加 `renderPreview={renderOfficePreview}`，其它 props、`previewTabs`、`openPreview`、拖拽与 URL 状态一行不动。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2；Expected: PASS（整文件）。

### Task 6: 文档同步与全量验证

**Files:**
- Modify: `README.md`、`README.zh-CN.md`

- [ ] **Step 1:** 两份 README 的 "File preview pane" / "文件预览面板" 一节补上：`renderPreview` 是库的通用扩展点；app 用它给 `.xls/.xlsx/.docx/.pptx` 显示可读表格/文本（多 sheet 分段、有上限和截断提示、宿主动态 import + 缓存）；旧版 `.doc`/`.ppt` 仍显示占位；PDF/图片/文本/CSV 仍走库内置查看器。
- [ ] **Step 2:** 更新附件段落的 "Known limits" 与 "Composer controls and adapter rules" 中声称 Office 无法展示的表述；保留模型侧已知限制（不做能力门控、不给模型做文本抽取）、data URL 存历史 JSON 的原因、`MAX_FILE_BYTES` / `MAX_FILES` 不变；写明 app 新增三个解析依赖及 `xlsx@0.18.5` 的安全公告取舍。
- [ ] **Step 3:** `pnpm test && pnpm typecheck && pnpm build` 全绿（`package.test.ts` 会检查两份 README 的关键描述）。
- [ ] **Step 4:** 重启 `pnpm dev`，用真实交互打开 `.xls` / `.xlsx` / `.ppt` 各一个 tab 确认：表格显示内容、旧格式显示占位、切换 tab 不重复解析、流式回答时面板稳定。若当前环境没有浏览器自动化，明确记录这一项未做，不谎称已验证。
- [ ] **Step 5:** `git status --short` 与 `git -C ../motet-ui status --short` 汇总两个仓库的改动，向用户报告验证结果与任何跳过项。
