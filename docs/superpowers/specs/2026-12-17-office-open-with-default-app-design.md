# Office 预览改为「无法显示 + 用默认应用打开」— 设计文档

日期：2026-12-17
仓库：`motet-chat`（app）；`../motet-ui` 无需改动

## 目标与起因

上一轮解释了 Office 预览只还原单元格值与纯文本、不还原格式的原因（设计取舍，见
[2026-12-17-office-preview-design.md](2026-12-17-office-preview-design.md)）。用户看过 macOS Quick Look 的
「22KB · 无法在此显示该文件 / 用默认应用打开」后，选择**不再显示走样的内容预览**，改成同类提示与打开动作。

浏览器沙箱里无法真正 launch 系统默认应用：可行且最接近的等价物是 `<a href={dataUrl} download={文件名}>`，
把原始文件交给浏览器下载 / OS 处理（Chrome 等浏览器可能按用户设置自动用默认应用打开）。`window.open(data:)`
会被现代浏览器阻止顶层导航，Blob URL 对 Office 类型最终也仍是下载，故不采用。

## 要做的事（Goals）

- 宿主接管 `.xls` / `.xlsx` / `.docx` / `.pptx`（本地 `data:` URL）时，面板内容改为静态占位：
  文件名、由 base64 长度算出的体积、`Preview is not available for this file.`、以及 `Open with default app` 链接。
  链接为 `<a href={file.url} download={file.name}>`，沿用 `--mt-*` token 与库样式风格，居中显示。
- 删除已无用的解析链路：`lib/office-preview.ts` 里的 `xlsx` / `mammoth` / `fflate` 解析、缓存、各项上限与
  `OfficePreviewBody` 的 loading / error 状态；`package.json` 移除这三个依赖并更新 `pnpm-lock.yaml`。
- 保留 `renderHostPreview` 作为 `renderPreview` 的分派入口（PDF 继续走 [pdf-preview.tsx](../../components/pdf-preview.tsx) 的 pdf.js），
  保留 `officeExtension` 按扩展名判断接管范围；新增一个纯函数从 data URL 算体积并格式化（不解 base64，避免为显示体积分配 10 MB）。
- 测试改成验证新行为：只接管受支持的 Office 扩展、占位含文件名与体积、链接的 `href` / `download` / 文案、PDF 与
  其它类型仍回落；删除只针对解析器的三份测试。
- 同步两份 README 的「File preview pane / 文件预览面板」与附件段落、[CLAUDE.md](../../CLAUDE.md) 架构描述；
  历史 spec / plan 保留原样，本文件记录新决定。
- 真实验证：重启 dev 后用浏览器确认占位内容与点击链接下载的文件名 / 文件类型正确。

## 不做的事（Non-goals）

- 真正启动系统默认应用、注册自定义协议、或调用 File System Access API。
- 保留 / 恢复原始排版、样式、公式、图片；服务端转 PDF（LibreOffice / Office Online）仍不做。
- 改动上传上限、发送 / 历史链路、tab 状态、拖拽宽度、库的 `renderPreview` 扩展点与 `unsupportedLabel`。

## 反目标（Anti-goals）

- 留下不再使用的解析依赖、缓存、上限常量或测试（死代码）。
- 把文件内容当 HTML 插入，或用 `window.open(data:)` 这种被浏览器拦截的写法。
- 让远程 URL 或 `data:` 之外的 URL 进入下载链接（库已保证 `isLocalDataUrl` 先于 `renderPreview`）。

## 约束与已定取舍

- UI 文案沿用 app 现有英文（与 `Preview truncated.` / `Could not preview this file.` 一致）：
  `Preview is not available for this file.` 与 `Open with default app`；文档仍用中文。若用户要截图里的中文文案，改这两处即可。
- 体积格式：`B` / `KB` / `MB`，由 base64 载荷长度扣除 padding 推算；10 MB 上限内不会溢出。
- 库仓库这轮不改代码、不 rebuild；`motet-ui` 的 `renderPreview` 仍是唯一的接线点。

## 考虑过的方案（Approaches）

1. **完全替换成提示 + 下载链接，并删除解析链路** —— 用户选定。面板不再展示走样内容，代码与依赖同步瘦身；
   代价是一次跨多文件的删除与文档同步，且「用默认应用打开」只能做到把文件交给下载 / OS。
2. **保留纯表格 / 文本预览，另加打开按钮** —— 用户未选；走样内容仍在，等于两个方案并存。
3. **服务端转 PDF 后走已有 pdf.js 查看器** —— 保真度最高，但需要系统 LibreOffice、新路由与临时文件，
   上轮设计已明确否决；本轮诉求是「不显示」而非「显示得更真」。

## 留给实现者决定

占位的具体间距 / 圆角 / 图标、`Open with default app` 用 `<a>` 还是按钮包 `<a>`、体积格式化的取整方式，
以及是否把 `officeExtension` 与体积函数拆到更小的模块。

## 追加决定：去掉下载动作，只留「不支持预览」提示

日期：2026-12-17（同日，用户确认「只留提示，去掉按钮」）

上一节的 `Open with default app` / `<a download>` 已移除。原因：headless Chrome 实测 `window.open(data:)` 被顶层导航拦截（窗口对象返回但无新页面）、Office MIME 的 `blob:` URL 也只触发下载（文件名变成 `<uuid>.xlsx`）、不带 `download` 的 `<a href={dataUrl}>` 下载成 `download.xlsx`；而 PDF / PNG 的 blob URL 能内联打开。也就是说浏览器里既无法拉起系统默认应用，也无法内联渲染 Office，下载链接只会暗示一个做不到的动作。

当前行为：`OfficeUnsupportedPreview` 只显示文件名、由 base64 长度推算的体积和 `Preview not supported.`，没有任何链接 / 按钮 / 状态；`renderHostPreview` 的分派、体积函数、PDF 查看器与库扩展点不变。文案沿用 app 现有英文。若要真正「直接打开文件」，需要服务端转 PDF + pdf.js 查看器（浏览器内看内容）或原生外壳 / helper 进程（拉起 OS 应用），两者仍是 Non-goals。
