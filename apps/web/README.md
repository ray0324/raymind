# `@mindmap/web`

Mindmap Studio 的纯 Web 独立应用入口，面向浏览器直出、静态站点与 CDN 部署。

## 核心职责

- **极薄 Web 宿主装配（`src/main.ts`）**：创建 `createWebPlatformHost()` 并调用 `mountWorkbench()` 渲染完整思维导图工作台。
- **零闪烁冷启动（`index.html` + `src/styles.css`）**：在 `<head>` 中阻塞加载 `@mindmap/workbench/styles.css` 并同步应用已持久化的主题背景色，配合首帧原子显隐彻底消除 FOUC 抖动。
- **独立构建与零桌面依赖**：`package.json` 仅依赖 `@mindmap/platform` 与 `@mindmap/workbench`，不引入任何 `@tauri-apps/*` 依赖，保持极致轻量的 Web 产物体积。

## 常用命令

```bash
pnpm --filter @mindmap/web dev      # 启动本地开发服务 (http://127.0.0.1:5173)
pnpm --filter @mindmap/web build    # TypeScript 检查 + Vite 生产打包
pnpm --filter @mindmap/web preview  # 预览 dist 生产产物
```
