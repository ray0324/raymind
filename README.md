# RayMind

高性能无限画布思维导图纯 TypeScript 核心引擎与双端（Web + 桌面端就绪）Monorepo 工程。

## Monorepo 结构

- [`packages/theme`](packages/theme/README.md) (`@raymind/theme`)：视觉主题（经典 / 流光 / 彩虹 / 纯色 7 配色）与独立亮暗外观模式（`ColorMode`）Design Token、层级排版与连线规范。
- [`packages/core`](packages/core/README.md) (`@raymind/core`)：零框架依赖的无限画布渲染与交互内核：
  - `Camera`：世界/屏幕坐标矩阵变换、10%～400% 光标中心缩放、Retina 多屏 DPR 自适应与 `fitView`
  - `TextMeasurer`：离屏 Canvas 中英文混排自动换行测量与 LRU 缓存
  - `LayoutEngine`：双向导图 / 向右逻辑图递归包围盒布局 + 沿祖先链增量局部重排（`incrementalReflow`）
  - `SpatialIndex`：基于 `rbush` R-Tree 的 O(log N) 视口剔除、点选命中、折叠徽章命中与框选检测
  - `ThreeLayerRenderer`：三层 Canvas（Grid / Static Content / Interaction Overlay）、Path2D 同色连线批处理、曲线/直线倒角连线、远景 LOD（`zoom < 0.3`）、静止零 CPU 占用
  - `EditorOverlay`：与 Canvas 像素级对齐的双态零抖动 DOM 浮层编辑器，内置中文 IME 组合态锁
  - `Animator`：200ms `cubic-bezier(0.2, 0, 0, 1)` 节点让位与相机平滑缓动
  - 支持注入宿主 `ClipboardAdapter` 与二进制 `exportPngBytes()` 导出
- [`packages/store`](packages/store/README.md) (`@raymind/store`)：纯 TS 文档树模型（解耦 `MindmapDocumentAdapter`，预留 Loro CRDT 接入）、Undo/Redo 历史栈、IndexedDB 自动保存、版本化 `.mindmap.json` 信封格式及 Markdown / `.xmind` / FreeMind `.mm` / 无损矢量 SVG 转换器。
- [`packages/platform`](packages/platform/README.md) (`@raymind/platform`)：跨端宿主桥接抽象层（`PlatformHost`、`PlatformCapabilities`）及浏览器默认实现 `createWebPlatformHost()`，零 Tauri 依赖。
- [`packages/workbench`](packages/workbench/README.md) (`@raymind/workbench`)：Web 与 Tauri 客户端共享的完整工作台 UI（悬浮工具栏、右键上下文菜单、节点悬浮气泡、双向大纲、小地图、拖拽文件导入），全部宿主能力均通过 `PlatformHost` 注入。
- [`apps/web`](apps/web/README.md) (`@raymind/web`)：纯 Web 独立应用入口（仅依赖 `@raymind/platform` + `@raymind/workbench`，零 Tauri 依赖）。
- [`apps/desktop`](apps/desktop/README.md) (`@raymind/desktop`)：Tauri v2 桌面客户端壳层（共享 `@raymind/workbench`，接入原生文件读写对话框、AppData 自动草稿、系统剪贴板、macOS 沉浸式标题栏、原生菜单栏、文件拖入打开、`.mindmap`/`.xmind` 文件关联与未保存关闭拦截）。

## 工具链要求

- 包管理器：`pnpm 12`（已在 `package.json` 声明 `packageManager: "pnpm@12.26.0"`）
- 核心构建：`TypeScript 7` + `Vite 8` + `Vitest 5` + `Tauri v2`（Rust）

## 快速开始

```bash
pnpm install
pnpm dev:web       # 启动 Web 端开发服务 (http://127.0.0.1:5173)
pnpm dev:desktop   # 启动 Tauri v2 桌面端开发窗口 (Vite: 5174 + Rust 原生窗口)
pnpm test          # 运行单元测试与万级节点性能压测
pnpm typecheck     # 全量 TypeScript 项目引用检查（含 Web 与 Desktop）
pnpm build:web     # 构建共享核心包与 Web 生产包
pnpm build:desktop # 打包 Tauri v2 原生桌面安装包 (.dmg / .app / .msi)
pnpm version:sync 0.2.0 # 一键同步根包、Web、Desktop、tauri.conf.json 与 Cargo.toml 版本号
```

## 自动发布 GitHub Release

仓库内置两套 GitHub Actions 工作流：

- **持续集成**（`.github/workflows/ci.yml`）：推送或提交 PR 至 `main` / `master` 时自动执行全量类型检查、Vitest 单测、双端构建、Web 零 Tauri 泄漏校验及 Rust `cargo check` / `cargo test`。
- **桌面端自动发版**（`.github/workflows/release.yml`）：自动并行构建 **macOS (Apple Silicon + Intel)**、**Windows (x64 NSIS / MSI)** 与 **Linux (AppImage / DEB / RPM)** 安装包，生成 `SHA256SUMS.txt` 并发布到 GitHub Releases。

### 发版步骤

```bash
pnpm version:sync 0.2.0
git add package.json apps/web/package.json apps/desktop/package.json apps/desktop/src-tauri/tauri.conf.json apps/desktop/src-tauri/Cargo.toml
git commit -m "chore(release): v0.2.0"
git tag v0.2.0
git push origin main --tags
```

也可直接在 GitHub 仓库的 **Actions → Release Desktop → Run workflow** 手动触发（支持勾选 `draft` 先创建草稿预览）。若后续申请了 Apple 开发者证书，只需在仓库 **Settings → Secrets and variables → Actions** 中配置 `APPLE_CERTIFICATE`、`APPLE_CERTIFICATE_PASSWORD`、`APPLE_SIGNING_IDENTITY`（及可选公证凭据 `APPLE_ID` / `APPLE_PASSWORD` / `APPLE_TEAM_ID`），流水线会自动启用正式签名与公证，无需修改工作流文件。
