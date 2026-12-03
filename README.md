# Mindmap Studio

高性能无限画布思维导图纯 TypeScript 核心引擎与原生演示项目。

## Monorepo 结构

- `packages/theme` (`@mindmap/theme`)：多套视觉主题（经典 / 流光 / 彩虹 / 暗夜）Design Token、6 色彩虹分支色板、层级排版与连线规范。
- `packages/core` (`@mindmap/core`)：零框架依赖的无限画布渲染与交互内核：
  - `Camera`：世界/屏幕坐标矩阵变换、10%～400% 光标中心缩放、Retina DPR 适配与 `fitView`
  - `TextMeasurer`：离屏 Canvas 中英文混排自动换行测量与 LRU 缓存
  - `LayoutEngine`：双向导图 / 向右逻辑图递归包围盒布局 + 沿祖先链增量局部重排（`incrementalReflow`）
  - `SpatialIndex`：基于 `rbush` R-Tree 的 O(log N) 视口剔除、点选命中、折叠徽章命中与框选检测
  - `ThreeLayerRenderer`：三层 Canvas（Grid / Static Content / Interaction Overlay）、Path2D 同色连线批处理、远景 LOD（`zoom < 0.3`）、静止零 CPU 占用
  - `EditorOverlay`：与 Canvas 像素级对齐的双态零抖动 DOM 浮层编辑器，内置中文 IME 组合态锁
  - `Animator`：200ms `cubic-bezier(0.2, 0, 0, 1)` 节点让位与相机平滑缓动
- `packages/store` (`@mindmap/store`)：纯 TS 文档树模型（解耦 `MindmapDocumentAdapter`，预留 Loro CRDT 接入）、Undo/Redo 历史栈、IndexedDB 自动保存、Markdown / `.xmind` / 无损矢量 SVG / JSON 转换器。
- `apps/demo` (`@mindmap/demo`)：零 React 原生 TypeScript + Vite 演示应用，包含悬浮工具栏、双向实时同步大纲视图、小地图、500 / 3,000 / 10,000 节点压测切换与导入导出。

## 快速开始

```bash
npm install
npm run dev      # 启动本地原生 Demo (http://127.0.0.1:5173)
npm run test     # 运行单元测试与万级节点性能压测
npm run build    # 全量 TypeScript 编译与生产构建
```
