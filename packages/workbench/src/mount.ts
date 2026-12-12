import {
  MindmapEngine,
  type CanvasDragMode,
  type EdgeProfile,
  type EdgeStyle,
  type LayoutMode,
  type MindmapTreeData,
} from '@raymind/core';
import type { FileFilter, OpenedFileResult, PlatformHost } from '@raymind/platform';
import {
  MindmapDocument,
  exportDocumentEnvelope,
  exportToMarkdown,
  exportToSvg,
  importDocumentEnvelope,
  importFromFreemind,
  importFromMarkdown,
  importFromXmind,
} from '@raymind/store';
import {
  SOLID_THEME_NAME,
  getSolidAccentPreset,
  getThemeByName,
  normalizeThemeSelection,
  type ColorMode,
  type MindmapTheme,
} from '@raymind/theme';
import { ContextMenuController } from './context-menu';
import { MinimapController } from './minimap';
import { NodePopoverController } from './node-popover';
import { OutlineViewController } from './outline-view';
import { createWorkbenchMarkup } from './template';
import { showToast } from './toast';

export type ImportFormat = 'xmind' | 'mm' | 'md' | 'json';
export type ExportFormat = 'svg' | 'png' | 'md' | 'json';
export type WorkspaceViewMode = 'mindmap' | 'outline';

export interface MountWorkbenchOptions {
  container: HTMLElement;
  host: PlatformHost;
  storageKey?: string;
}

export interface WorkbenchHandle {
  readonly engine: MindmapEngine;
  readonly doc: MindmapDocument;
  readonly host: PlatformHost;
  setTheme(themeName: string, solidAccent?: string, colorMode?: ColorMode): void;
  setSolidAccent(accentKey: string): void;
  setColorMode(mode: ColorMode): void;
  toggleColorMode(): ColorMode;
  setLayoutMode(mode: LayoutMode): void;
  setEdgeStyle(style: EdgeStyle): void;
  setEdgeProfile(profile: EdgeProfile): void;
  setShowGrid(visible: boolean): void;
  toggleGrid(): boolean;
  setShowMinimap(visible: boolean): void;
  toggleMinimap(): boolean;
  setViewMode(mode: WorkspaceViewMode): void;
  getViewMode(): WorkspaceViewMode;
  toggleOutline(force?: boolean): void;
  isWelcomeVisible(): boolean;
  flushPendingEdits(): void;
  showWelcome(): void;
  newDocument(): void;
  openAnyDocument(): Promise<void>;
  openFilePath(path: string): Promise<void>;
  saveCurrentFile(): Promise<boolean>;
  saveAsFile(): Promise<boolean>;
  isDirty(): boolean;
  openImport(format: ImportFormat): Promise<void>;
  importOpenedFile(file: OpenedFileResult, format?: ImportFormat): Promise<void>;
  exportFile(format: ExportFormat): Promise<void>;
  destroy(): void;
}

const DEFAULT_DOC_STORAGE_KEY = 'default-mindmap';
const SESSION_VIEW_KEY = 'raymind-session-view';
const THEME_PREF_KEY = 'raymind-theme';
const COLOR_MODE_PREF_KEY = 'raymind-color-mode';
const SOLID_ACCENT_PREF_KEY = 'raymind-solid-accent';
const LAYOUT_MODE_PREF_KEY = 'raymind-layout-mode';
const EDGE_STYLE_PREF_KEY = 'raymind-edge-style';
const EDGE_PROFILE_PREF_KEY = 'raymind-edge-profile';
const SHOW_GRID_PREF_KEY = 'raymind-show-grid';
const SHOW_MINIMAP_PREF_KEY = 'raymind-show-minimap';

function getSessionView(): 'welcome' | 'editor' | null {
  try {
    if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
      const val = window.sessionStorage.getItem(SESSION_VIEW_KEY);
      if (val === 'welcome' || val === 'editor') return val;
    }
  } catch {
    // Ignore storage access errors in sandboxed iframes
  }
  return null;
}

function setSessionView(view: 'welcome' | 'editor'): void {
  try {
    if (typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined') {
      window.sessionStorage.setItem(SESSION_VIEW_KEY, view);
    }
  } catch {
    // Ignore storage access errors
  }
}

const COLOR_MODE_SVGS: Record<ColorMode, string> = {
  light:
    '<svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z" /></svg>',
  dark:
    '<svg width="14.5" height="14.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2.2" /><path d="M12 19.8V22" /><path d="m4.93 4.93 1.56 1.56" /><path d="m17.51 17.51 1.56 1.56" /><path d="M2 12h2.2" /><path d="M19.8 12H22" /><path d="m6.49 17.51-1.56 1.56" /><path d="m19.07 4.93-1.56 1.56" /></svg>',
};

const STRUCTURE_TRIGGER_SVGS: Record<LayoutMode, string> = {
  right:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14" /><path d="M8 12c3 0 4-6 10-6" /><path d="M8 12c3 0 4 6 10 6" /></svg>',
  mindmap:
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14" /><path d="M12 12c2 0 2.5-5.5 6.5-5.5" /><path d="M12 12c2 0 2.5 5.5 6.5 5.5" /><path d="M12 12c-2 0-2.5-5.5-6.5-5.5" /><path d="M12 12c-2 0-2.5 5.5-6.5 5.5" /></svg>',
};

const IMPORT_CONFIG: Record<ImportFormat, { accept: string; filters: FileFilter[] }> = {
  xmind: { accept: '.xmind', filters: [{ name: 'XMind', extensions: ['xmind'] }] },
  mm: { accept: '.mm,.xml', filters: [{ name: 'FreeMind', extensions: ['mm', 'xml'] }] },
  md: { accept: '.md,.markdown,.txt', filters: [{ name: 'Markdown', extensions: ['md', 'markdown', 'txt'] }] },
  json: {
    accept: '.mindmap,.json',
    filters: [{ name: 'Mindmap JSON', extensions: ['mindmap', 'json'] }],
  },
};

function hexToRgbTriplet(hex: string): string {
  const cleaned = hex.replace('#', '').trim();
  const full =
    cleaned.length === 3
      ? cleaned
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : cleaned;
  if (full.length !== 6) return '245, 246, 247';
  const r = Number.parseInt(full.slice(0, 2), 16);
  const g = Number.parseInt(full.slice(2, 4), 16);
  const b = Number.parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return '245, 246, 247';
  return `${r}, ${g}, ${b}`;
}

function applyUiThemeMode(theme: MindmapTheme): void {
  document.documentElement.dataset.theme = theme.isDark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--bg-canvas', theme.canvas.background);
  document.documentElement.style.setProperty(
    '--bg-canvas-rgb',
    hexToRgbTriplet(theme.canvas.background)
  );
  document.documentElement.style.background = theme.canvas.background;
}

function inferFormatFromFilename(filename: string): ImportFormat | null {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.xmind')) return 'xmind';
  if (lower.endsWith('.mm') || lower.endsWith('.xml')) return 'mm';
  if (lower.endsWith('.md') || lower.endsWith('.markdown') || lower.endsWith('.txt')) return 'md';
  if (lower.endsWith('.json') || lower.endsWith('.mindmap')) return 'json';
  return null;
}

function createBlankMindmapTree(): MindmapTreeData {
  return {
    rootId: 'root',
    nodes: {
      root: {
        id: 'root',
        parentId: null,
        text: '中心主题',
        children: ['branch_1', 'branch_2', 'branch_3'],
      },
      branch_1: { id: 'branch_1', parentId: 'root', text: '分支主题 1', children: [] },
      branch_2: { id: 'branch_2', parentId: 'root', text: '分支主题 2', children: [] },
      branch_3: { id: 'branch_3', parentId: 'root', text: '分支主题 3', children: [] },
    },
  };
}

type WelcomeTemplateId = 'project' | 'brainstorm' | 'reading';

