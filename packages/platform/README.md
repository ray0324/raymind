# `@raymind/platform`

Web 与桌面端（Tauri v2）共享的跨端宿主桥接抽象层，基于 Ports & Adapters 模式隔离平台差异。

## 核心职责

- **`types.ts`（宿主能力契约）**：
  - 定义 `PlatformHost` 统一接口，涵盖偏好读写（`getPreference` / `setPreference`）、文档草稿存取与防抖自动保存、文件打开/按路径读取、文本与二进制文件保存导出、剪贴板（`ClipboardAdapter`）以及窗口标题同步。
  - 定义 `PlatformCapabilities` 能力声明（`kind`、`supportsNativeFileSave`、`hasNativeMenuBar`、`titleBarInsetLeft`、`supportsDragDropPath`），供共享 UI 声明式适配不同宿主形态，避免业务代码中出现散落的平台判断。
- **`web-host.ts`（浏览器默认实现 `createWebPlatformHost`）**：
  - 使用 `localStorage`、IndexedDB（`MindmapStorage`）、动态 `<input type="file">`、`Blob` 触发下载、`navigator.clipboard`（含内存兜底）与 `document.title` 实现完整 Web 宿主能力。

## 依赖边界

- 依赖 `@raymind/core` 与 `@raymind/store`。
- **严禁引入 `@tauri-apps/*` 等桌面端依赖**，保证 Web 生产产物零桌面端冗余体积；桌面端实现位于 `apps/desktop/src/tauri-host.ts`。
