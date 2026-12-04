# `@mindmap/theme`

思维导图视觉主题与 Design Token 定义包，无任何外部运行时依赖。

## 核心职责

- **统一 Design Token 模型（`MindmapTheme`）**：定义画布底色与点阵网格、节点三层级排版与形态（卡片 / 下划线、圆角、阴影、描边、背景填充模式）、连线粗细与渐变主干配置、交互态高亮色、折叠胶囊徽章、优先级（`P0`–`P3`）与标签色板。
- **内置 4 套预设主题**：
  - `CLASSIC_THEME`（`classic-light` / **经典**）：浅灰点阵画布、深色根节点、白底微阴影一级卡片、二级及以上清爽下划线模式。
  - `MINIMAL_ELEGANT_THEME`（`minimal-elegant` / **流光**）：暖白微点阵画布、珊瑚绯红根节点、渐变粗细主干曲线结合白底浮卡与下划线叶子。
  - `XMIND_CLASSIC_THEME`（`xmind-classic` / **彩虹**）：纯白无点阵画布、大圆角胶囊、实心分支色一级胶囊、柔色二级胶囊与渐变主干。
  - `XMIND_DARK_THEME`（`xmind-dark` / **暗夜**）：曜石深色画布与霓虹柔和分支色板，联动界面暗黑模式。
- **主题工具函数**：提供 `MINDMAP_THEMES`、`getThemeByName`、`getNodeStyleForDepth`、`getBranchColor` 与 `resolveNodeFillColor`。

## 依赖边界

- 零运行时依赖，供 `@mindmap/core`、`@mindmap/store` 与 `@mindmap/workbench` 共同消费，确保画布实时渲染、小地图、大纲与 SVG/PNG 导出视觉 1:1 一致。
