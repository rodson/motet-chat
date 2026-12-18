# 预览 tab 与文件类型图标重设计 — 设计文档

日期：2026-12-18
仓库：`/Users/rodson/rodson/motet-chat`（app）、`/Users/rodson/rodson/motet-ui`（组件库 monorepo）

## 目标与起因

用户给出一张编辑器/浏览器风格的文件 tab 参考图：每个 tab 左侧有彩色文件类型图标，选中项是一枚圆角淡底
pill，栏内只有细线分隔。前一版 tab 虽然符合 motet-ui 的克制语言，但只有文字和细线，认不出文件类型；
库现有的 `FILE_ICON` 映射里 `pdf` 与 `doc` 还共用 `FileText`，只靠红/蓝区分。用户明确：
"icon 和 tab 样式都可以重新设计，目标是要好看"，并选定薄片式 tab 方向。

## 要做的事（Goals）

- 库内抽出共享的文件类型图标组件/映射（`FileKindIcon` 或等价物），让 composer chip、`ChatMessage` 的
  `file` part 与 `FilePreviewPane` 的 tab 用同一套 6 类形状 + `--mt-file-*` 颜色。
- 每类形状可辨：PDF = 红色 `PDF` 小字标（不再是通用页面图标），表格 = 绿色网格，文档 = 蓝色带行线页面，
  演示 = 橙色屏幕，图片 = 紫色图，其他 = 灰色回形针；`data-mt-file-kind` 标记保留，图标 `aria-hidden`。
- tab 栏改为薄片式：图标在文件名左侧，1px `--mt-border-subtle` 细线分隔；选中项是栏内圆角淡底 pill
  （`--mt-bg-elevated` / `--mt-bg-subtle`），hover 淡染，× 在 hover/选中时出现在 pill 内右侧；去掉下划线。
- 保留上一轮的行为：`overflow-hidden` 无滚动条、`min-w-0` 比例收缩、名称 `truncate`、完整名在 `title`、
  roving tabindex / 方向键 / `aria-selected` / 关闭按钮 hover 显现；栏高 48px，关闭按钮不占文件名宽度。
- 闭环照旧：库 `src/` + 单测 + en/zh 文档 + changeset，rebuild `dist/` 生效；app 只同步两份 README，
  不写 CSS workaround。
- 验证：库完整 CI 链、app `test` / `typecheck` / `build`，并用无头 Chrome 量多 tab / 窄面板下图标可见、
  关闭按钮不越界、无溢出，以及两种主题的实际配色。

## 不做的事（Non-goals）

- 不做参考图下方的 `Users › rodson › ...` 路径面包屑：`PreviewFile` 没有路径信息，data URL 推不出来。
- 不新增 `PreviewFile` 字段，不改 tab 状态、去重、关闭逻辑、查看器与 `renderPreview`。
- 不显示文件体积/计数，不恢复滚动条、等宽分配或溢出菜单。

## 反目标（Anti-goals）

- 成排实心灰块 / chip 感圆角框（上一版被用户否决）；硬编码颜色或非 `--mt-*` token。
- 图标挤掉文件名、选中 pill 抢走内容注意力，或两种主题下选中/未选中分不清。
- 又用 `display:none`、脆弱选择器或 app 侧覆盖来接线。

## 约束

- 颜色只用 `--mt-file-*` 六类 token 与现有 `--mt-bg-*` / `--mt-border-*` / `--mt-text-*`；
  hover 变体在 `motet-states` 层，样式经 `build-styles.mjs` 作用域化到 `.motet`。
- 图标与文字都在 tab 按钮内，点击范围覆盖整个 pill；关闭按钮绝对定位在自己的区域内且独立可点。
- 文本标签保持英文（`PDF` 字标是格式名，不属 UI 文案本地化）。

## 方案（Approaches）

1. **薄片式 tab + 彩色图标（选定）**：平栏细线、圆角淡底选中 pill、彩色图标在左侧；贴近参考图，
   颜色只出现在图标上，符合 Motet 单色表面 + 1px 线的尺度。
2. 现有下划线语言 + 图标：改动最小但视觉偏平，离参考图更远（用户未选）。
3. 整条 segmented 轨道：多一层底、窄面板挤压图标与名字（用户未选）。

用户选方案 1。

## 留给实现的判断

- 共享图标放在 `src/components/ai/file-kind-icon.tsx` 并导出给其它消费者，还是只作为 lib 内部映射：
  以"库内复用、不新增通用公开 API 除非必要"为准自行取舍。
- 选中 pill 用内嵌一层 `rounded-md` 元素还是容器自身伪元素；圆角、图标尺寸与间距取库内既有尺度，
  保持 48px 栏高。

## 后续修正（用户看实际截图后）

用户反馈："去掉 tab 之间的竖线，所有文件的 icon 风格样式希望更统一一点，tab 的关闭按钮与文字重叠了。"
最终复查也发现极窄面板下 pill 太窄、触屏 × 过小且遮字。据此修正：

- 去掉 `--mt-border-subtle` 竖线，改用 `gap-1` 间距 + 选中 pill / hover 淡底表达 tab 范围。
- 六类图标统一为 14px 折角 `File*` 轮廓，仅内部字形与 `--mt-file-*` 颜色不同：`FileType` / `FileSpreadsheet` /
  `FileText` / `FileChartColumn` / `FileImage` / `File`；不再用 `PDF` 字标、`Presentation` 屏幕或回形针。
- 关闭按钮保持绝对覆盖，但 tab 按钮在 hover / focus-within 时 `pr-4` 预留空间，触屏 `pointer-coarse:pr-6`
  配 24×24 点击区域；pill 加 `min-w-[16px]` 下限，避免极窄面板下 × 越出自己的 pill。
- 选中 pill 也加 `hover:bg-[var(--mt-bg-hover)]`，避免未选中 tab 的 hover 比选中态更亮。
- 用户随后发现"关闭按钮在消失的过程中还会有与文字重叠"：根因是 × 的 `opacity` 有 150ms 淡出，而
  `group-hover:pr-4` 在离开瞬间撤销、文字立刻回弹。改为 `duration-0` + `group-hover:duration-150`：
  淡入仍是 150ms，淡出瞬间完成，任何时刻都不会有淡出中的 × 压在文字上。CDP 实测确认。
