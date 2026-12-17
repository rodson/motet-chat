# Office 附件预览 — 设计文档

日期：2026-12-17
仓库：`/Users/rodson/rodson/motet-chat`（app）、`/Users/rodson/rodson/motet-ui`（组件库 monorepo）

## 目标与起因

app 允许上传 Office 附件，chip 与 tab 都能正常打开，但右侧预览面板对 `成绩表.xls`、`演示文稿1.ppt` 等文件只显示
"Preview is not available for this file type."。已追踪确认的根因：库的 `previewKind()` 只区分
`pdf | image | text | unsupported`，而 `FilePreviewPane` 的 `PreviewBody` 只为前三类实现了查看器。文件字节其实就在
`lib/attachments.ts` 用 `FileReader` 生成的 base64 `data:` URL 里，上传、历史存储和 tab 状态都没有问题。

用户希望 Office 文件能在这个面板里显示可读内容。采用的方式正是本仓库用来验证组件库的那套闭环：在库里补一个
**通用、可被其他消费者复用的查看器扩展点**，再由宿主提供 Office 的解析内容。这样既不会把重型解析库塞进定位为
"one dependency, scoped CSS, no chat runtime" 的组件库，也符合 CLAUDE.md 里当前的方向：
"宿主拥有数据与内容，控件由库声明式渲染"。

## 要做的事（Goals）

- 能在浏览器里解析的 Office 文件，在现有预览 tab 里显示可读内容（不新增面板、tab 状态或路由）。
- 库新增一个通用 prop，配套单元测试、中英文文档、prop 表、registry 产物和 changeset，并 rebuild 让 `dist/` 生效。
- app 只向库传数据/渲染结果；不靠 CSS workaround、不在面板外拼第二套查看器、不用自定义 `children`。
- 两份 README 同步描述新行为和仍然存在的限制。
- 完整验证：库 `build` / `test` / `typecheck` / `lint` / `test:packaging` / `registry:build` / docs build；app
  `test` / `typecheck` / `build`，并在重启 `pnpm dev` 后用真实交互确认。

## 不做的事（Non-goals）

- 编辑 Office 文件、保留原始排版/样式/图片，或做完整保真的 Office 渲染器。
- 给模型输入做文本抽取/OCR、按模型做能力门控，或改动上传/发送/历史链路。
- 解析旧版二进制 `.doc` / `.ppt`（没有主流浏览器端解析器）以及远程 URL。
- 服务端转换（LibreOffice、Office Online 嵌入）：需要系统级二进制或公网 URL，还会把用户文件发到外部服务。

## 反目标（Anti-goals，即使"能跑"也算失败）

- 把 Office 解析库打进 `motet-ui` 的 `dist/`，让所有消费者一起承担体积。
- 破坏"只有本地 `data:` URL 会进入查看器"这条约束，或把不可信文件内容当作 HTML 渲染。
- 对文件解析结果使用 `dangerouslySetInnerHTML`，或对 10 MB 文件渲染无上限的表格/幻灯片列表导致主线程卡死。
- 又用 `display:none`、脆弱选择器或重复状态兜底来接线。

## 约束

- 库的 `exports` 全部指向 gitignored 的 `dist/`；只改 `src/` 在 app 里看不到。必须先
  `pnpm --filter motet-ui build`，再重启 app 的 dev server。
- app 通过 `link:../motet-ui/packages/motet-ui` 链接库；Turbopack 靠
  `experimental.turbopackAdditionalRoots` 跟随链接。
- 库约定：模块带 `'use client'`、样式作用域 `.motet`、只用 `--mt-*` token、`MotetProvider` 管主题、
  32 个组件分三组、导出 `motet-ui` / `ai` / `console` / `foundation` / `styles.css`、React ≥ 18 peer、
  Tailwind 可选且必须 v4、user-facing 改动用 Conventional Commits + `pnpm changeset`、
  `pnpm registry:build` 重新生成 `apps/docs/public/r/*.json`。
