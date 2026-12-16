import type {
  MindmapEngine,
  MindmapNodeData,
  MindmapTreeData,
  NodeId,
  PriorityLevel,
} from '@raymind/core';
import type { MindmapDocument } from '@raymind/store';
import { getBranchColor } from '@raymind/theme';

const DEFAULT_MAX_OUTLINE_ROWS = 800;
const EDIT_COMMIT_DELAY_MS = 600;
const PRIORITY_OPTIONS: readonly PriorityLevel[] = ['P0', 'P1', 'P2', 'P3'];

function createMiniProgressSvg(pct: number, size = 12): string {
  const r = 5;
  const cx = 6;
  const cy = 6;
  if (pct <= 0) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 12 12" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.55"/></svg>`;
  }
  if (pct >= 100) {
    return `<svg width="${size}" height="${size}" viewBox="0 0 12 12" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor"/></svg>`;
  }
  const angle = (pct / 100) * Math.PI * 2 - Math.PI * 0.5;
  const ex = cx + r * Math.cos(angle);
  const ey = cy + r * Math.sin(angle);
  const largeArc = pct > 50 ? 1 : 0;
  return `<svg width="${size}" height="${size}" viewBox="0 0 12 12" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" opacity="0.18"/><path d="M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)} Z" fill="currentColor"/></svg>`;
}

const CHEVRON_SVG =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" /></svg>';

const PLUS_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9" /><path d="M3.5 8h9" /></svg>';

const CLOSE_SVG =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7" /><path d="M11.5 4.5l-7 7" /></svg>';

const PRIORITY_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3.5 13.75V2.75" /><path d="M3.5 3.25h8.25l-1.9 2.75 1.9 2.75H3.5" /></svg>';

const TAG_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6.2 2.5L4.8 13.5" /><path d="M11.2 2.5L9.8 13.5" /><path d="M2.8 6h10.8" /><path d="M2.4 10h10.8" /></svg>';

const TAG_REMOVE_SVG =
  '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>';

interface PendingTextEdit {
  id: NodeId;
  originalText: string;
  draftText: string;
}

interface PendingProgressDraft {
  id: NodeId;
  original: number | undefined;
  value: number;
}

export type OutlineMetaPopoverKind = 'priority' | 'progress' | 'tag';

export interface OutlineTextSelection {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

export type OutlineContextMenuPayload =
  | {
      readonly kind: 'node';
      readonly nodeId: NodeId;
      readonly clientX: number;
      readonly clientY: number;
      readonly textSelection: OutlineTextSelection | null;
    }
  | {
      readonly kind: 'blank';
      readonly clientX: number;
      readonly clientY: number;
    };

export interface OutlineViewCallbacks {
  readonly onContextMenu?: (payload: OutlineContextMenuPayload) => void;
  readonly onBeforeOpenPopover?: () => void;
  readonly onScroll?: () => void;
}

interface ActiveMetaPopover {
  nodeId: NodeId;
  kind: OutlineMetaPopoverKind;
  anchorRect: DOMRect;
  preferredX?: number;
}

/**
 * Full-page bidirectional Outliner Mode sharing the exact same MindmapDocument tree.
 * Renders a unified tree starting from the root title with aligned structural guide lines,
 * subtle hover tint, inline Priority / Progress / Tag popovers, custom context menu hooks,
 * keyboard navigation (ArrowUp/Down, Alt+ArrowUp/Down, Tab/Shift+Tab, Enter, Cmd+/),
 * and session-merged Undo commits.
 */
export class OutlineViewController {
  private readonly panelEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly doc: MindmapDocument;
  private readonly engine: MindmapEngine;
  private readonly callbacks: OutlineViewCallbacks;
  private readonly metaPopoverEl: HTMLDivElement;

  private isVisible = false;
  private isInternalCommit = false;
  private isScrubbingProgress = false;
  private selectedId: NodeId | null = null;
  private contextTargetId: NodeId | null = null;
  private maxRows = DEFAULT_MAX_OUTLINE_ROWS;
  private pendingEdit: PendingTextEdit | null = null;
  private pendingProgressDraft: PendingProgressDraft | null = null;
  private commitTimer: ReturnType<typeof setTimeout> | null = null;
  private activeMetaPopover: ActiveMetaPopover | null = null;
  private inputById = new Map<NodeId, HTMLInputElement>();
  private rowById = new Map<NodeId, HTMLElement>();

  private readonly unsubDoc: () => void;
  private readonly unsubSelection: () => void;
  private readonly unsubTheme: () => void;

  constructor(
    panelEl: HTMLElement,
    bodyEl: HTMLElement,
    doc: MindmapDocument,
    engine: MindmapEngine,
    callbacks: OutlineViewCallbacks = {}
  ) {
    this.panelEl = panelEl;
    this.bodyEl = bodyEl;
    this.doc = doc;
    this.engine = engine;
    this.callbacks = callbacks;

    this.metaPopoverEl = document.createElement('div');
    this.metaPopoverEl.className = 'outline-meta-popover mm-popover-subpanel hidden';
    this.metaPopoverEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.metaPopoverEl.addEventListener('click', (e) => e.stopPropagation());
    this.metaPopoverEl.addEventListener('contextmenu', (e) => e.preventDefault());
    document.body.appendChild(this.metaPopoverEl);

    this.unsubDoc = this.doc.subscribe((ev) => {
      if (ev.kind === 'replace') {
        this.maxRows = DEFAULT_MAX_OUTLINE_ROWS;
        this.discardPendingEdit();
        this.discardPendingProgress();
        this.contextTargetId = null;
        this.closeMetaPopover(true);
      }
      if (!this.isVisible || this.isInternalCommit || this.isScrubbingProgress) return;
      this.render();
    });

    this.unsubSelection = this.engine.on('selectionChange', ({ selectedIds }) => {
      this.selectedId = selectedIds[0] ?? null;
      if (this.isVisible) {
        this.highlightSelectedRow();
      }
    });

    this.unsubTheme = this.engine.on('themeChange', () => {
      if (this.isVisible) {
        const focusedId = this.getFocusedNodeId();
        this.render(focusedId ?? undefined, false);
      }
    });

    window.addEventListener('pointerdown', this.handleWindowPointerDown);
    window.addEventListener('keydown', this.handleWindowKeyDown);
    window.addEventListener('resize', this.handleRepositionPopover);
    this.panelEl.addEventListener('scroll', this.handlePanelScroll, { passive: true });
    this.panelEl.addEventListener('contextmenu', this.handleContextMenu);
  }

