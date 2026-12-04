import {
  MindmapEngine,
  type CanvasDragMode,
  type EdgeStyle,
  type LayoutMode,
} from '@mindmap/core';
import {
  MindmapDocument,
  MindmapStorage,
  exportToJson,
  exportToMarkdown,
  exportToSvg,
  importFromFreemind,
  importFromJson,
  importFromMarkdown,
  importFromXmind,
} from '@mindmap/store';
import { getThemeByName, type MindmapTheme } from '@mindmap/theme';
import { ContextMenuController } from './context-menu';
import { MinimapController } from './minimap';
import { NodePopoverController } from './node-popover';
import { OutlineViewController } from './outline-view';
import { createFeishuArchitectureSample, generateStressTree } from './sample-data';
import { showToast } from './toast';

const DOC_STORAGE_KEY = 'default-feishu-mindmap';
const THEME_STORAGE_KEY = 'mindmap-studio-theme';
const EDGE_STYLE_STORAGE_KEY = 'mindmap-studio-edge-style';
const DRAG_MODE_STORAGE_KEY = 'mindmap-studio-drag-mode';

function applyUiThemeMode(theme: MindmapTheme): void {
  document.documentElement.dataset.theme = theme.isDark ? 'dark' : 'light';
  document.documentElement.style.setProperty('--bg-canvas', theme.canvas.background);
  document.documentElement.style.background = theme.canvas.background;
}

