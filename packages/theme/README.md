# `@mindmap/theme`

思维导图视觉主题与 Design Token 定义包，无任何外部运行时依赖。

## 核心职责

- **统一 Design Token 模型（`MindmapTheme`）**：定义画布底色、节点三层级排版与形态（卡片 / 下划线、圆角、阴影、描边、背景填充模式）、连线基础线宽配置、交互态高亮色、折叠胶囊徽章、优先级（`P0`–`P3`）与标签色板（一级主干等宽/渐细线型已抽离为跨主题公共能力）。
- **跨主题公共网格点规范（`SHARED_CANVAS_DOT_GRID` / `resolveCanvasDotGrid`）**：统一各主题的点阵间距、圆点半径与缩放阈值，每个主题仅按画布底色提供协调的 `dotColor`（缺省自动按明暗回退），显隐开关交由画布内核统一控制。
- **独立深浅外观模式（`ColorMode = 'light' | 'dark'`）**：亮色 / 暗色模式与视觉主题完全解耦，每套主题的浅色与暗色变体保持一致的几何排版参数（切换暗色模式零节点抖动），并兼容旧版 `xmind-dark` 配置自动迁移（`normalizeThemeSelection`）。
- **内置 4 套视觉主题（均支持浅色 / 暗色双外观）**：
  - `CLASSIC_THEME` / `CLASSIC_DARK_THEME`（`classic-light` / **经典**）：浅灰 / 曜石画布、高对比根节点、带分支描边一级卡片与二级下划线模式。
  - `MINIMAL_ELEGANT_THEME` / `MINIMAL_ELEGANT_DARK_THEME`（`minimal-elegant` / **流光**）：暖白 / 深曜石画布、珊瑚绯红根节点、浮卡与下划线叶子。
  - `XMIND_CLASSIC_THEME` / `XMIND_CLASSIC_DARK_THEME`（`xmind-classic` / **彩虹**）：纯白 / 深色画布、大圆角胶囊与多色彩虹 / 霓虹分支色板（另保留 `XMIND_DARK_THEME` 兼容导出）。
  - `SOLID_THEME` / `createSolidTheme(accentKey, colorMode)`（`solid-color` / **纯色**）：沿用流光画布与卡片几何，将根节点、全部主干/分支连线、一级边框、下划线及选中高亮统一为单一纯色，并支持从流光 7 色（`SOLID_ACCENT_PRESETS`：靛蓝、绯红、翠绿、琥珀橙、玫红、鸢尾紫、冰川青，含浅/暗双色表）随时切换配色。
- **主题工具函数**：提供 `MINDMAP_THEMES`、`SOLID_ACCENT_PRESETS`、`createSolidTheme`、`getSolidAccentPreset`、`normalizeThemeSelection`、`getThemeByName`、`getNodeStyleForDepth`、`getBranchColor`、`resolveNodeFillColor` 与 `resolveCanvasDotGrid`。

## 依赖边界

- 零运行时依赖，供 `@mindmap/core`、`@mindmap/store` 与 `@mindmap/workbench` 共同消费，确保画布实时渲染、小地图、大纲与 SVG/PNG 导出视觉 1:1 一致。
