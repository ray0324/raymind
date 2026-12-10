import type { MindmapEngine, NodeId, PriorityLevel } from '@mindmap/core';
import type { MindmapDocument } from '@mindmap/store';

export type PopoverSubPanel = 'priority' | 'progress' | 'tag' | null;

const QUICK_TAG_PRESETS = ['核心', '待确认', '里程碑', '风险', '优化', '已完成'];
const PROGRESS_OPTIONS: readonly number[] = [0, 25, 50, 75, 100];
const PRIORITY_OPTIONS: readonly PriorityLevel[] = ['P0', 'P1', 'P2', 'P3'];

function createProgressSvg(pct: number): string {
  const r = 6;
  const cx = 7;
  const cy = 7;
  if (pct <= 0) {
    return `<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.55"/></svg>`;
  }
  if (pct >= 100) {
    return `<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor"/></svg>`;
  }
  const angle = (pct / 100) * Math.PI * 2 - Math.PI * 0.5;
  const ex = cx + r * Math.cos(angle);
  const ey = cy + r * Math.sin(angle);
  const largeArc = pct > 50 ? 1 : 0;
  return `<svg width="14" height="14" viewBox="0 0 14 14"><circle cx="${cx}" cy="${cy}" r="${r}" fill="currentColor" opacity="0.18"/><path d="M ${cx} ${cy} L ${cx} ${cy - r} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(2)} ${ey.toFixed(2)} Z" fill="currentColor"/></svg>`;
}

/**
 * Floating contextual bubble bar anchored cleanly above/below the selected node(s).
 * Supports single & multi-select batch editing for priority, progress, tags, and node actions.
 */
export class NodePopoverController {
  private readonly rootEl: HTMLDivElement;
  private readonly barEl: HTMLDivElement;
  private readonly panelEl: HTMLDivElement;

  private readonly engine: MindmapEngine;
  private readonly doc: MindmapDocument;

  private activePanel: PopoverSubPanel = null;
  private suppressedByContextMenu = false;
  private selectedIds: NodeId[] = [];
  private rafScheduled = false;
  private isVisible = false;
  private lastLeft = Number.NaN;
  private lastTop = Number.NaN;
  private lastPlacedBelow = false;

  constructor(engine: MindmapEngine, doc: MindmapDocument) {
    this.engine = engine;
    this.doc = doc;

    this.rootEl = document.createElement('div');
    this.rootEl.className = 'mm-node-popover hidden';
    this.rootEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.rootEl.addEventListener('wheel', (e) => e.stopPropagation());
    this.rootEl.addEventListener('contextmenu', (e) => e.stopPropagation());

    this.barEl = document.createElement('div');
    this.barEl.className = 'mm-popover-bar';

    this.panelEl = document.createElement('div');
    this.panelEl.className = 'mm-popover-subpanel hidden';

    this.rootEl.appendChild(this.barEl);
    this.rootEl.appendChild(this.panelEl);
    document.body.appendChild(this.rootEl);

    this.selectedIds = this.engine.getSelectedIds();

    this.engine.on('selectionChange', ({ selectedIds }) => {
      const prevKey = this.selectedIds.join(',');
      const nextKey = selectedIds.join(',');
      this.selectedIds = selectedIds;
      if (prevKey !== nextKey) {
        this.activePanel = null;
      }
      this.scheduleSync(true);
    });

    this.engine.on('viewportChange', () => {
      if (
        this.suppressedByContextMenu ||
        this.engine.getDragMode() === 'pan' ||
        this.engine.isInteracting() ||
        this.selectedIds.length === 0
      ) {
        this.hide();
        return;
      }
      this.scheduleSync(false);
    });
    this.engine.on('layoutChange', () => this.scheduleSync(true));
    this.engine.on('themeChange', () => this.scheduleSync(true));
    this.engine.on('editStart', () => {
      this.activePanel = null;
      this.hide();
    });
    this.engine.on('editEnd', () => this.scheduleSync(true));
    this.engine.on('interactionChange', ({ active }) => {
      if (active) {
        this.activePanel = null;
        this.hide();
      } else {
        this.scheduleSync(true);
      }
    });
    this.engine.on('dragModeChange', ({ mode }) => {
      if (mode === 'pan') {
        this.activePanel = null;
        this.hide();
      } else {
        this.scheduleSync(true);
      }
    });

    this.doc.subscribe(() => this.scheduleSync(true));

    window.addEventListener('pointerdown', this.handleWindowPointerDown);
    window.addEventListener('keydown', this.handleWindowKeyDown);

    this.scheduleSync(true);
  }

