# 预览 tab 视觉边界 — 设计文档

日期：2026-12-18
仓库：`/Users/rodson/rodson/motet-chat`（app）、`/Users/rodson/rodson/motet-ui`（组件库 monorepo）

## 目标与起因

上一轮去掉 `FilePreviewPane` tab 栏的滚动条后，tab 按基础宽度比例收缩、长文件名省略显示。实际截图里 5 个 tab
只剩几段省略号文字和激活项下划线，之间没有背景或边界，用户看不出每个 tab 占多大、在哪里结束。用户明确要求
**只调整 tab 的视觉**，不新增展示数据（不显示文件体积）。

首轮实现成"浏览器标签式圆角灰块"后，用户看实际截图否决："这个样式太丑了，要符合 motet-ui 的设计样式风格"。
因此最终方向是回到库 `Tabs` 的克制语言：单色、细线、文字层级，不用 chip 感的实心灰块。

## 要做的事（Goals）

- 让每个 tab 的范围一眼可辨：tab 占满 48px 栏高，之间只用 1px `--mt-border-subtle` 竖线分隔，
  hover 时整块 `--mt-bg-hover` 淡染、选中项 `--mt-bg-elevated` 淡底 + `--mt-text-primary` + 原有下划线。
- 关闭按钮改为 `absolute` 覆盖在自己的 tab 区域内（hover / focus 才显现），不占 flex 宽度、不越界、不挤压文件名。
- 保留上一轮的行为：`overflow-hidden` 无滚动条、`min-w-0` 比例收缩、名称 `max-w-[160px] truncate`、
  完整名在 `title`，以及 roving tabindex / 方向键 / `aria-selected` / 关闭按钮语义；栏高仍是 48px。
- 闭环照旧：库的 `src/` + 单元测试 + en/zh 文档 + changeset，rebuild `dist/` 后才生效；app 只同步两份 README，
  不加 CSS workaround。
- 验证：库 build / test / typecheck / lint / test:packaging / registry:build / docs build；app test / typecheck /
  build；再用真实浏览器测多 tab 的分隔、关闭按钮是否越界、标签宽度与无溢出（含更窄面板）。

## 不做的事（Non-goals）

- 不在 tab 上显示文件体积、类型图标、计数或任何新的 `PreviewFile` 字段。
- 不改 tab 状态、去重、关闭逻辑、查看器与 `renderPreview` 扩展点。
- 不把 tab 改成等宽 `flex-1`，不恢复横向滚动，不引入滚动/渐隐/溢出菜单；不做 chip 式圆角灰块。

## 反目标（Anti-goals）

- 用硬编码颜色或非 `--mt-*` token；破坏 `.motet` 作用域与层叠顺序。
- 让 tab 栏抢走内容的注意力，或让选中态与未选中态在两种主题下分不清。
- 为视觉改动在 app 侧写选择器覆盖库的样式。

## 约束

- 颜色只用现有 `--mt-bg-hover` / `--mt-bg-elevated` / `--mt-border-subtle` / `--mt-text-primary` /
  `--mt-text-tertiary`；样式经 `build-styles.mjs` 作用域化到 `.motet`，hover 变体在 `motet-states` 层。
- 可见区域与点击范围一致（tab 按钮填满区域），关闭按钮被包在自己的区域内且独立可点；
  `[role="tab"]` / `[role="tablist"]` 语义与 `aria-selected` 不变。
- 库 `exports` 指向 gitignored 的 `dist/`，改 `src/` 必须 rebuild；app 的 dev server 通过
  `turbopackAdditionalRoots` 读取链接库的产物。

## 方案（Approaches）

1. **浏览器标签式圆角灰块（首轮选定，实测被否决）**：每个 tab 是圆角矩形，未选中 `--mt-bg-subtle`、
   hover `--mt-bg-hover`、选中 `--mt-bg-surface`。能表达大小，但成排灰块像 chip，与库的单色克制风格不符；
   且拥挤时关闭按钮占掉 flex 宽度、文件名被压到 0px、× 越出自己的块。
2. **全高分隔区 + 淡底（最终方向，用户指定"符合 motet-ui 的设计样式风格"）**：回到 `Tabs` 语言，
   用 1px 竖线定义每个 tab 的边界、hover 淡染、选中项淡底与下划线；关闭按钮绝对定位不占宽。
   保留了"看出每个 tab 的大小"，也没有额外 chrome。
3. 等宽格子：`flex-1` 均分宽度再加边框/底色，能看出大小却推翻了"空间够时保持自然宽度"，且 1–2 个文件时
   格子过宽。

用户先选方案 1，看到实际样式后改为方案 2。

## 留给实现的判断

- 分隔线用相邻 tab 的 `border-l` 而非整栏 `divide`，以便 `onCloseAll` 仍可放在末尾。
- hover / 选中用 `transition-colors` 统一过渡尺度，保持 48px 栏高。
