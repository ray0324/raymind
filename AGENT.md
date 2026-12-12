# AGENT.md — RayMind 开发指导手册

本文件面向在本仓库协作的 AI 编程助手，明确项目架构边界、核心设计不变量、常用命令与改动验收标准。修改代码前请先通读本指南。

---

## 1. 项目定位与技术栈

**RayMind** 是一个支持万级节点 60fps 交互的纯 TypeScript 无限画布思维导图 Monorepo，同时交付 **纯 Web 应用** 与 **Tauri v2 原生桌面客户端**。

- **语言与UI范式**：严格 **纯 TypeScript + 原生 DOM/CSS**。**禁止引入 React、Vue、Angular、Tailwind 等前端框架**。
- **包管理与构建工具链**：`pnpm 12`（`pnpm@12.26.0`）+ `TypeScript 7`（Project References `tsc -b`）+ `Vite 8` + `Vitest 5` + `Tauri v2`（Rust）。
- **测试范围**：`vitest.config.ts` 匹配 `packages/*/src/**/*.test.ts`，包含核心布局/空间索引/几何算法/10,000 节点压测、文档模型/格式转换器与平台宿主单测。

---

## 2. Monorepo 拓扑与严格依赖边界

依赖方向必须保持严格单向 DAG，**严禁反向引用或跨层偷渡宿主 API**：

```text
@raymind/theme (零运行时依赖)
   │
   ▼
@raymind/core (仅依赖 theme + rbush)
   │
   ▼
@raymind/store (依赖 core + theme + fflate)
   │
   ▼
@raymind/platform (依赖 core + store，严禁引入 @tauri-apps/*)
   │
   ▼
@raymind/workbench (共享 UI：依赖 theme + core + store + platform，严禁直调浏览器下载或 Tauri API)
   ├──▶ apps/web     (纯 Web 入口，严禁引入 @tauri-apps/*)
   └──▶ apps/desktop (Tauri v2 壳层，唯一允许使用 @tauri-apps/* 与 Rust IPC 的位置)
```

### 各目录职责速查

| 路径 | 包名 | 职责 |
| --- | --- | --- |
| `packages/theme` | `@raymind/theme` | 4 套视觉主题 Design Token、分支色板、节点样式与填充色解析工具 |
| `packages/core` | `@raymind/core` | `Camera`、`TextMeasurer`、`LayoutEngine`（含增量重排）、`SpatialIndex`（`rbush`）、`ThreeLayerRenderer`、`EditorOverlay`、`Animator`、`MindmapEngine` |
| `packages/store` | `@raymind/store` | `MindmapDocument`（实现 `MindmapDocumentAdapter`）、增量补丁 Undo/Redo、`MindmapStorage`（IndexedDB）、版本化 JSON 信封及 SVG / Markdown / `.xmind` / FreeMind `.mm` 转换器 |
| `packages/platform` | `@raymind/platform` | `PlatformHost` / `PlatformCapabilities` 跨端接口 + 浏览器默认实现 `createWebPlatformHost()` |
| `packages/workbench` | `@raymind/workbench` | 双端共享工作台 UI（`mountWorkbench`、简约欢迎页与模板、32px 毛玻璃顶部工具栏、右键菜单、节点悬浮气泡、全页大纲模式、可显隐小地图） |
| `apps/web` | `@raymind/web` | Web 端独立入口（端口 `5173`），仅注入 `createWebPlatformHost()` |
| `apps/desktop` | `@raymind/desktop` | Tauri v2 桌面端壳层（Vite 端口 `5174` + `src-tauri/` Rust 后端 + 离线 DMG 打包脚本） |

---

## 3. 核心设计不变量（修改时必须遵守）

### 3.1 渲染性能红线（万级节点 60fps + 静止零 CPU）
- **严禁常驻 `requestAnimationFrame` 循环**：`MindmapEngine` 仅在收到输入、文档变更或动画进行中时通过 `gridDirty` / `staticDirty` / `overlayDirty` 脏标记按需调度帧绘制，静止后必须完全停止 rAF。
- **三层 Canvas 职责隔离**：
  1. **Grid Canvas（底层）**：点阵背景已抽象为跨主题公共能力（`@raymind/theme` 的 `SHARED_CANVAS_DOT_GRID` / `resolveCanvasDotGrid` + `@raymind/core` 的 `DotGridLayer`），必须基于缓存的 `CanvasPattern` 平铺，禁止按点遍历绘制；显隐状态贯穿所有主题，由 `MindmapEngine.setShowGrid()` 统一控制，`zoom < grid.minZoom` 时自动跳过。
  2. **Static Content Canvas（中间层）**：必须先通过 `SpatialIndex.queryViewport()` 做 `O(log N)` 视口剔除，再对同色同宽连线进行 `Path2D` 合批；单选节点祖先血缘高亮光晕与主线在各自连线批次的原始槽位渲染，确保保留兄弟连线遮挡关系且自然位于节点卡片之下；高密度场景按带阴影卡片数（depth ≤ 1）动态切换软阴影回退以避免卡顿；`zoom < theme.canvas.lodMinZoom` 时切入 LOD 简化渲染。
  3. **Interaction Overlay Canvas（顶层）**：负责悬停态、选中态、编辑态边框、框选矩形与拖拽幽灵卡片。
