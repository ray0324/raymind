import type { MindmapEngine, MindmapNodeData, MindmapTreeData, NodeId } from '@mindmap/core';
import type { MindmapDocument } from '@mindmap/store';
import { getBranchColor } from '@mindmap/theme';

const DEFAULT_MAX_OUTLINE_ROWS = 800;
const EDIT_COMMIT_DELAY_MS = 600;

function createMiniProgressSvg(pct: number): string {
  const r = 5;
  const cx = 6;
  const cy = 6;
  if (pct <= 0) {
    return `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="1.4" opacity="0.55"/></svg>`;
  }
  if (pct >= 100) {
    return `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor"/></svg>`;
  }
  const angle = (pct / 100) * Math.PI * 2 - Math.PI * 0.5;
  const ex = cx + r * Math.cos(angle);
  const ey = cy + r * Math.sin(angle);
  const largeArc = pct > 50 ? 1 : 0;
  return `<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" opacity="0.18"/><path d="M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)} Z" fill="currentColor"/></svg>`;
}

const CHEVRON_SVG =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8L6 12.5" /></svg>';

const PLUS_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9" /><path d="M3.5 8h9" /></svg>';

const CLOSE_SVG =
  '<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7" /><path d="M11.5 4.5l-7 7" /></svg>';

const EXPAND_ALL_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.5L8 3l3.5 3.5" /><path d="M4.5 9.5L8 13l3.5-3.5" /></svg>';

const COLLAPSE_ALL_SVG =
  '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 3.5L8 7l3.5-3.5" /><path d="M4.5 12.5L8 9l3.5 3.5" /></svg>';

interface PendingTextEdit {
  id: NodeId;
  originalText: string;
  draftText: string;
}

/**
 * Full-page bidirectional Outliner Mode sharing the exact same MindmapDocument tree.
 * Features document-style title header, nested vertical tree guide lines, inline metadata
 * badges (priority / progress / tags), keyboard tree navigation (ArrowUp/Down, Tab/Shift+Tab,
 * Enter, Cmd+/), and session-merged Undo commits (zero per-keystroke deep-clone overhead).
 */
export class OutlineViewController {
  private readonly panelEl: HTMLElement;
  private readonly bodyEl: HTMLElement;
  private readonly doc: MindmapDocument;
  private readonly engine: MindmapEngine;

  private isVisible = false;
  private isInternalCommit = false;
  private selectedId: NodeId | null = null;
  private maxRows = DEFAULT_MAX_OUTLINE_ROWS;
  private pendingEdit: PendingTextEdit | null = null;
  private commitTimer: ReturnType<typeof setTimeout> | null = null;
  private inputById = new Map<NodeId, HTMLInputElement>();
  private rowById = new Map<NodeId, HTMLElement>();

  private readonly unsubDoc: () => void;
  private readonly unsubSelection: () => void;
  private readonly unsubTheme: () => void;