  public setSuppressed(suppressed: boolean): void {
    this.suppressedByContextMenu = suppressed;
    if (suppressed) {
      this.activePanel = null;
      this.hide();
    } else {
      this.scheduleSync(true);
    }
  }

  /**
   * Programmatically open a sub-panel (e.g. from top toolbar or right-click menu).
   */
  public openSubPanel(panel: Exclude<PopoverSubPanel, null>): void {
    if (this.selectedIds.length === 0) {
      const rootId = this.doc.getTree().rootId;
      this.engine.selectNode(rootId, true);
      this.selectedIds = [rootId];
    }
    this.suppressedByContextMenu = false;
    this.activePanel = this.activePanel === panel ? null : panel;
    this.renderContents();
    this.updatePosition();

    if (this.activePanel === 'tag') {
      const input = this.panelEl.querySelector<HTMLInputElement>('.mm-tag-input');
      if (input) {
        requestAnimationFrame(() => input.focus());
      }
    }
  }

  private hide(): void {
    if (!this.isVisible) return;
    this.isVisible = false;
    this.rootEl.classList.add('hidden');
  }

  private scheduleSync(rerenderContents: boolean): void {
    if (rerenderContents) {
      this.renderContents();
    }
    if (this.rafScheduled) return;
    this.rafScheduled = true;
    requestAnimationFrame(() => {
      this.rafScheduled = false;
      this.updatePosition();
    });
  }

  private updatePosition(): void {
    if (
      this.suppressedByContextMenu ||
      this.engine.getDragMode() === 'pan' ||
      this.engine.isInteracting() ||
      this.selectedIds.length === 0
    ) {
      this.hide();
      return;
    }

    const bounds = this.engine.getSelectionScreenBounds();
    if (!bounds) {
      this.hide();
      return;
    }

    const containerRect = this.engine.container.getBoundingClientRect();
    const absLeft = containerRect.left + bounds.x;
    const absTop = containerRect.top + bounds.y;
    const absRight = absLeft + bounds.width;
    const absBottom = absTop + bounds.height;

    // Hide if selection is completely offscreen
    if (
      absRight < containerRect.left ||
      absLeft > containerRect.right ||
      absBottom < containerRect.top ||
      absTop > containerRect.bottom
    ) {
      this.hide();
      return;
    }

    if (!this.isVisible) {
      this.isVisible = true;
      this.rootEl.classList.remove('hidden');
    }

    const barW = this.barEl.offsetWidth || 260;
    const barH = this.barEl.offsetHeight || 34;
    const panelH = this.activePanel ? this.panelEl.offsetHeight + 8 : 0;

    const gap = 12;
    const topSafeMargin = 62; // Stay clear of floating top toolbar
    const bottomSafeMargin = 16;

    // Prefer above node; flip below if near top toolbar
    const preferAbove = absTop - gap - barH >= topSafeMargin;
    let top: number;
    let placedBelow = false;

    if (preferAbove && (!this.activePanel || absTop - gap - barH - panelH >= topSafeMargin)) {
      top = absTop - gap - barH;
    } else if (absBottom + gap + barH + panelH <= window.innerHeight - bottomSafeMargin) {
      top = absBottom + gap;
      placedBelow = true;
    } else {
      top = Math.max(topSafeMargin, Math.min(window.innerHeight - barH - bottomSafeMargin, absTop - gap - barH));
    }

    const centerX = absLeft + bounds.width * 0.5;
    const padX = 12;
    const left = Math.max(padX, Math.min(window.innerWidth - barW - padX, centerX - barW * 0.5));

    const roundedLeft = Math.round(left);
    const roundedTop = Math.round(top);
    if (roundedLeft !== this.lastLeft) {
      this.lastLeft = roundedLeft;
      this.rootEl.style.left = `${roundedLeft}px`;
    }
    if (roundedTop !== this.lastTop) {
      this.lastTop = roundedTop;
      this.rootEl.style.top = `${roundedTop}px`;
    }
    if (placedBelow !== this.lastPlacedBelow) {
      this.lastPlacedBelow = placedBelow;
      this.rootEl.classList.toggle('placed-below', placedBelow);
    }

    // Position sub-panel cleanly so it never clips off the bottom or sides
    if (this.activePanel) {
      this.panelEl.classList.remove('hidden');
      const pw = this.panelEl.offsetWidth || 220;
      const ph = this.panelEl.offsetHeight || 96;
      const openAboveBar = top + barH + 8 + ph > window.innerHeight - 14 && top - 8 - ph > topSafeMargin;
      this.panelEl.classList.toggle('above-bar', openAboveBar);

      // Keep sub-panel centered under the bar, clamped inside viewport
      const desiredOffset = (barW - pw) * 0.5;
      const minOffset = padX - left;
      const maxOffset = window.innerWidth - padX - pw - left;
      const clampedOffset = Math.max(minOffset, Math.min(maxOffset, desiredOffset));
      this.panelEl.style.left = `${Math.round(clampedOffset)}px`;
    } else {
      this.panelEl.classList.add('hidden');
    }
  }

