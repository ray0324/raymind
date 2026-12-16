import { CLASSIC_THEME, type MindmapTheme } from '@raymind/theme';
import { Animator } from './animator';
import { Camera } from './camera';
import { EditorOverlay } from './editor-overlay';
import { LayoutEngine } from './layout';
import { ThreeLayerRenderer } from './renderer';
import { SpatialIndex } from './spatial-index';
import { TextMeasurer } from './text-measurer';
import type {
  BBox,
  CanvasDragMode,
  ClipboardAdapter,
  DragState,
  DropTarget,
  EdgeProfile,
  EdgeStyle,
  LayoutMode,
  LayoutNode,
  LayoutResult,
  MarqueeState,
  MindmapDocumentAdapter,
  NodeId,
  PerformanceMetrics,
  Point,
  Rect,
} from './types';

export interface MindmapEngineOptions {
  container: HTMLElement;
  document: MindmapDocumentAdapter;
  theme?: MindmapTheme;
  layoutMode?: LayoutMode;
  edgeStyle?: EdgeStyle;
  /** Global primary-trunk thickness profile ('uniform' or 'tapered'), applies across all themes */
  edgeProfile?: EdgeProfile;
  dragMode?: CanvasDragMode;
  /** Whether the shared background dot grid is visible (applies across all themes, defaults to true) */
  showGrid?: boolean;
  /** Optional host clipboard adapter (e.g. Tauri clipboard plugin on desktop) */
  clipboard?: ClipboardAdapter;
}

export interface ContextMenuEventPayload {
  kind: 'node' | 'canvas';
  nodeId: NodeId | null;
  selectedIds: NodeId[];
  clientX: number;
  clientY: number;
  world: Point;
}

export interface MindmapEngineEvents {
  selectionChange: { selectedIds: NodeId[] };
  viewportChange: { x: number; y: number; zoom: number; viewportBBox: BBox };
  layoutChange: { layout: LayoutResult };
  themeChange: { theme: MindmapTheme };
  edgeStyleChange: { style: EdgeStyle };
  edgeProfileChange: { profile: EdgeProfile };
  gridVisibilityChange: { visible: boolean };
  dragModeChange: { mode: CanvasDragMode };
  contextMenu: ContextMenuEventPayload;
  interactionChange: { active: boolean };
  metrics: PerformanceMetrics;
  editStart: { nodeId: NodeId };
  editEnd: { nodeId: NodeId };
}

type EventKey = keyof MindmapEngineEvents;
type Listener<K extends EventKey> = (payload: MindmapEngineEvents[K]) => void;
type CanvasCursorKind = 'default' | 'pointer' | 'grab' | 'grabbing';

const CURSOR_STYLE_ATTR = 'data-mindmap-cursor-styles';

function ensureCursorStyles(): void {
  if (typeof document === 'undefined' || !document.head) return;
  const rules = [
    '[data-mm-cursor="default"] { cursor: default; }',
    '[data-mm-cursor="pointer"] { cursor: pointer; }',
    '[data-mm-cursor="grab"] { cursor: -webkit-grab; cursor: grab; }',
    '[data-mm-cursor="grabbing"] { cursor: -webkit-grabbing; cursor: grabbing; }',
  ].join('\n');
  const existing = document.head.querySelector<HTMLStyleElement>(`style[${CURSOR_STYLE_ATTR}]`);
  if (existing) {
    if (existing.textContent !== rules) {
      existing.textContent = rules;
    }
    return;
  }
  const style = document.createElement('style');
  style.setAttribute(CURSOR_STYLE_ATTR, '');
  style.textContent = rules;
  document.head.appendChild(style);
}

/**
 * Parse pasted indented plain text or Markdown lists into a nested tree structure.
 */
function parseIndentedTextToTree(raw: string): Array<{ text: string; children: Array<any> }> {
  const lines = raw
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  const roots: Array<{ text: string; children: Array<any> }> = [];
  const stack: Array<{ indent: number; node: { text: string; children: Array<any> } }> = [];

  for (const line of lines) {
    const match = line.match(/^(\s*)(?:[-*+]\s+|\d+\.\s+)?(.*)$/);
    if (!match) continue;
    const indent = match[1].replace(/\t/g, '  ').length;
    const text = match[2].trim();
    if (!text) continue;

    const item = { text, children: [] as Array<any> };
    while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
      stack.pop();
    }
    if (stack.length === 0) {
      roots.push(item);
    } else {
      stack[stack.length - 1].node.children.push(item);
    }
    stack.push({ indent, node: item });
  }

  return roots;
}

export class MindmapEngine {
  public readonly container: HTMLElement;
  public readonly camera: Camera;
  public readonly measurer: TextMeasurer;
  public readonly layoutEngine: LayoutEngine;
  public readonly spatialIndex: SpatialIndex;
  public readonly animator: Animator;
  public readonly renderer: ThreeLayerRenderer;
  public readonly editor: EditorOverlay;

  private doc: MindmapDocumentAdapter;
  private theme: MindmapTheme;
  private edgeStyle: EdgeStyle;
  private edgeProfile: EdgeProfile;
  private showGrid: boolean;
  private layout: LayoutResult;

  // Interaction states
  private dragMode: CanvasDragMode = 'select';
  private selectedIds = new Set<NodeId>();
  private hoveredId: NodeId | null = null;
  private hoveredToggleId: NodeId | null = null;
  private marquee: MarqueeState | null = null;
  private drag: DragState | null = null;
  private isSpacePressed = false;
  private spaceUsedForPan = false;
  private isPanning = false;
  private panLastScreen: Point = { x: 0, y: 0 };
  private editingDraftOriginalText: string | null = null;
  private suppressNextDocChange = false;
  private lastClipboardFallback = '';
  private lastCursor: CanvasCursorKind | '' = '';
  private containerRect = { left: 0, top: 0 };
  private inputSuspended = false;
  private activePointerId: number | null = null;
  private isWheelMoving = false;
  private wheelSettleTimer: ReturnType<typeof setTimeout> | null = null;
  private fastMotionPainted = false;

  // Render scheduling (zero CPU when idle!)
  private gridDirty = true;
  private staticDirty = true;
  private overlayDirty = true;
  private viewportDirty = false;
  private rafId: number | null = null;

  // Accurate active-burst FPS & render latency tracking
  private lastFrameNow = 0;
  private emaFrameMs = 16.67;
  private lastMetricsEmit = 0;
  private metrics: PerformanceMetrics = {
    fps: 60,
    totalNodes: 0,
    visibleNodes: 0,
    drawCalls: 0,
    lastLayoutMs: 0,
    lastRenderMs: 0,
  };

  private listeners = new Map<EventKey, Set<Listener<any>>>();
  private clipboard: ClipboardAdapter | null = null;
  private dprMediaQuery: MediaQueryList | null = null;
  private resizeObserver: ResizeObserver;
  private unsubscribeDoc: () => void;
  private destroyed = false;

