import type { MindmapEngine, NodeId, PriorityLevel } from '@mindmap/core';
import type { MindmapDocument } from '@mindmap/store';

export type PopoverSubPanel = 'priority' | 'progress' | 'tag' | null;

const PRIORITY_OPTIONS: readonly PriorityLevel[] = ['P0', 'P1', 'P2', 'P3'];

const TAG_REMOVE_SVG =
  '<svg width="10" height="10" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6"/></svg>';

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
  private isScrubbingProgress = false;
  private pendingProgressDraft: {
    ids: NodeId[];
    originals: Array<{ id: NodeId; progress: number | undefined }>;
    value: number;
  } | null = null;
  private barProgressBtn: HTMLButtonElement | null = null;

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
      if (prevKey !== nextKey) {
        this.commitPendingProgress();
        this.activePanel = null;
      }
      this.selectedIds = selectedIds;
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
    this.engine.on('layoutChange', () => {
      if (this.isScrubbingProgress) return;
      this.scheduleSync(true);
    });
    this.engine.on('themeChange', () => this.scheduleSync(true));
    this.engine.on('editStart', () => {
      this.commitPendingProgress();
      this.activePanel = null;
      this.hide();
    });
    this.engine.on('editEnd', () => this.scheduleSync(true));
    this.engine.on('interactionChange', ({ active }) => {
      if (active) {
        this.commitPendingProgress();
        this.activePanel = null;
        this.hide();
      } else {
        this.scheduleSync(true);
      }
    });
    this.engine.on('dragModeChange', ({ mode }) => {
      if (mode === 'pan') {
        this.commitPendingProgress();
        this.activePanel = null;
        this.hide();
      } else {
        this.scheduleSync(true);
      }
    });

    this.doc.subscribe(() => {
      if (this.isScrubbingProgress) return;
      this.scheduleSync(true);
    });

    window.addEventListener('pointerdown', this.handleWindowPointerDown);
    window.addEventListener('keydown', this.handleWindowKeyDown);

    this.scheduleSync(true);
  }

  public setSuppressed(suppressed: boolean): void {
    this.suppressedByContextMenu = suppressed;
    if (suppressed) {
      this.commitPendingProgress();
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
    this.commitPendingProgress();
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

    // Progress button (fixed min-width + tabular-nums so percentage changes never shift the bar)
    const progLabel =
      typeof primaryNode.progress === 'number' ? `${primaryNode.progress}%` : '进度';
    const progBtn = this.makeBarButton(
      progLabel,
      '设置完成进度',
      () => this.togglePanel('progress'),
      this.activePanel === 'progress'
    );
    progBtn.classList.add('mm-pop-btn-prog');
    if (typeof primaryNode.progress === 'number') {
      progBtn.innerHTML = `${createProgressSvg(primaryNode.progress)}<span>${primaryNode.progress}%</span>`;
    }
    this.barProgressBtn = progBtn;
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
      const hasProgress = typeof primaryNode.progress === 'number';
      const initialPct = hasProgress ? Math.max(0, Math.min(100, Math.round(primaryNode.progress!))) : 0;

      const row = document.createElement('div');
      row.className = 'mm-prog-row' + (hasProgress ? '' : ' is-unset');

      const pieIcon = document.createElement('span');
      pieIcon.className = 'mm-prog-pie-icon';
      pieIcon.innerHTML = createProgressSvg(initialPct);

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
        this.discardPendingProgress();
        this.doc.updateNodes(ids, { progress: undefined });
        this.activePanel = null;
        this.scheduleSync(true);
      });

      const updateSliderVisual = (pct: number) => {
        slider.value = String(pct);
        slider.style.setProperty('--prog-pct', `${pct}%`);
        pieIcon.innerHTML = createProgressSvg(pct);
        valueBadge.textContent = `${pct}%`;
        row.classList.remove('is-unset');
        clearBtn.disabled = false;
        if (this.barProgressBtn) {
          this.barProgressBtn.innerHTML = `${createProgressSvg(pct)}<span>${pct}%</span>`;
        }
      };

      const applyLiveProgress = (pct: number) => {
        const clamped = Math.max(0, Math.min(100, Math.round(pct)));
        updateSliderVisual(clamped);

        if (!this.pendingProgressDraft) {
          this.pendingProgressDraft = {
            ids: [...ids],
            originals: ids.map((id) => ({ id, progress: this.doc.getNode(id)?.progress })),
            value: clamped,
          };
        } else {
          this.pendingProgressDraft.value = clamped;
        }

        this.isScrubbingProgress = true;
        for (const id of ids) {
          const n = this.doc.getNode(id);
          if (n) n.progress = clamped;
        }
        this.engine.previewNodesUpdate(ids);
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
          this.commitPendingProgress();
          this.activePanel = null;
          this.scheduleSync(true);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          e.stopPropagation();
        }
      });

      row.appendChild(pieIcon);
      row.appendChild(slider);
      row.appendChild(valueBadge);
      row.appendChild(clearBtn);
      this.panelEl.appendChild(row);
    } else if (this.activePanel === 'tag') {
      const wrapper = document.createElement('div');
      wrapper.className = 'mm-tag-editor';

      const currentTags = primaryNode.tags ?? [];

      // Compact header with tag count & one-click clear when tags exist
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
          this.doc.updateNodes(ids, { tags: undefined });
          this.scheduleSync(true);
        });
        header.appendChild(clearAllBtn);
      }
      wrapper.appendChild(header);

      // Existing tags with refined removable pills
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
          rm.addEventListener('click', () => this.toggleTagForSelection(tag, false));
          pill.appendChild(text);
          pill.appendChild(rm);
          activeRow.appendChild(pill);
        }
        wrapper.appendChild(activeRow);
      }

      // Integrated tag input box (# prefix + borderless input + contextual add button)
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
        this.toggleTagForSelection(val, true);
        input.value = '';
        syncAddState();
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
        } else if (e.key === 'Backspace' && input.value === '' && currentTags.length > 0) {
          e.preventDefault();
          const lastTag = currentTags[currentTags.length - 1];
          this.toggleTagForSelection(lastTag, false);
          requestAnimationFrame(() => {
            const nextInput = this.panelEl.querySelector<HTMLInputElement>('.mm-tag-input');
            nextInput?.focus();
          });
        } else if (e.key === 'Escape') {
          e.preventDefault();
          this.activePanel = null;
          this.scheduleSync(true);
        }
      });

      addBtn.addEventListener('click', submitTag);

      inputBox.appendChild(hashPrefix);
      inputBox.appendChild(input);
      inputBox.appendChild(addBtn);
      wrapper.appendChild(inputBox);

      this.panelEl.appendChild(wrapper);
    }
  }

  private commitPendingProgress(): void {
    const draft = this.pendingProgressDraft;
    this.pendingProgressDraft = null;
    this.isScrubbingProgress = false;
    if (!draft) return;

    const changed = draft.originals.some((entry) => entry.progress !== draft.value);
    if (!changed) return;

    // Restore pre-scrub progress briefly so doc.updateNodes records 1 clean Undo snapshot
    for (const entry of draft.originals) {
      const n = this.doc.getNode(entry.id);
      if (n) n.progress = entry.progress;
    }
    this.doc.updateNodes(draft.ids, { progress: draft.value });
  }

  private discardPendingProgress(): void {
    const draft = this.pendingProgressDraft;
    this.pendingProgressDraft = null;
    this.isScrubbingProgress = false;
    if (!draft) return;
    for (const entry of draft.originals) {
      const n = this.doc.getNode(entry.id);
      if (n) n.progress = entry.progress;
    }
  }

  private toggleTagForSelection(tag: string, add: boolean): void {
    this.doc.toggleTagOnNodes(this.selectedIds, tag, add);
    this.scheduleSync(true);
  }

  private togglePanel(panel: Exclude<PopoverSubPanel, null>): void {
    this.commitPendingProgress();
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
      this.commitPendingProgress();
      this.activePanel = null;
      this.scheduleSync(true);
    }
  };

  private handleWindowKeyDown = (e: KeyboardEvent): void => {
    if (this.activePanel && e.key === 'Escape') {
      this.commitPendingProgress();
      this.activePanel = null;
      this.scheduleSync(true);
    }
  };

  public destroy(): void {
    this.commitPendingProgress();
    window.removeEventListener('pointerdown', this.handleWindowPointerDown);
    window.removeEventListener('keydown', this.handleWindowKeyDown);
    this.rootEl.remove();
  }
}