- **文本测量缓存**：所有文本换行与尺寸计算走 `TextMeasurer` 真 LRU 缓存（缓存键包含 `fontFamily`，按字体缓存 `baselineOffset`），切勿在渲染热路径重复创建 Canvas 或频繁 `measureText`。

### 3.2 双态编辑与 IME 防护
- `EditorOverlay` 是无边框的纯文本 `<div contenteditable>` 浮层，**编辑态高亮边框由顶层 Overlay Canvas 绘制**，切勿把聚焦边框改回 DOM border（会导致缩放与高分屏 DPR 下像素漂移）。
- 必须保持 `compositionstart` / `compositionend` 组合态锁，确保中文输入法选词按 `Enter` / `Escape` / `Backspace` 不会误触发节点提交或删除。

### 3.3 画布与 SVG 导出 1:1 视觉一致
- 曲线连线（`computeEdgeEndpoints`）、直线倒角（`computeOrthogonalEdgeGeometry` / `formatOrthogonalEdgeSvgPath`）以及跨主题全局一级主干线型（`EdgeProfile`: `'uniform' | 'tapered'`，对应 `computeTaperedTrunkGeometry` 与 `computeTaperedOrthogonalTrunkGeometry`）是 `@raymind/core` 与 `@raymind/store/src/converter.ts` 共享的几何源。
- 修改连线样式、节点形态、标签圆角或主题 Token 时，必须同步核对 `exportToSvg()` 并在 `packages/core/src/__tests__/core.test.ts` 与 `packages/store/src/__tests__/store.test.ts` 中保持测试覆盖。

### 3.4 交互模式与 UI 布局约定
- **鼠标操作分工**：默认为**选择模式**（`select`，顶栏平移图标未选中，支持点选/编辑/拖拽节点与空白处框选，按住 `Space`+拖拽可临时平移画布且不选中平移图标）；点击顶栏**平移模式**图标（或按 `H`）进入纯平移锁定模式（`pan`，画面仅支持平移，禁用选择、编辑与右键菜单，点按 `Space` 或 `V` 切回选择模式）；选择模式下**右键 100% 专用于上下文菜单**，切勿将右键拖拽重新绑定为平移画布。
- **macOS 触控板保护**：`packages/workbench/src/context-menu.ts` 保留右键弹出后的微滚轮防误关保护窗口，勿随意移除。
- **32px 统一毛玻璃顶栏、全页大纲模式与零 FOUC 启动**：
  - 顶部导航栏固定高度 `32px`，背景毛玻璃必须挂在 `.topbar::before` 伪元素上，切勿直接给 `.topbar` 容器设置 `backdrop-filter`（否则会使子级下拉菜单/弹层陷入 Backdrop Root 导致失去模糊效果）。
  - 脑图模式与大纲模式在主工作区全页切换（`.outline-stage` 覆盖层，画布容器尺寸保持不变避免 `ResizeObserver` 重排抖动），右下角小地图通过顶栏开关显隐并在隐藏时暂停离屏重绘。
  - `apps/web/index.html` 与 `apps/desktop/index.html` 在 `<head>` 内通过 `<link rel="stylesheet">` 与外部同步脚本 `./theme-init.js`（保持桌面端 CSP `script-src 'self'` 无 `'unsafe-inline'`）预先设置主题底色，并以 `#app.app-booting` 隐藏容器直到首帧渲染完成再揭幕。

### 3.5 跨端宿主抽象与 Rust 安全边界
- **扩展宿主能力**：新增任何文件、剪贴板、存储、窗口控制能力时，必须先扩展 `packages/platform/src/types.ts` 中的 `PlatformHost`，再同步实现：
  - Web：`packages/platform/src/web-host.ts`
  - Desktop：`apps/desktop/src/tauri-host.ts`（二进制文件读写使用 Tauri v2 原生二进制 IPC：`tauri::ipc::Response` + `tauri::ipc::Request` 原始字节 + 唯一临时文件原子写，避免 JSON 数组膨胀与半写损坏）
- **Node / Vitest 环境守卫**：在可能被 Vitest（Node 26）导入的模块中，访问 `window`、`document`、`localStorage`、`indexedDB` 前必须显式检查 `typeof window !== 'undefined'`（Node 26 直接触碰全局 `localStorage` 会触发 ExperimentalWarning）。
- **新增导入/导出文件格式时的全链路同步**：
  1. `packages/store/src/converter.ts` 实现解析/序列化及单测
  2. `packages/workbench/src/format-utils.ts` 与 `mount.ts` 更新 `IMPORT_CONFIG`、`inferFormatFromFilename` 与菜单事件
  3. `apps/desktop/src-tauri/src/lib.rs` 同步更新 `ALLOWED_READ_EXTS` / `ALLOWED_WRITE_EXTS` 白名单（以及必要时的原生菜单项）
  4. `apps/desktop/src-tauri/tauri.conf.json` 按需更新 `bundle.fileAssociations`

