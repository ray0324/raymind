# `@raymind/workbench`

Web 版与 Tauri 桌面版共用的完整思维导图工作台 UI 层（纯原生 TypeScript + CSS，零框架开销）。

## 核心职责与模块划分

- **`mount.ts`（`mountWorkbench` 主装配入口）**：
  - 接收宿主容器与 `PlatformHost` 实例，串联 `MindmapDocument`、`MindmapEngine` 与各交互面板，并返回命令式 `WorkbenchHandle`（`setTheme`、`setSolidAccent`、`setColorMode`、`toggleColorMode`、`setLayoutMode`、`setEdgeStyle`、`setEdgeProfile`、`setShowGrid`、`toggleGrid`、`toggleOutline`、`showWelcome`、`newDocument`、`openAnyDocument`、`openFilePath`、`saveCurrentFile`、`saveAsFile`、`openImport`、`exportFile`、`isDirty`、`destroy`），便于桌面端直接绑定原生菜单栏与窗口事件。
  - 启动时展示简约欢迎界面（支持「新建导图」、「打开文件」、「继续上次编辑」草稿卡片、拖拽文件直接打开及右上角浅/暗模式切换），点击顶部品牌标识可随时返回欢迎页。
- **`template.ts` & `styles.css`**：简约欢迎界面、顶部悬浮工具栏、左下角垂直工具栏（撤销/重做、结构/分支线/主干线型弹层、主题与纯色配色面板、网格开关、独立浅/暗外观切换）、快捷键说明弹窗、右下角平移模式与适应画布图标缩放栏、左下角实时性能监控 HUD 以及完整明暗主题变量样式（通过 `@raymind/workbench/styles.css` 导出）。
- **`context-menu.ts`**：节点与空白画布右键上下文菜单，自动视口防溢出与 macOS 触控板微滚轮防误关保护。
- **`node-popover.ts`**：跟随选中节点的悬浮气泡快捷栏及优先级、进度饼图、标签编辑器原地子面板（支持多选单步可撤销批处理）。
- **`outline-view.ts`**：固定抽屉式大纲视图（零画布重排抖动），支持实时双向同步编辑、`Enter` / `Tab` / `Shift+Tab` 大纲快捷键。
- **`minimap.ts`**：带离屏位图缓存的小地图控制器，支持点击与拖拽实时平移视口。
- **`toast.ts`**：非阻塞底部 Toast 通知。

## 依赖边界

- 依赖 `@raymind/theme`、`@raymind/core`、`@raymind/store` 与 `@raymind/platform`。
- 所有文件 I/O、持久化与剪贴板均经由注入的 `PlatformHost` 完成，不直接调用浏览器下载或 Tauri API。
