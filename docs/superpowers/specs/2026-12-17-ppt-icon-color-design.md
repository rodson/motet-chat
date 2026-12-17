# PPT 附件图标独立配色 — 设计文档

日期：2026-12-17
仓库：`/Users/rodson/rodson/motet-ui`（只改库），app 侧无需改代码

## 目标与起因

截图里 `演示文稿1.ppt` 的 chip 是蓝色 `FileText` 图标。根因：库的 `attachmentKind()` 把 `.ppt`/`.pptx` 和 `presentation` MIME 归到 `doc` 家族，`AttachmentChip` 因此用 `FileText` + `--mt-file-doc`（蓝色），与 Word 文档无法区分。用户指出 PPT 的图标不该是这个颜色，希望有独立的（橙色）表现。

图标与颜色由库的 `--mt-file-*` token 和 `data-mt-file-kind` 决定；app 没有 CSS 覆盖，按 CLAUDE.md 的闭环应在库里补通用能力，而不是在宿主用脆弱选择器打补丁。

## 要做的事（Goals）

- `AttachmentKind` 增加 `presentation`；`.ppt`/`.pptx` 扩展名与 `presentation` MIME 归到它，其余分类不变。
- 新增 `--mt-file-presentation`：Obsidian（暗色）用亮橙、Paper（亮色）用深橙，与现有 5 个 token 的明度规律一致。
- `AttachmentChip` 用 lucide `Presentation` 图标 + 新 token；`data-mt-file-kind` 因此多一个取值。
- 同步：`file-kind` 单测、`attachment-chip` 单测、中英文 theming 表、prompt-composer / chat-message 文档里 `data-mt-file-kind` 的取值列表、registry 产物、`pnpm changeset`（minor）、`pnpm --filter motet-ui build`。
- 按 CONTRIBUTING.md 的 CI 顺序补跑；app 重启 dev 后用真实 `.ppt` chip 确认颜色。

## 不做的事（Non-goals）

- 改 `previewKind` 或预览查看器（PPT 仍走占位/PDF.js 分派不变）；改 app 的上传、发送、历史链路；改其它 4 个家族的图标或颜色。
- 给 `.doc`/`.docx` 换图标或颜色。

## 反目标（Anti-goals）

- 在 app 侧用 `[data-mt-file-kind]` 选择器或覆盖 `--mt-file-doc` 来改色。
- 加了 token 却不更新双主题、文档单测或 registry；让 `data-mt-file-kind` 的文档与实现不一致。
- 破坏现有 5 类的分类结果（回归）。

## 约束

- 库约定：`'use client'` 模块、`.motet` 作用域、只用 `--mt-*` token、32 个组件分三组、React ≥ 18 peer、Tailwind 可选且必须 v4、Conventional Commits + changeset、`exports` 指向 gitignored `dist/`（**必须 rebuild**）。
- 已有 changeset `.changeset/file-preview-render-slot.md` 已随上次提交入库；这次新建另一份 changeset。
- 中英文文档/prop 表/registry 由 `pnpm registry:build` 与 docs 测试校验；`props-sources.test.tsx` 会比对类型文本。
- 文档用中文，UI 文案保持英文；不自动 commit/push（除非用户明确要求）。

## 考虑过的方案（Approaches）

1. **新增 `presentation` 家族 + 橙色 token + `Presentation` 图标** —— 采用。语义清晰、可被所有消费者复用，app 零改动；代价是改动面覆盖 token、分类、图标、测试、双语文稿、registry 与 changeset。
2. **只换橙色、图标不变** —— 颜色能区分但语义仍混，且「新家族 + 旧图标」不一致。否决。
3. **不加类型，复用已有颜色（pdf 红 / generic 灰）** —— 改动最小但 `data-mt-file-kind` 仍误导，且与 PDF 或通用文件混淆。否决。
4. **app 侧 CSS 覆盖** —— 违反 CLAUDE.md 的库-first 闭环。否决。

## 具体设计

- `src/lib/file-kind.ts`：`AttachmentKind` 加 `'presentation'`；`EXTENSIONS` 增加 `presentation: ['ppt','pptx']` 并从 `doc` 移除这两项；`attachmentKind` 在 `doc` 判断之前加 `type.includes('presentation') || EXTENSIONS.presentation.includes(ext)`；`previewKind` 不动。
- `src/styles/tokens.css`：`.motet` 加 `--mt-file-presentation: #fb923c`（暗底亮橙），`.motet[data-mt-theme='paper']` 加 `#ea580c`（亮底深橙）。
- `src/components/ai/attachment-chip.tsx`：`FILE_ICON.presentation = Presentation`、`FILE_COLOR.presentation = 'text-[var(--mt-file-presentation)]'`，从 `lucide-react` 引入图标。
- 测试：`tests/lib/file-kind.test.ts` 断言 `.ppt`/`.pptx`/presentation MIME → `presentation`，原有 5 类回归不变；`tests/ai/attachment-chip.test.tsx` 断言 `data-mt-file-kind="presentation"` 与新 token class。
- 文档：中英文 `theming.mdx` 文件 token 行、中英文 `prompt-composer.mdx` 的 `data-mt-file-kind` 取值、中英文 `chat-message.mdx` 若列举取值也同步；必要时 `props/ai.ts` 描述。
- 产物与验证：新 changeset、`pnpm --filter motet-ui build`、CI 顺序全跑、`pnpm registry:build`；app 重启 dev 后浏览器确认 `.ppt` chip 是橙色 `Presentation` 图标。

### 留给实现者决定

两个橙色的精确十六进制值（需与现有 token 明度/对比度协调）、changeset 措辞、是否把 `Presentation` 图标也用于 `dataSlot` 相关说明。
