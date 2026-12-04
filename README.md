# Mindmap Studio

高性能无限画布思维导图纯 TypeScript 核心引擎与双端（Web + 桌面端就绪）Monorepo 工程。

## Monorepo 结构

- `packages/theme` (`@mindmap/theme`)：多套视觉主题（经典 / 流光 / 彩虹 / 暗夜）Design Token、6 色彩虹分支色板、层级排版与连线规范。
- `packages/core` (`@mindmap/core`)：零框架依赖的无限画布渲染与交互内核：
  - `Camera`：世界/屏幕坐标矩阵变换、10%～400% 光标中心缩放、Retina 多屏 DPR 自适应与 `fitView`
  - `TextMeasurer`：离屏 Canvas 中英文混排自动换行测量与 LRU 缓存
  - `LayoutEngine`：双向导图 / 向右逻辑图递归包围盒布局 + 沿祖先链增量局部重排（`incrementalReflow`）
  - `SpatialIndex`：基于 `rbush` R-Tree 的 O(log N) 视口剔除、点选命中、折叠徽章命中与框选检测
  - `ThreeLayerRenderer`：三层 Canvas（Grid / Static Content / Interaction Overlay）、Path2D 同色连线批处理、曲线/直线倒角连线、远景 LOD（`zoom < 0.3`）、静止零 CPU 占用
  - `EditorOverlay`：与 Canvas 像素级对齐的双态零抖动 DOM 浮层编辑器，内置中文 IME 组合态锁
  - `Animator`：200ms `cubic-bezier(0.2, 0, 0, 1)` 节点让位与相机平滑缓动
  - 支持注入宿主 `ClipboardAdapter` 与二进制 `exportPngBytes()` 导出
- `packages/store` (`@mindmap/store`)：纯 TS 文档树模型（解耦 `MindmapDocumentAdapter`，预留 Loro CRDT 接入）、Undo/Redo 历史栈、IndexedDB 自动保存、版本化 `.mindmap.json` 信封格式及 Markdown / `.xmind` / FreeMind `.mm` / 无损矢量 SVG 转换器。
- `packages/platform` (`@mindmap/platform`)：跨端宿主桥接抽象层（`PlatformHost`、`PlatformCapabilities`）及浏览器默认实现 `createWebPlatformHost()`，零 Tauri 依赖。
- `packages/workbench` (`@mindmap/workbench`)：Web 与未来 Tauri 客户端共享的完整工作台 UI（悬浮工具栏、右键上下文菜单、节点悬浮气泡、双向大纲、小地图、拖拽文件导入），全部宿主能力均通过 `PlatformHost` 注入。
- `apps/web` (`@mindmap/web`)：纯 Web 独立应用入口（仅依赖 `@mindmap/platform` + `@mindmap/workbench`）。

## 快速开始

```bash
pnpm install
pnpm dev:web     # 启动 Web 端开发服务 (http://127.0.0.1:5173)
pnpm test        # 运行单元测试与万级节点性能压测
pnpm typecheck   # 全量 TypeScript 项目引用检查
pnpm build:web   # 构建共享核心包与 Web 生产包
```
