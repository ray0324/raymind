import {
  MindmapEngine,
  type CanvasDragMode,
  type EdgeProfile,
  type EdgeStyle,
  type LayoutMode,
} from '@mindmap/core';
import type { FileFilter, OpenedFileResult, PlatformHost } from '@mindmap/platform';
import {
  MindmapDocument,
  exportDocumentEnvelope,
  exportToMarkdown,
  exportToSvg,
  importDocumentEnvelope,
  importFromFreemind,
  importFromMarkdown,
  importFromXmind,
} from '@mindmap/store';
import {
  SOLID_THEME_NAME,
  getSolidAccentPreset,
  getThemeByName,
  normalizeThemeSelection,
  type ColorMode,
  type MindmapTheme,
} from '@mindmap/theme';
import { ContextMenuController } from './context-menu';
import { MinimapController } from './minimap';
import { NodePopoverController } from './node-popover';
import { OutlineViewController } from './outline-view';
import { createArchitectureSample, generateStressTree } from './sample-data';
import { createWorkbenchMarkup } from './template';
import { showToast } from './toast';

export type ImportFormat = 'xmind' | 'mm' | 'md' | 'json';
export type ExportFormat = 'svg' | 'png' | 'md' | 'json';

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
  toggleOutline(force?: boolean): void;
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
const THEME_PREF_KEY = 'mindmap-studio-theme';
const COLOR_MODE_PREF_KEY = 'mindmap-studio-color-mode';
const SOLID_ACCENT_PREF_KEY = 'mindmap-studio-solid-accent';
const EDGE_STYLE_PREF_KEY = 'mindmap-studio-edge-style';
const EDGE_PROFILE_PREF_KEY = 'mindmap-studio-edge-profile';
const SHOW_GRID_PREF_KEY = 'mindmap-studio-show-grid';

const COLOR_MODE_SVGS: Record<ColorMode, string> = {
  light:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.7 6.7 0 0 0 9.8 9.8Z" /></svg>',
  dark:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4" /><path d="M12 2v2.2" /><path d="M12 19.8V22" /><path d="m4.93 4.93 1.56 1.56" /><path d="m17.51 17.51 1.56 1.56" /><path d="M2 12h2.2" /><path d="M19.8 12H22" /><path d="m6.49 17.51-1.56 1.56" /><path d="m19.07 4.93-1.56 1.56" /></svg>',
};

