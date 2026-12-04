# `@mindmap/store`

纯 TypeScript 思维导图文档状态管理、本地持久化与多格式导入/导出转换包。

## 核心职责与模块划分

- **`document.ts`（`MindmapDocument` 文档树模型）**：
  - 实现 `@mindmap/core` 的 `MindmapDocumentAdapter` 接口（为后续平滑演进至 Loro Movable Tree CRDT 预留统一契约）。
  - 提供完整节点增删改、防环路跨父级移动（`moveNode`）、包裹插入父节点（`insertParent`）、仅删当前节点并上提子节点（`deleteNodePromoteChildren`）、大纲缩进/反缩进（`indentNode` / `outdentNode`）、整支折叠/展开、多选批量更新（`updateNodes` / `toggleTagOnNodes`）以及 Undo/Redo 历史栈。
  - 通过轻量事件订阅驱动画布与大纲视图毫秒级双向同步。
- **`storage.ts`（`MindmapStorage` 离线存储）**：基于浏览器 IndexedDB 的文档存取与防抖自动保存封装（在无 DOM/Node 环境中安全降级）。
- **`converter.ts`（多格式转换器）**：
  - **版本化跨端信封格式**：`exportDocumentEnvelope` / `importDocumentEnvelope`（`schemaVersion: 1`，附带主题、布局、连线风格等元数据，并向下兼容裸树 JSON）。
  - **无损矢量 SVG 导出**：`exportToSvg` 复用 `@mindmap/core` 的 `LayoutResult` 与连线几何算法（支持曲线、渐变主干与直线倒角）。
  - **Markdown 双向互转**：`exportToMarkdown` / `importFromMarkdown`（保留优先级 `[P0]`、进度 `(80%)` 与 `#标签`）。
  - **第三方脑图导入**：支持 `.xmind`（基于 `fflate` 解压解析 `content.json`）与 FreeMind `.mm` XML 解析（`importFromFreemind`）。

## 依赖边界

- 依赖 `@mindmap/core`、`@mindmap/theme` 与 `fflate`。
- 不依赖任何 UI 框架或桌面端原生 API。