  constructor(options: MindmapEngineOptions) {
    this.container = options.container;
    this.doc = options.document;
    this.theme = options.theme ?? CLASSIC_THEME;
    this.edgeStyle = options.edgeStyle ?? 'curve';
    this.edgeProfile = options.edgeProfile ?? 'uniform';
    this.showGrid = options.showGrid ?? true;
    this.dragMode = options.dragMode ?? 'select';
    this.clipboard = options.clipboard ?? null;

    // Ensure container acts as positioned host & owns stable CSS cursor rules
    ensureCursorStyles();
    const computedPos = window.getComputedStyle(this.container).position;
    if (computedPos === 'static') {
      this.container.style.position = 'relative';
    }
    this.container.style.overflow = 'hidden';
    this.container.style.contain = 'layout style paint';
    this.container.style.userSelect = 'none';
    (this.container.style as CSSStyleDeclaration & { webkitUserSelect?: string }).webkitUserSelect =
      'none';
    this.container.style.touchAction = 'none';
    if (!this.container.hasAttribute('tabindex')) {
      this.container.setAttribute('tabindex', '0');
    }
    this.container.style.outline = 'none';

    const rect = this.container.getBoundingClientRect();
    this.containerRect = { left: rect.left, top: rect.top };
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.camera = new Camera(rect.width || 1000, rect.height || 640, dpr);
    this.measurer = new TextMeasurer();
    this.layoutEngine = new LayoutEngine(
      this.theme,
      this.measurer,
      options.layoutMode ?? 'mindmap'
    );
    this.spatialIndex = new SpatialIndex();
    this.animator = new Animator();
    this.renderer = new ThreeLayerRenderer(
      this.container,
      this.theme,
      this.edgeStyle,
      this.showGrid,
      this.edgeProfile
    );
    this.renderer.resize(this.camera.viewportWidth, this.camera.viewportHeight, dpr);

    this.editor = new EditorOverlay(this.container, this.theme, {
      onInput: this.handleEditorInput,
      onCommit: this.handleEditorCommit,
      onCancel: this.handleEditorCancel,
    });

    // Initial layout
    this.layout = this.layoutEngine.computeFullLayout(this.doc.getTree());
    this.spatialIndex.rebuild(this.layout.nodes.values());
    this.metrics.totalNodes = this.layout.nodes.size;
    this.metrics.lastLayoutMs = this.layout.layoutMs;

    // Select root (in select mode) & fit view initially
    if (this.dragMode !== 'pan') {
      this.selectedIds.add(this.layout.rootId);
    }
    const fit = this.camera.computeFitState(this.layout.contentBBox, 88, 1.05);
    this.camera.setState(fit);

    // Subscribe to document mutations
    this.unsubscribeDoc = this.doc.subscribe((ev) => {
      if (this.suppressNextDocChange) return;
      const shouldAnimate = ev.kind !== 'replace';
      if (ev.kind === 'update' && ev.affectedNodeId) {
        this.performIncrementalReflow(ev.affectedNodeId);
      } else {
        this.recomputeLayout(shouldAnimate);
      }
      if (ev.kind === 'replace') {
        this.selectedIds.clear();
        if (this.dragMode !== 'pan') {
          this.selectedIds.add(this.doc.getTree().rootId);
        }
        this.emit('selectionChange', { selectedIds: Array.from(this.selectedIds) });
        this.fitView(false);
      }
    });

    // Observe container resize & multi-monitor DPR switches
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.watchDevicePixelRatio();

    // Bind input events directly to the solid DOM container (all 3 canvases are pointer-events: none)
    this.container.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);
    window.addEventListener('pointercancel', this.handlePointerUp);
    this.container.addEventListener('dblclick', this.handleDoubleClick);
    this.container.addEventListener('wheel', this.handleWheel, { passive: false });
    this.container.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('resize', this.refreshContainerRect);
    this.updateIdleCursor();