  private renderContents(): void {
    const ids = this.selectedIds;
    if (ids.length === 0) return;

    const rootId = this.doc.getTree().rootId;
    const primaryId = ids[0];
    const primaryNode = this.doc.getNode(primaryId);
    if (!primaryNode) return;

    const isSingle = ids.length === 1;
    const isRootOnly = isSingle && primaryId === rootId;
    const hasDeletable = ids.some((id) => id !== rootId);
    const theme = this.engine.getTheme();

    // 1. Render main floating pill bar
    this.barEl.innerHTML = '';

    if (!isSingle) {
      const badge = document.createElement('span');
      badge.className = 'mm-pop-count';
      badge.textContent = `已选 ${ids.length}`;
      this.barEl.appendChild(badge);
    }

    if (isSingle) {
      this.barEl.appendChild(
        this.makeBarButton('+ 子', '添加子节点 (Tab)', () => this.engine.addChildToSelected())
      );
      if (!isRootOnly) {
        this.barEl.appendChild(
          this.makeBarButton('+ 同级', '添加同级节点 (Enter)', () =>
            this.engine.addSiblingToSelected('after')
          )
        );
      }
      this.barEl.appendChild(this.makeDivider());
    }

    // Priority button (shows active priority chip if set)
    const prioBtn = this.makeBarButton(
      primaryNode.priority ?? '优先级',
      '设置优先级',
      () => this.togglePanel('priority'),
      this.activePanel === 'priority'
    );
    if (primaryNode.priority) {
      const pt = theme.priorities[primaryNode.priority];
      prioBtn.style.background = pt.bg;
      prioBtn.style.color = pt.color;
      prioBtn.style.fontWeight = '600';
    }
    this.barEl.appendChild(prioBtn);

    // Progress button
    const progLabel =
      typeof primaryNode.progress === 'number' ? `${primaryNode.progress}%` : '进度';
    const progBtn = this.makeBarButton(
      progLabel,
      '设置完成进度',
      () => this.togglePanel('progress'),
      this.activePanel === 'progress'
    );
    if (typeof primaryNode.progress === 'number') {
      progBtn.innerHTML = `${createProgressSvg(primaryNode.progress)}<span>${primaryNode.progress}%</span>`;
    }
    this.barEl.appendChild(progBtn);

    // Tag button
    const tagCount = primaryNode.tags?.length ?? 0;
    const tagBtn = this.makeBarButton(
      tagCount > 0 ? `# ${tagCount}` : '# 标签',
      '管理标签',
      () => this.togglePanel('tag'),
      this.activePanel === 'tag'
    );
    this.barEl.appendChild(tagBtn);

    // Collapse toggle (for non-root node with children)
    if (isSingle && !isRootOnly && primaryNode.children.length > 0) {
      this.barEl.appendChild(this.makeDivider());
      this.barEl.appendChild(
        this.makeBarButton(
          primaryNode.collapsed ? '展开' : '折叠',
          '折叠/展开子节点 (⌘/)',
          () => this.doc.toggleCollapse(primaryId)
        )
      );
    }

    // Delete button
    if (hasDeletable) {
      this.barEl.appendChild(this.makeDivider());
      const delBtn = this.makeBarButton('删除', '删除选中节点 (⌫)', () => {
        this.activePanel = null;
        this.engine.deleteSelected();
      });
      delBtn.classList.add('danger');
      this.barEl.appendChild(delBtn);
    }

    // 2. Render active sub-panel (Priority / Progress / Tag editor)
    if (!this.activePanel) {
      this.panelEl.classList.add('hidden');
      this.panelEl.innerHTML = '';
      return;
    }

    this.panelEl.innerHTML = '';
    this.panelEl.classList.remove('hidden');

    if (this.activePanel === 'priority') {
      const row = document.createElement('div');
      row.className = 'mm-subpanel-row';

      for (const level of PRIORITY_OPTIONS) {
        const pt = theme.priorities[level];
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'mm-prio-chip' + (primaryNode.priority === level ? ' selected' : '');
        chip.textContent = pt.label;
        chip.style.background = pt.bg;
        chip.style.color = pt.color;
        chip.addEventListener('click', () => {
          this.doc.updateNodes(ids, { priority: level });
          this.activePanel = null;
          this.scheduleSync(true);
        });
        row.appendChild(chip);
      }

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'mm-chip-clear';
      clearBtn.textContent = '清除';
      clearBtn.addEventListener('click', () => {
        this.doc.updateNodes(ids, { priority: undefined });
        this.activePanel = null;
        this.scheduleSync(true);
      });
      row.appendChild(clearBtn);
      this.panelEl.appendChild(row);
    } else if (this.activePanel === 'progress') {
      const row = document.createElement('div');
      row.className = 'mm-subpanel-row';

      for (const pct of PROGRESS_OPTIONS) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'mm-prog-chip' + (primaryNode.progress === pct ? ' selected' : '');
        chip.innerHTML = `${createProgressSvg(pct)}<span>${pct}%</span>`;
        chip.addEventListener('click', () => {
          this.doc.updateNodes(ids, { progress: pct });
          this.activePanel = null;
          this.scheduleSync(true);
        });
        row.appendChild(chip);
      }

      const clearBtn = document.createElement('button');
      clearBtn.type = 'button';
      clearBtn.className = 'mm-chip-clear';
      clearBtn.textContent = '清除';
      clearBtn.addEventListener('click', () => {
        this.doc.updateNodes(ids, { progress: undefined });
        this.activePanel = null;
        this.scheduleSync(true);
      });
      row.appendChild(clearBtn);
      this.panelEl.appendChild(row);
    } else if (this.activePanel === 'tag') {
      const wrapper = document.createElement('div');
      wrapper.className = 'mm-tag-editor';

      // Current tags with remove × button
      const currentTags = primaryNode.tags ?? [];
      if (currentTags.length > 0) {
        const activeRow = document.createElement('div');
        activeRow.className = 'mm-tag-list';
        for (const tag of currentTags) {
          const pill = document.createElement('span');
          pill.className = 'mm-tag-pill active';
          const text = document.createElement('span');
          text.textContent = `#${tag}`;
          const rm = document.createElement('button');
          rm.type = 'button';
          rm.className = 'mm-tag-remove';
          rm.textContent = '×';
          rm.title = `移除标签 ${tag}`;
          rm.addEventListener('click', () => this.toggleTagForSelection(tag, false));
          pill.appendChild(text);
          pill.appendChild(rm);
          activeRow.appendChild(pill);
        }
        wrapper.appendChild(activeRow);
      }

      // Inline input for adding custom tag
      const inputRow = document.createElement('div');
      inputRow.className = 'mm-tag-input-row';
      const input = document.createElement('input');
      input.type = 'text';
      input.className = 'mm-tag-input';
      input.placeholder = '输入新标签，回车添加...';
      let composing = false;
      input.addEventListener('compositionstart', () => {
        composing = true;
      });
      input.addEventListener('compositionend', () => {
        composing = false;
      });
      const submitTag = () => {
        const val = input.value.trim().replace(/^#/, '');
        if (!val) return;
        this.toggleTagForSelection(val, true);
        input.value = '';
        requestAnimationFrame(() => {
          const nextInput = this.panelEl.querySelector<HTMLInputElement>('.mm-tag-input');
          nextInput?.focus();
        });
      };
      input.addEventListener('keydown', (e) => {
        e.stopPropagation();
        if (composing || e.isComposing) return;
        if (e.key === 'Enter') {
          e.preventDefault();
          submitTag();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          this.activePanel = null;
          this.scheduleSync(true);
        }
      });

      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.className = 'mm-tag-add-btn';
      addBtn.textContent = '添加';
      addBtn.addEventListener('click', submitTag);

      inputRow.appendChild(input);
      inputRow.appendChild(addBtn);
      wrapper.appendChild(inputRow);

      // Quick preset tag chips
      const presetRow = document.createElement('div');
      presetRow.className = 'mm-tag-presets';
      for (const preset of QUICK_TAG_PRESETS) {
        const hasTag = currentTags.includes(preset);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'mm-tag-preset' + (hasTag ? ' selected' : '');
        btn.textContent = preset;
        btn.addEventListener('click', () => this.toggleTagForSelection(preset, !hasTag));
        presetRow.appendChild(btn);
      }
      wrapper.appendChild(presetRow);

      this.panelEl.appendChild(wrapper);
    }
  }