function createWelcomeTemplateTree(id: WelcomeTemplateId): { label: string; tree: MindmapTreeData } {
  if (id === 'project') {
    return {
      label: '项目规划',
      tree: {
        rootId: 'root',
        nodes: {
          root: { id: 'root', parentId: null, text: 'Q3 产品发布规划', children: ['p1', 'p2', 'p3', 'p4'] },
          p1: { id: 'p1', parentId: 'root', text: '核心目标', priority: 'P0', children: ['p1_1', 'p1_2'] },
          p1_1: { id: 'p1_1', parentId: 'p1', text: '提升核心流程转化率', progress: 60, children: [] },
          p1_2: { id: 'p1_2', parentId: 'p1', text: '桌面与 Web 双端体验统一', progress: 80, children: [] },
          p2: { id: 'p2', parentId: 'root', text: '关键里程碑', priority: 'P1', children: ['p2_1', 'p2_2', 'p2_3'] },
          p2_1: { id: 'p2_1', parentId: 'p2', text: '需求评审与设计冻结', progress: 100, children: [] },
          p2_2: { id: 'p2_2', parentId: 'p2', text: '核心功能开发与自测', progress: 45, children: [] },
          p2_3: { id: 'p2_3', parentId: 'p2', text: '灰度发布与反馈收集', progress: 0, children: [] },
          p3: { id: 'p3', parentId: 'root', text: '分工协作', children: ['p3_1', 'p3_2'] },
          p3_1: { id: 'p3_1', parentId: 'p3', text: '设计与交互规范', tags: ['设计'], children: [] },
          p3_2: { id: 'p3_2', parentId: 'p3', text: '研发与自动化回归', tags: ['研发'], children: [] },
          p4: { id: 'p4', parentId: 'root', text: '风险与应对', priority: 'P2', children: ['p4_1', 'p4_2'] },
          p4_1: { id: 'p4_1', parentId: 'p4', text: '外部依赖排期缓冲', children: [] },
          p4_2: { id: 'p4_2', parentId: 'p4', text: '大文档性能压测验收', children: [] },
        },
      },
    };
  }
  if (id === 'brainstorm') {
    return {
      label: '头脑风暴',
      tree: {
        rootId: 'root',
        nodes: {
          root: { id: 'root', parentId: null, text: '创意发散主题', children: ['b1', 'b2', 'b3', 'b4'] },
          b1: { id: 'b1', parentId: 'root', text: '用户痛点', children: ['b1_1', 'b1_2'] },
          b1_1: { id: 'b1_1', parentId: 'b1', text: '信息分散难以快速串联', children: [] },
          b1_2: { id: 'b1_2', parentId: 'b1', text: '切换工具打断思考心流', children: [] },
          b2: { id: 'b2', parentId: 'root', text: '灵感方向', children: ['b2_1', 'b2_2'] },
          b2_1: { id: 'b2_1', parentId: 'b2', text: '极简无干扰的聚焦模式', tags: ['灵感'], children: [] },
          b2_2: { id: 'b2_2', parentId: 'b2', text: '脑图与大纲即时双向切换', tags: ['亮点'], children: [] },
          b3: { id: 'b3', parentId: 'root', text: '可行性评估', children: ['b3_1', 'b3_2'] },
          b3_1: { id: 'b3_1', parentId: 'b3', text: '高价值 · 低成本优先落地', priority: 'P0', children: [] },
          b3_2: { id: 'b3_2', parentId: 'b3', text: '远期探索项纳入观察池', priority: 'P2', children: [] },
          b4: { id: 'b4', parentId: 'root', text: '下一步验证', children: ['b4_1', 'b4_2'] },
          b4_1: { id: 'b4_1', parentId: 'b4', text: '快速构建可交互原型', children: [] },
          b4_2: { id: 'b4_2', parentId: 'b4', text: '邀请核心用户试用反馈', children: [] },
        },
      },
    };
  }
  return {
    label: '读书笔记',
    tree: {
      rootId: 'root',
      nodes: {
        root: { id: 'root', parentId: null, text: '《书名》核心笔记', children: ['r1', 'r2', 'r3', 'r4'] },
        r1: { id: 'r1', parentId: 'root', text: '核心观点', children: ['r1_1', 'r1_2'] },
        r1_1: { id: 'r1_1', parentId: 'r1', text: '作者提出的关键假设与底层逻辑', children: [] },
        r1_2: { id: 'r1_2', parentId: 'r1', text: '颠覆既有认知的洞察点', tags: ['启发'], children: [] },
        r2: { id: 'r2', parentId: 'root', text: '章节框架', children: ['r2_1', 'r2_2'] },
        r2_1: { id: 'r2_1', parentId: 'r2', text: '第一部分：问题定义与背景', children: [] },
        r2_2: { id: 'r2_2', parentId: 'r2', text: '第二部分：方法论与案例拆解', children: [] },
        r3: { id: 'r3', parentId: 'root', text: '金句摘录', children: ['r3_1'] },
        r3_1: { id: 'r3_1', parentId: 'r3', text: '记录最打动自己的原文与页码', tags: ['摘录'], children: [] },
        r4: { id: 'r4', parentId: 'root', text: '行动清单', children: ['r4_1', 'r4_2'] },
        r4_1: { id: 'r4_1', parentId: 'r4', text: '本周可落地实践的一个习惯', priority: 'P1', progress: 25, children: [] },
        r4_2: { id: 'r4_2', parentId: 'r4', text: '结合自身工作场景做复盘', children: [] },
      },
    },
  };
}

function formatRelativeTime(updatedAt: number): string {
  const diffMs = Math.max(0, Date.now() - updatedAt);
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days === 1) return '昨天';
  if (days < 7) return `${days} 天前`;
  const d = new Date(updatedAt);
  return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
}

/**
 * Mounts the shared RayMind workbench inside `container` using the injected `PlatformHost`.
 * Zero browser-only file/clipboard/storage assumptions: works identically on Web and Tauri v2.
 */