- app 约定：Node ≥ 22.13、pnpm、Vitest 默认 node 环境（组件测试首行 `// @vitest-environment jsdom`）、
  测试与源码同目录 `*.test.ts(x)`、`package.test.ts` 断言 README / `.env.example` / `package.json` 一致、
  没有 lint 脚本。
- 上传上限不变：`MAX_FILE_BYTES = 10 * 1024 * 1024`、`MAX_FILES = 5`；data URL 存在 SQLite 历史 JSON 里。

## 考虑过的方案（Approaches）

1. **库里加通用 viewer 扩展点 + app 侧解析 Office** —— 采用。库只多一个小 prop、不加依赖；app 自己选解析器并
   提供渲染内容，正好是本仓库要验证的宿主/内容分工。代价：app 增加解析依赖，旧版二进制格式仍无法预览。
2. **库里内置 Office 查看器** —— 否决：tsup 只 externalize `react` / `react-dom` / `ai`，`xlsx`、`mammoth`
   会被打进 `dist/` 并由每个消费者承担，和库的定位相悖；同样解决不了旧版 `.doc`/`.ppt`。
3. **服务端转成 PDF/HTML** —— 否决：保真度最高，但需要系统 LibreOffice、新 API 路由、临时文件和额外部署约束，
   远超"一个通用 prop + 宿主内容"的规模。Office Online 嵌入还要求公网 URL 并会外泄用户文件。

## 具体设计

### 库侧（`../motet-ui`）

- `FilePreviewPane` 新增一个可选 prop：
  `renderPreview?: (file: PreviewFile, kind: PreviewKind) => ReactNode | null | undefined`。
  `PreviewKind`（`'pdf' | 'image' | 'text' | 'unsupported'`）与 `PreviewFile` 从 `motet-ui/ai` 导出（根入口按现有约定）。
- `PreviewBody` 仍先做 `isLocalDataUrl` 判断（远程 URL 继续显示占位），再算 `previewKind(file)`，然后调用
  `renderPreview(file, kind)`：返回非 `null` 就作为 `tabpanel` 内容渲染；返回 `null` / `undefined` 则回落到
  现有 PDF / 图片 / 文本查看器和 `unsupportedLabel`。不传这个 prop 的所有消费者行为完全不变。
- 测试：自定义内容覆盖 unsupported 类型、返回 `null` 时回落、远程 URL 不会进入回调、回调收到正确的 `kind`，
  tab / 键盘语义保持不变；`lib/file-kind` 的测试不动。
- 文档与产物：中英文 `file-preview-pane.mdx`（description / notes / accessibility）、中英文 prop 表、一个演示该
  扩展点的 demo、content-coverage 测试更新、`pnpm changeset`（minor）、`pnpm registry:build`、
  `pnpm --filter motet-ui build`。提交前按 CONTRIBUTING.md 的 CI 顺序补跑（仅在用户要求提交时）。

### app 侧（`motet-chat`）

- 新增宿主模块：把本地 `data:` URL 转成字节，并提供可单测的纯解析函数：
  - `xlsx`（SheetJS `0.18.5`，npm 上最后一版）同时支持旧版 `.xls`（BIFF）和 `.xlsx`；
    `sheet_to_json(..., { header: 1 })` 得到按行排列的单元格值，交给 `<table>` 渲染。
    已知取舍并接受：`0.18.5` 有公开的原型污染 / ReDoS 公告；本 app 无登录且 SQLite 历史共享，输入**不是**可信数据，缓解靠 10 MB 上限、有界解析（行/列/单元格/文本与只解压 slide XML 的 ZIP 预算）、以及文件内容永不作 HTML 解释；若服务对外暴露，残余风险需换用打了补丁的 SheetJS 构建或另一种解析器。
  - `mammoth`（`1.13.1`，browser 构建）用 `extractRawText({ arrayBuffer })` 把 `.docx` 转成纯文本，放进 `<pre>`。
  - `fflate`（小型 ZIP 读取库）+ `DOMParser` 处理 `.pptx`：按数字顺序读取 `ppt/slides/slideN.xml`，收集
    每页的 `<a:t>` 文本，渲染成带页码标注的文本段落。不注入 HTML，不还原图片和版式。