function downloadTextFile(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadDataUrl(filename: string, dataUrl: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

async function bootstrap(): Promise<void> {
  const canvasContainer = document.getElementById('canvas-container')!;
  const minimapCanvas = document.getElementById('minimap-canvas') as HTMLCanvasElement;
  const outlinePanel = document.getElementById('outline-panel')!;
  const outlineBody = document.getElementById('outline-body')!;
  const selectTheme = document.getElementById('select-theme') as HTMLSelectElement;

  // Apply persisted theme synchronously BEFORE async IndexedDB load to eliminate reload flash
  const savedThemeName = localStorage.getItem(THEME_STORAGE_KEY) ?? 'feishu-light';
  const initialTheme = getThemeByName(savedThemeName);
  applyUiThemeMode(initialTheme);
  selectTheme.value = initialTheme.name;

  const storage = new MindmapStorage();
  const saved = await storage.load(DOC_STORAGE_KEY);
  const initialTree = saved?.tree ?? createFeishuArchitectureSample();

  const savedDragMode: CanvasDragMode =
    localStorage.getItem(DRAG_MODE_STORAGE_KEY) === 'select' ? 'select' : 'pan';
  const savedEdgeStyle: EdgeStyle =
    localStorage.getItem(EDGE_STYLE_STORAGE_KEY) === 'orthogonal' ? 'orthogonal' : 'curve';

  const doc = new MindmapDocument(initialTree);
  const engine = new MindmapEngine({
    container: canvasContainer,
    document: doc,
    theme: initialTheme,
    layoutMode: 'mindmap',
    edgeStyle: savedEdgeStyle,
    dragMode: savedDragMode,
  });

  new MinimapController(minimapCanvas, engine);
  const outline = new OutlineViewController(outlinePanel, outlineBody, doc, engine);
  const nodePopover = new NodePopoverController(engine, doc);

  // Elements
  const saveStatusEl = document.getElementById('save-status')!;
  const btnUndo = document.getElementById('btn-undo') as HTMLButtonElement;
  const btnRedo = document.getElementById('btn-redo') as HTMLButtonElement;
  const selectLayout = document.getElementById('select-layout') as HTMLSelectElement;
  const selectEdgeStyle = document.getElementById('select-edge-style') as HTMLSelectElement;
  const selectPreset = document.getElementById('select-preset') as HTMLSelectElement;
  selectEdgeStyle.value = savedEdgeStyle;
  const btnToggleOutline = document.getElementById('btn-toggle-outline')!;
  const btnCloseOutline = document.getElementById('btn-close-outline')!;
  const btnModePan = document.getElementById('btn-mode-pan')!;
  const btnModeSelect = document.getElementById('btn-mode-select')!;
  const btnZoomIn = document.getElementById('btn-zoom-in')!;
  const btnZoomOut = document.getElementById('btn-zoom-out')!;
  const btnFitView = document.getElementById('btn-fit-view')!;
  const zoomLabel = document.getElementById('zoom-label')!;
  const btnShortcuts = document.getElementById('btn-shortcuts')!;
  const btnCloseShortcuts = document.getElementById('btn-close-shortcuts')!;
  const shortcutsModal = document.getElementById('shortcuts-modal')!;
  const fileInput = document.getElementById('file-input') as HTMLInputElement;

  const hudFps = document.getElementById('hud-fps')!;
  const hudTotal = document.getElementById('hud-total')!;
  const hudVisible = document.getElementById('hud-visible')!;
  const hudDraws = document.getElementById('hud-draws')!;
  const hudRenderMs = document.getElementById('hud-render-ms')!;
  const hudLayoutMs = document.getElementById('hud-layout-ms')!;

  const syncHistoryButtons = () => {
    btnUndo.disabled = !doc.canUndo();
    btnRedo.disabled = !doc.canRedo();
  };
  syncHistoryButtons();

  // Persist changes to IndexedDB automatically (skip giant > 2000 stress trees so reload stays snappy)
  doc.subscribe(() => {
    syncHistoryButtons();
    const count = Object.keys(doc.getTree().nodes).length;
    if (count <= 2000) {
      saveStatusEl.textContent = '保存中...';
      storage.scheduleSave(DOC_STORAGE_KEY, 'Mindmap Studio', () => doc.getTree(), 450, () => {
        saveStatusEl.textContent = '已自动保存';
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

  // Toolbar actions
  btnUndo.addEventListener('click', () => doc.undo());
  btnRedo.addEventListener('click', () => doc.redo());

  selectTheme.addEventListener('change', () => {
    const nextTheme = getThemeByName(selectTheme.value);
    applyUiThemeMode(nextTheme);
    engine.setTheme(nextTheme);
    localStorage.setItem(THEME_STORAGE_KEY, nextTheme.name);
  });

  selectLayout.addEventListener('change', () => {
    engine.setLayoutMode(selectLayout.value as LayoutMode);
    engine.fitView(true);
  });

  selectEdgeStyle.addEventListener('change', () => {
    const nextStyle = selectEdgeStyle.value as EdgeStyle;
    engine.setEdgeStyle(nextStyle);
    localStorage.setItem(EDGE_STYLE_STORAGE_KEY, nextStyle);
  });

  selectPreset.addEventListener('change', () => {
    const val = selectPreset.value;
    if (val === 'sample') {
      doc.replaceTree(createFeishuArchitectureSample(), true);
    } else {
      const count = Number(val);
      doc.replaceTree(generateStressTree(count), true);
    }
    syncHistoryButtons();
  });

  // Outline toggle (overlay drawer — never resizes canvas!)
  const setOutlineOpen = (open: boolean) => {
    outline.setVisible(open);
    btnToggleOutline.classList.toggle('active', open);
    document.body.classList.toggle('outline-open', open);
  };
  btnToggleOutline.addEventListener('click', () => setOutlineOpen(!outline.getVisible()));
  btnCloseOutline.addEventListener('click', () => setOutlineOpen(false));

  // Right-click context menu (auto-suppresses floating bubble while menu is open)
  new ContextMenuController(engine, doc, {
    onToggleOutline: () => setOutlineOpen(!outline.getVisible()),
    onOpenPopoverPanel: (panel) => nodePopover.openSubPanel(panel),
    onVisibilityChange: (open) => nodePopover.setSuppressed(open),
  });

  // Drag mode toggle (Pan vs Marquee Select)
  const syncDragModeButtons = (mode: CanvasDragMode) => {
    btnModePan.classList.toggle('active', mode === 'pan');
    btnModeSelect.classList.toggle('active', mode === 'select');
    localStorage.setItem(DRAG_MODE_STORAGE_KEY, mode);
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
  const btnImportMenu = document.getElementById('btn-import-menu')!;
  const importMenu = document.getElementById('import-menu')!;
  const btnExportMenu = document.getElementById('btn-export-menu')!;
  const exportMenu = document.getElementById('export-menu')!;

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

  window.addEventListener('click', closeMenus);

  // Import handlers
  let pendingImportType: 'xmind' | 'mm' | 'md' | 'json' = 'md';
  importMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-import]');
    if (!btn) return;
    pendingImportType = btn.dataset.import as 'xmind' | 'mm' | 'md' | 'json';
    fileInput.accept =
      pendingImportType === 'xmind'
        ? '.xmind'
        : pendingImportType === 'mm'
          ? '.mm,.xml'
          : pendingImportType === 'md'
            ? '.md,.markdown,.txt'
            : '.json';
    fileInput.value = '';
    fileInput.click();
    closeMenus();
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    try {
      if (pendingImportType === 'xmind') {
        const buf = await file.arrayBuffer();
        const tree = importFromXmind(buf);
        doc.replaceTree(tree, false);
        showToast(`已导入 ${file.name}`);
      } else if (pendingImportType === 'mm') {
        const text = await file.text();
        const tree = importFromFreemind(text);
        doc.replaceTree(tree, false);
        showToast(`已导入 ${file.name}`);
      } else if (pendingImportType === 'md') {
        const text = await file.text();
        const tree = importFromMarkdown(text);
        doc.replaceTree(tree, false);
        showToast(`已导入 ${file.name}`);
      } else {
        const text = await file.text();
        const tree = importFromJson(text);
        doc.replaceTree(tree, false);
        showToast(`已导入 ${file.name}`);
      }
    } catch (err) {
      showToast(`导入失败：${err instanceof Error ? err.message : String(err)}`, 'error', 3200);
    }
  });

  // Export handlers
  exportMenu.addEventListener('click', (e) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-export]');
    if (!btn) return;
    const kind = btn.dataset.export;
    closeMenus();

    if (kind === 'svg') {
      const svg = exportToSvg(engine.getLayout(), engine.getTheme(), 48, engine.getEdgeStyle());
      downloadTextFile('mindmap.svg', svg, 'image/svg+xml;charset=utf-8');
      showToast('已导出矢量 SVG');
    } else if (kind === 'png') {
      const dataUrl = engine.exportPngDataUrl(2);
      downloadDataUrl('mindmap-2x.png', dataUrl);
      showToast('已导出 2x 高清 PNG');
    } else if (kind === 'md') {
      const md = exportToMarkdown(doc.getTree());
      downloadTextFile('mindmap.md', md, 'text/markdown;charset=utf-8');
      showToast('已导出 Markdown 大纲');
    } else if (kind === 'json') {
      const json = exportToJson(doc.getTree());
      downloadTextFile('mindmap.json', json, 'application/json;charset=utf-8');
      showToast('已导出 JSON 数据');
    }
  });

  // Shortcuts modal
  btnShortcuts.addEventListener('click', () => shortcutsModal.classList.remove('hidden'));
  btnCloseShortcuts.addEventListener('click', () => shortcutsModal.classList.add('hidden'));
  shortcutsModal.addEventListener('click', (e) => {
    if (e.target === shortcutsModal) shortcutsModal.classList.add('hidden');
  });

  // Reveal the fully styled UI + first rendered canvas frame atomically (zero FOUC / zero jump)
  document.getElementById('app')?.classList.remove('app-booting');

  // Expose debug handle on window for easy inspection
  (window as any).__mindmap = { engine, doc };
}

bootstrap();
