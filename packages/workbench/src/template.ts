import { SOLID_ACCENT_PRESETS } from '@raymind/theme';
import { createBrandLogoSvg } from './logo';

export function createWorkbenchMarkup(titleBarInsetLeft = 0, isDesktop = false): string {
  const dragRegionAttr = titleBarInsetLeft > 0 ? ' data-tauri-drag-region' : '';
  const isMac =
    typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  const modKey = isMac ? '⌘' : 'Ctrl+';
  const newKbdMarkup = isDesktop ? `<kbd class="welcome-kbd">${modKey}N</kbd>` : '';
  const openKbdMarkup = `<kbd class="welcome-kbd">${modKey}O</kbd>`;
  const solidSwatchesMarkup = SOLID_ACCENT_PRESETS.map(
    (preset) => `
              <button
                type="button"
                class="theme-swatch-btn"
                data-solid-accent="${preset.key}"
                title="纯色：${preset.label}"
                aria-label="纯色主题：${preset.label}"
                aria-pressed="false"
                style="--swatch-color:${preset.token.main}"
              >
                <svg class="swatch-check" width="11" height="11" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3.5 8.5L6.5 11.5L12.5 4.5" />
                </svg>
              </button>`
  ).join('');
  return `
    <!-- Refined RayMind Welcome Screen -->
    <section class="welcome-screen" id="welcome-screen" aria-label="欢迎使用 RayMind">
      <!-- Subtle decorative ambient mindmap Bezier backdrop -->
      <svg class="welcome-backdrop-svg" viewBox="0 0 960 640" fill="none" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="rm-wb-l" x1="120" y1="160" x2="460" y2="290" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#27A3FF" stop-opacity="0" />
            <stop offset="55%" stop-color="#3B82F6" stop-opacity="0.55" />
            <stop offset="100%" stop-color="#7F6EF2" stop-opacity="0.85" />
          </linearGradient>
          <linearGradient id="rm-wb-r" x1="500" y1="290" x2="840" y2="180" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#8B5CF6" stop-opacity="0.85" />
            <stop offset="55%" stop-color="#EC4899" stop-opacity="0.55" />
            <stop offset="100%" stop-color="#FF7B78" stop-opacity="0" />
          </linearGradient>
        </defs>
        <g stroke-width="1.6" stroke-linecap="round">
          <path d="M480 232C370 232 320 120 140 108" stroke="url(#rm-wb-l)" />
          <path d="M480 232C360 232 300 226 112 246" stroke="url(#rm-wb-l)" />
          <path d="M480 232C375 232 325 352 152 396" stroke="url(#rm-wb-l)" />
          <path d="M480 232C590 232 640 116 824 102" stroke="url(#rm-wb-r)" />
          <path d="M480 232C600 232 655 236 848 258" stroke="url(#rm-wb-r)" />
          <path d="M480 232C585 232 640 356 812 404" stroke="url(#rm-wb-r)" />
        </g>
        <circle cx="294" cy="144" r="3.2" fill="#3B82F6" fill-opacity="0.4" />
        <circle cx="256" cy="238" r="2.6" fill="#6366F1" fill-opacity="0.35" />
        <circle cx="672" cy="140" r="3.2" fill="#EC4899" fill-opacity="0.4" />
        <circle cx="708" cy="246" r="2.6" fill="#F97316" fill-opacity="0.32" />
      </svg>

      <div class="welcome-topbar"${dragRegionAttr}>
        <button
          class="welcome-icon-btn"
          id="btn-welcome-color-mode"
          type="button"
          title="切换到暗色模式"
          aria-label="切换浅色/暗色模式"
          aria-pressed="false"
        >
          <span class="color-mode-icon" id="welcome-color-mode-icon">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
              <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z" />
            </svg>
          </span>
        </button>
      </div>

      <div class="welcome-center">
        <div class="welcome-hero">
          <div class="welcome-emblem-wrap" aria-hidden="true">
            <span class="welcome-emblem-glow"></span>
            <div class="welcome-emblem">
              ${createBrandLogoSvg('rm-wl', 44)}
            </div>
          </div>
          <div class="welcome-brand-copy">
            <h1 class="welcome-title">RayMind</h1>
            <p class="welcome-subtitle">思维跃然画布，灵感自由生长</p>
          </div>
        </div>

        <div class="welcome-actions">
          <button class="welcome-action-card primary" id="btn-welcome-new" type="button">
            <svg class="welcome-card-motif" width="88" height="62" viewBox="0 0 88 62" fill="none" aria-hidden="true">
              <path d="M18 31C33 31 37 15 54 15" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              <path d="M18 31H56" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              <path d="M18 31C33 31 37 47 54 47" stroke="currentColor" stroke-width="2" stroke-linecap="round" />
              <rect x="4" y="24" width="18" height="14" rx="5" fill="currentColor" />
              <rect x="54" y="10" width="26" height="10" rx="4" fill="currentColor" fill-opacity="0.65" />
              <rect x="56" y="26" width="28" height="10" rx="4" fill="currentColor" fill-opacity="0.65" />
              <rect x="54" y="42" width="24" height="10" rx="4" fill="currentColor" fill-opacity="0.65" />
            </svg>
            <div class="welcome-card-top">
              <span class="welcome-card-icon" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M12 5v14" />
                  <path d="M5 12h14" />
                </svg>
              </span>
              <span class="welcome-card-top-right">
                ${newKbdMarkup}
                <svg class="welcome-card-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7" />
                  <path d="M8 7h9v9" />
                </svg>
              </span>
            </div>
            <div class="welcome-card-body">
              <span class="welcome-card-title">新建导图</span>
              <span class="welcome-card-desc">从空白中心主题开始构思</span>
            </div>
          </button>

          <button class="welcome-action-card" id="btn-welcome-open" type="button">
            <div class="welcome-card-top">
              <span class="welcome-card-icon" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M3 7a2 2 0 0 1 2-2h4.6a2 2 0 0 1 1.5.7l1.3 1.6a2 2 0 0 0 1.5.7H19a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" />
                </svg>
              </span>
              <span class="welcome-card-top-right">
                ${openKbdMarkup}
                <svg class="welcome-card-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M7 17 17 7" />
                  <path d="M8 7h9v9" />
                </svg>
              </span>
            </div>
            <div class="welcome-card-body">
              <span class="welcome-card-title">打开文件</span>
              <span class="welcome-format-chips" aria-label="支持的文件格式">
                <span class="welcome-format-chip">.mindmap</span>
                <span class="welcome-format-chip">.xmind</span>
                <span class="welcome-format-chip">.mm</span>
                <span class="welcome-format-chip">.md</span>
              </span>
            </div>
          </button>
        </div>

        <div class="welcome-templates" id="welcome-templates" role="group" aria-label="快速模板">
          <span class="welcome-templates-label">快速模板</span>
          <div class="welcome-templates-list">
            <button class="welcome-template-chip" type="button" data-welcome-template="project">
              <span class="welcome-tpl-dot" style="--tpl-dot:#3B82F6" aria-hidden="true"></span>
              <span>项目规划</span>
            </button>
            <button class="welcome-template-chip" type="button" data-welcome-template="brainstorm">
              <span class="welcome-tpl-dot" style="--tpl-dot:#8B5CF6" aria-hidden="true"></span>
              <span>头脑风暴</span>
            </button>
            <button class="welcome-template-chip" type="button" data-welcome-template="reading">
              <span class="welcome-tpl-dot" style="--tpl-dot:#10B981" aria-hidden="true"></span>
              <span>读书笔记</span>
            </button>
          </div>
        </div>

        <div class="welcome-resume-wrap hidden" id="welcome-resume-wrap">
          <button class="welcome-resume-card" id="btn-welcome-resume" type="button">
            <span class="welcome-resume-icon" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="6" cy="12" r="2.2" />
                <circle cx="18" cy="7" r="2" />
                <circle cx="18" cy="17" r="2" />
                <path d="M8.2 12c3.2 0 3.6-5 7.8-5" />
                <path d="M8.2 12c3.2 0 3.6 5 7.8 5" />
              </svg>
            </span>
            <span class="welcome-resume-info">
              <span class="welcome-resume-head">
                <span class="welcome-resume-title" id="welcome-resume-title">未命名导图</span>
                <span class="welcome-resume-badge" id="welcome-resume-label">上次编辑</span>
              </span>
              <span class="welcome-resume-meta" id="welcome-resume-meta">0 个节点</span>
            </span>
            <span class="welcome-resume-cta" id="welcome-resume-cta">
              <span id="welcome-resume-cta-text">继续</span>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M5 12h14" />
                <path d="m13 6 6 6-6 6" />
              </svg>
            </span>
          </button>
        </div>

        <div class="welcome-drop-hint">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 15V3" />
            <path d="m7.5 7.5 4.5-4.5 4.5 4.5" />
            <path d="M4 15v3.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V15" />
          </svg>
          <span>直接将导图或 Markdown 文件拖入窗口即可打开</span>
        </div>
      </div>

      <div class="welcome-drop-overlay" id="welcome-drop-overlay" aria-hidden="true">
        <div class="welcome-drop-badge">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 3v12" />
            <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
            <path d="M4 16v2.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V16" />
          </svg>
          <span>松开即可在 RayMind 中打开</span>
        </div>
      </div>
    </section>

    <!-- macOS Preview-style Unified Top Toolbar -->
    <header class="topbar" id="topbar" role="toolbar" aria-label="主工具栏"${dragRegionAttr}>
      <div class="topbar-left"${dragRegionAttr}>
        <!-- View mode switcher (Mindmap ⇄ Outline) -->
        <div class="view-mode-switch" role="group" aria-label="视图模式切换">
          <button
            class="view-mode-btn active"
            id="btn-mode-mindmap"
            type="button"
            data-view-mode="mindmap"
            title="脑图模式 (${modKey}\)"
            aria-label="脑图模式"
            aria-pressed="true"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <rect x="2.75" y="9.25" width="6.25" height="5.5" rx="1.6" />
              <rect x="15" y="4" width="6.25" height="4.75" rx="1.5" />
              <rect x="15" y="15.25" width="6.25" height="4.75" rx="1.5" />
              <path d="M9 12h2c1.4 0 1.4-5.6 4-5.6" />
              <path d="M9 12h2c1.4 0 1.4 5.6 4 5.6" />
            </svg>
          </button>
          <button
            class="view-mode-btn"
            id="btn-mode-outline"
            type="button"
            data-view-mode="outline"
            title="大纲模式 (${modKey}\)"
            aria-label="大纲模式"
            aria-pressed="false"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.05" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <circle cx="5" cy="6.5" r="1.45" fill="currentColor" stroke="none" />
              <path d="M9.5 6.5H20" />
              <circle cx="8.75" cy="12" r="1.3" fill="currentColor" stroke="none" />
              <path d="M12.75 12H20" />
              <circle cx="8.75" cy="17.5" r="1.3" fill="currentColor" stroke="none" />
              <path d="M12.75 17.5H18.5" />
            </svg>
          </button>
        </div>

        <!-- Inline Document Title & Save Status (VS Code compact 32px titlebar) -->
        <div class="dropdown doc-title-dropdown">
          <button
            class="doc-title-btn"
            id="btn-doc-menu"
            type="button"
            title="文档操作"
            aria-haspopup="true"
            aria-expanded="false"
          >
            <span class="doc-title-text" id="doc-title">中心主题</span>
            <svg class="doc-title-chevron" width="10" height="10" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="m4.5 6.25 3.5 3.5 3.5-3.5" />
            </svg>
            <span class="doc-status-sep" aria-hidden="true"></span>
            <span class="doc-status-text" id="save-status">已自动保存</span>
          </button>
          <div class="dropdown-menu align-left" id="doc-menu">
            <button type="button" data-doc-action="new">
              <span>新建导图</span>
              ${isDesktop ? `<span class="menu-kbd">${modKey}N</span>` : ''}
            </button>
            <button type="button" data-doc-action="open">
              <span>打开文件…</span>
              <span class="menu-kbd">${modKey}O</span>
            </button>
            <button type="button" data-doc-action="save">
              <span>${isDesktop ? '保存文件' : '下载备份 JSON'}</span>
              ${isDesktop ? `<span class="menu-kbd">${modKey}S</span>` : ''}
            </button>
            <div class="dropdown-sep"></div>
            <button type="button" data-doc-action="welcome">
              <span>返回欢迎页</span>
            </button>
          </div>
        </div>
      </div>

      <div class="topbar-spacer"${dragRegionAttr}></div>

      <div class="topbar-tools"${dragRegionAttr}>
        <!-- Group 1: Edit History -->
        <div class="tb-pill" role="group" aria-label="历史记录">
          <button class="tb-icon-btn" id="btn-undo" type="button" title="撤销 (${modKey}Z)" aria-label="撤销">
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M9 14L4 9l5-5" />
              <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
            </svg>
          </button>
          <button class="tb-icon-btn" id="btn-redo" type="button" title="重做 (${modKey}⇧Z)" aria-label="重做">
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M15 14l5-5-5-5" />
              <path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13" />
            </svg>
          </button>
        </div>

        <!-- Group 2: Zoom & Canvas Navigation -->
        <div class="tb-pill" role="group" aria-label="缩放与导航">
          <button class="tb-icon-btn" id="btn-zoom-out" type="button" title="缩小 (${modKey}-)" aria-label="缩小">
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="10.5" cy="10.5" r="6.75" />
              <path d="m20 20-4.35-4.35" />
              <path d="M7.75 10.5h5.5" />
            </svg>
          </button>
          <button
            class="tb-zoom-btn"
            id="btn-zoom-reset"
            type="button"
            title="点击重置为 100%"
            aria-label="重置缩放比例"
          >
            <span class="zoom-label" id="zoom-label">100%</span>
          </button>
          <button class="tb-icon-btn" id="btn-zoom-in" type="button" title="放大 (${modKey}+)" aria-label="放大">
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="10.5" cy="10.5" r="6.75" />
              <path d="m20 20-4.35-4.35" />
              <path d="M7.75 10.5h5.5" />
              <path d="M10.5 7.75v5.5" />
            </svg>
          </button>
          <span class="tb-pill-sep" aria-hidden="true"></span>
          <button
            class="tb-icon-btn"
            id="btn-fit-view"
            type="button"
            title="一键居中适应画布 (${modKey}0)"
            aria-label="一键居中适应画布"
          >
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M4 9V6a2 2 0 0 1 2-2h3" />
              <path d="M15 4h3a2 2 0 0 1 2 2v3" />
              <path d="M20 15v3a2 2 0 0 1-2 2h-3" />
              <path d="M9 20H6a2 2 0 0 1-2-2v-3" />
              <circle cx="12" cy="12" r="2.1" />
            </svg>
          </button>
          <button
            class="tb-icon-btn"
            id="btn-mode-pan"
            type="button"
            aria-label="平移模式"
            aria-pressed="false"
            title="平移模式 (H) · 选中后仅可平移画布，按 Space 切回选择模式"
          >
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
              <path d="M18 11V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2" />
              <path d="M14 10V4a2 2 0 0 0-2-2a2 2 0 0 0-2 2v2" />
              <path d="M10 10.5V6a2 2 0 0 0-2-2a2 2 0 0 0-2 2v8" />
              <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" />
            </svg>
          </button>
        </div>

        <!-- Group 3: Structure, Theme & Canvas Display -->
        <div class="tb-pill" role="group" aria-label="样式与画布">
          <div class="tb-popover-wrap">
            <button
              class="tb-icon-btn"
              id="btn-structure-menu"
              type="button"
              title="结构与分支线"
              aria-label="结构与分支线"
              aria-haspopup="true"
              aria-expanded="false"
            >
              <span class="structure-trigger-icon" id="structure-trigger-icon">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 12h14" />
                  <path d="M12 12c2 0 2.5-5.5 6.5-5.5" />
                  <path d="M12 12c2 0 2.5 5.5 6.5 5.5" />
                  <path d="M12 12c-2 0-2.5-5.5-6.5-5.5" />
                  <path d="M12 12c-2 0-2.5 5.5-6.5 5.5" />
                </svg>
              </span>
            </button>

            <div class="structure-popover" id="structure-popover" role="dialog" aria-label="结构与分支线设置">
              <div class="structure-section">
                <div class="structure-section-title">结构</div>
                <div class="structure-grid">
                  <button
                    class="structure-option-btn"
                    type="button"
                    data-layout-mode="right"
                    title="向右逻辑图"
                    aria-label="向右逻辑图"
                    aria-pressed="false"
                  >
                    <svg width="32" height="28" viewBox="0 0 32 28" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                      <circle cx="6.5" cy="14" r="2.2" fill="currentColor" stroke="none" />
                      <path d="M12.5 6.5C9.5 6.5 9.5 14 6.5 14C9.5 14 9.5 21.5 12.5 21.5" />
                      <line x1="16" y1="6.5" x2="25.5" y2="6.5" class="svg-leaf" />
                      <line x1="16" y1="14" x2="25.5" y2="14" class="svg-leaf" />
                      <line x1="16" y1="21.5" x2="25.5" y2="21.5" class="svg-leaf" />
                    </svg>
                  </button>
                  <button
                    class="structure-option-btn active"
                    type="button"
                    data-layout-mode="mindmap"
                    title="双向导图"
                    aria-label="双向导图"
                    aria-pressed="true"
                  >
                    <svg width="32" height="28" viewBox="0 0 32 28" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M11.5 6.5C14.5 6.5 14.5 14 16 14C14.5 14 14.5 21.5 11.5 21.5" />
                      <path d="M20.5 6.5C17.5 6.5 17.5 14 16 14C17.5 14 17.5 21.5 20.5 21.5" />
                      <line x1="12" y1="14" x2="20" y2="14" />
                      <line x1="5" y1="6.5" x2="8.5" y2="6.5" class="svg-leaf" />
                      <line x1="5" y1="14" x2="8.5" y2="14" class="svg-leaf" />
                      <line x1="5" y1="21.5" x2="8.5" y2="21.5" class="svg-leaf" />
                      <line x1="23.5" y1="6.5" x2="27" y2="6.5" class="svg-leaf" />
                      <line x1="23.5" y1="14" x2="27" y2="14" class="svg-leaf" />
                      <line x1="23.5" y1="21.5" x2="27" y2="21.5" class="svg-leaf" />
                    </svg>
                  </button>
                </div>
              </div>

              <div class="structure-section">
                <div class="structure-section-title">分支线</div>
                <div class="branch-line-grid">
                  <button
                    class="branch-line-btn"
                    type="button"
                    data-edge-style="orthogonal"
                    title="直线倒角"
                    aria-label="直线倒角"
                    aria-pressed="false"
                  >
                    <svg width="48" height="28" viewBox="0 0 48 28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M8 14H23" />
                      <path d="M23 14V10Q23 4 29 4H40" />
                      <path d="M23 14V18Q23 24 29 24H40" />
                    </svg>
                  </button>
                  <button
                    class="branch-line-btn active"
                    type="button"
                    data-edge-style="curve"
                    title="曲线"
                    aria-label="曲线"
                    aria-pressed="true"
                  >
                    <svg width="48" height="28" viewBox="0 0 48 28" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                      <path d="M8 14H16" />
                      <path d="M16 14C25 14 29 5 40 5" />
                      <path d="M16 14C25 14 29 23 40 23" />
                    </svg>
                  </button>
                </div>
              </div>

              <div class="structure-section">
                <div class="structure-section-title">主干线型</div>
                <div class="branch-line-grid">
                  <button
                    class="branch-line-btn active"
                    type="button"
                    data-edge-profile="uniform"
                    title="均匀粗细"
                    aria-label="均匀粗细"
                    aria-pressed="true"
                  >
                    <svg width="48" height="28" viewBox="0 0 48 28" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round">
                      <path d="M9 14H39" />
                    </svg>
                  </button>
                  <button
                    class="branch-line-btn"
                    type="button"
                    data-edge-profile="tapered"
                    title="一级渐细（从起点到终点均匀变细）"
                    aria-label="一级渐细"
                    aria-pressed="false"
                  >
                    <svg width="48" height="28" viewBox="0 0 48 28" fill="currentColor" stroke="none">
                      <path d="M10 10.6L39 13A1 1 0 0 1 39 15L10 17.4A3.4 3.4 0 0 1 10 10.6Z" />
                    </svg>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <div class="tb-popover-wrap">
            <button
              class="tb-icon-btn"
              id="btn-theme-menu"
              type="button"
              title="主题与配色"
              aria-label="主题与配色"
              aria-haspopup="true"
              aria-expanded="false"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3a9 9 0 1 0 0 18h1.2a2.2 2.2 0 0 0 1.6-3.7 2.2 2.2 0 0 1 1.6-3.7H18a3 3 0 0 0 3-3A7.6 7.6 0 0 0 12 3Z" />
                <circle cx="8" cy="10.5" r="1.1" fill="currentColor" stroke="none" />
                <circle cx="11.5" cy="7.5" r="1.1" fill="currentColor" stroke="none" />
                <circle cx="15.5" cy="9" r="1.1" fill="currentColor" stroke="none" />
                <circle cx="8.5" cy="14.5" r="1.1" fill="currentColor" stroke="none" />
              </svg>
              <span class="theme-rail-dot hidden" id="theme-rail-dot" aria-hidden="true"></span>
            </button>

            <div class="theme-popover" id="theme-popover" role="dialog" aria-label="主题与配色设置">
              <div class="structure-section">
                <div class="structure-section-title">多彩主题</div>
                <div class="theme-preset-grid" role="group" aria-label="多彩主题选择">
                  <button
                    class="theme-preset-card"
                    type="button"
                    data-theme="classic-light"
                    aria-pressed="false"
                  >
                    <span class="theme-preview theme-preview-classic" aria-hidden="true">
                      <svg width="56" height="34" viewBox="0 0 56 34" fill="none">
                        <path d="M20 17C26 17 26 8 33 8" stroke="var(--pv-c1)" stroke-width="1.7" stroke-linecap="round" />
                        <path d="M20 17H33" stroke="var(--pv-c2)" stroke-width="1.7" stroke-linecap="round" />
                        <path d="M20 17C26 17 26 26 33 26" stroke="var(--pv-c3)" stroke-width="1.7" stroke-linecap="round" />
                        <rect x="4" y="12" width="16" height="10" rx="3" fill="var(--pv-root)" />
                        <rect x="33" y="4.5" width="18" height="7" rx="2.5" fill="var(--pv-card)" stroke="var(--pv-c1)" stroke-width="1.2" />
                        <rect x="33" y="13.5" width="18" height="7" rx="2.5" fill="var(--pv-card)" stroke="var(--pv-c2)" stroke-width="1.2" />
                        <rect x="33" y="22.5" width="18" height="7" rx="2.5" fill="var(--pv-card)" stroke="var(--pv-c3)" stroke-width="1.2" />
                      </svg>
                    </span>
                    <span class="theme-preset-name">经典</span>
                  </button>
                  <button
                    class="theme-preset-card"
                    type="button"
                    data-theme="minimal-elegant"
                    aria-pressed="false"
                  >
                    <span class="theme-preview theme-preview-minimal" aria-hidden="true">
                      <svg width="56" height="34" viewBox="0 0 56 34" fill="none">
                        <path d="M20 17C26 17 26 8 33 8" stroke="var(--pv-c1)" stroke-width="1.8" stroke-linecap="round" />
                        <path d="M20 17H33" stroke="var(--pv-c2)" stroke-width="1.8" stroke-linecap="round" />
                        <path d="M20 17C26 17 26 26 33 26" stroke="var(--pv-c3)" stroke-width="1.8" stroke-linecap="round" />
                        <rect x="4" y="12" width="16" height="10" rx="4.5" fill="var(--pv-root)" />
                        <rect x="33" y="4.5" width="18" height="7" rx="3.2" fill="var(--pv-card)" stroke="var(--pv-c1)" stroke-width="1.2" />
                        <rect x="33" y="13.5" width="18" height="7" rx="3.2" fill="var(--pv-card)" stroke="var(--pv-c2)" stroke-width="1.2" />
                        <rect x="33" y="22.5" width="18" height="7" rx="3.2" fill="var(--pv-card)" stroke="var(--pv-c3)" stroke-width="1.2" />
                      </svg>
                    </span>
                    <span class="theme-preset-name">流光</span>
                  </button>
                  <button
                    class="theme-preset-card"
                    type="button"
                    data-theme="xmind-classic"
                    aria-pressed="false"
                  >
                    <span class="theme-preview theme-preview-rainbow" aria-hidden="true">
                      <svg width="56" height="34" viewBox="0 0 56 34" fill="none">
                        <path d="M20 17C26 17 26 8 33 8" stroke="var(--pv-c1)" stroke-width="1.8" stroke-linecap="round" />
                        <path d="M20 17H33" stroke="var(--pv-c2)" stroke-width="1.8" stroke-linecap="round" />
                        <path d="M20 17C26 17 26 26 33 26" stroke="var(--pv-c3)" stroke-width="1.8" stroke-linecap="round" />
                        <rect x="4" y="12" width="16" height="10" rx="5" fill="var(--pv-root)" />
                        <rect x="33" y="4.5" width="18" height="7" rx="3.5" fill="var(--pv-fill1)" stroke="var(--pv-c1)" stroke-width="1.2" />
                        <rect x="33" y="13.5" width="18" height="7" rx="3.5" fill="var(--pv-fill2)" stroke="var(--pv-c2)" stroke-width="1.2" />
                        <rect x="33" y="22.5" width="18" height="7" rx="3.5" fill="var(--pv-fill3)" stroke="var(--pv-c3)" stroke-width="1.2" />
                      </svg>
                    </span>
                    <span class="theme-preset-name">彩虹</span>
                  </button>
                </div>
              </div>

              <div class="theme-popover-divider"></div>

              <div class="structure-section" id="solid-accent-section">
                <div class="theme-swatch-header">
                  <span class="structure-section-title">纯色主题</span>
                  <span class="theme-swatch-status" id="solid-accent-status">单色连线</span>
                </div>
                <div class="theme-swatch-row" role="group" aria-label="纯色主题配色选择">
                  ${solidSwatchesMarkup}
                </div>
              </div>
            </div>
          </div>

          <span class="tb-pill-sep" aria-hidden="true"></span>

          <button
            class="tb-icon-btn active"
            id="btn-toggle-grid"
            type="button"
            title="隐藏网格点"
            aria-label="显示/隐藏网格点"
            aria-pressed="true"
          >
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M4 7H20" />
              <path d="M4 12H20" />
              <path d="M4 17H20" />
              <path d="M7 4V20" />
              <path d="M12 4V20" />
              <path d="M17 4V20" />
            </svg>
          </button>

          <button
            class="tb-icon-btn active"
            id="btn-toggle-minimap"
            type="button"
            title="隐藏导航地图"
            aria-label="显示/隐藏导航地图"
            aria-pressed="true"
          >
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
              <polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" />
              <line x1="9" y1="3" x2="9" y2="18" />
              <line x1="15" y1="6" x2="15" y2="21" />
            </svg>
          </button>

          <button
            class="tb-icon-btn"
            id="btn-toggle-color-mode"
            type="button"
            title="切换到暗色模式"
            aria-label="切换浅色/暗色模式"
            aria-pressed="false"
          >
            <span class="color-mode-icon" id="color-mode-icon">
              <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z" />
              </svg>
            </span>
          </button>
        </div>

        <!-- Group 4: Import, Export, Canvas Info & Shortcuts -->
        <div class="tb-pill" role="group" aria-label="文件与辅助">
          <div class="dropdown">
            <button
              class="tb-icon-btn"
              id="btn-import-menu"
              type="button"
              title="导入文件"
              aria-label="导入文件"
              aria-haspopup="true"
              aria-expanded="false"
            >
              <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 3v12" />
                <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
                <path d="M4 16v2.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V16" />
              </svg>
            </button>
            <div class="dropdown-menu" id="import-menu">
              <button type="button" data-import="xmind">导入 .xmind 文件</button>
              <button type="button" data-import="mm">导入 FreeMind (.mm)</button>
              <button type="button" data-import="md">导入 Markdown (.md)</button>
              <button type="button" data-import="json">导入 Mindmap / JSON</button>
            </div>
          </div>

          <div class="dropdown">
            <button
              class="tb-icon-btn"
              id="btn-export-menu"
              type="button"
              title="导出与分享"
              aria-label="导出与分享"
              aria-haspopup="true"
              aria-expanded="false"
            >
              <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M12 15V3" />
                <path d="m7.5 7.5 4.5-4.5 4.5 4.5" />
                <path d="M4 13.5v5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-5" />
              </svg>
            </button>
            <div class="dropdown-menu" id="export-menu">
              <button type="button" data-export="svg">导出高清矢量 SVG</button>
              <button type="button" data-export="png">导出 2x 高清 PNG</button>
              <button type="button" data-export="md">导出 Markdown 大纲</button>
              <button type="button" data-export="json">导出 Mindmap JSON</button>
            </div>
          </div>

          <span class="tb-pill-sep" aria-hidden="true"></span>

          <div class="tb-popover-wrap">
            <button
              class="tb-icon-btn"
              id="btn-info-menu"
              type="button"
              title="画布信息与性能统计"
              aria-label="画布信息与性能统计"
              aria-haspopup="true"
              aria-expanded="false"
            >
              <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="9.25" />
                <path d="M12 16v-4.5" />
                <circle cx="12" cy="8" r="0.85" fill="currentColor" stroke="none" />
              </svg>
            </button>

            <div class="info-popover" id="info-popover" role="dialog" aria-label="画布信息与性能统计">
              <div class="info-popover-header">
                <span class="info-popover-title">画布信息</span>
                <span class="info-fps-badge"><strong id="hud-fps">60</strong> FPS</span>
              </div>
              <div class="info-metrics-grid">
                <div class="info-metric-item">
                  <span class="info-metric-label">总节点</span>
                  <strong class="info-metric-value" id="hud-total">0</strong>
                </div>
                <div class="info-metric-item">
                  <span class="info-metric-label">可见节点</span>
                  <strong class="info-metric-value" id="hud-visible">0</strong>
                </div>
                <div class="info-metric-item">
                  <span class="info-metric-label">DrawCall</span>
                  <strong class="info-metric-value" id="hud-draws">0</strong>
                </div>
                <div class="info-metric-item">
                  <span class="info-metric-label">绘制耗时</span>
                  <strong class="info-metric-value"><span id="hud-render-ms">0.0</span> ms</strong>
                </div>
                <div class="info-metric-item">
                  <span class="info-metric-label">布局耗时</span>
                  <strong class="info-metric-value"><span id="hud-layout-ms">0.0</span> ms</strong>
                </div>
              </div>
            </div>
          </div>

          <button
            class="tb-icon-btn"
            id="btn-shortcuts"
            type="button"
            title="快捷键指南"
            aria-label="快捷键指南"
          >
            <svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="9.25" />
              <path d="M9.6 9.3a2.6 2.6 0 0 1 5.05.9c0 1.7-2.65 2.2-2.65 3.3" />
              <circle cx="12" cy="16.8" r="0.85" fill="currentColor" stroke="none" />
            </svg>
          </button>
        </div>
      </div>
    </header>

    <!-- Main workspace: Mindmap Infinite Canvas ⇄ Full-Page Outliner -->
    <main class="workspace">
      <section class="canvas-stage" id="canvas-container"></section>

      <section class="outline-stage hidden" id="outline-panel" aria-label="大纲模式">
        <div class="outline-sheet">
          <div class="outline-body" id="outline-body"></div>
        </div>
      </section>
    </main>

    <!-- Standalone Bottom-Right Minimap (toggleable from top toolbar) -->
    <div class="minimap-dock" id="minimap-dock">
      <div class="minimap-card" id="minimap-card">
        <canvas id="minimap-canvas" width="204" height="128"></canvas>
      </div>
    </div>

    <!-- Keyboard shortcuts modal -->
    <div class="modal-backdrop hidden" id="shortcuts-modal">
      <div class="modal-card">
        <div class="modal-header">
          <h3>快捷键与交互指南</h3>
          <button class="outline-close" id="btn-close-shortcuts" type="button">✕</button>
        </div>
        <div class="shortcut-grid">
          <div><kbd>Tab</kbd> 添加子节点并编辑</div>
          <div><kbd>⇧Tab</kbd> 包裹插入父节点</div>
          <div><kbd>Enter</kbd> / <kbd>⇧Enter</kbd> 下/上方插入同级</div>
          <div><kbd>双击</kbd> / <kbd>Space</kbd> / <kbd>F2</kbd> 编辑节点</div>
          <div><kbd>方向键</kbd> 空间树形导航</div>
          <div><kbd>⌘</kbd>+<kbd>/</kbd> 折叠 / 展开子树</div>
          <div><kbd>⌘</kbd>+<kbd>\</kbd> 切换脑图 / 大纲模式</div>
          <div><kbd>Delete</kbd> / <kbd>⌫</kbd> 删除选中节点</div>
          <div><kbd>⌘Z</kbd> / <kbd>⌘⇧Z</kbd> 撤销 / 重做</div>
          <div><kbd>⌘0</kbd> 一键居中适应画布</div>
          <div><kbd>右键点击</kbd> 节点 / 画布快捷菜单</div>
          <div><kbd>空白处拖拽</kbd> 框选多节点（选择模式）</div>
          <div><kbd>Space</kbd>+拖拽 临时平移画布（选择模式）</div>
          <div><kbd>H</kbd> 进入平移模式 / <kbd>Space</kbd> 切回选择模式</div>
          <div><kbd>⌘</kbd>+滚轮 / 双指捏合 缩放 (10%～400%)</div>
          <div><kbd>拖拽节点</kbd> 磁吸换父级 / 排序</div>
          <div><kbd>⌘X</kbd> / <kbd>⌘C</kbd> / <kbd>⌘V</kbd> 剪切 / 复制 / 粘贴拆树</div>
        </div>
      </div>
    </div>
  `;
}