export async function mountWorkbench(options: MountWorkbenchOptions): Promise<WorkbenchHandle> {
  const { container, host } = options;
  const docStorageKey = options.storageKey ?? DEFAULT_DOC_STORAGE_KEY;

  // Apply persisted theme & color mode synchronously BEFORE async storage load to eliminate reload flash
  const normalizedInit = normalizeThemeSelection(
    host.getPreference(THEME_PREF_KEY),
    host.getPreference(COLOR_MODE_PREF_KEY)
  );
  let currentThemeName = normalizedInit.themeName;
  let currentColorMode: ColorMode = normalizedInit.colorMode;
  let currentSolidAccent = getSolidAccentPreset(
    host.getPreference(SOLID_ACCENT_PREF_KEY) ?? undefined
  ).key;
  const initialTheme = getThemeByName(currentThemeName, currentSolidAccent, currentColorMode);
  applyUiThemeMode(initialTheme);

  // Respect desktop frameless window safe area when provided by host
  if (host.capabilities.titleBarInsetLeft > 0) {
    document.documentElement.style.setProperty(
      '--titlebar-inset-left',
      `${host.capabilities.titleBarInsetLeft}px`
    );
  }

  // Render workbench DOM shell into host container
  container.innerHTML = createWorkbenchMarkup(
    host.capabilities.titleBarInsetLeft,
    host.capabilities.kind === 'desktop'
  );

  const q = <T extends HTMLElement>(selector: string): T => {
    const el = container.querySelector<T>(selector);
    if (!el) throw new Error(`Workbench element missing: ${selector}`);
    return el;
  };

  const welcomeScreen = q<HTMLElement>('#welcome-screen');
  const btnWelcomeNew = q<HTMLButtonElement>('#btn-welcome-new');
  const btnWelcomeOpen = q<HTMLButtonElement>('#btn-welcome-open');
  const welcomeTemplates = q<HTMLElement>('#welcome-templates');
  const btnWelcomeResume = q<HTMLButtonElement>('#btn-welcome-resume');
  const welcomeResumeWrap = q<HTMLElement>('#welcome-resume-wrap');
  const welcomeResumeLabelEl = q<HTMLElement>('#welcome-resume-label');
  const welcomeResumeTitleEl = q<HTMLElement>('#welcome-resume-title');
  const welcomeResumeMetaEl = q<HTMLElement>('#welcome-resume-meta');
  const welcomeResumeCtaTextEl = q<HTMLElement>('#welcome-resume-cta-text');
  const btnWelcomeColorMode = q<HTMLButtonElement>('#btn-welcome-color-mode');
  const welcomeColorModeIcon = q<HTMLElement>('#welcome-color-mode-icon');
  const topbar = q<HTMLElement>('#topbar');
  const btnDocMenu = q<HTMLButtonElement>('#btn-doc-menu');
  const docTitleEl = q<HTMLElement>('#doc-title');
  const docMenu = q<HTMLElement>('#doc-menu');
  const canvasContainer = q<HTMLElement>('#canvas-container');
  const minimapDock = q<HTMLElement>('#minimap-dock');
  const minimapCanvas = q<HTMLCanvasElement>('#minimap-canvas');
  const outlinePanel = q<HTMLElement>('#outline-panel');
  const outlineBody = q<HTMLElement>('#outline-body');
  const saveStatusEl = q<HTMLElement>('#save-status');
  const btnModeMindmap = q<HTMLButtonElement>('#btn-mode-mindmap');
  const btnModeOutline = q<HTMLButtonElement>('#btn-mode-outline');
  const btnUndo = q<HTMLButtonElement>('#btn-undo');
  const btnRedo = q<HTMLButtonElement>('#btn-redo');
  const btnStructureMenu = q<HTMLButtonElement>('#btn-structure-menu');
  const btnThemeMenu = q<HTMLButtonElement>('#btn-theme-menu');
  const themeRailDot = q<HTMLElement>('#theme-rail-dot');
  const btnToggleGrid = q<HTMLButtonElement>('#btn-toggle-grid');
  const btnToggleMinimap = q<HTMLButtonElement>('#btn-toggle-minimap');
  const btnToggleColorMode = q<HTMLButtonElement>('#btn-toggle-color-mode');
  const colorModeIcon = q<HTMLElement>('#color-mode-icon');
  const structureTriggerIcon = q<HTMLElement>('#structure-trigger-icon');
  const structurePopover = q<HTMLElement>('#structure-popover');
  const themePopover = q<HTMLElement>('#theme-popover');
  const solidAccentStatusEl = q<HTMLElement>('#solid-accent-status');
  const themeOptionBtns = Array.from(
    themePopover.querySelectorAll<HTMLButtonElement>('button[data-theme]')
  );
  const solidSwatchBtns = Array.from(
    themePopover.querySelectorAll<HTMLButtonElement>('button[data-solid-accent]')
  );
  const layoutOptionBtns = Array.from(
    structurePopover.querySelectorAll<HTMLButtonElement>('button[data-layout-mode]')
  );
  const edgeStyleOptionBtns = Array.from(
    structurePopover.querySelectorAll<HTMLButtonElement>('button[data-edge-style]')
  );
  const edgeProfileOptionBtns = Array.from(
    structurePopover.querySelectorAll<HTMLButtonElement>('button[data-edge-profile]')
  );
  const btnModePan = q<HTMLButtonElement>('#btn-mode-pan');
  const btnZoomIn = q<HTMLButtonElement>('#btn-zoom-in');
  const btnZoomOut = q<HTMLButtonElement>('#btn-zoom-out');
  const btnZoomReset = q<HTMLButtonElement>('#btn-zoom-reset');
  const btnFitView = q<HTMLButtonElement>('#btn-fit-view');
  const zoomLabel = q<HTMLElement>('#zoom-label');
  const btnShortcuts = q<HTMLButtonElement>('#btn-shortcuts');
  const btnCloseShortcuts = q<HTMLElement>('#btn-close-shortcuts');
  const shortcutsModal = q<HTMLElement>('#shortcuts-modal');
  const btnImportMenu = q<HTMLButtonElement>('#btn-import-menu');
  const importMenu = q<HTMLElement>('#import-menu');
  const btnExportMenu = q<HTMLButtonElement>('#btn-export-menu');
  const exportMenu = q<HTMLElement>('#export-menu');
  const btnInfoMenu = q<HTMLButtonElement>('#btn-info-menu');
  const infoPopover = q<HTMLElement>('#info-popover');
  const hudFps = q<HTMLElement>('#hud-fps');
  const hudTotal = q<HTMLElement>('#hud-total');
  const hudVisible = q<HTMLElement>('#hud-visible');
  const hudDraws = q<HTMLElement>('#hud-draws');
  const hudRenderMs = q<HTMLElement>('#hud-render-ms');
  const hudLayoutMs = q<HTMLElement>('#hud-layout-ms');

  const syncColorModeUI = (mode: ColorMode) => {
    const isDark = mode === 'dark';
    const nextTitle = isDark ? '切换到浅色模式' : '切换到暗色模式';
    colorModeIcon.innerHTML = COLOR_MODE_SVGS[mode];
    btnToggleColorMode.classList.toggle('active', isDark);
    btnToggleColorMode.setAttribute('aria-pressed', String(isDark));
    btnToggleColorMode.title = nextTitle;
    welcomeColorModeIcon.innerHTML = COLOR_MODE_SVGS[mode];
    btnWelcomeColorMode.setAttribute('aria-pressed', String(isDark));
    btnWelcomeColorMode.title = nextTitle;
  };

  const syncThemeUI = (theme: MindmapTheme) => {
    const isSolid = theme.name === SOLID_THEME_NAME;
    const isDark = Boolean(theme.isDark);
    const activePreset = getSolidAccentPreset(theme.accentKey ?? currentSolidAccent);
    const activeSolidColor = isDark ? activePreset.darkToken.main : activePreset.token.main;

    // Rail indicator dot appears ONLY when solid-color theme is active
    themeRailDot.classList.toggle('hidden', !isSolid);
    if (isSolid) {
      themeRailDot.style.background = activeSolidColor;
    }
    btnThemeMenu.title = isSolid
      ? `主题与配色（当前：纯色 · ${activePreset.label}）`
      : `主题与配色（当前：${theme.label}）`;

    // Strictly mutually exclusive: either one multi-color theme card OR one solid swatch is active
    for (const btn of themeOptionBtns) {
      const active = !isSolid && btn.dataset.theme === theme.name;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    solidAccentStatusEl.textContent = isSolid ? activePreset.label : '单色连线';
    solidAccentStatusEl.classList.toggle('is-active', isSolid);

    for (const btn of solidSwatchBtns) {
      const preset = getSolidAccentPreset(btn.dataset.solidAccent);
      const swatchColor = isDark ? preset.darkToken.main : preset.token.main;
      btn.style.setProperty('--swatch-color', swatchColor);
      const active = isSolid && btn.dataset.solidAccent === activePreset.key;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }

    syncColorModeUI(isDark ? 'dark' : 'light');
  };
  syncThemeUI(initialTheme);

  const saved = await host.loadDocument(docStorageKey);
  const initialTree = saved?.tree ?? createBlankMindmapTree();

  const savedLayoutMode: LayoutMode =
    host.getPreference(LAYOUT_MODE_PREF_KEY) === 'right' ? 'right' : 'mindmap';
  const savedEdgeStyle: EdgeStyle =
    host.getPreference(EDGE_STYLE_PREF_KEY) === 'orthogonal' ? 'orthogonal' : 'curve';
  const savedEdgeProfile: EdgeProfile =
    host.getPreference(EDGE_PROFILE_PREF_KEY) === 'tapered' ? 'tapered' : 'uniform';
  const savedShowGrid = host.getPreference(SHOW_GRID_PREF_KEY) !== 'false';
  let showMinimap = host.getPreference(SHOW_MINIMAP_PREF_KEY) !== 'false';

  const doc = new MindmapDocument(initialTree);
  const engine = new MindmapEngine({
    container: canvasContainer,
    document: doc,
    theme: initialTheme,
    layoutMode: savedLayoutMode,
    edgeStyle: savedEdgeStyle,
    edgeProfile: savedEdgeProfile,
    showGrid: savedShowGrid,
    dragMode: 'select',
    clipboard: host.clipboard,
  });

  const syncStructureUI = (mode: LayoutMode) => {
    structureTriggerIcon.innerHTML = STRUCTURE_TRIGGER_SVGS[mode];
    for (const btn of layoutOptionBtns) {
      const active = btn.dataset.layoutMode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  };

  const syncEdgeStyleUI = (style: EdgeStyle) => {
    for (const btn of edgeStyleOptionBtns) {
      const active = btn.dataset.edgeStyle === style;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  };

  const syncEdgeProfileUI = (profile: EdgeProfile) => {
    for (const btn of edgeProfileOptionBtns) {
      const active = btn.dataset.edgeProfile === profile;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
  };

  const syncGridButtonUI = (visible: boolean) => {
    btnToggleGrid.classList.toggle('active', visible);
    btnToggleGrid.setAttribute('aria-pressed', String(visible));
    btnToggleGrid.title = visible ? '隐藏网格点' : '显示网格点';
  };

  syncStructureUI(engine.getLayoutMode());
  syncEdgeStyleUI(engine.getEdgeStyle());
  syncEdgeProfileUI(engine.getEdgeProfile());
  syncGridButtonUI(engine.getShowGrid());

  const minimap = new MinimapController(minimapCanvas, engine, false);
  const outline = new OutlineViewController(outlinePanel, outlineBody, doc, engine);
  const nodePopover = new NodePopoverController(engine, doc);

  let currentFilePath: string | null = null;
  let dirty = false;
  let viewMode: WorkspaceViewMode = 'mindmap';
  let welcomeVisible = true;
  let hasEnteredEditor = false;
  let contextMenuOpen = false;
  let suppressAutoSave = false;
  let hasPendingAutoSave = false;

  const syncMinimapVisibility = () => {
    const isOutline = viewMode === 'outline';
    const effectiveVisible = showMinimap && !isOutline && !welcomeVisible;
    minimapDock.classList.toggle('hidden', !effectiveVisible);
    minimap.setVisible(effectiveVisible);
    btnToggleMinimap.classList.toggle('active', showMinimap);
    btnToggleMinimap.setAttribute('aria-pressed', String(showMinimap));
    btnToggleMinimap.title = isOutline
      ? '导航地图（仅脑图模式可用）'
      : showMinimap
        ? '隐藏导航地图'
        : '显示导航地图';
  };
  let savedDraftMeta: { title: string; nodeCount: number; updatedAt: number } | null = saved
    ? {
        title:
          saved.title?.trim() ||
          saved.tree.nodes[saved.tree.rootId]?.text?.trim() ||
          '未命名导图',
        nodeCount: Object.keys(saved.tree.nodes).length,
        updatedAt: saved.updatedAt,
      }
    : null;

  const flushPendingEdits = () => {
    outline.flushPendingEdit();
  };

  const persistCurrentDraftNow = async (): Promise<boolean> => {
    flushPendingEdits();
    hasPendingAutoSave = false;
    const tree = doc.getTree();
    const title = doc.getNode(tree.rootId)?.text?.trim() || '未命名导图';
    const updatedAt = Date.now();
    const ok = await host.saveDocument({
      id: docStorageKey,
      title,
      updatedAt,
      tree,
    });
    if (ok) {
      savedDraftMeta = {
        title,
        nodeCount: Object.keys(tree.nodes).length,
        updatedAt,
      };
    }
    return ok;
  };

  const getDisplayTitle = (): string => {
    if (currentFilePath) {
      const segs = currentFilePath.split(/[\\/]/);
      const base = segs[segs.length - 1];
      if (base) return base;
    }
    return doc.getNode(doc.getTree().rootId)?.text?.trim() || '未命名导图';
  };

  const syncWindowTitle = (isDirtyFlag = dirty) => {
    dirty = isDirtyFlag;
    const title = getDisplayTitle();
    docTitleEl.textContent = title;
    host.setWindowTitle(welcomeVisible ? 'RayMind' : title, welcomeVisible ? false : dirty);
  };

  const syncWelcomeResumeCard = () => {
    if (hasEnteredEditor) {
      const nodeCount = Object.keys(doc.getTree().nodes).length;
      welcomeResumeWrap.classList.remove('hidden');
      welcomeResumeLabelEl.textContent = '编辑中';
      welcomeResumeLabelEl.classList.add('is-live');
      welcomeResumeTitleEl.textContent = getDisplayTitle();
      welcomeResumeMetaEl.textContent = `${nodeCount.toLocaleString()} 个节点 · 当前会话`;
      welcomeResumeCtaTextEl.textContent = viewMode === 'outline' ? '返回大纲' : '返回画布';
      return;
    }
    if (savedDraftMeta) {
      welcomeResumeWrap.classList.remove('hidden');
      welcomeResumeLabelEl.textContent = '上次编辑';
      welcomeResumeLabelEl.classList.remove('is-live');
      welcomeResumeTitleEl.textContent = savedDraftMeta.title;
      welcomeResumeMetaEl.textContent = `${savedDraftMeta.nodeCount.toLocaleString()} 个节点 · ${formatRelativeTime(savedDraftMeta.updatedAt)}`;
      welcomeResumeCtaTextEl.textContent = '继续';
      return;
    }
    welcomeResumeWrap.classList.add('hidden');
  };

  const syncHistoryButtons = () => {
    btnUndo.disabled = !doc.canUndo();
    btnRedo.disabled = !doc.canRedo();
  };
  syncHistoryButtons();

  // Persist changes via PlatformHost (skip per-keystroke debounce only on colossal > 20,000 trees)
  const unsubscribeDoc = doc.subscribe(() => {
    syncHistoryButtons();
    docTitleEl.textContent = getDisplayTitle();
    if (suppressAutoSave) return;
    const count = Object.keys(doc.getTree().nodes).length;
    if (count <= 20_000) {
      hasPendingAutoSave = true;
      saveStatusEl.textContent = currentFilePath ? '已编辑' : '保存中...';
      syncWindowTitle(true);
      const rootText = doc.getNode(doc.getTree().rootId)?.text?.trim() || '未命名导图';
      host.scheduleAutoSave(docStorageKey, rootText, () => doc.getTree(), 450, () => {
        hasPendingAutoSave = false;
        savedDraftMeta = {
          title: rootText,
          nodeCount: Object.keys(doc.getTree().nodes).length,
          updatedAt: Date.now(),
        };
        if (!currentFilePath) {
          saveStatusEl.textContent = '已自动保存';
          syncWindowTitle(false);
        } else {
          saveStatusEl.textContent = '已编辑 · ⌘S 保存';
        }
      });
    } else {
      saveStatusEl.textContent = '大型导图 · 请手动保存';
    }
  });

  // Live telemetry & zoom label (strictly diffed; telemetry DOM only flushes while Info popover is open)
  let lastZoomText = '';
  engine.on('viewportChange', ({ zoom }) => {
    const nextZoomText = `${Math.round(zoom * 100)}%`;
    if (nextZoomText !== lastZoomText) {
      lastZoomText = nextZoomText;
      zoomLabel.textContent = nextZoomText;
    }
  });

  let latestMetrics = {
    fps: 60,
    totalNodes: Object.keys(doc.getTree().nodes).length,
    visibleNodes: 0,
    drawCalls: 0,
    lastRenderMs: 0,
    lastLayoutMs: 0,
  };
  let lastHudFps = '';
  let lastHudTotal = '';
  let lastHudVisible = '';
  let lastHudDraws = '';
  let lastHudRenderMs = '';
  let lastHudLayoutMs = '';

  const flushMetricsToPopover = () => {
    const m = latestMetrics;
    const fpsText = String(m.fps);
    if (fpsText !== lastHudFps) {
      lastHudFps = fpsText;
      hudFps.textContent = fpsText;
    }
    const totalText = m.totalNodes.toLocaleString();
    if (totalText !== lastHudTotal) {
      lastHudTotal = totalText;
      hudTotal.textContent = totalText;
    }
    const visibleText = m.visibleNodes.toLocaleString();
    if (visibleText !== lastHudVisible) {
      lastHudVisible = visibleText;
      hudVisible.textContent = visibleText;
    }
    const drawsText = String(m.drawCalls);
    if (drawsText !== lastHudDraws) {
      lastHudDraws = drawsText;
      hudDraws.textContent = drawsText;
    }
    const renderText = m.lastRenderMs.toFixed(1);
    if (renderText !== lastHudRenderMs) {
      lastHudRenderMs = renderText;
      hudRenderMs.textContent = renderText;
    }
    const layoutText = m.lastLayoutMs.toFixed(1);
    if (layoutText !== lastHudLayoutMs) {
      lastHudLayoutMs = layoutText;
      hudLayoutMs.textContent = layoutText;
    }
  };

  engine.on('metrics', (m) => {
    latestMetrics = m;
    if (infoPopover.classList.contains('open')) {
      flushMetricsToPopover();
    }
  });

  // Shared imperative controllers (also exposed on WorkbenchHandle for desktop native menu bar!)
  const setTheme = (themeName: string, solidAccent?: string, colorMode?: ColorMode) => {
    const normalized = normalizeThemeSelection(themeName, colorMode ?? currentColorMode);
    currentThemeName = normalized.themeName;
    currentColorMode = normalized.colorMode;
    if (solidAccent !== undefined) {
      currentSolidAccent = getSolidAccentPreset(solidAccent).key;
      host.setPreference(SOLID_ACCENT_PREF_KEY, currentSolidAccent);
    }
    const nextTheme = getThemeByName(currentThemeName, currentSolidAccent, currentColorMode);
    syncThemeUI(nextTheme);
    applyUiThemeMode(nextTheme);
    engine.setTheme(nextTheme);
    host.setPreference(THEME_PREF_KEY, nextTheme.name);
    host.setPreference(COLOR_MODE_PREF_KEY, currentColorMode);
  };

  const setSolidAccent = (accentKey: string) => {
    setTheme(SOLID_THEME_NAME, accentKey, currentColorMode);
  };

  const setColorMode = (mode: ColorMode) => {
    setTheme(currentThemeName, undefined, mode);
  };

  const toggleColorMode = (): ColorMode => {
    const next: ColorMode = currentColorMode === 'dark' ? 'light' : 'dark';
    setColorMode(next);
    return next;
  };

  const setLayoutMode = (mode: LayoutMode) => {
    syncStructureUI(mode);
    engine.setLayoutMode(mode);
    host.setPreference(LAYOUT_MODE_PREF_KEY, mode);
    engine.fitView(true);
  };

  const setEdgeStyle = (style: EdgeStyle) => {
    syncEdgeStyleUI(style);
    engine.setEdgeStyle(style);
    host.setPreference(EDGE_STYLE_PREF_KEY, style);
  };

  const setEdgeProfile = (profile: EdgeProfile) => {
    syncEdgeProfileUI(profile);
    engine.setEdgeProfile(profile);
    host.setPreference(EDGE_PROFILE_PREF_KEY, profile);
  };

  const setShowGrid = (visible: boolean) => {
    syncGridButtonUI(visible);
    engine.setShowGrid(visible);
    host.setPreference(SHOW_GRID_PREF_KEY, String(visible));
  };

  const toggleGrid = (): boolean => {
    const next = !engine.getShowGrid();
    setShowGrid(next);
    return next;
  };

  const setShowMinimap = (visible: boolean) => {
    showMinimap = visible;
    host.setPreference(SHOW_MINIMAP_PREF_KEY, String(visible));
    syncMinimapVisibility();
  };

  const toggleMinimap = (): boolean => {
    const next = !showMinimap;
    setShowMinimap(next);
    return next;
  };

  // Topbar dropdown & popover menus
  const setDocMenuOpen = (open: boolean) => {
    docMenu.classList.toggle('open', open);
    btnDocMenu.classList.toggle('open', open);
    btnDocMenu.setAttribute('aria-expanded', String(open));
  };

  const setImportMenuOpen = (open: boolean) => {
    importMenu.classList.toggle('open', open);
    btnImportMenu.classList.toggle('active', open);
    btnImportMenu.setAttribute('aria-expanded', String(open));
  };

  const setExportMenuOpen = (open: boolean) => {
    exportMenu.classList.toggle('open', open);
    btnExportMenu.classList.toggle('active', open);
    btnExportMenu.setAttribute('aria-expanded', String(open));
  };

  const setStructurePopoverOpen = (open: boolean) => {
    structurePopover.classList.toggle('open', open);
    btnStructureMenu.classList.toggle('active', open);
    btnStructureMenu.setAttribute('aria-expanded', String(open));
  };

  const setThemePopoverOpen = (open: boolean) => {
    themePopover.classList.toggle('open', open);
    btnThemeMenu.classList.toggle('active', open);
    btnThemeMenu.setAttribute('aria-expanded', String(open));
  };

  const setInfoPopoverOpen = (open: boolean) => {
    infoPopover.classList.toggle('open', open);
    btnInfoMenu.classList.toggle('active', open);
    btnInfoMenu.setAttribute('aria-expanded', String(open));
    if (open) {
      flushMetricsToPopover();
    }
  };

  const closeMenus = () => {
    setDocMenuOpen(false);
    setImportMenuOpen(false);
    setExportMenuOpen(false);
    setStructurePopoverOpen(false);
    setThemePopoverOpen(false);
    setInfoPopoverOpen(false);
  };

  const syncViewModeUI = (mode: WorkspaceViewMode) => {
    const isOutline = mode === 'outline';
    btnModeMindmap.classList.toggle('active', !isOutline);
    btnModeMindmap.setAttribute('aria-pressed', String(!isOutline));
    btnModeOutline.classList.toggle('active', isOutline);
    btnModeOutline.setAttribute('aria-pressed', String(isOutline));
    container.classList.toggle('outline-mode', isOutline);

    // Canvas-only tools stay in place for stable topbar geometry and disable cleanly in Outline mode
    btnZoomOut.disabled = isOutline;
    btnZoomReset.disabled = isOutline;
    btnZoomIn.disabled = isOutline;
    btnFitView.disabled = isOutline;
    btnModePan.disabled = isOutline;
    btnStructureMenu.disabled = isOutline;
    btnStructureMenu.title = isOutline ? '结构与分支线（仅脑图模式可用）' : '结构与分支线';
    btnToggleGrid.disabled = isOutline;
    btnToggleGrid.title = isOutline
      ? '网格点（仅脑图模式可用）'
      : engine.getShowGrid()
        ? '隐藏网格点'
        : '显示网格点';
    btnToggleMinimap.disabled = isOutline;
    syncMinimapVisibility();
  };
  syncViewModeUI(viewMode);

  const setViewMode = (mode: WorkspaceViewMode) => {
    if (viewMode === mode && outline.getVisible() === (mode === 'outline')) return;
    closeMenus();
    contextMenu.close();
    viewMode = mode;
    syncViewModeUI(mode);

    if (mode === 'outline') {
      engine.setInputSuspended(true);
      nodePopover.setSuppressed(true);
      outline.setVisible(true);
    } else {
      const lastOutlineId = outline.getSelectedNodeId();
      outline.setVisible(false);
      if (!welcomeVisible) {
        engine.setInputSuspended(false);
        nodePopover.setSuppressed(contextMenuOpen);
        if (lastOutlineId && doc.getNode(lastOutlineId) && engine.getDragMode() !== 'pan') {
          engine.selectNode(lastOutlineId, true);
        }
        engine.container.focus({ preventScroll: true });
      }
    }
  };

  const toggleOutline = (force?: boolean) => {
    if (welcomeVisible) return;
    const next: WorkspaceViewMode =
      force === undefined ? (viewMode === 'outline' ? 'mindmap' : 'outline') : force ? 'outline' : 'mindmap';
    setViewMode(next);
  };

  const importOpenedFile = async (
    file: OpenedFileResult,
    explicitFormat?: ImportFormat
  ): Promise<void> => {
    const format = explicitFormat ?? inferFormatFromFilename(file.name);
    if (!format) {
      showToast(`暂不支持该文件格式：${file.name}`, 'error', 3000);
      return;
    }

    try {
      let importedTree: MindmapTreeData;
      let importedMeta: ReturnType<typeof importDocumentEnvelope>['meta'];

      if (format === 'xmind') {
        const bytes = await file.bytes();
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        importedTree = importFromXmind(buf as ArrayBuffer);
      } else if (format === 'mm') {
        const text = await file.text();
        importedTree = importFromFreemind(text);
      } else if (format === 'md') {
        const text = await file.text();
        importedTree = importFromMarkdown(text);
      } else {
        const text = await file.text();
        const envelope = importDocumentEnvelope(text);
        importedTree = envelope.tree;
        importedMeta = envelope.meta;
      }

      suppressAutoSave = true;
      try {
        doc.replaceTree(importedTree, false);
      } finally {
        suppressAutoSave = false;
      }

      if (importedMeta?.theme || importedMeta?.colorMode) {
        const norm = normalizeThemeSelection(
          importedMeta.theme ?? currentThemeName,
          importedMeta.colorMode ?? (importedMeta.theme === 'xmind-dark' ? undefined : currentColorMode)
        );
        setTheme(norm.themeName, importedMeta.solidAccent, norm.colorMode);
      } else if (importedMeta?.solidAccent) {
        setSolidAccent(importedMeta.solidAccent);
      }
      if (importedMeta?.layoutMode) setLayoutMode(importedMeta.layoutMode);
      if (importedMeta?.edgeStyle) setEdgeStyle(importedMeta.edgeStyle);
      if (importedMeta?.edgeProfile) setEdgeProfile(importedMeta.edgeProfile);

      if (format === 'json' && file.path && host.capabilities.supportsNativeFileSave) {
        currentFilePath = file.path;
        saveStatusEl.textContent = '已打开本地文件';
      } else {
        currentFilePath = null;
        saveStatusEl.textContent = '已自动保存';
      }

      // Persist immediately so refreshing the page never loses the opened file
      await persistCurrentDraftNow();
      if (welcomeVisible) {
        setViewMode('mindmap');
      }
      hideWelcome();
      syncWindowTitle(false);
      showToast(`已导入 ${file.name}`);
    } catch (err) {
      showToast(`导入失败：${err instanceof Error ? err.message : String(err)}`, 'error', 3200);
    }
  };

  const createNewDocumentWithTree = (tree: MindmapTreeData, toastMessage: string) => {
    flushPendingEdits();
    currentFilePath = null;
    suppressAutoSave = true;
    try {
      doc.replaceTree(tree, true);
    } finally {
      suppressAutoSave = false;
    }
    syncHistoryButtons();
    saveStatusEl.textContent = '已自动保存';
    void persistCurrentDraftNow();
    if (welcomeVisible) {
      setViewMode('mindmap');
    }
    hideWelcome();
    if (viewMode === 'mindmap') {
      engine.fitView(false);
      engine.selectNode(doc.getTree().rootId, false);
    }
    syncWindowTitle(false);
    showToast(toastMessage);
  };

  const newDocument = () => {
    createNewDocumentWithTree(createBlankMindmapTree(), '已新建空白思维导图');
  };

  const openAnyDocument = async (): Promise<void> => {
    const opened = await host.openFile({
      accept: '.mindmap,.json,.xmind,.mm,.xml,.md,.markdown,.txt',
      filters: [
        {
          name: '思维导图文件',
          extensions: ['mindmap', 'json', 'xmind', 'mm', 'md', 'markdown'],
        },
      ],
    });
    if (!opened) return;
    await importOpenedFile(opened);
  };

  const openFilePath = async (path: string): Promise<void> => {
    if (!host.readFileAtPath) return;
    const opened = await host.readFileAtPath(path);
    if (!opened) return;
    await importOpenedFile(opened);
  };

  const saveDocumentWithPath = async (forceSaveAs: boolean): Promise<boolean> => {
    flushPendingEdits();
    const rootTitle = (doc.getNode(doc.getTree().rootId)?.text?.trim() || 'mindmap')
      .replace(/[\\/:*?"<>|\n]/g, '_')
      .slice(0, 48);
    const activeTheme = engine.getTheme();
    const json = exportDocumentEnvelope(doc.getTree(), {
      title: rootTitle,
      theme: activeTheme.name,
      colorMode: currentColorMode,
      solidAccent: activeTheme.name === SOLID_THEME_NAME ? currentSolidAccent : undefined,
      layoutMode: engine.getLayoutMode(),
      edgeStyle: engine.getEdgeStyle(),
      edgeProfile: engine.getEdgeProfile(),
    });

    if (host.saveTextAtPath) {
      const savedPath = await host.saveTextAtPath(
        `${rootTitle}.mindmap.json`,
        json,
        forceSaveAs ? null : currentFilePath,
        [{ name: 'RayMind 文件', extensions: ['mindmap', 'json'] }]
      );
      if (!savedPath) return false;
      currentFilePath = savedPath;
      saveStatusEl.textContent = '已保存';
      syncWindowTitle(false);
      showToast('已保存到本地文件');
      return true;
    }

    const ok = await host.saveTextFile(
      `${rootTitle}.mindmap.json`,
      json,
      'application/json;charset=utf-8'
    );
    if (ok) {
      syncWindowTitle(false);
      showToast('已下载 Mindmap JSON');
    }
    return ok;
  };

  const saveCurrentFile = () => saveDocumentWithPath(false);
  const saveAsFile = () => saveDocumentWithPath(true);

  const openImport = async (format: ImportFormat): Promise<void> => {
    const cfg = IMPORT_CONFIG[format];
    const opened = await host.openFile(cfg);
    if (!opened) return;
    await importOpenedFile(opened, format);
  };

  const exportFile = async (format: ExportFormat): Promise<void> => {
    flushPendingEdits();
    const rootTitle = (doc.getNode(doc.getTree().rootId)?.text?.trim() || 'mindmap')
      .replace(/[\\/:*?"<>|\n]/g, '_')
      .slice(0, 48);

    try {
      if (format === 'svg') {
        const svg = exportToSvg(
          engine.getLayout(),
          engine.getTheme(),
          48,
          engine.getEdgeStyle(),
          engine.getEdgeProfile()
        );
        const ok = await host.saveTextFile(`${rootTitle}.svg`, svg, 'image/svg+xml;charset=utf-8', [
          { name: 'SVG Image', extensions: ['svg'] },
        ]);
        if (ok) showToast('已导出矢量 SVG');
      } else if (format === 'png') {
        const bytes = await engine.exportPngBytes(2);
        const ok = await host.saveBinaryFile(`${rootTitle}-2x.png`, bytes, 'image/png', [
          { name: 'PNG Image', extensions: ['png'] },
        ]);
        if (ok) showToast('已导出 2x 高清 PNG');
      } else if (format === 'md') {
        const md = exportToMarkdown(doc.getTree());
        const ok = await host.saveTextFile(`${rootTitle}.md`, md, 'text/markdown;charset=utf-8', [
          { name: 'Markdown', extensions: ['md'] },
        ]);
        if (ok) showToast('已导出 Markdown 大纲');
      } else if (format === 'json') {
        const activeTheme = engine.getTheme();
        const json = exportDocumentEnvelope(doc.getTree(), {
          title: rootTitle,
          theme: activeTheme.name,
          colorMode: currentColorMode,
          solidAccent: activeTheme.name === SOLID_THEME_NAME ? currentSolidAccent : undefined,
          layoutMode: engine.getLayoutMode(),
          edgeStyle: engine.getEdgeStyle(),
          edgeProfile: engine.getEdgeProfile(),
        });
        const ok = await host.saveTextFile(
          `${rootTitle}.mindmap.json`,
          json,
          'application/json;charset=utf-8',
          [{ name: 'Mindmap JSON', extensions: ['json', 'mindmap'] }]
        );
        if (ok) showToast('已导出 Mindmap JSON');
      }
    } catch (err) {
      showToast(`导出失败：${err instanceof Error ? err.message : String(err)}`, 'error', 3200);
    }
  };

  // Toolbar & bottom-left vertical rail bindings
  btnModeMindmap.addEventListener('click', () => {
    setViewMode('mindmap');
    btnModeMindmap.blur();
  });
  btnModeOutline.addEventListener('click', () => {
    setViewMode('outline');
    btnModeOutline.blur();
  });
  btnUndo.addEventListener('click', () => {
    flushPendingEdits();
    doc.undo();
    btnUndo.blur();
    if (viewMode === 'mindmap') {
      engine.container.focus({ preventScroll: true });
    }
  });
  btnRedo.addEventListener('click', () => {
    flushPendingEdits();
    doc.redo();
    btnRedo.blur();
    if (viewMode === 'mindmap') {
      engine.container.focus({ preventScroll: true });
    }
  });
  btnToggleGrid.addEventListener('click', () => {
    if (viewMode === 'outline') return;
    toggleGrid();
    btnToggleGrid.blur();
    engine.container.focus({ preventScroll: true });
  });
  engine.on('gridVisibilityChange', ({ visible }) => {
    syncGridButtonUI(visible);
    if (viewMode === 'outline') {
      btnToggleGrid.title = '网格点（仅脑图模式可用）';
    }
    host.setPreference(SHOW_GRID_PREF_KEY, String(visible));
  });

  for (const btn of layoutOptionBtns) {
    btn.addEventListener('click', () => {
      const mode = btn.dataset.layoutMode as LayoutMode | undefined;
      if (mode) setLayoutMode(mode);
    });
  }

  for (const btn of edgeStyleOptionBtns) {
    btn.addEventListener('click', () => {
      const style = btn.dataset.edgeStyle as EdgeStyle | undefined;
      if (style) setEdgeStyle(style);
    });
  }

  for (const btn of edgeProfileOptionBtns) {
    btn.addEventListener('click', () => {
      const profile = btn.dataset.edgeProfile as EdgeProfile | undefined;
      if (profile) setEdgeProfile(profile);
    });
  }

  // Right-click context menu (auto-suppresses floating bubble while menu is open)
  const contextMenu = new ContextMenuController(engine, doc, {
    onToggleOutline: () => toggleOutline(),
    onOpenPopoverPanel: (panel) => nodePopover.openSubPanel(panel),
    onVisibilityChange: (open) => {
      contextMenuOpen = open;
      nodePopover.setSuppressed(welcomeVisible || viewMode === 'outline' || contextMenuOpen);
    },
  });

  // Pan mode toggle (active = pan-only mode, inactive = select mode)
  const syncPanModeButton = (mode: CanvasDragMode) => {
    const isPan = mode === 'pan';
    btnModePan.classList.toggle('active', isPan);
    btnModePan.setAttribute('aria-pressed', String(isPan));
    btnModePan.title = isPan
      ? '平移模式已开启（仅可平移）· 点击或按 Space 切回选择模式'
      : '平移模式 (H) · 选中后仅可平移，选择模式下按住 Space+拖拽也可临时平移';
  };
  syncPanModeButton(engine.getDragMode());
  btnModePan.addEventListener('click', () => {
    if (viewMode === 'outline') return;
    const next: CanvasDragMode = engine.getDragMode() === 'pan' ? 'select' : 'pan';
    engine.setDragMode(next);
    btnModePan.blur();
    engine.container.focus({ preventScroll: true });
  });
  engine.on('dragModeChange', ({ mode }) => syncPanModeButton(mode));

  // Zoom controls
  btnZoomIn.addEventListener('click', () => {
    if (viewMode === 'outline') return;
    engine.setZoom(engine.camera.zoom * 1.2, true);
    btnZoomIn.blur();
  });
  btnZoomOut.addEventListener('click', () => {
    if (viewMode === 'outline') return;
    engine.setZoom(engine.camera.zoom / 1.2, true);
    btnZoomOut.blur();
  });
  btnZoomReset.addEventListener('click', () => {
    if (viewMode === 'outline') return;
    engine.setZoom(1, true);
    btnZoomReset.blur();
    engine.container.focus({ preventScroll: true });
  });
  btnFitView.addEventListener('click', () => {
    if (viewMode === 'outline') return;
    engine.fitView(true);
    btnFitView.blur();
  });

  btnToggleMinimap.addEventListener('click', () => {
    if (viewMode === 'outline') return;
    toggleMinimap();
    btnToggleMinimap.blur();
    engine.container.focus({ preventScroll: true });
  });

  const showWelcome = () => {
    flushPendingEdits();
    welcomeVisible = true;
    setSessionView('welcome');
    closeMenus();
    contextMenu.close();
    syncWelcomeResumeCard();
    welcomeScreen.classList.remove('hidden');
    container.classList.add('welcome-active');
    engine.setInputSuspended(true);
    nodePopover.setSuppressed(true);
    syncMinimapVisibility();
    syncWindowTitle(dirty);
  };

  const hideWelcome = () => {
    setSessionView('editor');
    if (!welcomeVisible) return;
    const firstEnter = !hasEnteredEditor;
    welcomeVisible = false;
    hasEnteredEditor = true;
    welcomeScreen.classList.add('hidden');
    welcomeScreen.classList.remove('drag-over');
    container.classList.remove('welcome-active');
    const isMindmap = viewMode === 'mindmap';
    engine.setInputSuspended(!isMindmap);
    nodePopover.setSuppressed(!isMindmap || contextMenuOpen);
    syncMinimapVisibility();
    syncWindowTitle(dirty);

    const expandResult = host.setWindowMode?.('editor');
    const refitAfterEnter = () => {
      if (firstEnter) {
        engine.fitView(false);
      }
      if (viewMode === 'mindmap') {
        engine.container.focus({ preventScroll: true });
      }
    };

    if (expandResult && typeof (expandResult as Promise<void>).then === 'function') {
      void (expandResult as Promise<void>).finally(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(refitAfterEnter);
        });
      });
    } else {
      refitAfterEnter();
    }
  };

  // Fresh app launch (new tab / desktop launch) opens the Welcome Screen;
  // refreshing while already inside the editor restores the active document directly.
  const shouldStartInEditor = Boolean(saved) && getSessionView() === 'editor';
  if (shouldStartInEditor) {
    welcomeVisible = false;
    hasEnteredEditor = true;
    welcomeScreen.classList.add('hidden');
    container.classList.remove('welcome-active');
    engine.setInputSuspended(false);
    nodePopover.setSuppressed(false);
    syncMinimapVisibility();
    syncWindowTitle(false);
    const expandResult = host.setWindowMode?.('editor');
    if (expandResult && typeof (expandResult as Promise<void>).then === 'function') {
      void (expandResult as Promise<void>).finally(() => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => engine.fitView(false));
        });
      });
    } else {
      engine.fitView(false);
    }
  } else {
    container.classList.add('welcome-active');
    engine.setInputSuspended(true);
    nodePopover.setSuppressed(true);
    syncMinimapVisibility();
    syncWelcomeResumeCard();
    syncWindowTitle(false);
    void host.setWindowMode?.('welcome');
  }

  const handleFlushBeforeUnload = () => {
    if (hasPendingAutoSave) {
      void persistCurrentDraftNow();
    }
  };
  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden' && hasPendingAutoSave) {
      void persistCurrentDraftNow();
    }
  };
  window.addEventListener('pagehide', handleFlushBeforeUnload);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  btnWelcomeNew.addEventListener('click', () => {
    btnWelcomeNew.blur();
    newDocument();
  });

  btnWelcomeOpen.addEventListener('click', () => {
    btnWelcomeOpen.blur();
    void openAnyDocument();
  });

  welcomeTemplates.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-welcome-template]');
    if (!btn) return;
    const tplId = btn.dataset.welcomeTemplate as WelcomeTemplateId | undefined;
    if (!tplId) return;
    btn.blur();
    const { label, tree } = createWelcomeTemplateTree(tplId);
    createNewDocumentWithTree(tree, `已基于「${label}」模板创建导图`);
  });

  btnWelcomeResume.addEventListener('click', () => {
    btnWelcomeResume.blur();
    hideWelcome();
  });

  btnWelcomeColorMode.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleColorMode();
    btnWelcomeColorMode.blur();
  });

  btnDocMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !docMenu.classList.contains('open');
    closeMenus();
    if (open) setDocMenuOpen(true);
    btnDocMenu.blur();
  });

  docMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-doc-action]');
    if (!btn) return;
    const action = btn.dataset.docAction;
    closeMenus();
    if (action === 'new') {
      newDocument();
    } else if (action === 'open') {
      void openAnyDocument();
    } else if (action === 'save') {
      void saveCurrentFile();
    } else if (action === 'welcome') {
      showWelcome();
    }
  });
  docMenu.addEventListener('pointerdown', (e) => e.stopPropagation());

  btnThemeMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !themePopover.classList.contains('open');
    closeMenus();
    if (open) setThemePopoverOpen(true);
    btnThemeMenu.blur();
  });

  themePopover.addEventListener('click', (e) => {
    e.stopPropagation();
    const swatchBtn = (e.target as HTMLElement).closest<HTMLButtonElement>(
      'button[data-solid-accent]'
    );
    if (swatchBtn?.dataset.solidAccent) {
      setSolidAccent(swatchBtn.dataset.solidAccent);
      swatchBtn.blur();
      return;
    }

    const themeBtn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-theme]');
    if (!themeBtn || !themeBtn.dataset.theme) return;
    setTheme(themeBtn.dataset.theme);
    themeBtn.blur();
  });
  themePopover.addEventListener('pointerdown', (e) => e.stopPropagation());

  btnToggleColorMode.addEventListener('click', (e) => {
    e.stopPropagation();
    toggleColorMode();
    btnToggleColorMode.blur();
    if (
      viewMode === 'mindmap' &&
      !themePopover.classList.contains('open') &&
      !structurePopover.classList.contains('open')
    ) {
      engine.container.focus({ preventScroll: true });
    }
  });

  btnStructureMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    if (viewMode === 'outline') return;
    const open = !structurePopover.classList.contains('open');
    closeMenus();
    if (open) setStructurePopoverOpen(true);
    btnStructureMenu.blur();
  });

  structurePopover.addEventListener('click', (e) => e.stopPropagation());
  structurePopover.addEventListener('pointerdown', (e) => e.stopPropagation());

  btnInfoMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !infoPopover.classList.contains('open');
    closeMenus();
    if (open) setInfoPopoverOpen(true);
    btnInfoMenu.blur();
  });
  infoPopover.addEventListener('click', (e) => e.stopPropagation());
  infoPopover.addEventListener('pointerdown', (e) => e.stopPropagation());

  btnImportMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !importMenu.classList.contains('open');
    closeMenus();
    if (open) setImportMenuOpen(true);
    btnImportMenu.blur();
  });

  btnExportMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !exportMenu.classList.contains('open');
    closeMenus();
    if (open) setExportMenuOpen(true);
    btnExportMenu.blur();
  });

  const handleWindowClick = () => closeMenus();
  const handleWindowPointerDown = (e: PointerEvent) => {
    const target = e.target as Node;
    if (!topbar.contains(target)) {
      closeMenus();
    }
  };
  const handleWindowKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (welcomeVisible && hasEnteredEditor) {
        hideWelcome();
        return;
      }
      if (!shortcutsModal.classList.contains('hidden')) {
        shortcutsModal.classList.add('hidden');
        return;
      }
      closeMenus();
      return;
    }

    const mod = e.metaKey || e.ctrlKey;
    if (!mod) return;

    if (!welcomeVisible && !host.capabilities.hasNativeMenuBar && e.key === '\\') {
      e.preventDefault();
      toggleOutline();
      return;
    }

    // Support Undo/Redo in Outline mode even when focus isn't inside an input
    if (
      !e.defaultPrevented &&
      !welcomeVisible &&
      viewMode === 'outline' &&
      !host.capabilities.hasNativeMenuBar
    ) {
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        flushPendingEdits();
        if (e.shiftKey) doc.redo();
        else doc.undo();
        return;
      }
      if (key === 'y') {
        e.preventDefault();
        flushPendingEdits();
        doc.redo();
        return;
      }
    }

    if (welcomeVisible && !host.capabilities.hasNativeMenuBar) {
      if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void openAnyDocument();
      }
    }
  };
  window.addEventListener('click', handleWindowClick);
  window.addEventListener('pointerdown', handleWindowPointerDown);
  window.addEventListener('keydown', handleWindowKeyDown);

  importMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-import]');
    if (!btn) return;
    const format = btn.dataset.import as ImportFormat;
    closeMenus();
    void openImport(format);
  });

  exportMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-export]');
    if (!btn) return;
    const format = btn.dataset.export as ExportFormat;
    closeMenus();
    void exportFile(format);
  });

  // Drag-and-drop file import onto both Welcome Screen and Canvas (Web & Desktop fallback)
  let dragDepth = 0;
  const handleDragEnter = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    e.preventDefault();
    dragDepth++;
    if (welcomeVisible) {
      welcomeScreen.classList.add('drag-over');
    }
  };
  const handleDragOver = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
    }
  };
  const handleDragLeave = (e: DragEvent) => {
    if (!e.dataTransfer?.types.includes('Files')) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) {
      welcomeScreen.classList.remove('drag-over');
    }
  };
  const handleDrop = (e: DragEvent) => {
    dragDepth = 0;
    welcomeScreen.classList.remove('drag-over');
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    e.preventDefault();
    void importOpenedFile({
      name: file.name,
      text: () => file.text(),
      bytes: async () => new Uint8Array(await file.arrayBuffer()),
    });
  };
  container.addEventListener('dragenter', handleDragEnter);
  container.addEventListener('dragover', handleDragOver);
  container.addEventListener('dragleave', handleDragLeave);
  container.addEventListener('drop', handleDrop);

  // Shortcuts modal
  btnShortcuts.addEventListener('click', (e) => {
    e.stopPropagation();
    closeMenus();
    shortcutsModal.classList.remove('hidden');
    btnShortcuts.blur();
  });
  btnCloseShortcuts.addEventListener('click', () => shortcutsModal.classList.add('hidden'));
  shortcutsModal.addEventListener('click', (e) => {
    if (e.target === shortcutsModal) shortcutsModal.classList.add('hidden');
  });

  // Reveal the fully styled UI + first rendered canvas frame atomically (zero FOUC / zero jump)
  container.classList.remove('app-booting');
  if (shouldStartInEditor) {
    engine.container.focus({ preventScroll: true });
  }

  return {
    engine,
    doc,
    host,
    setTheme,
    setSolidAccent,
    setColorMode,
    toggleColorMode,
    setLayoutMode,
    setEdgeStyle,
    setEdgeProfile,
    setShowGrid,
    toggleGrid,
    setShowMinimap,
    toggleMinimap,
    setViewMode,
    getViewMode: () => viewMode,
    toggleOutline,
    isWelcomeVisible: () => welcomeVisible,
    flushPendingEdits,
    showWelcome,
    newDocument,
    openAnyDocument,
    openFilePath,
    saveCurrentFile,
    saveAsFile,
    isDirty: () => dirty,
    openImport,
    importOpenedFile,
    exportFile,
    destroy: () => {
      unsubscribeDoc();
      window.removeEventListener('click', handleWindowClick);
      window.removeEventListener('pointerdown', handleWindowPointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown);
      window.removeEventListener('pagehide', handleFlushBeforeUnload);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      container.removeEventListener('dragenter', handleDragEnter);
      container.removeEventListener('dragover', handleDragOver);
      container.removeEventListener('dragleave', handleDragLeave);
      container.removeEventListener('drop', handleDrop);
      outline.destroy();
      minimap.destroy();
      nodePopover.destroy();
      contextMenu.destroy();
      engine.destroy();
    },
  };
}
