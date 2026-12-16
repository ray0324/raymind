import type { ContextMenuEventPayload, MindmapEngine } from '@raymind/core';
import type { MindmapDocument } from '@raymind/store';
import { showToast } from './toast';

export interface ContextMenuItemDef {
  type?: 'item' | 'divider';
  label?: string;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

export interface ContextMenuCallbacks {
  onToggleOutline: () => void;
  onOpenPopoverPanel: (panel: 'priority' | 'progress' | 'tag') => void;
  onVisibilityChange?: (open: boolean) => void;
}

export function getPlatformShortcutLabels(): {
  mod: string;
  shift: string;
  alt: string;
  backspace: string;
} {
  const isMac =
    typeof navigator !== 'undefined' &&
    /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent);
  return {
    mod: isMac ? '⌘' : 'Ctrl+',
    shift: isMac ? '⇧' : 'Shift+',
    alt: isMac ? '⌥' : 'Alt+',
    backspace: isMac ? '⌫' : 'Del',
  };
}

/**
 * Native theme-aware right-click context menu shared across Mindmap Canvas and Outliner Mode.
 * Automatically clamps inside viewport edges and dismisses on blur/scroll/Escape.
 */
export class ContextMenuController {
  private readonly menuEl: HTMLDivElement;
  private readonly engine: MindmapEngine;
  private readonly doc: MindmapDocument;
  private readonly callbacks: ContextMenuCallbacks;
  private open = false;
  private openedAt = 0;
  private activeOnClose: (() => void) | null = null;
  private readonly unsubscribeContextMenu: () => void;

  constructor(engine: MindmapEngine, doc: MindmapDocument, callbacks: ContextMenuCallbacks) {
    this.engine = engine;
    this.doc = doc;
    this.callbacks = callbacks;

    this.menuEl = document.createElement('div');
    this.menuEl.className = 'mm-context-menu hidden';
    this.menuEl.setAttribute('role', 'menu');
    this.menuEl.addEventListener('contextmenu', (e) => e.preventDefault());
    this.menuEl.addEventListener('pointerdown', (e) => e.stopPropagation());
    document.body.appendChild(this.menuEl);

    this.unsubscribeContextMenu = this.engine.on('contextMenu', this.handleOpen);
    window.addEventListener('pointerdown', this.handleOutsidePointerDown);
    window.addEventListener('wheel', this.handleWheelDismiss, { passive: true });
    window.addEventListener('resize', this.handleDismiss);
    window.addEventListener('keydown', this.handleKeyDown);
  }

  public isOpen(): boolean {
    return this.open;
  }

  public openCustom(
    clientX: number,
    clientY: number,
    items: ContextMenuItemDef[],
    onClose?: () => void
  ): void {
    if (this.activeOnClose) {
      const prevClose = this.activeOnClose;
      this.activeOnClose = null;
      prevClose();
    }

    this.renderItems(items);
    this.menuEl.classList.remove('hidden');
    this.menuEl.scrollTop = 0;
    this.open = true;
    this.openedAt = performance.now();
    this.activeOnClose = onClose ?? null;
    this.callbacks.onVisibilityChange?.(true);

    // Measure after reveal and clamp cleanly inside viewport
    const pad = 10;
    const mw = this.menuEl.offsetWidth || 224;
    const mh = this.menuEl.offsetHeight || 280;
    const x = Math.max(pad, Math.min(window.innerWidth - mw - pad, clientX));
    const y = Math.max(pad, Math.min(window.innerHeight - mh - pad, clientY));
    this.menuEl.style.left = `${Math.round(x)}px`;
    this.menuEl.style.top = `${Math.round(y)}px`;
  }

  public close(): void {
    if (!this.open) return;
    this.open = false;
    this.menuEl.classList.add('hidden');
    const onClose = this.activeOnClose;
    this.activeOnClose = null;
    onClose?.();
    this.callbacks.onVisibilityChange?.(false);
  }

  /**
   * Dismisses the menu on external container scrolling after the trackpad two-finger-tap
   * micro-scroll grace window (260ms) has elapsed.
   */
  public closeIfSettled(): void {
    if (!this.open) return;
    if (performance.now() - this.openedAt < 260) return;
    this.close();
  }

