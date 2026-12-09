# `@mindmap/theme`

思维导图视觉主题与 Design Token 定义包，无任何外部运行时依赖。

## 核心职责

- **统一 Design Token 模型（`MindmapTheme`）**：定义画布底色、节点三层级排版与形态（卡片 / 下划线、圆角、阴影、描边、背景填充模式）、连线基础线宽配置、交互态高亮色、折叠胶囊徽章、优先级（`P0`–`P3`）与标签色板（一级主干等宽/渐细线型已抽离为跨主题公共能力）。
- **跨主题公共网格点规范（`SHARED_CANVAS_DOT_GRID` / `resolveCanvasDotGrid`）**：统一各主题的点阵间距、圆点半径与缩放阈值，每个主题仅按画布底色提供协调的 `dotColor`（缺省自动按明暗回退），显隐开关交由画布内核统一控制。
- **内置 5 套预设主题**：
  - `CLASSIC_THEME`（`classic-light` / **经典**）：浅灰画布、深色根节点、白底微阴影一级卡片、二级及以上清爽下划线模式。
  - `MINIMAL_ELEGANT_THEME`（`minimal-elegant` / **流光**）：暖白画布、珊瑚绯红根节点、白底浮卡与下划线叶子。
  - `SOLID_THEME` / `createSolidTheme(accentKey)`（`solid-color` / **纯色**）：沿用流光画布与卡片几何，将根节点、全部主干/分支连线、一级边框、下划线及选中高亮统一为单一纯色，并支持从流光色系（`SOLID_ACCENT_PRESETS`：靛蓝、绯红、翠绿、琥珀橙、玫红、鸢尾紫、冰川青）随时切换配色。
  - `XMIND_CLASSIC_THEME`（`xmind-classic` / **彩虹**）：纯白画布、大圆角胶囊、实心分支色一级胶囊与柔色二级胶囊。
  - `XMIND_DARK_THEME`（`xmind-dark` / **暗夜**）：曜石深色画布与霓虹柔和分支色板，联动界面暗黑模式。
- **主题工具函数**：提供 `MINDMAP_THEMES`、`SOLID_ACCENT_PRESETS`、`createSolidTheme`、`getSolidAccentPreset`、`getThemeByName`、`getNodeStyleForDepth`、`getBranchColor`、`resolveNodeFillColor` 与 `resolveCanvasDotGrid`。

## 依赖边界

- 零运行时依赖，供 `@mindmap/core`、`@mindmap/store` 与 `@mindmap/workbench` 共同消费，确保画布实时渲染、小地图、大纲与 SVG/PNG 导出视觉 1:1 一致。
