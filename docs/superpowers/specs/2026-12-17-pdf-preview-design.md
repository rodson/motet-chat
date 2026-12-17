# PDF 预览改为无插件的按宽适配页面 — 设计文档

日期：2026-12-17
仓库：`/Users/rodson/rodson/motet-chat`（只改 app）

## 目标与起因

现在点开 PDF tab，面板里是 Chrome 内置 PDF 插件：深色工具栏、左侧缩略图栏、固定 100% 缩放，页面只占一小块（图 1）。用户希望像图 2 那样，页面按面板宽度铺满、没有插件自带界面，就是一个干净的文档视图。

根因：库的 `FilePreviewPane` 对 `pdf` 只渲染 `<iframe src={data:}>`，工具栏与缩放都由浏览器插件画，库与宿主的 CSS 都管不到。app 已经通过库的通用 `renderPreview(file, kind)` 扩展点接管内容（`renderOfficePreview` 目前只处理 `unsupported` 的 Office 类型），所以这次不需要改库。

## 要做的事（Goals）

- 宿主接管 `pdf` kind：用 `pdfjs-dist` 把 PDF 每页画到 `<canvas>`，按 `tabpanel` 宽度适配（不是固定 100%），多页纵向堆叠、滚动查看。
- 没有浏览器插件的深色工具栏与缩略图栏；背景、边框、加载/错误状态用 `--mt-*` token 和现有 Tailwind 工具类。
- 面板可拖拽调宽（现有 `role="separator"`），PDF 页宽随之重算；切 tab、流式重渲染不重复解析同一 data URL。
- 解析器动态 import，不进首屏 bundle；分页渲染有上限/懒渲染，避免几十页 PDF 一次性画完。
- 只走本地 `data:` URL；不加载远程 URL，不把 PDF 内容当 HTML 插入。
- 两份 README、测试与全量验证同步；`pnpm test` / `typecheck` / `build` 与真实浏览器交互验证。

## 不做的事（Non-goals）

- 完整 PDF 阅读器能力：文字选择层、页内搜索、批注、打印、缩略图导航、缩放按钮、页码跳转。
- 改库的 `FilePreviewPane` 默认查看器或影响其他消费者；改上传/发送/历史链路；给模型做 PDF 解析。
- 在浏览器新标签打开 `data:` PDF（Chrome 拦截顶层 `data:` 导航）。

## 反目标（Anti-goals）

- 把 `pdfjs-dist` 及 worker 打进首屏；用 `<iframe>` + CSS 遮盖插件界面这类绕路方案。
- 所有页面一次性渲染造成主线程卡死或内存无上限；`dangerouslySetInnerHTML`。
- 破坏「宿主只在 `renderPreview` 里提供内容、库负责面板语义」这一分工，或引入第二套面板/状态兜底。

## 约束

- 库 `exports` 指向 `dist/`：本次不改库源码，也不 rebuild `../motet-ui`；当前工作树里上一次 Office 预览改动尚未提交，新改动叠加其上。
- `renderPreview` 对每个本地 `data:` 文件都会调用，返回非 null 即作为 `tabpanel` 内容；app 的回调必须只对 `pdf` 与四种 Office 扩展名返回节点，其余返回 `null`。
- `MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5` 不变；PDF 的 data URL 存在 SQLite 历史 JSON 里。
- app 约定：Node ≥ 22.13、pnpm、Vitest 默认 node 环境（组件测试首行 `// @vitest-environment jsdom`）、测试同目录 `*.test.ts(x)`、`package.test.ts` 断言两份 README / `.env.example` / `package.json` 一致。
- 文档用中文，UI 文案保持英文；不自动 commit/push。

## 考虑过的方案（Approaches）

1. **库的 iframe 加 fragment 参数** `#toolbar=0&navpanes=0&view=FitH` —— 一行、零依赖，但效果完全取决于浏览器插件版本，`data:` URL 上的 fragment 支持不稳，深色底与缩放不受控；本机无头 Chrome 不渲染插件，无法先验证。否决。
2. **宿主用 `pdfjs-dist` 经 `renderPreview` 渲染页面** —— 采用。真正得到「按宽铺满、无插件界面」的效果，符合宿主拥有内容、库负责控件的方向，库不用改；代价是新依赖（当前 `6.5.438`）+ worker 配置与分页/尺寸逻辑。
3. **保留 iframe，只加全屏/工具条切换** —— 主体仍是插件界面，做不到图 2 的效果。否决。

## 具体设计

- `package.json` 加 `pdfjs-dist`（版本以安装时为准，锁定）。
- 新 `lib/pdf-preview.ts`：把本地 `data:` URL 转成字节；纯函数负责页宽计算与上限常量（页数上限、最大 devicePixelRatio、最小/最大缩放），便于单测。
- 新 `components/pdf-preview.tsx`：`PdfPreviewBody({ file })` 在 effect 里动态 import `pdfjs-dist`、设置 worker、拿 `getDocument({ data })`，按容器宽度（ResizeObserver）计算 `viewport`，把每页画到 `<canvas>`；多页纵向堆叠，滚动到附近才渲染；loading 用 `role="status"`、失败用 `role="alert"`；解析结果按 `file.url` 缓存，与 Office 预览同样的宿主状态模式。worker 配置以 `pnpm build` 与真实浏览器验证为准（可用 `new URL(...)` 或把 worker 放到 `public/`）。
- `components/office-preview.tsx` 里的 `renderOfficePreview` 改名为 `renderHostPreview`：对 `kind === 'pdf'` 返回 `<PdfPreviewBody ... />`，对 `kind === 'unsupported'` 且扩展名属于四种 Office 格式仍返回 `<OfficePreviewBody ... />`，其余返回 `null`。`components/chat.tsx` 只改 import 与 prop 名称；`components/chat.test.tsx` 的接线断言不变。
- 两种宿主内容共用「按 data URL 缓存」的心智，但不强行抽象共享 hook（YAGNI）。
- 测试：纯函数单测（页宽/上限/data URL 解码）；组件测试（loading → 多页 canvas、错误、缓存、resize 重算、kind 分派）；在真实浏览器上传一个多页 PDF 确认页面铺满面板宽度、无插件工具栏、拖拽调宽后跟随。
- 两份 README 的 "File preview pane" / "文件预览面板" 一节更新：PDF 由宿主 PDF.js 渲染、按宽适配、无插件界面，列出「不做文字选择/搜索/批注/缩放按钮」等已知限制与新依赖；保留 Office 预览的描述。

### 留给实现者决定

`pdfjs-dist` worker 的具体接线方式、页数/缩放上限数值、截断与错误文案、渲染组件内部类型形状、是否把缓存逻辑抽成共享小函数。验证命令以 CLAUDE.md 为准。