const STRUCTURE_TRIGGER_SVGS: Record<LayoutMode, string> = {
  right:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14" /><path d="M8 12c3 0 4-6 10-6" /><path d="M8 12c3 0 4 6 10 6" /></svg>',
  mindmap:
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14" /><path d="M12 12c2 0 2.5-5.5 6.5-5.5" /><path d="M12 12c2 0 2.5 5.5 6.5 5.5" /><path d="M12 12c-2 0-2.5-5.5-6.5-5.5" /><path d="M12 12c-2 0-2.5 5.5-6.5 5.5" /></svg>',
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

function applyUiThemeMode(theme: MindmapTheme): void {
  document.documentElement.dataset.theme = theme.isDark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--bg-canvas', theme.canvas.background);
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

/**
 * Mounts the shared Mindmap Studio workbench inside `container` using the injected `PlatformHost`.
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
  container.innerHTML = createWorkbenchMarkup(host.capabilities.titleBarInsetLeft);

  const q = <T extends HTMLElement>(selector: string): T => {
    const el = container.querySelector<T>(selector);
    if (!el) throw new Error(`Workbench element missing: ${selector}`);
    return el;
  };

  const canvasContainer = q<HTMLElement>('#canvas-container');
  const minimapCanvas = q<HTMLCanvasElement>('#minimap-canvas');
  const outlinePanel = q<HTMLElement>('#outline-panel');
  const outlineBody = q<HTMLElement>('#outline-body');
  const btnPresetMenu = q<HTMLButtonElement>('#btn-preset-menu');
  const presetLabelEl = q<HTMLElement>('#preset-label');
  const presetMenu = q<HTMLElement>('#preset-menu');
  const presetOptionBtns = Array.from(
    presetMenu.querySelectorAll<HTMLButtonElement>('button[data-preset]')
  );
  const saveStatusEl = q<HTMLElement>('#save-status');
  const leftToolDock = q<HTMLElement>('#left-tool-dock');
  const btnUndo = q<HTMLButtonElement>('#btn-undo');
  const btnRedo = q<HTMLButtonElement>('#btn-redo');
  const btnStructureMenu = q<HTMLButtonElement>('#btn-structure-menu');
  const btnThemeMenu = q<HTMLButtonElement>('#btn-theme-menu');
  const themeRailDot = q<HTMLElement>('#theme-rail-dot');
  const btnToggleGrid = q<HTMLButtonElement>('#btn-toggle-grid');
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
  const btnToggleOutline = q<HTMLElement>('#btn-toggle-outline');
  const btnCloseOutline = q<HTMLElement>('#btn-close-outline');
  const btnModePan = q<HTMLButtonElement>('#btn-mode-pan');
  const btnZoomIn = q<HTMLElement>('#btn-zoom-in');
  const btnZoomOut = q<HTMLElement>('#btn-zoom-out');
  const btnFitView = q<HTMLElement>('#btn-fit-view');
  const zoomLabel = q<HTMLElement>('#zoom-label');
  const btnShortcuts = q<HTMLElement>('#btn-shortcuts');
  const btnCloseShortcuts = q<HTMLElement>('#btn-close-shortcuts');
  const shortcutsModal = q<HTMLElement>('#shortcuts-modal');
  const btnImportMenu = q<HTMLElement>('#btn-import-menu');
  const importMenu = q<HTMLElement>('#import-menu');
  const btnExportMenu = q<HTMLElement>('#btn-export-menu');
  const exportMenu = q<HTMLElement>('#export-menu');
  const hudFps = q<HTMLElement>('#hud-fps');
  const hudTotal = q<HTMLElement>('#hud-total');
  const hudVisible = q<HTMLElement>('#hud-visible');
  const hudDraws = q<HTMLElement>('#hud-draws');
  const hudRenderMs = q<HTMLElement>('#hud-render-ms');
  const hudLayoutMs = q<HTMLElement>('#hud-layout-ms');

  const syncColorModeUI = (mode: ColorMode) => {
    const isDark = mode === 'dark';
    colorModeIcon.innerHTML = COLOR_MODE_SVGS[mode];
    btnToggleColorMode.classList.toggle('active', isDark);
    btnToggleColorMode.setAttribute('aria-pressed', String(isDark));
    btnToggleColorMode.title = isDark ? '切换到浅色模式' : '切换到暗色模式';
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
  const initialTree = saved?.tree ?? createArchitectureSample();

  const savedEdgeStyle: EdgeStyle =
    host.getPreference(EDGE_STYLE_PREF_KEY) === 'orthogonal' ? 'orthogonal' : 'curve';
  const savedEdgeProfile: EdgeProfile =
    host.getPreference(EDGE_PROFILE_PREF_KEY) === 'tapered' ? 'tapered' : 'uniform';
  const savedShowGrid = host.getPreference(SHOW_GRID_PREF_KEY) !== 'false';

  const doc = new MindmapDocument(initialTree);
  const engine = new MindmapEngine({
    container: canvasContainer,
    document: doc,
    theme: initialTheme,
    layoutMode: 'mindmap',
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

  const minimap = new MinimapController(minimapCanvas, engine);
  const outline = new OutlineViewController(outlinePanel, outlineBody, doc, engine);
  const nodePopover = new NodePopoverController(engine, doc);

  let currentFilePath: string | null = null;
  let dirty = false;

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
    host.setWindowTitle(getDisplayTitle(), dirty);
  };
  syncWindowTitle(false);

  const syncHistoryButtons = () => {
    btnUndo.disabled = !doc.canUndo();
    btnRedo.disabled = !doc.canRedo();
  };
  syncHistoryButtons();

  // Persist changes via PlatformHost (skip giant > 2000 stress trees so reload stays snappy)
  doc.subscribe(() => {
    syncHistoryButtons();
    const count = Object.keys(doc.getTree().nodes).length;
    if (count <= 2000) {
      saveStatusEl.textContent = currentFilePath ? '未保存' : '保存中...';
      syncWindowTitle(true);
      const rootText = doc.getNode(doc.getTree().rootId)?.text?.trim() || 'Mindmap Studio';
      host.scheduleAutoSave(docStorageKey, rootText, () => doc.getTree(), 450, () => {
        if (!currentFilePath) {
          saveStatusEl.textContent = '已自动保存';
          syncWindowTitle(false);
        } else {
          saveStatusEl.textContent = '草稿已缓存 (⌘S 保存文件)';
        }
      });
    } else {
      saveStatusEl.textContent = '压测模式（不覆盖本地存档）';
    }
  });

  // Live telemetry & zoom label
  engine.on('viewportChange', ({ zoom }) => {
    zoomLabel.textContent = `${Math.round(zoom * 100)}%`;
  });

  engine.on('metrics', (m) => {
    hudFps.textContent = String(m.fps);
    hudTotal.textContent = m.totalNodes.toLocaleString();
    hudVisible.textContent = m.visibleNodes.toLocaleString();
    hudDraws.textContent = String(m.drawCalls);
    hudRenderMs.textContent = m.lastRenderMs.toFixed(1);
    hudLayoutMs.textContent = m.lastLayoutMs.toFixed(1);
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

  const toggleOutline = (force?: boolean) => {
    const open = force ?? !outline.getVisible();
    outline.setVisible(open);
    btnToggleOutline.classList.toggle('active', open);
    document.body.classList.toggle('outline-open', open);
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
      if (format === 'xmind') {
        const bytes = await file.bytes();
        const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
        const tree = importFromXmind(buf as ArrayBuffer);
        doc.replaceTree(tree, false);
      } else if (format === 'mm') {
        const text = await file.text();
        doc.replaceTree(importFromFreemind(text), false);
      } else if (format === 'md') {
        const text = await file.text();
        doc.replaceTree(importFromMarkdown(text), false);
      } else {
        const text = await file.text();
        const { tree, meta } = importDocumentEnvelope(text);
        doc.replaceTree(tree, false);
        if (meta?.theme || meta?.colorMode) {
          const norm = normalizeThemeSelection(
            meta.theme ?? currentThemeName,
            meta.colorMode ?? (meta.theme === 'xmind-dark' ? undefined : currentColorMode)
          );
          setTheme(norm.themeName, meta.solidAccent, norm.colorMode);
        } else if (meta?.solidAccent) {
          setSolidAccent(meta.solidAccent);
        }
        if (meta?.layoutMode) setLayoutMode(meta.layoutMode);
        if (meta?.edgeStyle) setEdgeStyle(meta.edgeStyle);
        if (meta?.edgeProfile) setEdgeProfile(meta.edgeProfile);
        if (file.path && host.capabilities.supportsNativeFileSave) {
          currentFilePath = file.path;
          saveStatusEl.textContent = '已打开本地文件';
          syncWindowTitle(false);
        }
      }
      if (format !== 'json') {
        currentFilePath = null;
        syncWindowTitle(false);
      }
      showToast(`已导入 ${file.name}`);
    } catch (err) {
      showToast(`导入失败：${err instanceof Error ? err.message : String(err)}`, 'error', 3200);
    }
  };

  const newDocument = () => {
    currentFilePath = null;
    doc.replaceTree(
      {
        rootId: 'root',
        nodes: {
          root: {
            id: 'root',
            parentId: null,
            text: '中心主题',
            children: [],
          },
        },
      },
      true
    );
    syncHistoryButtons();
    saveStatusEl.textContent = '新建导图';
    syncWindowTitle(false);
    showToast('已新建空白思维导图');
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
        [{ name: 'Mindmap Studio 文件', extensions: ['mindmap', 'json'] }]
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
  btnUndo.addEventListener('click', () => {
    doc.undo();
    btnUndo.blur();
    engine.container.focus({ preventScroll: true });
  });
  btnRedo.addEventListener('click', () => {
    doc.redo();
    btnRedo.blur();
    engine.container.focus({ preventScroll: true });
  });
  btnToggleGrid.addEventListener('click', () => {
    toggleGrid();
    btnToggleGrid.blur();
    engine.container.focus({ preventScroll: true });
  });
  engine.on('gridVisibilityChange', ({ visible }) => {
    syncGridButtonUI(visible);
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

  btnToggleOutline.addEventListener('click', () => toggleOutline());
  btnCloseOutline.addEventListener('click', () => toggleOutline(false));

  // Right-click context menu (auto-suppresses floating bubble while menu is open)
  const contextMenu = new ContextMenuController(engine, doc, {
    onToggleOutline: () => toggleOutline(),
    onOpenPopoverPanel: (panel) => nodePopover.openSubPanel(panel),
    onVisibilityChange: (open) => nodePopover.setSuppressed(open),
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
    const next: CanvasDragMode = engine.getDragMode() === 'pan' ? 'select' : 'pan';
    engine.setDragMode(next);
    btnModePan.blur();
    engine.container.focus({ preventScroll: true });
  });
  engine.on('dragModeChange', ({ mode }) => syncPanModeButton(mode));

  // Zoom controls
  btnZoomIn.addEventListener('click', () => engine.setZoom(engine.camera.zoom * 1.2, true));
  btnZoomOut.addEventListener('click', () => engine.setZoom(engine.camera.zoom / 1.2, true));
  btnFitView.addEventListener('click', () => engine.fitView(true));

  // Dropdown & left-rail popover menus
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

  const closeMenus = () => {
    presetMenu.classList.remove('open');
    btnPresetMenu.classList.remove('open');
    importMenu.classList.remove('open');
    exportMenu.classList.remove('open');
    setStructurePopoverOpen(false);
    setThemePopoverOpen(false);
  };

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
    if (!themePopover.classList.contains('open') && !structurePopover.classList.contains('open')) {
      engine.container.focus({ preventScroll: true });
    }
  });

  btnPresetMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !presetMenu.classList.contains('open');
    closeMenus();
    if (open) {
      presetMenu.classList.add('open');
      btnPresetMenu.classList.add('open');
    }
    btnPresetMenu.blur();
  });

  presetMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-preset]');
    if (!btn || !btn.dataset.preset) return;
    e.stopPropagation();
    const val = btn.dataset.preset;
    presetLabelEl.textContent = btn.textContent?.trim() || '架构演示';
    for (const item of presetOptionBtns) {
      item.classList.toggle('active', item === btn);
    }
    if (val === 'sample') {
      doc.replaceTree(createArchitectureSample(), true);
    } else {
      doc.replaceTree(generateStressTree(Number(val)), true);
    }
    syncHistoryButtons();
    closeMenus();
    engine.container.focus({ preventScroll: true });
  });

  btnStructureMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !structurePopover.classList.contains('open');
    closeMenus();
    if (open) setStructurePopoverOpen(true);
    btnStructureMenu.blur();
  });

  structurePopover.addEventListener('click', (e) => e.stopPropagation());
  structurePopover.addEventListener('pointerdown', (e) => e.stopPropagation());
  leftToolDock.addEventListener('pointerdown', (e) => e.stopPropagation());

  btnImportMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !importMenu.classList.contains('open');
    closeMenus();
    if (open) importMenu.classList.add('open');
  });

  btnExportMenu.addEventListener('click', (e) => {
    e.stopPropagation();
    const open = !exportMenu.classList.contains('open');
    closeMenus();
    if (open) exportMenu.classList.add('open');
  });

  const handleWindowClick = () => closeMenus();
  const handleWindowPointerDown = (e: PointerEvent) => {
    const target = e.target as Node;
    if (
      (structurePopover.classList.contains('open') || themePopover.classList.contains('open')) &&
      !leftToolDock.contains(target)
    ) {
      setStructurePopoverOpen(false);
      setThemePopoverOpen(false);
    }
    if (
      (presetMenu.classList.contains('open') ||
        importMenu.classList.contains('open') ||
        exportMenu.classList.contains('open')) &&
      !(e.target as HTMLElement | null)?.closest('.dropdown')
    ) {
      presetMenu.classList.remove('open');
      btnPresetMenu.classList.remove('open');
      importMenu.classList.remove('open');
      exportMenu.classList.remove('open');
    }
  };
  const handleWindowKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      closeMenus();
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

  // Drag-and-drop file import onto the canvas (Web & Desktop fallback)
  const handleDragOver = (e: DragEvent) => {
    if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault();
    }
  };
  const handleDrop = (e: DragEvent) => {
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    e.preventDefault();
    void importOpenedFile({
      name: file.name,
      text: () => file.text(),
      bytes: async () => new Uint8Array(await file.arrayBuffer()),
    });
  };
  container.addEventListener('dragover', handleDragOver);
  container.addEventListener('drop', handleDrop);

  // Shortcuts modal
  btnShortcuts.addEventListener('click', () => shortcutsModal.classList.remove('hidden'));
  btnCloseShortcuts.addEventListener('click', () => shortcutsModal.classList.add('hidden'));
  shortcutsModal.addEventListener('click', (e) => {
    if (e.target === shortcutsModal) shortcutsModal.classList.add('hidden');
  });

  // Reveal the fully styled UI + first rendered canvas frame atomically (zero FOUC / zero jump)
  container.classList.remove('app-booting');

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
    toggleOutline,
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
      window.removeEventListener('click', handleWindowClick);
      window.removeEventListener('pointerdown', handleWindowPointerDown);
      window.removeEventListener('keydown', handleWindowKeyDown);
      container.removeEventListener('dragover', handleDragOver);
      container.removeEventListener('drop', handleDrop);
      minimap.destroy();
      nodePopover.destroy();
      contextMenu.destroy();
      engine.destroy();
    },
  };
}
