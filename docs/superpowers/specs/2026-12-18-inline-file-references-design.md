# 用户消息内联文件引用 — 设计文档

日期：2026-12-18
仓库：`/Users/rodson/rodson/motet-chat`（app）、`/Users/rodson/rodson/motet-ui`（组件库 monorepo）

## 目标与起因

用户给出参考图：带附件的用户消息不再是"图片缩略图一行 + 文档 chip 一行 + 独立文字气泡"，而是**同一个气泡**里
上方一排缩略图、下方 `PDF` 小标签 + 蓝色文件名与文字一起流式换行。当前 `ChatMessage` 的 user 分支把
`file` parts 拆成两行 chip/缩略图，再单独渲染 `--mt-bg-user-bubble` 文字气泡（适配器把 file parts 排在文字前），
所以外观与参考图不符。用户确认："类似这样的效果"，并选定"库内改 user 分支"的方向。

## 要做的事（Goals）

- 库 `ChatMessage` 的 user 分支渲染单个气泡：本地 `data:image/*` 缩略图一行在上（仍用 `AttachmentThumbnail`，
  点击仍走 lightbox），其下是内联文件引用 + 文字，随气泡宽度自然换行；气泡沿用现有
  `--mt-bg-user-bubble` 圆角、`max-w-[82%]`、右对齐布局。
- 新增库内共享的内联引用组件：三字母类型标签（`PDF` / `XLS` / `DOC` / `PPT` / `IMG` / `FILE`）由
  `attachmentKind` 决定并使用对应 `--mt-file-*` 颜色；文件名用 `--mt-file-doc` 的蓝色（参考图的蓝），
  是 `<button>` 而非 `<a>`，点击仍调用 `onOpenFile(part)`；长名以 `truncate` + `title` 收尾。
- 保留 `onClose` 无关的行为：远程 URL 绝不加载、无 `<a>`、无新 `PreviewFile` / `ChatMessagePart` 字段；
  composer 的附件 chip、assistant 消息里的 `file` part、复制按钮、streaming 光标与 `processLabels` 全部不变。
- 闭环照旧：库 `src/` + 单测 + en/zh 文档 + changeset，rebuild `dist/` 生效；app 只同步两份 README，
  不写 CSS workaround。
- 验证：库完整 CI 链、app `test` / `typecheck` / `build`，并用无头 Chrome/jest-dom 检查多文件与长文字的换行、
  主题色、`aria` 与点击回调。

## 不做的事（Non-goals）

- 不改消息右对齐/头像位置、不改 composer 附件条、不改预览 pane 的 tab 或图标。
- 不新增公开的 `FileReference` 导出或 `renderFile` 自定义 prop（当前只有一个消费者）。
- 不改适配器 part 顺序、上传/发送/历史链路、`useChat` 与服务端单入口。

## 反目标（Anti-goals）

- 用 `dangerouslySetInnerHTML`、`display:none`、脆弱选择器或 app 侧覆盖库的样式来拼内联引用。
- 把 `file` part 的 `url` 变成可点击链接或 `href`，让浏览器发起请求。
- 内联引用把气泡撑成不可读的一长行，或让类型标签与文件名分到两行。

## 约束

- 颜色只用现有 `--mt-file-*`（标签）、`--mt-file-doc`（蓝色文件名）以及气泡/文字/边框 token；
  样式经 `build-styles.mjs` 作用域化到 `.motet`。
- 引用是原生按钮，`aria-label` 或可读文本包含完整文件名，标签 `aria-hidden`，焦点环沿用
  `--mt-border-strong`；`data-mt-file-kind` 标记保留，便于宿主识别。
- 库 `exports` 指向 gitignored 的 `dist/`，改 `src/` 必须 rebuild；app 通过
  `turbopackAdditionalRoots` 读取链接库产物。

## 方案（Approaches）

1. **库 user 分支改单气泡（选定）**：缩略图行 + 内联引用 + 文字同处一个气泡；一处库改动、配套测试/文档/changeset，
   app 只同步 README。
2. app 侧用 `renderText` 插槽或包一层宿主组件：会把 part 语义拆到宿主里，与 `onOpenFile` 冲突，且违反库的验证闭环。
3. 库新增公开 `FileReference` + `ChatMessage.renderFile` prop：定制性过剩，当前只有一个消费者。

用户选方案 1。

## 留给实现的判断

- 内联引用放在 `chat-message.tsx` 内部函数，还是拆成 `src/components/ai/file-reference.tsx`：以"库内复用、
  文件不过大"为准自行取舍；不作为公开导出。
- 缩略图行与引用/文字之间的间距、标签字号取库内既有尺度，长文件名上限沿用 chip 的 240px 或按气泡换行需要调整。

## 后续修正（用户看实际截图后）

用户："这里的样式再优化下，需要符合motet-ui其他组件的样式风格"。首版内联引用是 10px 三字母彩色字标 +
蓝色文件名的裸文本，与 `Badge` / `AttachmentChip` 的圆角淡底 chip 语言不符。最终改为：

- `FileReference` 使用 `--mt-bg-subtle` 淡底、`--mt-border-default` 细边、`--mt-bg-active` hover 的圆角 pill，
  内含共享 14px `File*` 类型图标（`data-mt-file-kind` / `aria-hidden`）与 `--mt-text-primary` 文件名按钮；
  不再有彩色字标与蓝色链接色。
- 单气泡、缩略图行、内联换行、`Open <name>` 按钮语义、无 `<a>` 与远程 URL 不加载等约束不变。
- 用户随后要求 "hover 的时候不要下划线，改成背景色变化的效果"：文件名按钮去掉 `hover:underline`，
  hover 反馈由 chip 的 `hover:bg-[var(--mt-bg-active)]`（原 `--mt-bg-hover` 太弱，用户反馈后换用更明显的 active 色）（配 `transition-colors`）承担；CDP 实测确认。
