# `@mindmap/core`

零 UI 框架依赖的高性能无限画布思维导图渲染、布局与交互内核，支持万级节点 60fps 交互与静止零 CPU 占用。

## 核心职责与模块划分

- **`camera.ts`（无限画布相机）**：世界/屏幕坐标矩阵变换、10%～400% 光标锚点缩放、Retina 高分屏 DPR 对齐与 `computeFitState` 一键居中计算。
- **`text-measurer.ts`（文本测量引擎）**：基于离屏 Canvas（带普通 Canvas 降级）的中英文混排自动换行测量器与 20,000 条目 LRU 缓存。
- **`layout.ts`（自动布局与增量重排）**：双阶段递归包围盒计算（支持双向导图 `mindmap` 与向右逻辑图 `right`），并在编辑单节点文本时沿祖先链执行 `incrementalReflow` 局部重排。
- **`spatial-index.ts`（空间索引）**：基于 `rbush` R-Tree 的 $O(\log N)$ 视口剔除、节点/折叠徽章命中检测与框选查询。
- **`dot-grid.ts`（跨主题公共网格点层 `DotGridLayer`）**：独立于单个主题的 GPU `CanvasPattern` 点阵网格渲染能力，结合 `resolveCanvasDotGrid(theme)` 自动适配所有明暗主题点色，支持实时显隐切换。
- **`renderer.ts`（三层 Canvas 渲染管线）**：
  - 底层 Grid Canvas：组合 `DotGridLayer` 实现跨主题共享点阵背景（`zoom < minZoom` 自动隐藏，显隐独立控制）。
  - 中间层 Static Content Canvas：R-Tree 视口剔除、同色同宽连线 `Path2D` 批处理、曲线 / 直线倒角（`EdgeStyle`）× 均匀等宽 / 一级均匀渐细（`EdgeProfile`）全组合渲染、远景 LOD 简化（`zoom < 0.3`）。
  - 顶层 Interaction Overlay Canvas：祖先路径溯源高亮、悬停/选中/编辑态边框、框选矩形、拖拽幽灵卡片与磁吸虚线占位框。
- **`editor-overlay.ts`（零抖动双态文本编辑）**：像素级锚定至节点文本区的 `<div contenteditable>` 浮层，内置中文 IME（`compositionstart` / `compositionend`）组合态防误触锁。
- **`animator.ts`（缓动动画引擎）**：基于 `cubic-bezier(0.2, 0, 0, 1)` 的 200ms 节点让位与相机平滑过渡插值。
- **`engine.ts`（主控状态机 `MindmapEngine`）**：统一协调渲染调度、键盘流与空间导航、选择模式（默认，支持按住 `Space` 临时平移）与纯平移锁定模式（`H` 开启、`Space` 切回）、右键事件派发、拖拽换父级、剪贴板拆树（支持注入 `ClipboardAdapter`）、多屏 DPR 监听以及高清离屏 PNG 导出（`exportPngDataUrl` / `exportPngBytes`）。

## 依赖边界

- 依赖 `@mindmap/theme` 与 `rbush`。
- 通过 `MindmapDocumentAdapter` 与 `ClipboardAdapter` 解耦底层状态存储与宿主平台，不直接绑定 React、IndexedDB 或 Tauri。