    // Paint initial frame synchronously so mount/reload has zero blank-frame flash
    this.paintDirtyLayers(null);
    this.emit('layoutChange', { layout: this.layout });
    this.emit('metrics', { ...this.metrics });
    this.emit('viewportChange', {
      ...this.camera.getState(),
      viewportBBox: this.camera.getViewportBBox(0),
    });
  }

  public on<K extends EventKey>(event: K, listener: Listener<K>): () => void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
    return () => set!.delete(listener);
  }

  private emit<K extends EventKey>(event: K, payload: MindmapEngineEvents[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of set) fn(payload);
  }

  public getLayout(): LayoutResult {
    return this.layout;
  }

  public getTheme(): MindmapTheme {
    return this.theme;
  }

  public setTheme(theme: MindmapTheme): void {
    const sameTheme =
      this.theme.name === theme.name &&
      Boolean(this.theme.isDark) === Boolean(theme.isDark) &&
      this.theme.accentKey === theme.accentKey &&
      this.theme.branchPalette[0]?.main === theme.branchPalette[0]?.main &&
      this.theme.nodes.root.backgroundColor === theme.nodes.root.backgroundColor;
    if (sameTheme) return;
    if (this.editor.isEditing()) {
      this.editor.close(true);
    }
    const sameGeometryTheme = this.theme.name === theme.name;
    this.theme = theme;
    this.layoutEngine.setTheme(theme);
    this.renderer.setTheme(theme);
    this.editor.setTheme(theme);
    if (!sameGeometryTheme) {
      this.measurer.clearCache();
    }
    this.recomputeLayout(!sameGeometryTheme);
    this.requestRender({ grid: true, static: true, overlay: true });
    this.emit('themeChange', { theme });
  }

  public getSelectedIds(): NodeId[] {
    return Array.from(this.selectedIds);
  }

  public getPrimarySelectedId(): NodeId | null {
    const first = this.selectedIds.values().next().value;
    return first ?? null;
  }

  private getSelectedLineageId(): NodeId | null {
    if (this.selectedIds.size !== 1) return null;
    const id = this.getPrimarySelectedId();
    if (!id) return null;
    const node = this.layout.nodes.get(id);
    return node && node.depth > 0 ? id : null;
  }

  public getLayoutMode(): LayoutMode {
    return this.layoutEngine.getMode();
  }

  public setLayoutMode(mode: LayoutMode): void {
    if (this.layoutEngine.getMode() === mode) return;
    this.layoutEngine.setMode(mode);
    this.recomputeLayout(true);
  }

  public getEdgeStyle(): EdgeStyle {
    return this.edgeStyle;
  }

  public setEdgeStyle(style: EdgeStyle): void {
    if (this.edgeStyle === style) return;
    this.edgeStyle = style;
    this.renderer.setEdgeStyle(style);
    this.requestRender({ static: true, overlay: true });
    this.emit('edgeStyleChange', { style });
  }

  public getEdgeProfile(): EdgeProfile {
    return this.edgeProfile;
  }

  public setEdgeProfile(profile: EdgeProfile): void {
    if (this.edgeProfile === profile) return;
    this.edgeProfile = profile;
    this.renderer.setEdgeProfile(profile);
    this.requestRender({ static: true, overlay: true });
    this.emit('edgeProfileChange', { profile });
  }

  public getShowGrid(): boolean {
    return this.showGrid;
  }

  public setShowGrid(visible: boolean): void {
    if (this.showGrid === visible) return;
    this.showGrid = visible;
    this.renderer.setShowGrid(visible);
    this.requestRender({ grid: true });
    this.emit('gridVisibilityChange', { visible });
  }

  public toggleGrid(): boolean {
    const next = !this.showGrid;
    this.setShowGrid(next);
    return next;
  }

  public getDragMode(): CanvasDragMode {
    return this.dragMode;
  }

  public isInputSuspended(): boolean {
    return this.inputSuspended;
  }

  public setInputSuspended(suspended: boolean): void {
    if (this.inputSuspended === suspended) return;
    this.inputSuspended = suspended;
    if (suspended) {
      if (this.editor.isEditing()) {
        this.editor.close(true);
      }
      this.isPanning = false;
      this.isSpacePressed = false;
      this.spaceUsedForPan = false;
      this.marquee = null;
      this.drag = null;
      this.hoveredId = null;
      this.hoveredToggleId = null;
      this.releasePointerCaptureSafe();
    } else {
      this.refreshContainerRect();
      this.updateIdleCursor();
    }
  }

  public setDragMode(mode: CanvasDragMode): void {
    if (this.dragMode === mode) return;
    this.dragMode = mode;

    if (mode === 'pan') {
      // Pan-only mode: disallow editing, selection, dragging, and hover highlights
      if (this.editor.isEditing()) {
        this.editor.close(true);
      }
      const hadInteractiveOverlay = Boolean(this.marquee || this.drag?.active);
      this.marquee = null;
      this.drag = null;
      this.hoveredId = null;
      this.hoveredToggleId = null;
      this.isSpacePressed = false;
      this.spaceUsedForPan = false;
      this.releasePointerCaptureSafe();

      const prevLineage = this.getSelectedLineageId();
      if (this.selectedIds.size > 0) {
        this.selectedIds.clear();
        this.emit('selectionChange', { selectedIds: [] });
      }
      if (hadInteractiveOverlay) {
        this.emit('interactionChange', { active: false });
      }
      this.requestRender({ static: prevLineage !== null, overlay: true });
    }

    this.updateIdleCursor();
    this.emit('dragModeChange', { mode });
  }

  public selectNode(id: NodeId, centerIfOffscreen = false): void {
    if (this.dragMode === 'pan') return;
    if (!this.layout.nodes.has(id)) return;
    const prevLineage = this.getSelectedLineageId();
    this.selectedIds.clear();
    this.selectedIds.add(id);
    this.emit('selectionChange', { selectedIds: [id] });
    this.requestRender({ static: prevLineage !== this.getSelectedLineageId(), overlay: true });
    if (centerIfOffscreen) {
      this.ensureNodeInView(id, true);
    }
  }

  public startEdit(id: NodeId, selectAll = true): void {
    if (this.dragMode === 'pan') return;
    const node = this.layout.nodes.get(id);
    if (!node) return;
    this.animator.cancelAll();
    this.editingDraftOriginalText = node.data.text;
    this.selectedIds.clear();
    this.selectedIds.add(id);
    this.emit('selectionChange', { selectedIds: [id] });
    this.ensureNodeInView(id, false);
    this.editor.open(node, this.camera, selectAll);
    this.requestRender({ static: true, overlay: true });
    this.emit('editStart', { nodeId: id });
  }

  public fitView(animate = true): void {
    const target = this.camera.computeFitState(this.layout.contentBBox, 76, 1.15);
    if (animate) {
      this.animator.startCameraTransition(this.camera.getState(), target, 240);
      this.scheduleFrame();
    } else {
      this.animator.cancelCameraTransition();
      this.camera.setState(target);
      this.requestRender({ grid: true, static: true, overlay: true });
      this.emitViewportChange();
    }
  }

  public centerOnWorldPoint(wx: number, wy: number, animate = false): void {
    const target = this.camera.computeCenterOnPoint(wx, wy, this.camera.zoom);
    if (animate) {
      this.animator.startCameraTransition(this.camera.getState(), target, 200);
      this.scheduleFrame();
    } else {
      this.animator.cancelCameraTransition();
      this.camera.setState(target);
      this.requestRender({ grid: true, static: true, overlay: true });
      this.emitViewportChange();
    }
  }

  public setZoom(targetZoom: number, animate = false): void {
    const cx = this.camera.viewportWidth * 0.5;
    const cy = this.camera.viewportHeight * 0.5;
    if (animate) {
      const temp = new Camera(this.camera.viewportWidth, this.camera.viewportHeight, this.camera.dpr);
      temp.setState(this.camera.getState());
      temp.setZoomAt(cx, cy, targetZoom);
      this.animator.startCameraTransition(this.camera.getState(), temp.getState(), 180);
      this.scheduleFrame();
    } else {
      this.animator.cancelCameraTransition();
      if (this.camera.setZoomAt(cx, cy, targetZoom)) {
        this.syncEditorToCamera();
        this.requestRender({ grid: true, static: true, overlay: true });
        this.emitViewportChange();
      }
    }
  }

  public zoomBy(factor: number): void {
    this.setZoom(this.camera.zoom * factor, false);
  }

  public addChildToSelected(): NodeId | null {
    const targetId = this.getPrimarySelectedId() ?? this.layout.rootId;
    if (!targetId) return null;
    const nodeData = this.doc.getNode(targetId);
    if (nodeData?.collapsed) {
      this.doc.toggleCollapse(targetId);
    }
    const newId = this.doc.addChild(targetId, '新主题');
    this.selectNode(newId, true);
    this.startEdit(newId, true);
    return newId;
  }

  public addSiblingToSelected(position: 'before' | 'after' = 'after'): NodeId | null {
    const targetId = this.getPrimarySelectedId();
    if (!targetId) return null;
    if (targetId === this.layout.rootId) {
      return this.addChildToSelected();
    }
    const newId = this.doc.addSibling(targetId, '新主题', position);
    if (newId) {
      this.selectNode(newId, true);
      this.startEdit(newId, true);
    }
    return newId;
  }

  public insertParentForSelected(): NodeId | null {
    const targetId = this.getPrimarySelectedId();
    if (!targetId || targetId === this.layout.rootId || !this.doc.insertParent) return null;
    const newParentId = this.doc.insertParent(targetId, '新父主题');
    if (newParentId) {
      this.selectNode(newParentId, true);
      this.startEdit(newParentId, true);
    }
    return newParentId;
  }

  public deleteSelected(): void {
    const deletable = Array.from(this.selectedIds).filter((id) => id !== this.layout.rootId);
    if (deletable.length === 0) return;
    const fallbackId = this.doc.deleteNodes(deletable);
    this.selectedIds.clear();
    if (fallbackId && this.layout.nodes.has(fallbackId)) {
      this.selectedIds.add(fallbackId);
    } else if (this.layout.nodes.has(this.layout.rootId)) {
      this.selectedIds.add(this.layout.rootId);
    }
    this.emit('selectionChange', { selectedIds: Array.from(this.selectedIds) });
    this.requestRender({ static: true, overlay: true });
  }

  public deleteSelectedKeepChildren(): boolean {
    const targetId = this.getPrimarySelectedId();
    if (!targetId || targetId === this.layout.rootId || !this.doc.deleteNodePromoteChildren) {
      return false;
    }
    const fallbackId = this.doc.deleteNodePromoteChildren(targetId);
    this.selectedIds.clear();
    if (fallbackId && this.layout.nodes.has(fallbackId)) {
      this.selectedIds.add(fallbackId);
    } else if (this.layout.nodes.has(this.layout.rootId)) {
      this.selectedIds.add(this.layout.rootId);
    }
    this.emit('selectionChange', { selectedIds: Array.from(this.selectedIds) });
    this.requestRender({ static: true, overlay: true });
    return true;
  }

  public toggleCollapseSelected(): void {
    const ids = Array.from(this.selectedIds);
    for (const id of ids) {
      const data = this.doc.getNode(id);
      if (data && data.parentId !== null && data.children.length > 0) {
        this.doc.toggleCollapse(id);
      }
    }
  }

  public setSubtreeCollapsed(nodeId: NodeId, collapsed: boolean): void {
    this.doc.setSubtreeCollapsed?.(nodeId, collapsed);
  }

  /**
   * Live-preview in-place node visual changes (e.g. dragging a progress slider)
   * without recording an Undo snapshot per frame.
   */
  public previewNodesUpdate(ids: NodeId[]): void {
    if (ids.length === 1) {
      this.performIncrementalReflow(ids[0]);
    } else if (ids.length > 1) {
      this.recomputeLayout(false);
    }
  }

  public centerOnNode(id: NodeId, animate = true): void {
    const node = this.layout.nodes.get(id);
    if (!node) return;
    this.centerOnWorldPoint(node.x + node.width * 0.5, node.y + node.height * 0.5, animate);
  }

  public async copyNodeToClipboard(nodeId: NodeId): Promise<boolean> {
    if (!this.doc.getNode(nodeId)) return false;
    const md = this.serializeSubtreeToIndentedText(nodeId, 0);
    this.lastClipboardFallback = md;
    try {
      if (this.clipboard) {
        await this.clipboard.writeText(md);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(md);
      }
      return true;
    } catch {
      return true;
    }
  }

  public async copySelectedToClipboard(): Promise<boolean> {
    const selId = this.getPrimarySelectedId();
    if (!selId) return false;
    return this.copyNodeToClipboard(selId);
  }

  public async cutSelectedToClipboard(): Promise<boolean> {
    const selId = this.getPrimarySelectedId();
    if (!selId || selId === this.layout.rootId) return false;
    await this.copyNodeToClipboard(selId);
    this.deleteSelected();
    return true;
  }

  public async pasteSubtreeFromClipboard(
    destId: NodeId,
    selectInserted = false
  ): Promise<NodeId[]> {
    if (!this.doc.getNode(destId)) return [];
    let text = '';
    try {
      if (this.clipboard) {
        text = (await this.clipboard.readText()) ?? '';
      } else if (navigator.clipboard?.readText) {
        text = await navigator.clipboard.readText();
      }
    } catch {
      text = this.lastClipboardFallback;
    }
    if (!text.trim()) {
      text = this.lastClipboardFallback;
    }
    if (!text.trim()) return [];
    const parsed = parseIndentedTextToTree(text);
    if (parsed.length === 0) return [];
    const ids = this.doc.insertSubtree(destId, parsed);
    if (selectInserted && ids[0]) {
      this.selectNode(ids[0], true);
    }
    return ids;
  }

  public async pasteFromClipboard(targetId?: NodeId): Promise<boolean> {
    if (this.dragMode === 'pan') return false;
    const destId = targetId ?? this.getPrimarySelectedId() ?? this.layout.rootId;
    if (!destId) return false;
    const ids = await this.pasteSubtreeFromClipboard(destId, true);
    return ids.length > 0;
  }

  public isInteracting(): boolean {
    return (
      this.editor.isEditing() ||
      this.isPanning ||
      this.isWheelMoving ||
      Boolean(this.marquee) ||
      Boolean(this.drag?.active)
    );
  }

  /**
   * Returns the combined bounding rectangle of currently selected visible node(s)
   * in screen coordinates relative to `this.container`, or null if none visible.
   */
  public getSelectionScreenBounds(): Rect | null {
    if (this.selectedIds.size === 0) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;

    for (const id of this.selectedIds) {
      const node = this.layout.nodes.get(id);
      if (!node) continue;
      if (node.x < minX) minX = node.x;
      if (node.y < minY) minY = node.y;
      if (node.x + node.width > maxX) maxX = node.x + node.width;
      if (node.y + node.height > maxY) maxY = node.y + node.height;
    }

    if (!Number.isFinite(minX)) return null;
    const tl = this.camera.worldToScreen(minX, minY);
    const br = this.camera.worldToScreen(maxX, maxY);
    return {
      x: tl.x,
      y: tl.y,
      width: br.x - tl.x,
      height: br.y - tl.y,
    };
  }

  /**
   * High-resolution offscreen PNG export (2x DPR by default) covering the full content bounding box,
   * independent of the current viewport size, with safe GPU pixel-budget protection.
   */
  private renderOffscreenExportCanvas(scale = 2, padding = 48): HTMLCanvasElement {
    const bbox = this.layout.contentBBox;
    const worldW = Math.max(200, bbox.maxX - bbox.minX + padding * 2);
    const worldH = Math.max(120, bbox.maxY - bbox.minY + padding * 2);

    // Guard against browser canvas GPU memory limits (max 8192px side / 36MP area)
    const maxDim = 8192;
    const maxArea = 36_000_000;
    let effectiveScale = scale;
    if (worldW * effectiveScale > maxDim) effectiveScale = maxDim / worldW;
    if (worldH * effectiveScale > maxDim) effectiveScale = Math.min(effectiveScale, maxDim / worldH);
    if (worldW * worldH * effectiveScale * effectiveScale > maxArea) {
      effectiveScale = Math.sqrt(maxArea / (worldW * worldH));
    }
    effectiveScale = Math.max(0.5, effectiveScale);

    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(worldW * effectiveScale);
    canvas.height = Math.ceil(worldH * effectiveScale);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to create offscreen canvas for PNG export.');
    }

    ctx.scale(effectiveScale, effectiveScale);
    ctx.fillStyle = this.theme.canvas.background;
    ctx.fillRect(0, 0, worldW, worldH);

    ctx.translate(padding - bbox.minX, padding - bbox.minY);
    const allList = Array.from(this.layout.nodes.values());
    this.renderer.renderSceneToContext(ctx, allList, this.layout.nodes, null, null, false, 1);

    return canvas;
  }

  public exportPngDataUrl(scale = 2, padding = 48): string {
    return this.renderOffscreenExportCanvas(scale, padding).toDataURL('image/png');
  }

  public async exportPngBytes(scale = 2, padding = 48): Promise<Uint8Array> {
    const canvas = this.renderOffscreenExportCanvas(scale, padding);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('Failed to encode offscreen PNG blob.'));
      }, 'image/png');
    });
    return new Uint8Array(await blob.arrayBuffer());
  }

  public destroy(): void {
    this.destroyed = true;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.wheelSettleTimer !== null) {
      clearTimeout(this.wheelSettleTimer);
      this.wheelSettleTimer = null;
    }
    if (this.dprMediaQuery) {
      this.dprMediaQuery.removeEventListener('change', this.handleDprChange);
      this.dprMediaQuery = null;
    }
    this.unsubscribeDoc();
    this.resizeObserver.disconnect();
    this.container.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    this.container.removeEventListener('dblclick', this.handleDoubleClick);
    this.container.removeEventListener('wheel', this.handleWheel);
    this.container.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('resize', this.refreshContainerRect);
    this.releasePointerCaptureSafe();
    delete this.container.dataset.mmCursor;

    this.editor.destroy();
    this.renderer.destroy();
  }

  // ==================== Layout & Rendering ====================

  private recomputeLayout(animate: boolean): void {
    const prevPositions = new Map<NodeId, Point>();
    if (animate) {
      for (const [id, node] of this.layout.nodes) {
        prevPositions.set(id, { x: node.x, y: node.y });
      }
    }

    this.layout = this.layoutEngine.computeFullLayout(this.doc.getTree());
    this.spatialIndex.rebuild(this.layout.nodes.values());

    // Prune vanished selections
    let selectionChanged = false;
    for (const id of Array.from(this.selectedIds)) {
      if (!this.layout.nodes.has(id)) {
        this.selectedIds.delete(id);
        selectionChanged = true;
      }
    }
    if (
      this.dragMode !== 'pan' &&
      this.selectedIds.size === 0 &&
      this.layout.nodes.has(this.layout.rootId)
    ) {
      this.selectedIds.add(this.layout.rootId);
      selectionChanged = true;
    }
    if (selectionChanged) {
      this.emit('selectionChange', { selectedIds: Array.from(this.selectedIds) });
    }

    this.metrics.totalNodes = this.layout.nodes.size;
    this.metrics.lastLayoutMs = this.layout.layoutMs;

    if (animate && prevPositions.size > 0) {
      this.animator.startNodeTransition(prevPositions, this.layout.nodes, 200);
    }

    this.syncEditorToCamera();
    this.requestRender({ static: true, overlay: true });
    this.emit('layoutChange', { layout: this.layout });
  }

  private performIncrementalReflow(nodeId: NodeId): void {
    const { result, changedNodes, fullRecomputed } = this.layoutEngine.incrementalReflow(
      this.doc.getTree(),
      nodeId
    );
    this.layout = result;
    if (fullRecomputed) {
      this.spatialIndex.rebuild(result.nodes.values());
    } else {
      this.spatialIndex.updateNodes(changedNodes);
    }
    this.metrics.totalNodes = result.nodes.size;
    this.metrics.lastLayoutMs = result.layoutMs;
    this.syncEditorToCamera();
    this.requestRender({ static: true, overlay: true });
    this.emit('layoutChange', { layout: result });
  }

  private requestRender(flags: {
    grid?: boolean;
    static?: boolean;
    overlay?: boolean;
    viewport?: boolean;
  }): void {
    if (flags.grid) this.gridDirty = true;
    if (flags.static) this.staticDirty = true;
    if (flags.overlay) this.overlayDirty = true;
    if (flags.viewport) this.viewportDirty = true;
    this.scheduleFrame();
  }

  private scheduleFrame(): void {
    if (this.destroyed || this.rafId !== null) return;
    this.rafId = requestAnimationFrame(this.renderFrame);
  }

  private paintDirtyLayers(posOverrides: Map<NodeId, Point> | null): number {
    const t0 = performance.now();
    if (this.gridDirty) {
      this.renderer.renderGrid(this.camera);
      this.gridDirty = false;
    }

    if (this.staticDirty) {
      const fastMotion = this.isPanning || this.isWheelMoving || this.animator.isAnimating();
      this.fastMotionPainted = fastMotion;
      const stats = this.renderer.renderStatic(
        this.camera,
        this.layout.nodes,
        this.spatialIndex,
        this.editor.getEditingNodeId(),
        posOverrides,
        fastMotion,
        this.getSelectedLineageId()
      );
      this.metrics.visibleNodes = stats.visibleNodes;
      this.metrics.drawCalls = stats.drawCalls;
      this.metrics.lastRenderMs = stats.renderMs;
      this.staticDirty = false;
    }

    if (this.overlayDirty) {
      this.renderer.renderOverlay(
        this.camera,
        this.layout.nodes,
        {
          selectedIds: this.selectedIds,
          hoveredId: this.hoveredId,
          hoveredToggleId: this.hoveredToggleId,
          editingId: this.editor.getEditingNodeId(),
          marquee: this.marquee,
          drag: this.drag,
        },
        posOverrides
      );
      this.overlayDirty = false;
    }

    return performance.now() - t0;
  }

  private renderFrame = (now: number): void => {
    this.rafId = null;
    if (this.destroyed) return;

    // 1. Advance animations if active
    let posOverrides: Map<NodeId, Point> | null = null;
    if (this.animator.isAnimating()) {
      const step = this.animator.step(now, this.layout.nodes, (state) => {
        this.camera.setState(state);
      });
      if (step.cameraChanged) {
        this.gridDirty = true;
        this.staticDirty = true;
        this.overlayDirty = true;
        this.viewportDirty = true;
        this.syncEditorToCamera();
      }
      if (step.nodesChanged) {
        this.staticDirty = true;
        this.overlayDirty = true;
        posOverrides = step.interpolatedPos;
      }
    }

    // 2. Paint only dirty layers
    const totalPaintMs = this.paintDirtyLayers(posOverrides);

    // 3. Emit RAF-coalesced viewport updates (prevents redundant minimap/DOM work per wheel tick)
    if (this.viewportDirty) {
      this.viewportDirty = false;
      this.emitViewportChange();
    }

    // 4. Track true active-burst FPS (works accurately with zero-CPU on-demand rendering)
    const dt = this.lastFrameNow > 0 ? now - this.lastFrameNow : 0;
    this.lastFrameNow = now;
    const isContinuousBurst = dt > 1 && dt < 120;
    if (isContinuousBurst) {
      this.emaFrameMs = this.emaFrameMs * 0.8 + dt * 0.2;
      this.metrics.fps = Math.min(120, Math.max(1, Math.round(1000 / Math.max(8, this.emaFrameMs))));
    } else {
      // Isolated frame after idle: report instantaneous frame headroom instead of activity count
      this.emaFrameMs = Math.max(16.67, totalPaintMs);
      this.metrics.fps = Math.min(60, Math.max(1, Math.round(1000 / this.emaFrameMs)));
    }
    this.metrics.lastRenderMs = totalPaintMs;

    // Strictly throttle HUD metrics updates to <= ~6Hz during active panning/scrolling
    // so DOM mutations never trigger per-frame style/layout churn in Chrome.
    if (now - this.lastMetricsEmit >= 160 || (!isContinuousBurst && !this.isPanning && !this.isWheelMoving)) {
      this.lastMetricsEmit = now;
      this.emit('metrics', { ...this.metrics });
    }

    // 5. Continue loop ONLY if still animating or newly dirtied (zero CPU when idle)
    if (
      this.animator.isAnimating() ||
      this.gridDirty ||
      this.staticDirty ||
      this.overlayDirty ||
      this.viewportDirty
    ) {
      this.scheduleFrame();
    } else if (this.fastMotionPainted && !this.isPanning && !this.isWheelMoving) {
      // Restore full card shadows on a single crisp idle frame after camera animation completes
      this.fastMotionPainted = false;
      this.staticDirty = true;
      this.scheduleFrame();
    }
  };

  private emitViewportChange(): void {
    this.emit('viewportChange', {
      ...this.camera.getState(),
      viewportBBox: this.camera.getViewportBBox(0),
    });
  }

  private ensureNodeInView(id: NodeId, animate: boolean): void {
    const node = this.layout.nodes.get(id);
    if (!node) return;
    const margin = 80;
    const tl = this.camera.worldToScreen(node.x, node.y);
    const br = this.camera.worldToScreen(node.x + node.width, node.y + node.height);

    let dx = 0;
    let dy = 0;
    if (tl.x < margin) dx = margin - tl.x;
    else if (br.x > this.camera.viewportWidth - margin) dx = this.camera.viewportWidth - margin - br.x;

    if (tl.y < margin) dy = margin - tl.y;
    else if (br.y > this.camera.viewportHeight - margin) dy = this.camera.viewportHeight - margin - br.y;

    if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
      const next = {
        x: this.camera.x + dx,
        y: this.camera.y + dy,
        zoom: this.camera.zoom,
      };
      if (animate) {
        this.animator.startCameraTransition(this.camera.getState(), next, 180);
        this.scheduleFrame();
      } else {
        this.camera.setState(next);
        this.requestRender({ grid: true, static: true, overlay: true });
        this.emitViewportChange();
      }
    }
  }

  private syncEditorToCamera(): void {
    const editId = this.editor.getEditingNodeId();
    if (!editId) return;
    const node = this.layout.nodes.get(editId);
    if (node) {
      this.editor.syncLayout(node, this.camera);
    }
  }

  // ==================== Editor Overlay Callbacks ====================

  private handleEditorInput = (nodeId: NodeId, text: string): void => {
    const data = this.doc.getNode(nodeId);
    if (!data) return;
    // Live mutate node text without creating an undo snapshot per keystroke
    data.text = text;
    this.performIncrementalReflow(nodeId);
  };

  private handleEditorCommit = (
    nodeId: NodeId,
    text: string,
    action: 'blur' | 'enter' | 'tab'
  ): void => {
    const original = this.editingDraftOriginalText;
    this.editingDraftOriginalText = null;
    const data = this.doc.getNode(nodeId);

    if (data && original !== null && original !== text) {
      // Restore original momentarily so doc.updateNode records a clean Undo snapshot
      data.text = original;
      this.doc.updateNode(nodeId, { text });
    } else {
      this.requestRender({ static: true, overlay: true });
    }

    this.container.focus({ preventScroll: true });
    this.emit('editEnd', { nodeId });

    if (action === 'tab') {
      this.addChildToSelected();
    }
  };

  private handleEditorCancel = (nodeId: NodeId, originalText: string): void => {
    this.editingDraftOriginalText = null;
    const data = this.doc.getNode(nodeId);
    if (data && data.text !== originalText) {
      data.text = originalText;
      this.performIncrementalReflow(nodeId);
    }
    this.container.focus({ preventScroll: true });
    this.requestRender({ static: true, overlay: true });
    this.emit('editEnd', { nodeId });
  };

  // ==================== Pointer & Wheel Events ====================

  private refreshContainerRect = (): void => {
    const rect = this.container.getBoundingClientRect();
    this.containerRect = { left: rect.left, top: rect.top };
  };

  private getLocalScreenPoint(e: { clientX: number; clientY: number }): Point {
    return {
      x: e.clientX - this.containerRect.left,
      y: e.clientY - this.containerRect.top,
    };
  }

  private handleDprChange = (): void => {
    this.watchDevicePixelRatio();
    this.handleResize();
  };

  private watchDevicePixelRatio(): void {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    if (this.dprMediaQuery) {
      this.dprMediaQuery.removeEventListener('change', this.handleDprChange);
    }
    const dpr = window.devicePixelRatio || 1;
    this.dprMediaQuery = window.matchMedia(`(resolution: ${dpr}dppx)`);
    this.dprMediaQuery.addEventListener('change', this.handleDprChange, { once: true });
  }

  private handleResize(): void {
    const rect = this.container.getBoundingClientRect();
    this.containerRect = { left: rect.left, top: rect.top };
    if (rect.width <= 0 || rect.height <= 0) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    const prevW = this.camera.viewportWidth;
    const prevH = this.camera.viewportHeight;
    const prevDpr = this.camera.dpr;

    if (
      Math.abs(rect.width - prevW) < 0.5 &&
      Math.abs(rect.height - prevH) < 0.5 &&
      Math.abs(dpr - prevDpr) < 0.01
    ) {
      return;
    }

    // Preserve visual center so resizing the window never causes the diagram to jump
    this.camera.panBy((rect.width - prevW) * 0.5, (rect.height - prevH) * 0.5);
    this.camera.setViewport(rect.width, rect.height, dpr);
    this.renderer.resize(rect.width, rect.height, dpr);
    this.syncEditorToCamera();

    // Repaint synchronously right after canvas.width reset to eliminate 1-frame blank flicker
    this.gridDirty = true;
    this.staticDirty = true;
    this.overlayDirty = true;
    this.paintDirtyLayers(null);
    this.emitViewportChange();
  }

  private setCursor(next: CanvasCursorKind): void {
    if (this.lastCursor === next) return;
    this.lastCursor = next;
    this.container.dataset.mmCursor = next;
  }

  private capturePointerSafe(pointerId: number): void {
    this.activePointerId = pointerId;
    try {
      this.container.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic events without active browser pointer id
    }
  }

  private releasePointerCaptureSafe(): void {
    if (this.activePointerId === null) return;
    const pid = this.activePointerId;
    this.activePointerId = null;
    try {
      if (this.container.hasPointerCapture(pid)) {
        this.container.releasePointerCapture(pid);
      }
    } catch {
      // Ignore already-released pointer captures
    }
  }

  private markWheelMoving(): void {
    if (!this.isWheelMoving) {
      this.isWheelMoving = true;
      this.emit('interactionChange', { active: true });
    }
    if (this.wheelSettleTimer !== null) {
      clearTimeout(this.wheelSettleTimer);
    }
    this.wheelSettleTimer = setTimeout(() => {
      this.wheelSettleTimer = null;
      this.isWheelMoving = false;
      this.emit('interactionChange', { active: false });
      if (this.fastMotionPainted) {
        this.fastMotionPainted = false;
        this.requestRender({ static: true });
      }
    }, 140);
  }

  private updateIdleCursor(): void {
    if (this.isPanning || this.drag?.active) return;
    if (this.dragMode === 'pan' || this.isSpacePressed) {
      this.setCursor('grab');
      return;
    }
    // Keep steady arrow cursor across blank canvas & nodes to eliminate arrow<->hand flicker;
    // only show pointer hand when directly over a visible collapse/expand badge.
    this.setCursor(this.hoveredToggleId ? 'pointer' : 'default');
  }

  private isCollapseToggleInteractive(node: LayoutNode): boolean {
    if (!node.collapseToggleRect) return false;
    if (node.data.collapsed && node.hiddenDescendantCount > 0) return true;
    if (!node.data.collapsed && node.data.children.length > 0) {
      return (
        node.id === this.hoveredId ||
        node.id === this.hoveredToggleId ||
        (this.selectedIds.size === 1 && this.selectedIds.has(node.id))
      );
    }
    return false;
  }

  private isInActiveToggleCorridor(world: Point): LayoutNode | null {
    const activeId = this.hoveredToggleId ?? this.hoveredId;
    if (!activeId) return null;
    const node = this.layout.nodes.get(activeId);
    if (!node || node.data.collapsed || !node.collapseToggleRect || node.data.children.length === 0) {
      return null;
    }
    const r = node.collapseToggleRect;
    const minX = Math.min(node.x + node.width, r.x);
    const maxX = Math.max(node.x, r.x + r.width);
    const minY = r.y - 4;
    const maxY = r.y + r.height + 4;
    if (world.x >= minX && world.x <= maxX && world.y >= minY && world.y <= maxY) {
      return node;
    }
    return null;
  }

  private handleContextMenu = (e: MouseEvent): void => {
    if (this.inputSuspended || e.target !== this.container) return;
    e.preventDefault();
    if (this.dragMode === 'pan') {
      return;
    }
    if (this.editor.isEditing()) {
      this.editor.close(true);
    }

    this.refreshContainerRect();
    const screen = this.getLocalScreenPoint(e);
    const world = this.camera.screenToWorld(screen.x, screen.y);
    const hitNode = this.spatialIndex.hitTestNode(world.x, world.y);

    if (hitNode) {
      if (!this.selectedIds.has(hitNode.id)) {
        const prevLineage = this.getSelectedLineageId();
        this.selectedIds.clear();
        this.selectedIds.add(hitNode.id);
        this.emit('selectionChange', { selectedIds: [hitNode.id] });
        this.requestRender({ static: prevLineage !== this.getSelectedLineageId(), overlay: true });
      }
      this.emit('contextMenu', {
        kind: 'node',
        nodeId: hitNode.id,
        selectedIds: Array.from(this.selectedIds),
        clientX: e.clientX,
        clientY: e.clientY,
        world,
      });
    } else {
      this.emit('contextMenu', {
        kind: 'canvas',
        nodeId: null,
        selectedIds: Array.from(this.selectedIds),
        clientX: e.clientX,
        clientY: e.clientY,
        world,
      });
    }
  };

  private handleWheel = (e: WheelEvent): void => {
    if (this.inputSuspended) return;
    e.preventDefault();
    this.animator.cancelCameraTransition();
    const screen = this.getLocalScreenPoint(e);

    if (e.ctrlKey || e.metaKey) {
      // Pinch-to-zoom (trackpad) or Ctrl/Cmd + Wheel
      const sensitivity = e.deltaMode === 1 ? 0.08 : 0.008;
      const clampedDelta = Math.max(-120, Math.min(120, e.deltaY));
      const factor = Math.exp(-clampedDelta * sensitivity);
      if (this.camera.zoomAt(screen.x, screen.y, factor)) {
        this.markWheelMoving();
        this.syncEditorToCamera();
        this.requestRender({ grid: this.showGrid, static: true, overlay: true, viewport: true });
      }
    } else {
      // Smooth two-finger pan or mouse wheel pan
      const dx = e.shiftKey && Math.abs(e.deltaX) < 1 ? e.deltaY : e.deltaX;
      const dy = e.shiftKey && Math.abs(e.deltaX) < 1 ? 0 : e.deltaY;
      if (dx === 0 && dy === 0) return;
      this.markWheelMoving();
      this.camera.panBy(-dx, -dy);
      this.syncEditorToCamera();
      this.requestRender({ grid: this.showGrid, static: true, overlay: true, viewport: true });
    }
  };

  private handlePointerDown = (e: PointerEvent): void => {
    if (this.inputSuspended || e.target !== this.container) return;
    this.refreshContainerRect();
    const screen = this.getLocalScreenPoint(e);
    const world = this.camera.screenToWorld(screen.x, screen.y);

    if (this.editor.isEditing()) {
      const editingId = this.editor.getEditingNodeId();
      const hitWhileEditing = editingId ? this.spatialIndex.hitTestNode(world.x, world.y) : null;
      if (hitWhileEditing && hitWhileEditing.id === editingId && e.button === 0) {
        e.preventDefault();
        this.editor.focus();
        return;
      }
      this.editor.close(true);
    }
    this.container.focus({ preventScroll: true });
    this.animator.cancelCameraTransition();

    // Right button is strictly reserved for context menu (zero pan/drag conflict on macOS & Windows)
    if (e.button === 2) {
      return;
    }

    // Panning via:
    //  1) Pan-only mode (left click anywhere on canvas or nodes pans immediately, zero selection/editing)
    //  2) Temporary pan in Select mode (Space + Left drag — does NOT activate the pan button)
    //  3) Middle mouse button drag
    if (e.button === 1 || (e.button === 0 && (this.dragMode === 'pan' || this.isSpacePressed))) {
      e.preventDefault();
      this.isPanning = true;
      if (this.isSpacePressed) this.spaceUsedForPan = true;
      this.panLastScreen = screen;
      this.capturePointerSafe(e.pointerId);
      this.setCursor('grabbing');
      this.emit('interactionChange', { active: true });
      return;
    }

    // Ignore macOS Ctrl+Click (it triggers contextmenu)
    if (e.button === 0 && e.ctrlKey && !e.metaKey) {
      return;
    }

    if (e.button !== 0) return;

    // 1. Check visible collapse/expand toggle pill first
    const toggleNode = this.spatialIndex.hitTestCollapseToggle(world.x, world.y, (n) =>
      this.isCollapseToggleInteractive(n)
    );
    if (toggleNode) {
      this.doc.toggleCollapse(toggleNode.id);
      return;
    }

    // 2. Check node hit-test
    const hitNode = this.spatialIndex.hitTestNode(world.x, world.y);
    if (hitNode) {
      const prevLineage = this.getSelectedLineageId();
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        if (this.selectedIds.has(hitNode.id)) {
          if (this.selectedIds.size > 1) this.selectedIds.delete(hitNode.id);
        } else {
          this.selectedIds.add(hitNode.id);
        }
      } else if (!this.selectedIds.has(hitNode.id)) {
        this.selectedIds.clear();
        this.selectedIds.add(hitNode.id);
      }
      this.emit('selectionChange', { selectedIds: Array.from(this.selectedIds) });
      this.requestRender({ static: prevLineage !== this.getSelectedLineageId(), overlay: true });

      // Prepare potential drag for non-root node
      if (hitNode.depth > 0) {
        this.drag = {
          draggingIds: [hitNode.id],
          primaryId: hitNode.id,
          startScreen: screen,
          currentScreen: screen,
          currentWorld: world,
          active: false,
          dropTarget: null,
        };
      }
      return;
    }

    // 3. Empty canvas click/drag in Select mode -> Marquee multi-select (plain click clears selection)
    const prevLineage = this.getSelectedLineageId();
    if (!e.shiftKey && !e.metaKey) {
      this.selectedIds.clear();
      this.emit('selectionChange', { selectedIds: [] });
    }
    this.marquee = {
      startWorld: world,
      currentWorld: world,
      rect: { minX: world.x, minY: world.y, maxX: world.x, maxY: world.y },
    };
    this.emit('interactionChange', { active: true });
    this.requestRender({ static: prevLineage !== this.getSelectedLineageId(), overlay: true });
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.inputSuspended) return;
    // Fast-path exit when idle in Pan mode, Space-pan hold, or hovering outside the canvas container:
    // zero DOM reads, zero layout syncs, zero cursor/overlay churn.
    if (!this.isPanning && !this.marquee && !this.drag) {
      if (this.dragMode === 'pan' || this.isSpacePressed || e.target !== this.container) {
        if (this.hoveredId !== null || this.hoveredToggleId !== null) {
          this.hoveredId = null;
          this.hoveredToggleId = null;
          this.updateIdleCursor();
          this.requestRender({ overlay: true });
        }
        return;
      }
    }

    const screen = this.getLocalScreenPoint(e);

    // Active Pan (hot path: skip world projection & grid redraw when hidden)
    if (this.isPanning) {
      const dx = screen.x - this.panLastScreen.x;
      const dy = screen.y - this.panLastScreen.y;
      if (dx === 0 && dy === 0) return;
      this.panLastScreen = screen;
      this.camera.panBy(dx, dy);
      this.syncEditorToCamera();
      this.requestRender({ grid: this.showGrid, static: true, overlay: true, viewport: true });
      return;
    }

    const world = this.camera.screenToWorld(screen.x, screen.y);

    // Active Marquee Selection
    if (this.marquee) {
      this.marquee.currentWorld = world;
      this.marquee.rect = {
        minX: Math.min(this.marquee.startWorld.x, world.x),
        minY: Math.min(this.marquee.startWorld.y, world.y),
        maxX: Math.max(this.marquee.startWorld.x, world.x),
        maxY: Math.max(this.marquee.startWorld.y, world.y),
      };
      const prevLineage = this.getSelectedLineageId();
      const hits = this.spatialIndex.queryMarquee(this.marquee.rect);
      this.selectedIds.clear();
      for (const n of hits) this.selectedIds.add(n.id);
      this.emit('selectionChange', { selectedIds: Array.from(this.selectedIds) });
      this.requestRender({ static: prevLineage !== this.getSelectedLineageId(), overlay: true });
      return;
    }

    // Pending or Active Node Drag
    if (this.drag) {
      const dist = Math.hypot(
        screen.x - this.drag.startScreen.x,
        screen.y - this.drag.startScreen.y
      );
      if (!this.drag.active && dist >= 6) {
        this.drag.active = true;
        this.capturePointerSafe(e.pointerId);
        this.setCursor('grabbing');
        this.emit('interactionChange', { active: true });
      }
      if (this.drag.active) {
        this.drag.currentScreen = screen;
        this.drag.currentWorld = world;
        this.drag.dropTarget = this.computeMagneticDropTarget(this.drag.primaryId, world);
        this.requestRender({ overlay: true });
      }
      return;
    }

    // Hover feedback (only when pointer is inside container bounds in idle Select mode)
    if (
      screen.x < 0 ||
      screen.y < 0 ||
      screen.x > this.camera.viewportWidth ||
      screen.y > this.camera.viewportHeight
    ) {
      if (this.hoveredId !== null || this.hoveredToggleId !== null) {
        this.hoveredId = null;
        this.hoveredToggleId = null;
        this.updateIdleCursor();
        this.requestRender({ overlay: true });
      }
      return;
    }

    const toggleHit = this.spatialIndex.hitTestCollapseToggle(world.x, world.y, (n) =>
      this.isCollapseToggleInteractive(n)
    );
    const nodeHit = toggleHit
      ? null
      : (this.spatialIndex.hitTestNode(world.x, world.y) ?? this.isInActiveToggleCorridor(world));
    const nextHoverId = nodeHit?.id ?? null;
    const nextToggleId = toggleHit?.id ?? null;

    if (nextHoverId !== this.hoveredId || nextToggleId !== this.hoveredToggleId) {
      this.hoveredId = nextHoverId;
      this.hoveredToggleId = nextToggleId;
      this.updateIdleCursor();
      this.requestRender({ overlay: true });
    }
  };

  private handlePointerUp = (): void => {
    if (this.isPanning) {
      this.isPanning = false;
      this.releasePointerCaptureSafe();
      this.updateIdleCursor();
      this.emit('interactionChange', { active: false });
      if (this.fastMotionPainted) {
        this.fastMotionPainted = false;
        this.requestRender({ static: true });
      }
      this.emit('metrics', { ...this.metrics });
      return;
    }

    if (this.marquee) {
      this.marquee = null;
      this.releasePointerCaptureSafe();
      this.emit('interactionChange', { active: false });
      this.requestRender({ overlay: true });
      return;
    }

    if (this.drag) {
      const dragState = this.drag;
      this.drag = null;
      this.releasePointerCaptureSafe();
      this.updateIdleCursor();

      if (dragState.active && dragState.dropTarget) {
        const dt = dragState.dropTarget;
        this.doc.moveNode(
          dragState.primaryId,
          dt.parentId,
          dt.insertIndex,
          dt.parentId === this.layout.rootId ? dt.side : undefined
        );
        this.selectNode(dragState.primaryId, false);
      }
      if (dragState.active) {
        this.emit('interactionChange', { active: false });
      }
      this.requestRender({ overlay: true });
    }
  };

  private handleDoubleClick = (e: MouseEvent): void => {
    if (this.inputSuspended || e.target !== this.container || this.dragMode === 'pan' || this.isSpacePressed) return;
    this.refreshContainerRect();
    const screen = this.getLocalScreenPoint(e);
    const world = this.camera.screenToWorld(screen.x, screen.y);
    const hit = this.spatialIndex.hitTestNode(world.x, world.y);
    if (hit) {
      this.startEdit(hit.id, true);
    }
  };

  // ==================== Drag & Drop Target Computation ====================

  private isDescendant(possibleAncestorId: NodeId, candidateId: NodeId): boolean {
    if (possibleAncestorId === candidateId) return true;
    const tree = this.doc.getTree();
    let curr = tree.nodes[candidateId];
    let guard = 0;
    while (curr && curr.parentId && guard < 10_000) {
      if (curr.parentId === possibleAncestorId) return true;
      curr = tree.nodes[curr.parentId];
      guard++;
    }
    return false;
  }

  private computeMagneticDropTarget(draggingId: NodeId, world: Point): DropTarget | null {
    const candidates = this.spatialIndex.findNearestInRadius(world.x, world.y, 200);
    let bestNode: LayoutNode | null = null;
    let bestDist = Infinity;

    for (const c of candidates) {
      if (this.isDescendant(draggingId, c.id)) continue;
      const cx = c.x + c.width * 0.5;
      const cy = c.y + c.height * 0.5;
      // Compute distance from pointer to node bounding box
      const dx = Math.max(c.x - world.x, 0, world.x - (c.x + c.width));
      const dy = Math.max(c.y - world.y, 0, world.y - (c.y + c.height));
      const dist = Math.hypot(dx, dy) + Math.hypot(world.x - cx, world.y - cy) * 0.08;
      if (dist < bestDist) {
        bestDist = dist;
        bestNode = c;
      }
    }

    if (!bestNode || bestDist > 160) return null;

    const indicatorW = 104;
    const indicatorH = 26;
    const gap = this.theme.layout.levelGapBranch;

    // Root node always accepts as child (left or right depending on cursor X in mindmap mode)
    if (bestNode.depth === 0) {
      const side: 'left' | 'right' =
        this.layoutEngine.getMode() === 'right'
          ? 'right'
          : world.x < bestNode.x + bestNode.width * 0.5
            ? 'left'
            : 'right';
      const anchorX = side === 'right' ? bestNode.x + bestNode.width : bestNode.x;
      const anchorY = bestNode.y + bestNode.height * 0.5;
      const rectX =
        side === 'right'
          ? anchorX + this.theme.layout.levelGapRoot
          : anchorX - this.theme.layout.levelGapRoot - indicatorW;
      return {
        type: 'child',
        targetId: bestNode.id,
        parentId: bestNode.id,
        insertIndex: bestNode.data.children.length,
        side,
        anchorPoint: { x: anchorX, y: anchorY },
        indicatorRect: {
          x: rectX,
          y: world.y - indicatorH * 0.5,
          width: indicatorW,
          height: indicatorH,
        },
      };
    }

    const relY = (world.y - bestNode.y) / Math.max(1, bestNode.height);
    const parentLayout = bestNode.parentId ? this.layout.nodes.get(bestNode.parentId) : null;
    const parentData = bestNode.parentId ? this.doc.getNode(bestNode.parentId) : null;
    const targetSide: 'left' | 'right' = bestNode.side === 'left' ? 'left' : 'right';

    // Top 26% or bottom 26% -> reorder as sibling (before / after)
    if (parentLayout && parentData && (relY < 0.26 || relY > 0.74)) {
      const idx = parentData.children.indexOf(bestNode.id);
      const isBefore = relY < 0.26;
      const insertIndex = isBefore ? idx : idx + 1;
      const anchorX =
        targetSide === 'right' ? parentLayout.x + parentLayout.width : parentLayout.x;
      const anchorY =
        parentLayout.style.shape === 'underline'
          ? parentLayout.y + parentLayout.height
          : parentLayout.y + parentLayout.height * 0.5;

      const indicatorY = isBefore
        ? bestNode.y - indicatorH - 4
        : bestNode.y + bestNode.height + 4;

      return {
        type: isBefore ? 'before' : 'after',
        targetId: bestNode.id,
        parentId: parentLayout.id,
        insertIndex,
        side: targetSide,
        anchorPoint: { x: anchorX, y: anchorY },
        indicatorRect: {
          x: targetSide === 'right' ? bestNode.x : bestNode.x + bestNode.width - indicatorW,
          y: indicatorY,
          width: indicatorW,
          height: indicatorH,
        },
      };
    }

    // Middle zone -> attach as child of bestNode
    const anchorX = targetSide === 'right' ? bestNode.x + bestNode.width : bestNode.x;
    const anchorY =
      bestNode.style.shape === 'underline'
        ? bestNode.y + bestNode.height
        : bestNode.y + bestNode.height * 0.5;
    const rectX = targetSide === 'right' ? anchorX + gap : anchorX - gap - indicatorW;

    return {
      type: 'child',
      targetId: bestNode.id,
      parentId: bestNode.id,
      insertIndex: bestNode.data.children.length,
      side: targetSide,
      anchorPoint: { x: anchorX, y: anchorY },
      indicatorRect: {
        x: rectX,
        y: anchorY - indicatorH * 0.5,
        width: indicatorW,
        height: indicatorH,
      },
    };
  }

  // ==================== Keyboard Shortcuts & Spatial Navigation ====================

  private handleWindowBlur = (): void => {
    if (this.isSpacePressed || this.spaceUsedForPan || this.isPanning) {
      this.isSpacePressed = false;
      this.spaceUsedForPan = false;
      this.isPanning = false;
      this.releasePointerCaptureSafe();
      this.updateIdleCursor();
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    if (this.inputSuspended) return;
    if (e.code === 'Space') {
      const shouldStartEdit =
        this.dragMode === 'select' &&
        this.isSpacePressed &&
        !this.spaceUsedForPan &&
        !this.editor.isEditing();
      this.isSpacePressed = false;
      this.spaceUsedForPan = false;
      this.updateIdleCursor();
      if (shouldStartEdit && this.selectedIds.size === 1) {
        const id = this.getPrimarySelectedId();
        if (id) this.startEdit(id, true);
      }
    }
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.inputSuspended) return;
    // Ignore shortcuts when typing in external inputs (e.g., Outline panel or search box)
    const active = document.activeElement;
    if (
      this.editor.isEditing() ||
      (active &&
        active !== this.container &&
        active !== document.body &&
        (active.tagName === 'INPUT' ||
          active.tagName === 'TEXTAREA' ||
          (active as HTMLElement).isContentEditable))
    ) {
      return;
    }

    const mod = e.metaKey || e.ctrlKey;

    if (e.code === 'Space') {
      e.preventDefault();
      if (e.repeat) {
        // Holding Space down (rather than a quick tap) counts as temporary pan hold, not tap-to-edit
        if (this.isSpacePressed) {
          this.spaceUsedForPan = true;
        }
        return;
      }
      if (this.dragMode === 'pan') {
        // In Pan-only mode, tapping Space switches back to Select mode
        this.setDragMode('select');
        return;
      }
      // In Select mode, holding Space temporarily pans on drag without activating the pan icon
      this.isSpacePressed = true;
      this.spaceUsedForPan = false;
      if (this.hoveredId !== null || this.hoveredToggleId !== null) {
        this.hoveredId = null;
        this.hoveredToggleId = null;
        this.requestRender({ overlay: true });
      }
      this.setCursor('grab');
      return;
    }

    // Fit View & Zoom shortcuts remain available in both modes (pure camera navigation)
    if ((mod && e.key === '0') || (e.shiftKey && e.key === '!')) {
      e.preventDefault();
      this.fitView(true);
      return;
    }
    if (mod && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      this.setZoom(this.camera.zoom * 1.2, true);
      return;
    }
    if (mod && e.key === '-') {
      e.preventDefault();
      this.setZoom(this.camera.zoom / 1.2, true);
      return;
    }

    // Mode switches: H = pan mode, V = select mode
    if (!mod && !e.altKey && !e.shiftKey) {
      const key = e.key.toLowerCase();
      if (key === 'h') {
        e.preventDefault();
        this.setDragMode('pan');
        return;
      }
      if (key === 'v') {
        e.preventDefault();
        this.setDragMode('select');
        return;
      }
    }

    // Pan-only mode (or temporary Space-pan): disallow all selection, clipboard, and editing shortcuts
    if (this.dragMode === 'pan' || this.isSpacePressed) {
      return;
    }

    // Undo / Redo
    if (mod && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) {
        this.doc.redo();
      } else {
        this.doc.undo();
      }
      return;
    }
    if (mod && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      this.doc.redo();
      return;
    }

    // Collapse / Expand: Cmd/Ctrl + /
    if (mod && e.key === '/') {
      e.preventDefault();
      this.toggleCollapseSelected();
      return;
    }

    // Copy selected subtree as Markdown
    if (mod && e.key.toLowerCase() === 'c') {
      if (this.getPrimarySelectedId()) {
        e.preventDefault();
        void this.copySelectedToClipboard();
      }
      return;
    }

    // Cut selected subtree
    if (mod && e.key.toLowerCase() === 'x') {
      const selId = this.getPrimarySelectedId();
      if (selId && selId !== this.layout.rootId) {
        e.preventDefault();
        void this.cutSelectedToClipboard();
      }
      return;
    }

    // Paste multi-line indented text / Markdown list as structured subtree
    if (mod && e.key.toLowerCase() === 'v') {
      e.preventDefault();
      void this.pasteFromClipboard();
      return;
    }

    // Tab: add child node; Shift+Tab: insert parent node
    if (e.key === 'Tab') {
      e.preventDefault();
      if (e.shiftKey) {
        this.insertParentForSelected();
      } else {
        this.addChildToSelected();
      }
      return;
    }

    // Enter: add sibling below; Shift+Enter: add sibling above
    if (e.key === 'Enter') {
      e.preventDefault();
      this.addSiblingToSelected(e.shiftKey ? 'before' : 'after');
      return;
    }

    // F2: edit selected node
    if (e.key === 'F2') {
      e.preventDefault();
      const id = this.getPrimarySelectedId();
      if (id) this.startEdit(id, true);
      return;
    }

    // Backspace / Delete: delete selected node(s)
    if (e.key === 'Backspace' || e.key === 'Delete') {
      e.preventDefault();
      this.deleteSelected();
      return;
    }

    // Spatial Arrow Key Navigation
    if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight'
    ) {
      e.preventDefault();
      this.navigateByArrow(e.key);
    }
  };

  private navigateByArrow(dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): void {
    const currId = this.getPrimarySelectedId() ?? this.layout.rootId;
    const curr = this.layout.nodes.get(currId);
    if (!curr) return;

    const tree = this.doc.getTree();

    if (dir === 'ArrowUp' || dir === 'ArrowDown') {
      const parent = curr.parentId ? this.layout.nodes.get(curr.parentId) : null;
      if (parent) {
        const sameSideSibs = parent.visibleChildren
          .map((cid) => this.layout.nodes.get(cid))
          .filter((n): n is LayoutNode => Boolean(n && n.side === curr.side));
        const idx = sameSideSibs.findIndex((n) => n.id === curr.id);
        const nextIdx = dir === 'ArrowUp' ? idx - 1 : idx + 1;
        if (nextIdx >= 0 && nextIdx < sameSideSibs.length) {
          this.selectNode(sameSideSibs[nextIdx].id, true);
          return;
        }
      }
      // Fallback: nearest node spatially above/below at similar X
      const nearest = this.findSpatialNeighbor(curr, dir);
      if (nearest) this.selectNode(nearest.id, true);
      return;
    }

    // Horizontal navigation respects bidirectional side
    if (curr.depth === 0) {
      const wantSide = dir === 'ArrowRight' ? 'right' : 'left';
      const sideChildren = curr.visibleChildren
        .map((cid) => this.layout.nodes.get(cid))
        .filter((n): n is LayoutNode => Boolean(n && n.side === wantSide));
      if (sideChildren.length > 0) {
        const mid = sideChildren[Math.floor(sideChildren.length / 2)];
        this.selectNode(mid.id, true);
      }
      return;
    }

    const towardChildren =
      (curr.side === 'right' && dir === 'ArrowRight') ||
      (curr.side === 'left' && dir === 'ArrowLeft');

    if (towardChildren) {
      if (curr.data.collapsed && curr.data.children.length > 0) {
        this.doc.toggleCollapse(curr.id);
        const refreshed = this.layout.nodes.get(curr.id);
        if (refreshed && refreshed.visibleChildren.length > 0) {
          this.selectNode(refreshed.visibleChildren[0], true);
        }
        return;
      }
      if (curr.visibleChildren.length > 0) {
        const mid = curr.visibleChildren[Math.floor(curr.visibleChildren.length / 2)];
        this.selectNode(mid, true);
      }
    } else if (curr.parentId && tree.nodes[curr.parentId]) {
      this.selectNode(curr.parentId, true);
    }
  }

  private findSpatialNeighbor(
    origin: LayoutNode,
    dir: 'ArrowUp' | 'ArrowDown'
  ): LayoutNode | null {
    const ox = origin.x + origin.width * 0.5;
    const oy = origin.y + origin.height * 0.5;
    let best: LayoutNode | null = null;
    let bestScore = Infinity;

    for (const n of this.layout.nodes.values()) {
      if (n.id === origin.id || n.depth !== origin.depth || n.side !== origin.side) continue;
      const ny = n.y + n.height * 0.5;
      const dy = dir === 'ArrowUp' ? oy - ny : ny - oy;
      if (dy <= 4) continue;
      const dx = Math.abs(n.x + n.width * 0.5 - ox);
      const score = dy + dx * 0.6;
      if (score < bestScore) {
        bestScore = score;
        best = n;
      }
    }
    return best;
  }

  private serializeSubtreeToIndentedText(id: NodeId, depth: number): string {
    const node = this.doc.getNode(id);
    if (!node) return '';
    const prefix = '  '.repeat(depth) + '- ';
    const lines = [prefix + node.text.replace(/\n/g, ' ')];
    for (const cid of node.children) {
      lines.push(this.serializeSubtreeToIndentedText(cid, depth + 1));
    }
    return lines.join('\n');
  }
}