  constructor(
    panelEl: HTMLElement,
    bodyEl: HTMLElement,
    doc: MindmapDocument,
    engine: MindmapEngine
  ) {
    this.panelEl = panelEl;
    this.bodyEl = bodyEl;
    this.doc = doc;
    this.engine = engine;

    this.unsubDoc = this.doc.subscribe((ev) => {
      if (ev.kind === 'replace') {
        this.maxRows = DEFAULT_MAX_OUTLINE_ROWS;
        this.discardPendingEdit();
      }
      if (!this.isVisible || this.isInternalCommit) return;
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
  }

  public setVisible(visible: boolean): void {
    if (this.isVisible === visible) return;
    if (!visible) {
      this.flushPendingEdit();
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

  /**
   * Immediately flushes any in-progress keystroke draft into a clean Undo snapshot.
   * Call before Undo/Redo, Save/Export, or switching back to Mindmap mode.
   */
  public flushPendingEdit(): boolean {
    if (this.commitTimer !== null) {
      clearTimeout(this.commitTimer);
      this.commitTimer = null;
    }
    if (!this.pendingEdit) return false;
    const { id, originalText, draftText } = this.pendingEdit;
    this.pendingEdit = null;

    const node = this.doc.getNode(id);
    if (!node || originalText === draftText) return false;

    // Momentarily restore originalText so doc.updateNode records 1 clean Undo snapshot
    node.text = originalText;
    this.isInternalCommit = true;
    try {
      this.doc.updateNode(id, { text: draftText });
    } finally {
      this.isInternalCommit = false;
    }
    return true;
  }

  public destroy(): void {
    this.discardPendingEdit();
    this.unsubDoc();
    this.unsubSelection();
    this.unsubTheme();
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
      return;
    }

    const theme = this.engine.getTheme();
    const totalNodes = Object.keys(tree.nodes).length;
    const primaryBranchCount = rootNode.children.length;

    const frag = document.createDocumentFragment();
    this.inputById.clear();
    this.rowById.clear();

    // 1. Document Header (Root Node as editable Document Title + stats & actions)
    const docHeader = document.createElement('header');
    docHeader.className = 'outline-doc-header';

    const titleRow = document.createElement('div');
    titleRow.className =
      'outline-doc-title-row' + (rootNode.id === this.selectedId ? ' selected' : '');
    titleRow.dataset.nodeId = rootNode.id;
    this.rowById.set(rootNode.id, titleRow);

    const rootInput = document.createElement('input');
    rootInput.type = 'text';
    rootInput.className = 'outline-doc-title-input';
    rootInput.value = rootNode.text;
    rootInput.placeholder = '输入中心主题...';
    rootInput.setAttribute('aria-label', '中心主题');
    this.bindInputHandlers(rootInput, rootNode.id, 0);
    this.inputById.set(rootNode.id, rootInput);
    titleRow.appendChild(rootInput);

    const rootBadges = this.buildMetadataBadges(rootNode, theme.nodes.root.borderColor ?? theme.nodes.root.backgroundColor, 0);
    if (rootBadges) {
      titleRow.appendChild(rootBadges);
    }
    titleRow.addEventListener('click', (e) => {
      if (e.target === titleRow) rootInput.focus();
    });
    docHeader.appendChild(titleRow);

    // Subtle document meta bar with stats + Expand/Collapse All + Add Primary Branch
    const metaBar = document.createElement('div');
    metaBar.className = 'outline-meta-bar';

    const statsEl = document.createElement('span');
    statsEl.className = 'outline-stats';
    statsEl.textContent = `${totalNodes.toLocaleString()} 个节点 · ${primaryBranchCount} 个主分支`;
    metaBar.appendChild(statsEl);

    const actionsEl = document.createElement('div');
    actionsEl.className = 'outline-toolbar-actions';

    if (primaryBranchCount > 0) {
      const expandAllBtn = document.createElement('button');
      expandAllBtn.type = 'button';
      expandAllBtn.className = 'outline-action-btn';
      expandAllBtn.innerHTML = `${EXPAND_ALL_SVG}<span>全部展开</span>`;
      expandAllBtn.title = '展开所有分支';
      expandAllBtn.addEventListener('click', () => {
        this.flushPendingEdit();
        this.doc.setSubtreeCollapsed(rootNode.id, false);
      });

      const collapseAllBtn = document.createElement('button');
      collapseAllBtn.type = 'button';
      collapseAllBtn.className = 'outline-action-btn';
      collapseAllBtn.innerHTML = `${COLLAPSE_ALL_SVG}<span>全部收起</span>`;
      collapseAllBtn.title = '收起全部下级分支';
      collapseAllBtn.addEventListener('click', () => {
        this.flushPendingEdit();
        this.doc.setSubtreeCollapsed(rootNode.id, true);
      });

      actionsEl.appendChild(expandAllBtn);
      actionsEl.appendChild(collapseAllBtn);
    }

    const addBranchBtn = document.createElement('button');
    addBranchBtn.type = 'button';
    addBranchBtn.className = 'outline-action-btn primary';
    addBranchBtn.innerHTML = `${PLUS_SVG}<span>新增分支</span>`;
    addBranchBtn.title = '新增一个一级主分支';
    addBranchBtn.addEventListener('click', () => {
      this.flushPendingEdit();
      const nextId = this.doc.addChild(rootNode.id, '');
      this.selectedId = nextId;
      this.render(nextId, true);
    });
    actionsEl.appendChild(addBranchBtn);

    metaBar.appendChild(actionsEl);
    docHeader.appendChild(metaBar);
    frag.appendChild(docHeader);

    // 2. Hierarchical Indented Tree Body with Vertical Guide Lines
    const treeContainer = document.createElement('div');
    treeContainer.className = 'outline-tree';
    treeContainer.setAttribute('role', 'tree');

    let renderedCount = 1; // root already rendered as title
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
      row.className = 'outline-row' + (id === this.selectedId ? ' selected' : '');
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

      // Inline metadata badges (priority, progress, tags, folded descendant count)
      const hiddenCount = hasChildren && node.collapsed ? this.countDescendants(tree, id) : 0;
      const badges = this.buildMetadataBadges(node, branchColor, hiddenCount);
      if (badges) {
        row.appendChild(badges);
      }

      // Hover quick actions (+ add child, × delete)
      const rowActions = document.createElement('div');
      rowActions.className = 'outline-row-actions';

      const addChildBtn = document.createElement('button');
      addChildBtn.type = 'button';
      addChildBtn.tabIndex = -1;
      addChildBtn.className = 'outline-row-btn';
      addChildBtn.innerHTML = PLUS_SVG;
      addChildBtn.title = '添加子节点';
      addChildBtn.setAttribute('aria-label', '添加子节点');
      addChildBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.flushPendingEdit();
        const childId = this.doc.addChild(id, '');
        this.selectedId = childId;
        this.render(childId, true);
      });
      rowActions.appendChild(addChildBtn);

      const deleteBtn = document.createElement('button');
      deleteBtn.type = 'button';
      deleteBtn.tabIndex = -1;
      deleteBtn.className = 'outline-row-btn danger';
      deleteBtn.innerHTML = CLOSE_SVG;
      deleteBtn.title = '删除节点';
      deleteBtn.setAttribute('aria-label', '删除节点');
      deleteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.flushPendingEdit();
        const fallback = this.doc.deleteNodes([id]);
        this.selectedId = fallback ?? tree.rootId;
        this.render();
      });
      rowActions.appendChild(deleteBtn);
      row.appendChild(rowActions);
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
      treeContainer.appendChild(empty);
    } else {
      rootNode.children.forEach((cid, idx) => {
        const childNode = tree.nodes[cid];
        const colorIdx = childNode?.branchColorIndex ?? idx;
        const color = getBranchColor(theme, colorIdx).main;
        const branchEl = buildBranch(cid, 1, color);
        if (branchEl) treeContainer.appendChild(branchEl);
      });
    }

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

    // 3. Subtle bottom shortcut hint bar
    const footer = document.createElement('footer');
    footer.className = 'outline-footer-hint';
    footer.innerHTML =
      '<span><kbd>Enter</kbd> 新增同级</span>' +
      '<span><kbd>Tab</kbd> / <kbd>⇧Tab</kbd> 缩进反缩进</span>' +
      '<span><kbd>↑</kbd> <kbd>↓</kbd> 切换节点</span>' +
      '<span><kbd>⌘/</kbd> 折叠展开</span>' +
      '<span><kbd>⌘\\</kbd> 切回脑图</span>';
    frag.appendChild(footer);

    this.bodyEl.innerHTML = '';
    this.bodyEl.appendChild(frag);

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
      const chip = document.createElement('span');
      chip.className = 'outline-badge outline-badge-prio';
      chip.textContent = pt.label;
      chip.style.background = pt.bg;
      chip.style.color = pt.color;
      wrap.appendChild(chip);
    }

    if (typeof node.progress === 'number') {
      const pct = Math.max(0, Math.min(100, node.progress));
      const chip = document.createElement('span');
      chip.className = 'outline-badge outline-badge-prog';
      chip.style.color = branchColor;
      chip.innerHTML = `${createMiniProgressSvg(pct)}<span>${pct}%</span>`;
      wrap.appendChild(chip);
    }

    if (node.tags && node.tags.length > 0) {
      for (const tag of node.tags.slice(0, 4)) {
        const chip = document.createElement('span');
        chip.className = 'outline-badge outline-badge-tag';
        chip.textContent = `#${tag}`;
        wrap.appendChild(chip);
      }
      if (node.tags.length > 4) {
        const more = document.createElement('span');
        more.className = 'outline-badge outline-badge-tag';
        more.textContent = `+${node.tags.length - 4}`;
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
          this.flushPendingEdit();
          this.doc.toggleCollapse(id);
          this.render(id, false);
        }
        return;
      }

      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        e.preventDefault();
        this.moveFocusByDelta(id, e.key === 'ArrowUp' ? -1 : 1);
        return;
      }

      if (e.key === 'Enter') {
        e.preventDefault();
        this.flushPendingEdit();
        const nextId =
          depth === 0
            ? this.doc.addChild(id, '')
            : this.doc.addSibling(id, '', e.shiftKey ? 'before' : 'after');
        if (nextId) {
          this.selectedId = nextId;
          this.render(nextId, true);
        }
        return;
      }

      if (e.key === 'Tab') {
        e.preventDefault();
        if (depth === 0) return;
        this.flushPendingEdit();
        const changed = e.shiftKey ? this.doc.outdentNode(id) : this.doc.indentNode(id);
        if (changed) {
          this.render(id, false);
        }
        return;
      }

      if (e.key === 'Backspace' && input.value === '' && depth > 0) {
        e.preventDefault();
        const prevTargetId = this.findAdjacentNodeId(id, -1);
        this.discardPendingEdit();
        const fallback = this.doc.deleteNodes([id]);
        const nextFocus = prevTargetId ?? fallback ?? this.doc.getTree().rootId;
        this.selectedId = nextFocus;
        this.render(nextFocus, false);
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
