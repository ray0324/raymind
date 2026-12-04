import {
  MindmapEngine,
  type CanvasDragMode,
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
import { getThemeByName, type MindmapTheme } from '@mindmap/theme';
import { ContextMenuController } from './context-menu';
import { MinimapController } from './minimap';
import { NodePopoverController } from './node-popover';
import { OutlineViewController } from './outline-view';
import { createFeishuArchitectureSample, generateStressTree } from './sample-data';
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
  setTheme(themeName: string): void;
  setLayoutMode(mode: LayoutMode): void;
  setEdgeStyle(style: EdgeStyle): void;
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

const DEFAULT_DOC_STORAGE_KEY = 'default-feishu-mindmap';
const THEME_PREF_KEY = 'mindmap-studio-theme';
const EDGE_STYLE_PREF_KEY = 'mindmap-studio-edge-style';
const DRAG_MODE_PREF_KEY = 'mindmap-studio-drag-mode';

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

  // Apply persisted theme synchronously BEFORE async storage load to eliminate reload flash
  const savedThemeName = host.getPreference(THEME_PREF_KEY) ?? 'feishu-light';
  const initialTheme = getThemeByName(savedThemeName);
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
  const selectTheme = q<HTMLSelectElement>('#select-theme');
  const selectLayout = q<HTMLSelectElement>('#select-layout');
  const selectEdgeStyle = q<HTMLSelectElement>('#select-edge-style');
  const selectPreset = q<HTMLSelectElement>('#select-preset');
  const saveStatusEl = q<HTMLElement>('#save-status');
  const btnUndo = q<HTMLButtonElement>('#btn-undo');
  const btnRedo = q<HTMLButtonElement>('#btn-redo');
  const btnToggleOutline = q<HTMLElement>('#btn-toggle-outline');
  const btnCloseOutline = q<HTMLElement>('#btn-close-outline');
  const btnModePan = q<HTMLElement>('#btn-mode-pan');
  const btnModeSelect = q<HTMLElement>('#btn-mode-select');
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

  selectTheme.value = initialTheme.name;

  const saved = await host.loadDocument(docStorageKey);
  const initialTree = saved?.tree ?? createFeishuArchitectureSample();

  const savedDragMode: CanvasDragMode =
    host.getPreference(DRAG_MODE_PREF_KEY) === 'select' ? 'select' : 'pan';
  const savedEdgeStyle: EdgeStyle =
    host.getPreference(EDGE_STYLE_PREF_KEY) === 'orthogonal' ? 'orthogonal' : 'curve';

  selectEdgeStyle.value = savedEdgeStyle;

  const doc = new MindmapDocument(initialTree);
  const engine = new MindmapEngine({
    container: canvasContainer,
    document: doc,
    theme: initialTheme,
    layoutMode: 'mindmap',
    edgeStyle: savedEdgeStyle,
    dragMode: savedDragMode,
    clipboard: host.clipboard,
  });

  new MinimapController(minimapCanvas, engine);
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
  const setTheme = (themeName: string) => {
    const nextTheme = getThemeByName(themeName);
    selectTheme.value = nextTheme.name;
    applyUiThemeMode(nextTheme);
    engine.setTheme(nextTheme);
    host.setPreference(THEME_PREF_KEY, nextTheme.name);
  };

  const setLayoutMode = (mode: LayoutMode) => {
    selectLayout.value = mode;
    engine.setLayoutMode(mode);
    engine.fitView(true);
  };

  const setEdgeStyle = (style: EdgeStyle) => {
    selectEdgeStyle.value = style;
    engine.setEdgeStyle(style);
    host.setPreference(EDGE_STYLE_PREF_KEY, style);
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
        if (meta?.theme) setTheme(meta.theme);
        if (meta?.layoutMode) setLayoutMode(meta.layoutMode);
        if (meta?.edgeStyle) setEdgeStyle(meta.edgeStyle);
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
    const json = exportDocumentEnvelope(doc.getTree(), {
      title: rootTitle,
      theme: engine.getTheme().name,
      layoutMode: engine.getLayoutMode(),
      edgeStyle: engine.getEdgeStyle(),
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
        const svg = exportToSvg(engine.getLayout(), engine.getTheme(), 48, engine.getEdgeStyle());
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
        const json = exportDocumentEnvelope(doc.getTree(), {
          title: rootTitle,
          theme: engine.getTheme().name,
          layoutMode: engine.getLayoutMode(),
          edgeStyle: engine.getEdgeStyle(),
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

  // Toolbar bindings
  btnUndo.addEventListener('click', () => doc.undo());
  btnRedo.addEventListener('click', () => doc.redo());
  selectTheme.addEventListener('change', () => setTheme(selectTheme.value));
  selectLayout.addEventListener('change', () => setLayoutMode(selectLayout.value as LayoutMode));
  selectEdgeStyle.addEventListener('change', () => setEdgeStyle(selectEdgeStyle.value as EdgeStyle));

  selectPreset.addEventListener('change', () => {
    const val = selectPreset.value;
    if (val === 'sample') {
      doc.replaceTree(createFeishuArchitectureSample(), true);
    } else {
      doc.replaceTree(generateStressTree(Number(val)), true);
    }
    syncHistoryButtons();
  });

  btnToggleOutline.addEventListener('click', () => toggleOutline());
  btnCloseOutline.addEventListener('click', () => toggleOutline(false));

  // Right-click context menu (auto-suppresses floating bubble while menu is open)
  new ContextMenuController(engine, doc, {
    onToggleOutline: () => toggleOutline(),
    onOpenPopoverPanel: (panel) => nodePopover.openSubPanel(panel),
    onVisibilityChange: (open) => nodePopover.setSuppressed(open),
  });

  // Drag mode toggle (Pan vs Select)
  const syncDragModeButtons = (mode: CanvasDragMode) => {
    btnModePan.classList.toggle('active', mode === 'pan');
    btnModeSelect.classList.toggle('active', mode === 'select');
    host.setPreference(DRAG_MODE_PREF_KEY, mode);
  };
  syncDragModeButtons(engine.getDragMode());
  btnModePan.addEventListener('click', () => engine.setDragMode('pan'));
  btnModeSelect.addEventListener('click', () => engine.setDragMode('select'));
  engine.on('dragModeChange', ({ mode }) => syncDragModeButtons(mode));

  // Zoom controls
  btnZoomIn.addEventListener('click', () => engine.setZoom(engine.camera.zoom * 1.2, true));
  btnZoomOut.addEventListener('click', () => engine.setZoom(engine.camera.zoom / 1.2, true));
  btnFitView.addEventListener('click', () => engine.fitView(true));

  // Dropdown menus
  const closeMenus = () => {
    importMenu.classList.remove('open');
    exportMenu.classList.remove('open');
  };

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
  window.addEventListener('click', handleWindowClick);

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
    setLayoutMode,
    setEdgeStyle,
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
      container.removeEventListener('dragover', handleDragOver);
      container.removeEventListener('drop', handleDrop);
      engine.destroy();
    },
  };
}