  public setVisible(visible: boolean): void {
    if (this.isVisible === visible) return;
    if (!visible) {
      this.flushPendingEdit(true);
      this.setContextTarget(null);
      this.closeMetaPopover(true);
    }
    this.isVisible = visible;
    this.panelEl.classList.toggle('hidden', !visible);
    if (visible) {
      this.selectedId = this.engine.getPrimarySelectedId() ?? this.doc.getTree().rootId;
      this.render();
      this.scrollSelectedIntoView();
    }
  }

  public getVisible(): boolean {
    return this.isVisible;
  }

  public getSelectedNodeId(): NodeId | null {
    return this.selectedId;
  }

  public setContextTarget(nodeId: NodeId | null): void {
    if (this.contextTargetId === nodeId) return;
    this.contextTargetId = nodeId;
    for (const [id, row] of this.rowById) {
      row.classList.toggle('context-active', id === nodeId);
    }
  }

  public focusNode(nodeId: NodeId, selectAll = true): void {
    this.selectedId = nodeId;
    this.highlightSelectedRow();
    const input = this.inputById.get(nodeId);
    if (!input) return;
    input.focus({ preventScroll: false });
    if (selectAll) {
      input.select();
    } else {
      const len = input.value.length;
      input.setSelectionRange(len, len);
    }
  }

  public replaceInputSelection(
    nodeId: NodeId,
    start: number,
    end: number,
    replacement: string
  ): void {
    this.flushPendingEdit();
    const node = this.doc.getNode(nodeId);
    if (!node) return;
    const safeStart = Math.max(0, Math.min(node.text.length, start));
    const safeEnd = Math.max(safeStart, Math.min(node.text.length, end));
    const nextText = node.text.slice(0, safeStart) + replacement + node.text.slice(safeEnd);
    this.runTreeMutation(() => {
      this.doc.updateNode(nodeId, { text: nextText });
    });
    this.selectedId = nodeId;
    this.render();
    const input = this.inputById.get(nodeId);
    if (input) {
      const caret = safeStart + replacement.length;
      input.focus({ preventScroll: false });
      input.setSelectionRange(caret, caret);
    }
  }

  public addChildAndFocus(parentId: NodeId): NodeId | null {
    if (!this.doc.getNode(parentId)) return null;
    this.closeMetaPopover();
    this.flushPendingEdit();
    const childId = this.runTreeMutation(() => this.doc.addChild(parentId, ''));
    this.selectedId = childId;
    this.render(childId, true);
    return childId;
  }

  public addSiblingAndFocus(nodeId: NodeId, position: 'before' | 'after'): NodeId | null {
    this.closeMetaPopover();
    this.flushPendingEdit();
    const siblingId = this.runTreeMutation(() => this.doc.addSibling(nodeId, '', position));
    if (!siblingId) return null;
    this.selectedId = siblingId;
    this.render(siblingId, true);
    return siblingId;
  }

  public insertParentAndFocus(nodeId: NodeId): NodeId | null {
    this.closeMetaPopover();
    this.flushPendingEdit();
    const parentId = this.runTreeMutation(() => this.doc.insertParent(nodeId, ''));
    if (!parentId) return null;
    this.selectedId = parentId;
    this.render(parentId, true);
    return parentId;
  }

  public indentAndKeepFocus(nodeId: NodeId): boolean {
    this.closeMetaPopover();
    this.flushPendingEdit();
    const changed = this.runTreeMutation(() => this.doc.indentNode(nodeId));
    if (changed) {
      this.selectedId = nodeId;
      this.render(nodeId, false);
    }
    return changed;
  }

  public outdentAndKeepFocus(nodeId: NodeId): boolean {
    this.closeMetaPopover();
    this.flushPendingEdit();
    const changed = this.runTreeMutation(() => this.doc.outdentNode(nodeId));
    if (changed) {
      this.selectedId = nodeId;
      this.render(nodeId, false);
    }
    return changed;
  }

  public moveSiblingOrder(nodeId: NodeId, delta: -1 | 1): boolean {
    const node = this.doc.getNode(nodeId);
    if (!node || !node.parentId) return false;
    const parent = this.doc.getNode(node.parentId);
    if (!parent) return false;
    const idx = parent.children.indexOf(nodeId);
    if (idx === -1) return false;
    const targetIdx = idx + delta;
    if (targetIdx < 0 || targetIdx >= parent.children.length) return false;

    this.closeMetaPopover();
    this.flushPendingEdit();
    // MindmapDocument.moveNode decrements insertIndex by 1 when moving downward within the same parent
    const insertIndex = delta > 0 ? idx + 2 : idx - 1;
    const moved = this.runTreeMutation(() =>
      this.doc.moveNode(nodeId, parent.id, insertIndex, node.side)
    );
    if (moved) {
      this.selectedId = nodeId;
      this.render(nodeId, false);
    }
    return moved;
  }

  public toggleCollapseAndKeepFocus(nodeId: NodeId): void {
    const node = this.doc.getNode(nodeId);
    if (!node || node.parentId === null || node.children.length === 0) return;
    this.closeMetaPopover();
    this.flushPendingEdit();
    this.runTreeMutation(() => this.doc.toggleCollapse(nodeId));
    this.selectedId = nodeId;
    this.render(nodeId, false);
  }

  public deleteNodeAndFocus(nodeId: NodeId, promoteChildren = false): void {
    if (nodeId === this.doc.getTree().rootId || !this.doc.getNode(nodeId)) return;
    this.closeMetaPopover();

    if (promoteChildren) {
      this.flushPendingEdit();
      const fallback = this.runTreeMutation(() => this.doc.deleteNodePromoteChildren(nodeId));
      const nextFocus = fallback ?? this.doc.getTree().rootId;
      this.selectedId = nextFocus;
      this.render(nextFocus, false);
      return;
    }

    const prevTargetId = this.findAdjacentNodeId(nodeId, -1);
    if (this.pendingEdit?.id === nodeId) {
      this.discardPendingEdit();
    } else {
      this.flushPendingEdit();
    }
    const fallback = this.runTreeMutation(() => this.doc.deleteNodes([nodeId]));
    const nextFocus =
      (prevTargetId && this.doc.getNode(prevTargetId) ? prevTargetId : null) ??
      fallback ??
      this.doc.getTree().rootId;
    this.selectedId = nextFocus;
    this.render(nextFocus, false);
  }