  private handleOpen = (payload: ContextMenuEventPayload): void => {
    const items =
      payload.kind === 'node' && payload.nodeId
        ? this.buildNodeMenuItems(payload)
        : this.buildCanvasMenuItems();
    this.openCustom(payload.clientX, payload.clientY, items);
  };

  private buildNodeMenuItems(payload: ContextMenuEventPayload): ContextMenuItemDef[] {
    const { mod, shift, backspace } = getPlatformShortcutLabels();
    const nodeId = payload.nodeId!;
    const node = this.doc.getNode(nodeId);
    const rootId = this.doc.getTree().rootId;
    const isRoot = nodeId === rootId;
    const selectedIds = payload.selectedIds;
    const multiCount = selectedIds.length;
    const hasChildren = Boolean(node && node.children.length > 0);
    const isCollapsed = Boolean(node?.collapsed);

    const items: ContextMenuItemDef[] = [
      {
        label: '编辑节点',
        shortcut: 'Space',
        onSelect: () => this.engine.startEdit(nodeId, true),
      },
      {
        label: '添加子节点',
        shortcut: 'Tab',
        onSelect: () => this.engine.addChildToSelected(),
      },
      {
        label: '下方插入同级',
        shortcut: 'Enter',
        disabled: isRoot,
        onSelect: () => this.engine.addSiblingToSelected('after'),
      },
      {
        label: '上方插入同级',
        shortcut: `${shift}Enter`,
        disabled: isRoot,
        onSelect: () => this.engine.addSiblingToSelected('before'),
      },
      {
        label: '插入父节点',
        shortcut: `${shift}Tab`,
        disabled: isRoot,
        onSelect: () => this.engine.insertParentForSelected(),
      },
      { type: 'divider' },
      {
        label: '剪切',
        shortcut: `${mod}X`,
        disabled: isRoot,
        onSelect: () => {
          void this.engine.cutSelectedToClipboard().then((ok) => {
            if (ok) showToast('已剪切节点');
          });
        },
      },
      {
        label: '复制',
        shortcut: `${mod}C`,
        onSelect: () => {
          void this.engine.copySelectedToClipboard().then((ok) => {
            if (ok) showToast('已复制大纲文本');
          });
        },
      },
      {
        label: '粘贴为子节点',
        shortcut: `${mod}V`,
        onSelect: () => {
          void this.engine.pasteFromClipboard(nodeId).then((ok) => {
            if (ok) showToast('已粘贴为子节点');
            else showToast('剪贴板为空或无法读取', 'error');
          });
        },
      },
      { type: 'divider' },
      {
        label: '设置优先级...',
        onSelect: () => this.callbacks.onOpenPopoverPanel('priority'),
      },
      {
        label: '设置进度...',
        onSelect: () => this.callbacks.onOpenPopoverPanel('progress'),
      },
      {
        label: '管理标签...',
        onSelect: () => this.callbacks.onOpenPopoverPanel('tag'),
      },
      {
        label: '居中聚焦此节点',
        onSelect: () => this.engine.centerOnNode(nodeId, true),
      },
    ];

    if (hasChildren) {
      if (!isRoot) {
        items.push({
          label: isCollapsed ? '展开当前节点' : '折叠当前节点',
          shortcut: `${mod}/`,
          onSelect: () => this.doc.toggleCollapse(nodeId),
        });
      }
      items.push(
        {
          label: '展开全部下级',
          onSelect: () => this.engine.setSubtreeCollapsed(nodeId, false),
        },
        {
          label: '收起全部下级',
          onSelect: () => this.engine.setSubtreeCollapsed(nodeId, true),
        }
      );
    }

    items.push({ type: 'divider' });

    if (!isRoot && hasChildren && multiCount === 1) {
      items.push({
        label: '仅删除当前节点（保留子节点）',
        onSelect: () => {
          if (this.engine.deleteSelectedKeepChildren()) {
            showToast('已删除当前节点并上提子节点');
          }
        },
      });
    }

    const deletableCount = selectedIds.filter((id) => id !== rootId).length;
    items.push({
      label: deletableCount > 1 ? `删除选中的 ${deletableCount} 个节点` : '删除节点',
      shortcut: backspace,
      danger: true,
      disabled: deletableCount === 0,
      onSelect: () => this.engine.deleteSelected(),
    });

    return items;
  }