- 宿主渲染组件用 `--mt-*` token / 现有 Tailwind 工具类渲染这些结果，限制输出规模（行数、列数、页数上限，
  并给出简短的截断提示），解析失败时给可读的错误状态（也可以直接回落到库的占位）。
- [components/chat.tsx](components/chat.tsx) 只给 `FilePreviewPane` 传 `renderPreview={...}`，别的不动；
  `lib/file-preview.ts`、`previewTabs`、`activePreviewId`、`openPreview`、拖拽宽度和 URL 状态全部保持原样。
- 旧版 `.doc` / `.ppt`、其他不支持的类型以及远程 URL 仍显示 `unsupportedLabel`；不改文案去掩盖这一事实。
- 测试：用测试内生成的小 fixture 做纯解析单测（不往 git 里塞二进制文件）、jsdom 下的渲染组件测试，以及按现有
  mock 风格断言 `chat.tsx` 已接好该 prop。
- 两份 README：更新 "File preview pane" 一节、附件段落里的 "Known limits"，以及
  "Composer controls and adapter rules" 中声称 Office 文件无法展示的表述；模型侧的已知限制（不做能力门控、
  不给模型做文本抽取）仍要写准。

### 已定的实现细节（builder 复核后确定）

这三条属于实现取舍，由实现者决定，写入文档供审阅：

- **异步解析放在宿主渲染组件里，不改库的同步签名。** `renderPreview` 仍返回同步 `ReactNode`，app 传进去的是一个客户端组件：
  它在 effect 里按文件类型 `await import()` 对应解析器（首屏不加载这些重型依赖），自己持有 loading / error 状态；
  解析结果按 `file.url`（即 tab id）缓存在模块级 Map，切 tab 回来不重复解析。解析都在客户端，因为预览面板只在
  `previewTabs.length > 0` 时渲染，SSR 阶段不存在。不用 Web Worker：10 MB 上限 + 行/列/页/文本上限 + 只解压 slide XML 的聚合字节预算已把工作量框住，
  Worker 会给 Next 的打包和 jsdom 测试引入额外边界。`chat.tsx` 因此仍然只传 `renderPreview={...}`。
- **多 sheet 工作簿全部展示，不静默丢数据。** 纯解析函数返回「sheet 名 + 行数组」的列表，渲染成带 sheet 名小标题的
  多个表格段落；sheet 数、每 sheet 行列数都设上限，超限显示截断提示。两份 README 把「sheet 数上限、不还原公式/样式」
  写成已知限制。
- **宿主只接管库的 `unsupported` 分支，且不覆盖内置查看器。** 宿主按**文件名扩展名优先**判断 Office 类型（因为
  `readAttachment` 对未知类型会回落到 `application/octet-stream`，MIME 与扩展名常不一致），只对
  `.xls/.xlsx/.docx/.pptx` 返回自定义内容；其余情况一律返回 `null`，让库原有的 PDF `<iframe>`、图片 `<img>`、
  文本 `<pre>`（含 `.csv`）和 `unsupportedLabel` 保持权威。回调收到的 `kind` 仅用于快速排除非 `unsupported` 的类型。

### 留给实现者决定

行数/列数/页数/sheet 数与文本长度上限的具体数值、截断与错误文案、宿主渲染组件内部的类型形状、app 侧解析代码拆成一个还是两个文件、
changeset 的具体措辞。验证命令与顺序以 CLAUDE.md / CONTRIBUTING.md 为准。