  public openMetaPopover(
    nodeId: NodeId,
    kind: OutlineMetaPopoverKind,
    anchorX?: number
  ): void {
    if (!this.doc.getNode(nodeId)) return;
    this.flushPendingEdit();
    this.callbacks.onBeforeOpenPopover?.();

    const row = this.rowById.get(nodeId);
    if (!row) return;
    const badgeEl = row.querySelector<HTMLElement>(`[data-meta-badge="${kind}"]`);
    const triggerEl = row.querySelector<HTMLElement>(`button[data-meta-trigger="${kind}"]`);
    const anchorEl = typeof anchorX === 'number' ? row : (badgeEl ?? triggerEl ?? row);

    this.selectedId = nodeId;
    this.highlightSelectedRow();
    this.activeMetaPopover = {
      nodeId,
      kind,
      anchorRect: anchorEl.getBoundingClientRect(),
      preferredX: typeof anchorX === 'number' ? anchorX - 16 : undefined,
    };
    this.syncPopoverOpenRowClasses();
    this.renderMetaPopoverContents(kind === 'tag');
  }

  /**
   * Immediately flushes any in-progress keystroke or progress-slider draft into a clean Undo snapshot.
   * Call before Undo/Redo, Save/Export, or switching back to Mindmap mode.
   */
  public flushPendingEdit(silent = false): boolean {
    const progressCommitted = this.commitPendingProgress(silent);
    if (this.commitTimer !== null) {
      clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
    if (!this.pendingEdit) return progressCommitted;
    const { id, originalText, draftText } = this.pendingEdit;
    this.pendingEdit = null;

    const node = this.doc.getNode(id);
    if (!node || originalText === draftText) return progressCommitted;

    // Momentarily restore originalText so doc.updateNode records 1 clean Undo snapshot
    node.text = originalText;
    this.runTreeMutation(() => {
      this.doc.updateNode(id, { text: draftText });
    });
    return true;
  }

  public destroy(): void {
    this.discardPendingEdit();
    this.discardPendingProgress();
    this.contextTargetId = null;
    this.closeMetaPopover(true);
    this.unsubDoc();
    this.unsubSelection();
    this.unsubTheme();
    window.removeEventListener('pointerdown', this.handleWindowPointerDown);
    window.removeEventListener('keydown', this.handleWindowKeyDown);
    window.removeEventListener('resize', this.handleRepositionPopover);
    this.panelEl.removeEventListener('scroll', this.handlePanelScroll);
    this.panelEl.removeEventListener('contextmenu', this.handleContextMenu);
    this.metaPopoverEl.remove();
    this.inputById.clear();
    this.rowById.clear();
  }

  public render(focusNodeId?: NodeId, selectAll = true): void {
    const tree = this.doc.getTree();
    const rootNode = tree.nodes[tree.rootId];
    if (!rootNode) {
      this.bodyEl.innerHTML = '';
      this.inputById.clear();
      this.rowById.clear();
      this.closeMetaPopover(true);
      return;
    }

    const theme = this.engine.getTheme();
    const totalNodes = Object.keys(tree.nodes).length;
    const primaryBranchCount = rootNode.children.length;
    const rootAccent = theme.nodes.root.borderColor ?? theme.nodes.root.backgroundColor;

    const frag = document.createDocumentFragment();
    this.inputById.clear();
    this.rowById.clear();

    // 1. Unified Tree starting from Root Title with continuous structural guide lines
    const treeContainer = document.createElement('div');
    treeContainer.className = 'outline-tree';
    treeContainer.setAttribute('role', 'tree');

    const rootBranchEl = document.createElement('div');
    rootBranchEl.className = 'outline-branch depth-0';
    rootBranchEl.style.setProperty('--branch-color', rootAccent);
    rootBranchEl.setAttribute('role', 'treeitem');
    rootBranchEl.setAttribute('aria-expanded', 'true');

    const titleRow = document.createElement('div');
    titleRow.className =
      'outline-row outline-doc-title-row' +
      (rootNode.id === this.selectedId ? ' selected' : '') +
      (rootNode.id === this.contextTargetId ? ' context-active' : '') +
      (this.activeMetaPopover?.nodeId === rootNode.id ? ' popover-open' : '');
    titleRow.dataset.nodeId = rootNode.id;
    this.rowById.set(rootNode.id, titleRow);

    const rootBullet = document.createElement('span');
    rootBullet.className = 'outline-root-bullet';
    rootBullet.style.setProperty('--bullet-color', rootAccent);
    titleRow.appendChild(rootBullet);

    const rootInput = document.createElement('input');
    rootInput.type = 'text';
    rootInput.className = 'outline-doc-title-input';
    rootInput.value = rootNode.text;
    rootInput.placeholder = '输入中心主题...';
    rootInput.setAttribute('aria-label', '中心主题');
    this.bindInputHandlers(rootInput, rootNode.id, 0);
    this.inputById.set(rootNode.id, rootInput);
    titleRow.appendChild(rootInput);

    const rootBadges = this.buildMetadataBadges(rootNode, rootAccent, 0);
    if (rootBadges) {
      titleRow.appendChild(rootBadges);
    }

    titleRow.appendChild(this.buildRowActions(rootNode.id, true));
    titleRow.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      if (document.activeElement !== rootInput) {
        rootInput.focus();
      }
    });

    rootBranchEl.appendChild(titleRow);

    let renderedCount = 1;
    let truncated = false;

    const buildBranch = (id: NodeId, depth: number, branchColor: string): HTMLElement | null => {
      if (renderedCount >= this.maxRows) {
        truncated = true;
        return null;
      }
      const node = tree.nodes[id];
      if (!node) return null;
      renderedCount++;

      const branchEl = document.createElement('div');
      branchEl.className = `outline-branch depth-${Math.min(depth, 4)}`;
      branchEl.style.setProperty('--branch-color', branchColor);
      branchEl.setAttribute('role', 'treeitem');
      if (node.children.length > 0) {
        branchEl.setAttribute('aria-expanded', String(!node.collapsed));
      }

      const row = document.createElement('div');
      row.className =
        'outline-row' +
        (id === this.selectedId ? ' selected' : '') +
        (id === this.contextTargetId ? ' context-active' : '') +
        (this.activeMetaPopover?.nodeId === id ? ' popover-open' : '');
      row.dataset.nodeId = id;
      this.rowById.set(id, row);

      // Collapse chevron toggle
      const hasChildren = node.children.length > 0;
      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.tabIndex = -1;
      toggleBtn.className =
        'outline-toggle' + (hasChildren ? (node.collapsed ? ' collapsed' : ' expanded') : ' leaf');
      if (hasChildren) {
        toggleBtn.innerHTML = CHEVRON_SVG;
        toggleBtn.title = node.collapsed ? '展开子节点 (⌘/)' : '折叠子节点 (⌘/)';
        toggleBtn.setAttribute('aria-label', node.collapsed ? '展开子节点' : '折叠子节点');
        toggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          this.flushPendingEdit();
          this.doc.toggleCollapse(id);
        });
      }
      row.appendChild(toggleBtn);

