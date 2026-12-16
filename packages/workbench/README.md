# `@raymind/workbench`

Web 版与 Tauri 桌面版共用的完整思维导图工作台 UI 层（纯原生 TypeScript + CSS，零框架开销）。

## 核心职责与模块划分

- **`mount.ts`（`mountWorkbench` 主装配入口）**：
  - 接收宿主容器与 `PlatformHost` 实例，串联 `MindmapDocument`、`MindmapEngine` 与各交互面板，并返回命令式 `WorkbenchHandle`（`setTheme`、`setSolidAccent`、`setColorMode`、`toggleColorMode`、`setLayoutMode`、`setEdgeStyle`、`setEdgeProfile`、`setShowGrid`、`toggleGrid`、`setShowMinimap`、`toggleMinimap`、`setViewMode`、`toggleOutline`、`hasPendingDraft`、`flushDraftNow`、`setExternalDragOver`、`showWelcome`、`newDocument`、`openAnyDocument`、`openFilePath`、`saveCurrentFile`、`saveAsFile`、`openImport`、`exportFile`、`isDirty`、`destroy`），便于桌面端直接绑定原生菜单栏、原生拖放与关窗守卫。
  - 启动时展示简约欢迎界面（支持「新建空白导图」、「打开本地文件」、3 套一键快速模板、「继续上次编辑」草稿卡片、拖拽文件直接打开及右上角浅/暗模式切换）；通过顶部文档标题菜单可随时返回欢迎页。
- **`template.ts` & `styles.css`**：简约欢迎界面、32px 半透毛玻璃顶部统一工具栏（文档菜单、脑图/大纲模式切换、撤销/重做、缩放与适应画布、平移模式切换、结构/分支线/主干线型弹层、主题与纯色配色面板、网格与小地图开关、独立浅/暗外观切换、性能信息弹层、导入/导出菜单与快捷键弹窗）、右下角独立小地图及完整明暗主题样式（通过 `@raymind/workbench/styles.css` 导出）。
- **`welcome-templates.ts`**：空白导图与欢迎页快速启动模板（项目规划、头脑风暴、读书笔记）数据工厂。
- **`format-utils.ts`**：导入格式推断、安全文件名清洗、颜色转换与相对时间格式化纯函数。
- **`topbar-menus.ts`**：顶栏 6 组毛玻璃下拉菜单/弹层的互斥状态与外部点击关闭控制器。
- **`context-menu.ts` & `outline-context-menu.ts`**：脑图模式与大纲模式共用的毛玻璃右键上下文菜单，支持大纲节点/根主题/空白区/划词选区场景自适应，自动视口防溢出、内部滚动与 macOS 触控板微滚轮防误关保护。
- **`node-popover.ts`**：跟随选中节点的悬浮气泡快捷栏及优先级、进度滑块、标签编辑器原地子面板（支持多选单步可撤销批处理）。
- **`outline-view.ts`**：全页式大纲模式视图（零画布重排抖动），支持结构引导线、优先级/进度滑块/标签原地编辑、大纲右键菜单、实时双向同步、会话合并撤销及 `Enter` / `Tab` / `Shift+Tab` / `Alt+↑↓` 快捷键。
- **`minimap.ts`**：带离屏位图缓存与显隐暂停优化的右下角导航地图控制器，支持点击与拖拽实时平移视口。
- **`toast.ts`**：非阻塞底部 Toast 通知。

## 依赖边界

- 依赖 `@raymind/theme`、`@raymind/core`、`@raymind/store` 与 `@raymind/platform`。
- 所有文件 I/O、持久化与剪贴板均经由注入的 `PlatformHost` 完成，不直接调用浏览器下载或 Tauri API。