### 3.6 主题命名、深浅模式解耦与去品牌化规范
- 亮色/暗色外观模式（`ColorMode = 'light' | 'dark'`，持久化键 `raymind-color-mode`）已与视觉风格正交解耦，每套主题均内置亮/暗双变体且保持零几何偏移：
  - `classic-light`（`CLASSIC_THEME` / `CLASSIC_DARK_THEME` / **经典**，默认主题）
  - `minimal-elegant`（`MINIMAL_ELEGANT_THEME` / `MINIMAL_ELEGANT_DARK_THEME` / **流光**）
  - `xmind-classic`（`XMIND_CLASSIC_THEME` / `XMIND_CLASSIC_DARK_THEME` / **彩虹**；旧版 `xmind-dark` 通过 `normalizeThemeSelection` 自动迁移至 `xmind-classic` + `dark`）
  - `solid-color`（`SOLID_THEME` / `createSolidTheme` / **纯色**，与多彩主题严格互斥，支持在流光 7 色 `SOLID_ACCENT_PRESETS` 间切换并持久化 `raymind-solid-accent`）
- 新增或修改主题默认值/背景色时，需同步检查：
  - `packages/theme/src/index.ts`
  - `packages/workbench/src/template.ts` 与 `packages/workbench/src/mount.ts`
  - `apps/web/public/theme-init.js` 与 `apps/desktop/public/theme-init.js` 首屏脚本
- 保持中立的语义命名，避免在主题标识、存储键、示例函数或注释中引入无关的第三方产品/品牌字样。

---

## 4. 常用命令与已知构建注意事项

```bash
# 开发调试
pnpm dev:web          # Web 端开发服务 (http://127.0.0.1:5173)
pnpm dev:desktop      # Tauri v2 桌面端开发窗口 (Vite 5174 + Rust 窗口)

# 类型检查与测试
pnpm typecheck        # 增量 Project References 类型检查
pnpm test             # 运行全部 Vitest 单元测试与性能压测

# 生产构建
pnpm build:web        # 构建共享包与 apps/web 生产产物
pnpm build:desktop    # 构建 Tauri 桌面安装包 (macOS: .app + 离线 .dmg)
```

### 重要构建注意事项
1. **TypeScript Project References 缓存**：修改包导出签名或新增文件后，若增量 `pnpm typecheck` 报陈旧类型错误，请执行全量强制重建：
   ```bash
   pnpm exec tsc -b --force packages/theme packages/core packages/store packages/platform packages/workbench apps/web apps/desktop
   ```
2. **macOS `.dmg` 打包与本地签名机制（勿退回默认 `bundle_dmg.sh`）**：
   - `apps/desktop/scripts/build-desktop.mjs` 在 macOS 上会先运行 `tauri build --bundles app`，对生成的 `.app` 执行 ad-hoc 深度签名（`codesign --force --deep --sign -`）以消除 Apple Silicon 上“应用已损坏”提示，随后在临时 staging 目录软链 `/Applications`，使用单次离线 `hdiutil create -srcfolder ... -format UDZO` 生成 `.dmg`。
   - 这样可以彻底规避新版 macOS 上 Tauri 内置 `bundle_dmg.sh` 挂载临时镜像时频繁触发 `hdiutil detach ... 资源忙` 失败的问题。仅需重打 `.dmg` 时可运行 `pnpm --filter @raymind/desktop build:dmg-only`。
3. **Rust 后端快速检查与单测**：仅修改 `apps/desktop/src-tauri/` 时，可先运行：
   ```bash
   cargo check --manifest-path apps/desktop/src-tauri/Cargo.toml
   cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml
   ```

---

## 5. 改动后的必检清单（Verification Checklist）

每次完成代码修改并准备交付前，应按改动范围依次执行并确认全部通过：

1. **类型检查**：`pnpm typecheck`（跨包修改导出时加 `--force`），确保全部 7 个工程 **0 errors**。
2. **单元测试**：`pnpm test`，确保 `theme`、`core`、`store`、`platform`、`workbench` 全部用例通过；新增核心算法或数据转换能力须同步补充单测。
3. **双端前端构建**：分别验证 `apps/web` 与 `apps/desktop` 的 Vite 生产打包均无报错，且 `apps/web` 未意外引入 `@tauri-apps/*`。
4. **Rust 校验**（改动 `apps/desktop/src-tauri/` 时）：`cargo check` 与 `cargo test` 均无编译错误与警告。
5. **文档同步**：若新增子包、更改包职责、变更导出契约或修改常用脚本，同步更新对应子包 `README.md` 与根 `README.md`。