  private buildCanvasMenuItems(): ContextMenuItemDef[] {
    const { mod, shift } = getPlatformShortcutLabels();
    const rootId = this.doc.getTree().rootId;
    return [
      {
        label: '粘贴到根节点',
        shortcut: `${mod}V`,
        onSelect: () => {
          void this.engine.pasteFromClipboard(rootId).then((ok) => {
            if (ok) showToast('已粘贴到根节点');
            else showToast('剪贴板为空或无法读取', 'error');
          });
        },
      },
      { type: 'divider' },
      {
        label: '展开全部节点',
        onSelect: () => this.engine.setSubtreeCollapsed(rootId, false),
      },
      {
        label: '收起全部下级分支',
        onSelect: () => this.engine.setSubtreeCollapsed(rootId, true),
      },
      {
        label: '适应画布居中',
        shortcut: `${mod}0`,
        onSelect: () => this.engine.fitView(true),
      },
      {
        label: '重置缩放 100%',
        onSelect: () => this.engine.setZoom(1, true),
      },
      { type: 'divider' },
      {
        label: '撤销',
        shortcut: `${mod}Z`,
        disabled: !this.doc.canUndo(),
        onSelect: () => this.doc.undo(),
      },
      {
        label: '重做',
        shortcut: `${mod}${shift}Z`,
        disabled: !this.doc.canRedo(),
        onSelect: () => this.doc.redo(),
      },
      { type: 'divider' },
      {
        label: '切换为平移模式',
        shortcut: 'H',
        onSelect: () => {
          this.engine.setDragMode('pan');
          showToast('已切换为平移模式（按 Space 切回选择模式）');
        },
      },
      {
        label: '切换到大纲模式',
        shortcut: `${mod}\\`,
        onSelect: () => this.callbacks.onToggleOutline(),
      },
    ];
  }

  private renderItems(items: ContextMenuItemDef[]): void {
    this.menuEl.innerHTML = '';
    const frag = document.createDocumentFragment();

    for (const item of items) {
      if (item.type === 'divider') {
        const sep = document.createElement('div');
        sep.className = 'mm-menu-divider';
        frag.appendChild(sep);
        continue;
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'mm-menu-item' + (item.danger ? ' danger' : '');
      btn.disabled = Boolean(item.disabled);
      btn.setAttribute('role', 'menuitem');

      const labelSpan = document.createElement('span');
      labelSpan.className = 'mm-menu-label';
      labelSpan.textContent = item.label ?? '';
      btn.appendChild(labelSpan);

      if (item.shortcut) {
        const kbd = document.createElement('span');
        kbd.className = 'mm-menu-shortcut';
        kbd.textContent = item.shortcut;
        btn.appendChild(kbd);
      }

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (item.disabled) return;
        this.close();
        item.onSelect?.();
      });

      frag.appendChild(btn);
    }

    this.menuEl.appendChild(frag);
  }

  private handleOutsidePointerDown = (e: PointerEvent): void => {
    if (!this.open) return;
    if (performance.now() - this.openedAt < 60) return;
    if (!this.menuEl.contains(e.target as Node)) {
      this.close();
    }
  };

  private handleWheelDismiss = (e: WheelEvent): void => {
    if (!this.open) return;
    // Allow scrolling inside the context menu itself when viewport height is tight
    if (this.menuEl.contains(e.target as Node)) return;
    // Ignore macOS trackpad two-finger tap lift micro-wheel events right after opening
    if (performance.now() - this.openedAt < 260) return;
    if (Math.abs(e.deltaX) + Math.abs(e.deltaY) < 8) return;
    this.close();
  };

  private handleDismiss = (): void => {
    this.close();
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (this.open && e.key === 'Escape') {
      e.preventDefault();
      this.close();
    }
  };

  public destroy(): void {
    this.close();
    this.unsubscribeContextMenu();
    window.removeEventListener('pointerdown', this.handleOutsidePointerDown);
    window.removeEventListener('wheel', this.handleWheelDismiss);
    window.removeEventListener('resize', this.handleDismiss);
    window.removeEventListener('keydown', this.handleKeyDown);
    this.menuEl.remove();
  }
}