  private toggleTagForSelection(tag: string, add: boolean): void {
    this.doc.toggleTagOnNodes(this.selectedIds, tag, add);
    this.scheduleSync(true);
  }

  private togglePanel(panel: Exclude<PopoverSubPanel, null>): void {
    this.activePanel = this.activePanel === panel ? null : panel;
    this.renderContents();
    this.updatePosition();
    if (this.activePanel === 'tag') {
      const input = this.panelEl.querySelector<HTMLInputElement>('.mm-tag-input');
      if (input) requestAnimationFrame(() => input.focus());
    }
  }

  private makeBarButton(
    label: string,
    title: string,
    onClick: () => void,
    active = false
  ): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'mm-pop-btn' + (active ? ' active' : '');
    btn.title = title;
    btn.textContent = label;
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      onClick();
    });
    return btn;
  }

  private makeDivider(): HTMLSpanElement {
    const sep = document.createElement('span');
    sep.className = 'mm-pop-sep';
    return sep;
  }

  private handleWindowPointerDown = (e: PointerEvent): void => {
    if (!this.activePanel) return;
    if (!this.rootEl.contains(e.target as Node)) {
      this.activePanel = null;
      this.scheduleSync(true);
    }
  };

  private handleWindowKeyDown = (e: KeyboardEvent): void => {
    if (this.activePanel && e.key === 'Escape') {
      this.activePanel = null;
      this.scheduleSync(true);
    }
  };

  public destroy(): void {
    window.removeEventListener('pointerdown', this.handleWindowPointerDown);
    window.removeEventListener('keydown', this.handleWindowKeyDown);
    this.rootEl.remove();
  }
}