      // Branch-colored bullet
      const bullet = document.createElement('span');
      bullet.className = `outline-bullet depth-${Math.min(depth, 3)}`;
      bullet.style.setProperty('--bullet-color', branchColor);
      row.appendChild(bullet);

      // Editable node input
      const input = document.createElement('input');
      input.type = 'text';
      input.className = `outline-input depth-${Math.min(depth, 3)}`;
      input.value = node.text;
      input.placeholder = '输入主题...';
      this.bindInputHandlers(input, id, depth);
      this.inputById.set(id, input);
      row.appendChild(input);

      // Inline clickable metadata badges (priority, progress, tags, folded descendant count)
      const hiddenCount = hasChildren && node.collapsed ? this.countDescendants(tree, id) : 0;
      const badges = this.buildMetadataBadges(node, branchColor, hiddenCount);
      if (badges) {
        row.appendChild(badges);
      }

      // Hover quick actions (priority, tag, + add child, × delete)
      row.appendChild(this.buildRowActions(id, false));
      row.addEventListener('click', (e) => {
        if ((e.target as HTMLElement).closest('button')) return;
        if (document.activeElement !== input) {
          input.focus();
        }
      });

      branchEl.appendChild(row);

      if (hasChildren && !node.collapsed) {
        const childrenWrap = document.createElement('div');
        childrenWrap.className = 'outline-children';
        childrenWrap.setAttribute('role', 'group');
        for (const cid of node.children) {
          const childEl = buildBranch(cid, depth + 1, branchColor);
          if (childEl) childrenWrap.appendChild(childEl);
        }
        if (childrenWrap.childElementCount > 0) {
          branchEl.appendChild(childrenWrap);
        }
      }

