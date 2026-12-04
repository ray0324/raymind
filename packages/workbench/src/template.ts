export function createWorkbenchMarkup(titleBarInsetLeft = 0): string {
  const dragRegionAttr = titleBarInsetLeft > 0 ? ' data-tauri-drag-region' : '';
  return `
    <!-- Top floating toolbar -->
    <header class="toolbar"${dragRegionAttr}>
      <div class="toolbar-group brand-group"${dragRegionAttr}>
        <div class="brand-dot"></div>
        <span class="brand-title">Mindmap Studio</span>
        <span class="save-badge" id="save-status">已自动保存</span>
      </div>

      <div class="toolbar-divider"></div>

      <div class="toolbar-group">
        <button class="tb-btn" id="btn-undo" title="撤销 (⌘Z)">↶ 撤销</button>
        <button class="tb-btn" id="btn-redo" title="重做 (⌘⇧Z)">↷ 重做</button>
      </div>

      <div class="toolbar-divider"></div>

      <div class="toolbar-group">
        <select class="tb-select" id="select-theme" title="切换视觉主题">
          <option value="classic-light">主题：经典</option>
          <option value="minimal-elegant">主题：流光</option>
          <option value="xmind-classic">主题：彩虹</option>
          <option value="xmind-dark">主题：暗夜</option>
        </select>
        <select class="tb-select" id="select-layout" title="布局模式">
          <option value="mindmap">双向导图</option>
          <option value="right">向右逻辑图</option>
        </select>
        <select class="tb-select" id="select-edge-style" title="分支连接线风格">
          <option value="curve">连线：曲线</option>
          <option value="orthogonal">连线：直线倒角</option>
        </select>
        <select class="tb-select" id="select-preset" title="数据集与万级性能压测">
          <option value="sample">架构演示</option>
          <option value="500">压测：500 节点</option>
          <option value="3000">压测：3,000 节点</option>
          <option value="10000">压测：10,000 节点</option>
        </select>
      </div>

      <div class="toolbar-divider"></div>

      <div class="toolbar-group">
        <button class="tb-btn" id="btn-toggle-outline" title="切换大纲双向视图">☰ 大纲</button>
        <div class="dropdown">
          <button class="tb-btn" id="btn-import-menu">导入 ▾</button>
          <div class="dropdown-menu" id="import-menu">
            <button data-import="xmind">导入 .xmind 文件</button>
            <button data-import="mm">导入 FreeMind (.mm)</button>
            <button data-import="md">导入 Markdown (.md)</button>
            <button data-import="json">导入 Mindmap / JSON</button>
          </div>
        </div>
        <div class="dropdown">
          <button class="tb-btn" id="btn-export-menu">导出 ▾</button>
          <div class="dropdown-menu" id="export-menu">
            <button data-export="svg">导出高清矢量 SVG</button>
            <button data-export="png">导出 2x 高清 PNG</button>
            <button data-export="md">导出 Markdown 大纲</button>
            <button data-export="json">导出 Mindmap JSON</button>
          </div>
        </div>
        <button class="tb-btn icon-only" id="btn-shortcuts" title="快捷键说明">?</button>
      </div>
    </header>

    <!-- Main workspace: Outline sidebar + Infinite Canvas -->
    <main class="workspace">
      <aside class="outline-panel hidden" id="outline-panel">
        <div class="outline-header">
          <span>大纲视图（双向实时同步）</span>
          <button class="outline-close" id="btn-close-outline" title="收起大纲">✕</button>
        </div>
        <div class="outline-hint">Enter 新增同级 · Tab 缩进 · Shift+Tab 反缩进</div>
        <div class="outline-body" id="outline-body"></div>
      </aside>

      <section class="canvas-stage" id="canvas-container"></section>
    </main>

    <!-- Bottom-left performance telemetry HUD -->
    <div class="perf-hud" id="perf-hud">
      <span class="perf-pill"><strong id="hud-fps">60</strong> FPS</span>
      <span class="perf-sep">·</span>
      <span>节点 <strong id="hud-total">0</strong></span>
      <span class="perf-sep">·</span>
      <span>可见 <strong id="hud-visible">0</strong></span>
      <span class="perf-sep">·</span>
      <span>DrawCall <strong id="hud-draws">0</strong></span>
      <span class="perf-sep">·</span>
      <span>绘制 <strong id="hud-render-ms">0.0</strong>ms</span>
      <span class="perf-sep">·</span>
      <span>布局 <strong id="hud-layout-ms">0.0</strong>ms</span>
    </div>

    <!-- Bottom-right Minimap & Zoom Controls -->
    <div class="bottom-right-dock">
      <div class="minimap-card" id="minimap-card">
        <canvas id="minimap-canvas" width="204" height="128"></canvas>
      </div>
      <div class="zoom-bar">
        <div class="mode-switch" role="group" aria-label="画布交互模式">
          <button class="zoom-btn mode-btn active" id="btn-mode-pan" title="平移画布模式 (H) · 空白处左键拖拽平移">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2"/><path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2"/><path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8"/><path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15"/></svg>
          </button>
          <button class="zoom-btn mode-btn" id="btn-mode-select" title="选择模式 (V) · 空白处左键框选">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4l7.07 17 2.51-7.39L21 11.07z"/></svg>
          </button>
        </div>
        <div class="zoom-sep"></div>
        <button class="zoom-btn" id="btn-zoom-out" title="缩小 (⌘-)">−</button>
        <span class="zoom-label" id="zoom-label">100%</span>
        <button class="zoom-btn" id="btn-zoom-in" title="放大 (⌘+)">+</button>
        <div class="zoom-sep"></div>
        <button class="zoom-btn fit" id="btn-fit-view" title="一键居中适应画布 (⌘0)">适应</button>
      </div>
    </div>

    <!-- Keyboard shortcuts modal -->
    <div class="modal-backdrop hidden" id="shortcuts-modal">
      <div class="modal-card">
        <div class="modal-header">
          <h3>快捷键与交互指南</h3>
          <button class="outline-close" id="btn-close-shortcuts">✕</button>
        </div>
        <div class="shortcut-grid">
          <div><kbd>Tab</kbd> 添加子节点并编辑</div>
          <div><kbd>⇧Tab</kbd> 包裹插入父节点</div>
          <div><kbd>Enter</kbd> / <kbd>⇧Enter</kbd> 下/上方插入同级</div>
          <div><kbd>双击</kbd> / <kbd>Space</kbd> / <kbd>F2</kbd> 编辑节点</div>
          <div><kbd>方向键</kbd> 空间树形导航</div>
          <div><kbd>⌘</kbd>+<kbd>/</kbd> 折叠 / 展开子树</div>
          <div><kbd>Delete</kbd> / <kbd>⌫</kbd> 删除选中节点</div>
          <div><kbd>⌘Z</kbd> / <kbd>⌘⇧Z</kbd> 撤销 / 重做</div>
          <div><kbd>⌘0</kbd> 一键居中适应画布</div>
          <div><kbd>右键点击</kbd> 节点 / 画布快捷菜单</div>
          <div><kbd>空白处拖拽</kbd> 平移画布（默认） / <kbd>Space</kbd>+拖拽</div>
          <div><kbd>⇧</kbd>/<kbd>⌘</kbd>+空白拖拽 临时框选多节点</div>
          <div><kbd>H</kbd> / <kbd>V</kbd> 切换平移 / 选择模式</div>
          <div><kbd>⌘</kbd>+滚轮 / 双指捏合 缩放 (10%～400%)</div>
          <div><kbd>拖拽节点</kbd> 磁吸换父级 / 排序</div>
          <div><kbd>⌘X</kbd> / <kbd>⌘C</kbd> / <kbd>⌘V</kbd> 剪切 / 复制 / 粘贴拆树</div>
        </div>
      </div>
    </div>
  `;
}
