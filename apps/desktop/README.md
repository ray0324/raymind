# `@mindmap/desktop`

Mindmap Studio 的 Tauri v2 跨平台原生桌面客户端壳层（支持 macOS / Windows / Linux），与 Web 版共享同一套 `@mindmap/workbench` 前端工作台。

## 核心职责

- **`src/tauri-host.ts`（`createTauriPlatformHost`）**：
  - 实现 `@mindmap/platform` 的 `PlatformHost` 接口：通过 `@tauri-apps/plugin-dialog` 唤起原生打开/保存对话框，经由 Rust 校验命令读写本地磁盘文件与 AppData 原子草稿，通过 `@tauri-apps/plugin-clipboard-manager` 访问系统剪贴板，并同步原生窗口标题与修改状态。
- **`src/main.ts`（原生交互桥接）**：
  - 绑定 Rust 原生菜单栏事件（新建 / 打开 / 保存 / 另存为 / 各格式导出 / 撤销重做 / 大纲 / 缩放）、OS 文件拖入窗口打开（`onDragDropEvent`）、访达/资源管理器双击 `.mindmap` / `.xmind` 启动打开、WKWebView 原生复制/剪切/粘贴路由，以及关闭窗口前的未保存修改提醒（`onCloseRequested`）。
- **`src-tauri/`（Rust 原生后端）**：
  - 注册 Tauri v2 插件与最小权限白名单（`capabilities/default.json`）、构建跨平台原生菜单栏、提供扩展名白名单校验的文件读写与 AppData 原子草稿命令，以及配置 macOS `Overlay` 沉浸式标题栏与 `.mindmap` / `.xmind` 文件关联。
- **`scripts/build-desktop.mjs`**：
  - macOS 下先打包 `.app` 再离线单次生成压缩 `.dmg`（避免新版 macOS 挂载临时卷引发的 `hdiutil detach` 资源忙失败）；Windows / Linux 下直接执行原生 `tauri build`。

## 常用命令

```bash
pnpm --filter @mindmap/desktop dev             # 启动 Tauri 开发窗口 (Vite 端口 5174)
pnpm --filter @mindmap/desktop build           # 构建完整桌面安装包 (.app/.dmg 或 .msi/.AppImage)
pnpm --filter @mindmap/desktop build:dmg-only  # 仅基于已构建的 .app 重新离线打包 macOS .dmg
```