      return branchEl;
    };

    // Root children indented directly from root title with structural vertical guide line
    const rootChildrenWrap = document.createElement('div');
    rootChildrenWrap.className = 'outline-children root-children';
    rootChildrenWrap.setAttribute('role', 'group');

    if (rootNode.children.length === 0) {
      const empty = document.createElement('button');
      empty.type = 'button';
      empty.className = 'outline-empty-cta';
      empty.innerHTML = `${PLUS_SVG}<span>点击此处或在标题按 Enter 添加第一个分支主题</span>`;
      empty.addEventListener('click', () => {
        this.flushPendingEdit();
        const nextId = this.doc.addChild(rootNode.id, '');
        this.selectedId = nextId;
        this.render(nextId, true);
      });
      rootChildrenWrap.appendChild(empty);
    } else {
      rootNode.children.forEach((cid, idx) => {
        const childNode = tree.nodes[cid];
        const colorIdx = childNode?.branchColorIndex ?? idx;
        const color = getBranchColor(theme, colorIdx).main;
        const branchEl = buildBranch(cid, 1, color);
        if (branchEl) rootChildrenWrap.appendChild(branchEl);
      });
    }

    rootBranchEl.appendChild(rootChildrenWrap);
    treeContainer.appendChild(rootBranchEl);
    frag.appendChild(treeContainer);

    if (truncated) {
      const note = document.createElement('div');
      note.className = 'outline-limit-note';
      const noteText = document.createElement('span');
      noteText.textContent = `当前导图共 ${totalNodes.toLocaleString()} 个节点，大纲已展示前 ${this.maxRows.toLocaleString()} 项以保持流畅交互。`;
      note.appendChild(noteText);

      const moreBtn = document.createElement('button');
      moreBtn.type = 'button';
      moreBtn.className = 'outline-action-btn';
      moreBtn.textContent = '继续加载 800 项';
      moreBtn.addEventListener('click', () => {
        this.maxRows += DEFAULT_MAX_OUTLINE_ROWS;
        this.render();
      });
      note.appendChild(moreBtn);
      frag.appendChild(note);
    }

    // 2. Bottom Footer: Node/Branch statistics + subtle keyboard cheat-sheet
    const footer = document.createElement('footer');
    footer.className = 'outline-footer';

    const statsEl = document.createElement('div');
    statsEl.className = 'outline-footer-stats';
    statsEl.textContent = `${totalNodes.toLocaleString()} 个节点 · ${primaryBranchCount} 个主分支`;
    footer.appendChild(statsEl);

    const hintEl = document.createElement('div');
    hintEl.className = 'outline-footer-hint';
    hintEl.innerHTML =
      '<span><kbd>Enter</kbd> 新增同级</span>' +
      '<span><kbd>Tab</kbd> / <kbd>⇧Tab</kbd> 缩进反缩进</span>' +
      '<span><kbd>↑</kbd> <kbd>↓</kbd> 切换节点</span>' +
      '<span><kbd>⌘/</kbd> 折叠展开</span>' +
      '<span><kbd>⌘\\</kbd> 切回脑图</span>';
    footer.appendChild(hintEl);
    frag.appendChild(footer);

    this.bodyEl.innerHTML = '';
    this.bodyEl.appendChild(frag);

    // Keep an open metadata popover synchronized after re-renders
    if (this.activeMetaPopover) {
      const pop = this.activeMetaPopover;
      if (!this.doc.getNode(pop.nodeId) || !this.rowById.has(pop.nodeId)) {
        this.closeMetaPopover(true);
      } else {
        this.syncMetaPopoverAnchor(pop.nodeId, pop.kind);
        this.renderMetaPopoverContents(pop.kind === 'tag');
      }
    }

    if (focusNodeId) {
      const target = this.inputById.get(focusNodeId);
      if (target) {
        target.focus({ preventScroll: false });
        if (selectAll) {
          target.select();
        } else {
          const len = target.value.length;
          target.setSelectionRange(len, len);
        }
      }
    }
  }

  private buildRowActions(nodeId: NodeId, isRoot: boolean): HTMLElement {
    const rowActions = document.createElement('div');
    rowActions.className = 'outline-row-actions';

    const prioBtn = document.createElement('button');
    prioBtn.type = 'button';
    prioBtn.tabIndex = -1;
    prioBtn.className =
      'outline-row-btn' +
      (this.activeMetaPopover?.nodeId === nodeId && this.activeMetaPopover.kind === 'priority'
        ? ' active'
        : '');
    prioBtn.dataset.metaTrigger = 'priority';
    prioBtn.innerHTML = PRIORITY_SVG;
    prioBtn.title = '设置优先级';
    prioBtn.setAttribute('aria-label', '设置优先级');
    prioBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleMetaPopover(nodeId, 'priority', prioBtn);
    });
    rowActions.appendChild(prioBtn);

    const tagBtn = document.createElement('button');
    tagBtn.type = 'button';
    tagBtn.tabIndex = -1;
    tagBtn.className =
      'outline-row-btn' +
      (this.activeMetaPopover?.nodeId === nodeId && this.activeMetaPopover.kind === 'tag'
        ? ' active'
        : '');
    tagBtn.dataset.metaTrigger = 'tag';
    tagBtn.innerHTML = TAG_SVG;
    tagBtn.title = '管理标签';
    tagBtn.setAttribute('aria-label', '管理标签');
    tagBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.toggleMetaPopover(nodeId, 'tag', tagBtn);
    });
    rowActions.appendChild(tagBtn);

    const addChildBtn = document.createElement('button');
    addChildBtn.type = 'button';
    addChildBtn.tabIndex = -1;
    addChildBtn.className = 'outline-row-btn';
    addChildBtn.innerHTML = PLUS_SVG;
    addChildBtn.title = isRoot ? '添加一级分支' : '添加子节点';
    addChildBtn.setAttribute('aria-label', isRoot ? '添加一级分支' : '添加子节点');
    addChildBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.addChildAndFocus(nodeId);
    });
    rowActions.appendChild(addChildBtn);

    if (!isRoot) {
      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.tabIndex = -1;
      deleteBtn.className = 'outline-row-btn danger';
      deleteBtn.innerHTML = CLOSE_SVG;
      deleteBtn.title = '删除节点';
      deleteBtn.setAttribute('aria-label', '删除节点');
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.deleteNodeAndFocus(nodeId, false);
      });
      rowActions.appendChild(deleteBtn);
    }

    return rowActions;
  }

  private buildMetadataBadges(
    node: MindmapNodeData,
    branchColor: string,
    hiddenDescendantCount: number
  ): HTMLElement | null {
    const hasPriority = Boolean(node.priority);
    const hasProgress = typeof node.progress === 'number';
    const hasTags = Boolean(node.tags && node.tags.length > 0);
    const hasFolded = hiddenDescendantCount > 0;
    if (!hasPriority && !hasProgress && !hasTags && !hasFolded) return null;

    const theme = this.engine.getTheme();
    const wrap = document.createElement('div');
    wrap.className = 'outline-badges';

    if (node.priority) {
      const pt = theme.priorities[node.priority];
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.tabIndex = -1;
      chip.className = 'outline-badge outline-badge-prio outline-badge-editable';
      chip.dataset.metaBadge = 'priority';
      chip.textContent = pt.label;
      chip.title = '点击修改优先级';
      chip.style.background = pt.bg;
      chip.style.color = pt.color;
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleMetaPopover(node.id, 'priority', chip);
      });
      wrap.appendChild(chip);
    }

    if (typeof node.progress === 'number') {
      const pct = Math.max(0, Math.min(100, node.progress));
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.tabIndex = -1;
      chip.className = 'outline-badge outline-badge-prog outline-badge-editable';
      chip.dataset.metaBadge = 'progress';
      chip.title = '点击修改进度';
      chip.style.color = branchColor;
      chip.innerHTML = `${createMiniProgressSvg(pct)}<span>${pct}%</span>`;
      chip.addEventListener('click', (e) => {
        e.stopPropagation();
        this.toggleMetaPopover(node.id, 'progress', chip);
      });
      wrap.appendChild(chip);
    }

    if (node.tags && node.tags.length > 0) {
      for (const tag of node.tags.slice(0, 4)) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.tabIndex = -1;
        chip.className = 'outline-badge outline-badge-tag outline-badge-editable';
        chip.dataset.metaBadge = 'tag';
        chip.textContent = `#${tag}`;
        chip.title = '点击管理标签';
        chip.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleMetaPopover(node.id, 'tag', chip);
        });
        wrap.appendChild(chip);
      }
      if (node.tags.length > 4) {
        const more = document.createElement('button');
        more.type = 'button';
        more.tabIndex = -1;
        more.className = 'outline-badge outline-badge-tag outline-badge-editable';
        more.textContent = `+${node.tags.length - 4}`;
        more.title = '点击查看或管理全部标签';
        more.addEventListener('click', (e) => {
          e.stopPropagation();
          this.toggleMetaPopover(node.id, 'tag', more);
        });
        wrap.appendChild(more);
      }
    }

    if (hiddenDescendantCount > 0) {
      const pill = document.createElement('button');
      pill.type = 'button';
      pill.tabIndex = -1;
      pill.className = 'outline-folded-pill';
      pill.style.borderColor = branchColor;
      pill.style.color = branchColor;
      pill.textContent = `${hiddenDescendantCount}`;
      pill.title = `已折叠 ${hiddenDescendantCount} 个子节点，点击展开`;
      pill.addEventListener('click', (e) => {
        e.stopPropagation();
        this.flushPendingEdit();
        this.doc.toggleCollapse(node.id);
      });
      wrap.appendChild(pill);
    }

    return wrap;
  }

  // ==================== Inline Priority, Progress & Tag Popover ====================

  private toggleMetaPopover(
    nodeId: NodeId,
    kind: OutlineMetaPopoverKind,
    anchorEl: HTMLElement
  ): void {
    this.flushPendingEdit();
    if (this.activeMetaPopover?.nodeId === nodeId && this.activeMetaPopover.kind === kind) {
      this.closeMetaPopover();
      return;
    }

    this.callbacks.onBeforeOpenPopover?.();
    this.selectedId = nodeId;
    this.highlightSelectedRow();
    this.activeMetaPopover = {
      nodeId,
      kind,
      anchorRect: anchorEl.getBoundingClientRect(),
    };
    this.syncPopoverOpenRowClasses();
    this.renderMetaPopoverContents(kind === 'tag');
  }

  private closeMetaPopover(silent = false): void {
    if (!this.activeMetaPopover) {
      this.commitPendingProgress(silent);
      return;
    }
    this.activeMetaPopover = null;
    this.metaPopoverEl.classList.add('hidden');
    this.metaPopoverEl.innerHTML = '';
    this.syncPopoverOpenRowClasses();
    this.commitPendingProgress(silent);
  }

  private commitPendingProgress(silent = false): boolean {
    this.isScrubbingProgress = false;
    const draft = this.pendingProgressDraft;
    if (!draft) return false;
    this.pendingProgressDraft = null;
    const node = this.doc.getNode(draft.id);
    if (!node || draft.original === draft.value) return false;
    node.progress = draft.original;
    if (silent) {
      this.runTreeMutation(() => {
        this.doc.updateNode(draft.id, { progress: draft.value });
      });
    } else {
      this.doc.updateNode(draft.id, { progress: draft.value });
    }
    return true;
  }

  private discardPendingProgress(): void {
    this.isScrubbingProgress = false;
    if (!this.pendingProgressDraft) return;
    const { id, original } = this.pendingProgressDraft;
    this.pendingProgressDraft = null;
    const node = this.doc.getNode(id);
    if (node) {
      node.progress = original;
    }
  }

  private syncPopoverOpenRowClasses(): void {
    const activeId = this.activeMetaPopover?.nodeId ?? null;
    const activeKind = this.activeMetaPopover?.kind ?? null;
    for (const [id, row] of this.rowById) {
      const isOpen = id === activeId;
      row.classList.toggle('popover-open', isOpen);
      const prioBtn = row.querySelector<HTMLButtonElement>('button[data-meta-trigger="priority"]');
      const tagBtn = row.querySelector<HTMLButtonElement>('button[data-meta-trigger="tag"]');
      prioBtn?.classList.toggle('active', isOpen && activeKind === 'priority');
      tagBtn?.classList.toggle('active', isOpen && activeKind === 'tag');
    }
  }

  private syncMetaPopoverAnchor(nodeId: NodeId, kind: OutlineMetaPopoverKind): void {
    if (!this.activeMetaPopover) return;
    const row = this.rowById.get(nodeId);
    if (!row) return;
    if (typeof this.activeMetaPopover.preferredX === 'number') {
      this.activeMetaPopover.anchorRect = row.getBoundingClientRect();
      return;
    }
    const badge = row.querySelector<HTMLElement>(`[data-meta-badge="${kind}"]`);
    const trigger = row.querySelector<HTMLElement>(`button[data-meta-trigger="${kind}"]`);
    const anchor = trigger ?? badge ?? row;
    this.activeMetaPopover.anchorRect = anchor.getBoundingClientRect();
  }

  private positionMetaPopover(): void {
    if (!this.activeMetaPopover) return;
    const rect = this.activeMetaPopover.anchorRect;
    const pad = 12;
    const gap = 8;
    const pw = this.metaPopoverEl.offsetWidth || 256;
    const ph = this.metaPopoverEl.offsetHeight || 88;

    const preferBelow = rect.bottom + gap + ph <= window.innerHeight - pad;
    const top = preferBelow
      ? rect.bottom + gap
      : Math.max(60, rect.top - gap - ph);

    const desiredLeft =
      typeof this.activeMetaPopover.preferredX === 'number'
        ? this.activeMetaPopover.preferredX
        : rect.right - pw;
    const left = Math.max(pad, Math.min(window.innerWidth - pw - pad, desiredLeft));

    this.metaPopoverEl.style.left = `${Math.round(left)}px`;
    this.metaPopoverEl.style.top = `${Math.round(top)}px`;
  }

  private renderMetaPopoverContents(focusTagInput = false): void {
    const pop = this.activeMetaPopover;
    if (!pop) return;
    const node = this.doc.getNode(pop.nodeId);
    if (!node) {
      this.closeMetaPopover(true);
      return;
    }

    const theme = this.engine.getTheme();
    this.metaPopoverEl.innerHTML = '';
    this.metaPopoverEl.classList.remove('hidden');

    if (pop.kind === 'priority') {
      const row = document.createElement('div');
      row.className = 'mm-subpanel-row';

      for (const level of PRIORITY_OPTIONS) {
        const pt = theme.priorities[level];
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'mm-prio-chip' + (node.priority === level ? ' selected' : '');
        chip.textContent = pt.label;
        chip.style.background = pt.bg;
        chip.style.color = pt.color;
        chip.addEventListener('click', () => {
          const targetId = pop.nodeId;
          this.closeMetaPopover();
          this.doc.updateNode(targetId, { priority: level });
        });
        row.appendChild(chip);
      }

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'mm-chip-clear';
      clearBtn.textContent = '清除';
      clearBtn.disabled = !node.priority;
      clearBtn.addEventListener('click', () => {
        const targetId = pop.nodeId;
        this.closeMetaPopover();
        this.doc.updateNode(targetId, { priority: undefined });
      });
      row.appendChild(clearBtn);
      this.metaPopoverEl.appendChild(row);
      this.positionMetaPopover();
      return;
    }

    if (pop.kind === 'progress') {
      const hasProgress = typeof node.progress === 'number';
      const initialPct = hasProgress ? Math.max(0, Math.min(100, Math.round(node.progress!))) : 0;

      const row = document.createElement('div');
      row.className = 'mm-prog-row' + (hasProgress ? '' : ' is-unset');

      const pieIcon = document.createElement('span');
      pieIcon.className = 'mm-prog-pie-icon';
      pieIcon.innerHTML = createMiniProgressSvg(initialPct, 16);

      const slider = document.createElement('input');
      slider.type = 'range';
      slider.className = 'mm-prog-slider';
      slider.min = '0';
      slider.max = '100';
      slider.step = '1';
      slider.value = String(initialPct);
      slider.style.setProperty('--prog-pct', `${initialPct}%`);
      slider.setAttribute('aria-label', '完成进度百分比');

      const valueBadge = document.createElement('span');
      valueBadge.className = 'mm-prog-value';
      valueBadge.textContent = `${initialPct}%`;

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'mm-chip-clear';
      clearBtn.textContent = '清除';
      clearBtn.disabled = !hasProgress;
      clearBtn.addEventListener('click', () => {
        const targetId = pop.nodeId;
        const hadOriginal =
          this.pendingProgressDraft !== null
            ? typeof this.pendingProgressDraft.original === 'number'
            : typeof this.doc.getNode(targetId)?.progress === 'number';
        this.discardPendingProgress();
        this.closeMetaPopover(true);
        if (hadOriginal) {
          this.doc.updateNode(targetId, { progress: undefined });
        } else {
          this.render();
        }
      });

      const applyLiveProgress = (pct: number) => {
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        slider.value = String(clamped);
        slider.style.setProperty('--prog-pct', `${clamped}%`);
        pieIcon.innerHTML = createMiniProgressSvg(clamped, 16);
        valueBadge.textContent = `${clamped}%`;
        row.classList.remove('is-unset');
        clearBtn.disabled = false;

        if (!this.pendingProgressDraft || this.pendingProgressDraft.id !== pop.nodeId) {
          this.pendingProgressDraft = {
            id: pop.nodeId,
            original: this.doc.getNode(pop.nodeId)?.progress,
            value: clamped,
          };
        } else {
          this.pendingProgressDraft.value = clamped;
        }

        this.isScrubbingProgress = true;
        const liveNode = this.doc.getNode(pop.nodeId);
        if (liveNode) liveNode.progress = clamped;

        // Live-update existing progress chip on the row without rebuilding the outline tree
        const rowEl = this.rowById.get(pop.nodeId);
        const rowBadge = rowEl?.querySelector<HTMLElement>('[data-meta-badge="progress"]');
        if (rowBadge) {
          rowBadge.innerHTML = `${createMiniProgressSvg(clamped)}<span>${clamped}%</span>`;
        }
      };

      slider.addEventListener('input', () => {
        applyLiveProgress(Number(slider.value));
      });

      slider.addEventListener('change', () => {
        this.commitPendingProgress();
      });

      slider.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          this.closeMetaPopover();
          return;
        }
        if (
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown'
        ) {
          e.stopPropagation();
        }
      });

      row.appendChild(pieIcon);
      row.appendChild(slider);
      row.appendChild(valueBadge);
      row.appendChild(clearBtn);
      this.metaPopoverEl.appendChild(row);
      this.positionMetaPopover();
      return;
    }

    // Tag editor popover (mirrors Mindmap NodePopoverController refined design)
    const wrapper = document.createElement('div');
    wrapper.className = 'mm-tag-editor';

    const currentTags = node.tags ?? [];
    const header = document.createElement('div');
    header.className = 'mm-subpanel-header';

    const title = document.createElement('span');
    title.className = 'mm-subpanel-title';
    title.textContent = currentTags.length > 0 ? `标签 · ${currentTags.length}` : '添加标签';
    header.appendChild(title);

    if (currentTags.length > 0) {
      const clearAllBtn = document.createElement('button');
      clearAllBtn.type = 'button';
      clearAllBtn.className = 'mm-subpanel-clear';
      clearAllBtn.textContent = '清空';
      clearAllBtn.addEventListener('click', () => {
        this.doc.updateNode(pop.nodeId, { tags: undefined });
      });
      header.appendChild(clearAllBtn);
    }
    wrapper.appendChild(header);

    if (currentTags.length > 0) {
      const activeRow = document.createElement('div');
      activeRow.className = 'mm-tag-list';
      for (const tag of currentTags) {
        const pill = document.createElement('span');
        pill.className = 'mm-tag-pill';
        const text = document.createElement('span');
        text.className = 'mm-tag-pill-text';
        text.textContent = `#${tag}`;
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.className = 'mm-tag-remove';
        rm.innerHTML = TAG_REMOVE_SVG;
        rm.title = `移除标签 ${tag}`;
        rm.setAttribute('aria-label', `移除标签 ${tag}`);
        rm.addEventListener('click', () => {
          this.doc.toggleTagOnNodes([pop.nodeId], tag, false);
        });
        pill.appendChild(text);
        pill.appendChild(rm);
        activeRow.appendChild(pill);
      }
      wrapper.appendChild(activeRow);
    }

    const inputBox = document.createElement('div');
    inputBox.className = 'mm-tag-input-box';

    const hashPrefix = document.createElement('span');
    hashPrefix.className = 'mm-tag-hash';
    hashPrefix.textContent = '#';
    hashPrefix.setAttribute('aria-hidden', 'true');

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'mm-tag-input';
    input.placeholder = '输入标签，回车添加';
    input.maxLength = 32;

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'mm-tag-add-btn';
    addBtn.textContent = '添加';
    addBtn.disabled = true;

    const syncAddState = () => {
      const hasVal = input.value.trim().replace(/^#/, '').length > 0;
      addBtn.disabled = !hasVal;
    };

    let composing = false;
    input.addEventListener('compositionstart', () => {
      composing = true;
    });
    input.addEventListener('compositionend', () => {
      composing = false;
      syncAddState();
    });
    input.addEventListener('input', syncAddState);

    const submitTag = () => {
      const val = input.value.trim().replace(/^#/, '');
      if (!val) return;
      input.value = '';
      syncAddState();
      this.doc.toggleTagOnNodes([pop.nodeId], val, true);
    };

    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (composing || e.isComposing) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        submitTag();
      } else if (e.key === 'Backspace' && input.value === '' && currentTags.length > 0) {
        e.preventDefault();
        const lastTag = currentTags[currentTags.length - 1];
        this.doc.toggleTagOnNodes([pop.nodeId], lastTag, false);
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.closeMetaPopover();
      }
    });

    addBtn.addEventListener('click', submitTag);

    inputBox.appendChild(hashPrefix);
    inputBox.appendChild(input);
    inputBox.appendChild(addBtn);
    wrapper.appendChild(inputBox);

    this.metaPopoverEl.appendChild(wrapper);
    this.positionMetaPopover();

    if (focusTagInput) {
      requestAnimationFrame(() => input.focus());
    }
  }

  private handleWindowPointerDown = (e: PointerEvent): void => {
    if (!this.activeMetaPopover) return;
    if (this.metaPopoverEl.contains(e.target as Node)) return;
    // Allow trigger buttons to handle their own toggle cleanly
    const targetEl = e.target as HTMLElement | null;
    if (targetEl?.closest('[data-meta-trigger], .outline-badge-editable')) return;
    this.closeMetaPopover();
  };

  private handleWindowKeyDown = (e: KeyboardEvent): void => {
    if (this.activeMetaPopover && e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.closeMetaPopover();
    }
  };

  private handlePanelScroll = (): void => {
    this.handleRepositionPopover();
    this.callbacks.onScroll?.();
  };

  private handleContextMenu = (e: MouseEvent): void => {
    if (!this.isVisible) return;
    e.preventDefault();
    e.stopPropagation();
    this.closeMetaPopover();

    const targetEl = e.target as HTMLElement | null;
    const row = targetEl?.closest<HTMLElement>('.outline-row[data-node-id]');
    const nodeId = row?.dataset.nodeId;

    if (nodeId && this.doc.getNode(nodeId)) {
      let textSelection: OutlineTextSelection | null = null;
      const input = this.inputById.get(nodeId);
      if (
        input &&
        e.target === input &&
        document.activeElement === input &&
        typeof input.selectionStart === 'number' &&
        typeof input.selectionEnd === 'number' &&
        input.selectionEnd > input.selectionStart
      ) {
        const start = input.selectionStart;
        const end = input.selectionEnd;
        textSelection = {
          start,
          end,
          text: input.value.slice(start, end),
        };
      }

      this.selectedId = nodeId;
      this.highlightSelectedRow();
      this.callbacks.onContextMenu?.({
        kind: 'node',
        nodeId,
        clientX: e.clientX,
        clientY: e.clientY,
        textSelection,
      });
      return;
    }

    this.callbacks.onContextMenu?.({
      kind: 'blank',
      clientX: e.clientX,
      clientY: e.clientY,
    });
  };

  private runTreeMutation<T>(fn: () => T): T {
    this.isInternalCommit = true;
    try {
      return fn();
    } finally {
      this.isInternalCommit = false;
    }
  }

  private handleRepositionPopover = (): void => {
    if (!this.activeMetaPopover) return;
    const { nodeId, kind } = this.activeMetaPopover;
    const row = this.rowById.get(nodeId);
    if (!row) {
      this.closeMetaPopover();
      return;
    }
    const rowRect = row.getBoundingClientRect();
    if (rowRect.bottom < 48 || rowRect.top > window.innerHeight - 16) {
      this.closeMetaPopover();
      return;
    }
    this.syncMetaPopoverAnchor(nodeId, kind);
    this.positionMetaPopover();
  };

  // ==================== Row Text Input & Keyboard Tree Navigation ====================

  private bindInputHandlers(input: HTMLInputElement, id: NodeId, depth: number): void {
    let composing = false;

    input.addEventListener('compositionstart', () => {
      composing = true;
    });

    input.addEventListener('compositionend', () => {
      composing = false;
      this.stageLiveText(id, input.value);
    });

    input.addEventListener('focus', () => {
      if (this.pendingEdit && this.pendingEdit.id !== id) {
        this.flushPendingEdit();
      }
      this.selectedId = id;
      this.highlightSelectedRow();
    });

    input.addEventListener('blur', () => {
      if (this.pendingEdit?.id === id) {
        this.flushPendingEdit();
      }
    });

    input.addEventListener('input', () => {
      if (composing) return;
      this.stageLiveText(id, input.value);
    });

    input.addEventListener('keydown', (e) => {
      if (composing || e.isComposing) return;
      const mod = e.metaKey || e.ctrlKey;

      if (e.key === 'Escape' && this.pendingEdit?.id === id) {
        e.preventDefault();
        const orig = this.pendingEdit.originalText;
        this.discardPendingEdit();
        const node = this.doc.getNode(id);
        if (node) node.text = orig;
        input.value = orig;
        input.blur();
        return;
      }

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        e.stopPropagation();
        this.flushPendingEdit();
        if (e.shiftKey) {
          this.doc.redo();
        } else {
          this.doc.undo();
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        e.stopPropagation();
        this.flushPendingEdit();
        this.doc.redo();
        return;
      }

      if (mod && e.key === '/' && depth > 0) {
        const node = this.doc.getNode(id);
        if (node && node.children.length > 0) {
          e.preventDefault();
          this.toggleCollapseAndKeepFocus(id);
        }
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        const delta = e.key === 'ArrowUp' ? -1 : 1;
        if (e.altKey && depth > 0) {
          this.moveSiblingOrder(id, delta);
        } else {
          this.moveFocusByDelta(id, delta);
        }
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        if (depth === 0) {
          this.addChildAndFocus(id);
        } else {
          this.addSiblingAndFocus(id, e.shiftKey ? 'before' : 'after');
        }
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        if (depth === 0) return;
        if (e.shiftKey) {
          this.outdentAndKeepFocus(id);
        } else {
          this.indentAndKeepFocus(id);
        }
        return;
      }

      if (e.key === 'Backspace' && input.value === '' && depth > 0) {
        e.preventDefault();
        this.deleteNodeAndFocus(id, false);
      }
    });
  }

  private stageLiveText(id: NodeId, nextText: string): void {
    const node = this.doc.getNode(id);
    if (!node) return;

    if (!this.pendingEdit || this.pendingEdit.id !== id) {
      if (this.pendingEdit) {
        this.flushPendingEdit();
      }
      if (node.text === nextText) return;
      this.pendingEdit = {
        id,
        originalText: node.text,
        draftText: nextText,
      };
    } else {
      this.pendingEdit.draftText = nextText;
    }

    // Mutate live without cloning the tree on every keystroke; commit cleanly after pause or blur
    node.text = nextText;
    if (this.commitTimer !== null) {
      clearTimeout(this.commitTimer);
    }
    this.commitTimer = setTimeout(() => {
      this.flushPendingEdit();
    }, EDIT_COMMIT_DELAY_MS);
  }

  private discardPendingEdit(): void {
    if (this.commitTimer !== null) {
      clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
    this.pendingEdit = null;
  }

  private moveFocusByDelta(currentId: NodeId, delta: -1 | 1): void {
    const targetId = this.findAdjacentNodeId(currentId, delta);
    if (!targetId) return;
    this.flushPendingEdit();
    const targetInput = this.inputById.get(targetId);
    if (targetInput) {
      this.selectedId = targetId;
      this.highlightSelectedRow();
      targetInput.focus({ preventScroll: false });
      const len = targetInput.value.length;
      targetInput.setSelectionRange(len, len);
    }
  }

  private findAdjacentNodeId(currentId: NodeId, delta: -1 | 1): NodeId | null {
    const orderedIds = Array.from(this.inputById.keys());
    const idx = orderedIds.indexOf(currentId);
    if (idx === -1) return null;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= orderedIds.length) return null;
    return orderedIds[nextIdx];
  }

  private getFocusedNodeId(): NodeId | null {
    const active = document.activeElement;
    for (const [id, input] of this.inputById) {
      if (input === active) return id;
    }
    return null;
  }

  private countDescendants(tree: MindmapTreeData, nodeId: NodeId): number {
    const visited = new Set<NodeId>([nodeId]);
    const stack: NodeId[] = [...(tree.nodes[nodeId]?.children ?? [])];
    let count = 0;
    while (stack.length > 0) {
      const cid = stack.pop()!;
      if (visited.has(cid)) continue;
      visited.add(cid);
      const child = tree.nodes[cid];
      if (!child) continue;
      count++;
      for (const grand of child.children) {
        stack.push(grand);
      }
    }
    return count;
  }

  private scrollSelectedIntoView(): void {
    if (!this.selectedId) return;
    const row = this.rowById.get(this.selectedId);
    if (row) {
      row.scrollIntoView({ block: 'nearest' });
    }
  }

  private highlightSelectedRow(): void {
    for (const [id, row] of this.rowById) {
      row.classList.toggle('selected', id === this.selectedId);
    }
  }
}
