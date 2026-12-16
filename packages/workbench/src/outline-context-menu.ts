import { getPlatformShortcutLabels, type ContextMenuItemDef } from './context-menu';
import type { OutlineMetaPopoverKind, OutlineTextSelection } from './outline-view';

export interface OutlineNodeMenuContext {
  readonly isRoot: boolean;
  readonly hasChildren: boolean;
  readonly isCollapsed: boolean;
  readonly canIndent: boolean;
  readonly canOutdent: boolean;
  readonly canMoveUp: boolean;
  readonly canMoveDown: boolean;
  readonly textSelection: OutlineTextSelection | null;
  readonly onCopySelectedText: (selection: OutlineTextSelection) => void;
  readonly onCutSelectedText: (selection: OutlineTextSelection) => void;
  readonly onPasteSelectedText: (selection: OutlineTextSelection) => void;
  readonly onAddChild: () => void;
  readonly onAddSibling: (position: 'before' | 'after') => void;
  readonly onInsertParent: () => void;
  readonly onIndent: () => void;
  readonly onOutdent: () => void;
  readonly onMoveUp: () => void;
  readonly onMoveDown: () => void;
  readonly onCutNode: () => void;
  readonly onCopyNode: () => void;
  readonly onPasteAsChild: () => void;
  readonly onOpenMeta: (kind: OutlineMetaPopoverKind) => void;
  readonly onToggleCollapse: () => void;
  readonly onExpandSubtree: () => void;
  readonly onCollapseSubtree: () => void;
  readonly onLocateInMindmap: () => void;
  readonly onDeletePromoteChildren: () => void;
  readonly onDeleteNode: () => void;
}

export interface OutlineBlankMenuContext {
  readonly hasBranches: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly onAddTopBranch: () => void;
  readonly onPasteToRoot: () => void;
  readonly onExpandAll: () => void;
  readonly onCollapseAll: () => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onSwitchToMindmap: () => void;
}

/**
 * Builds the outliner-tailored right-click context menu for an outline node row.
 * Adapts cleanly for root title rows vs regular branches and prepends inline text
 * editing actions whenever the user has an active text selection inside the row input.
 */
export function buildOutlineNodeMenuItems(ctx: OutlineNodeMenuContext): ContextMenuItemDef[] {
  const { mod, shift, alt } = getPlatformShortcutLabels();
  const items: ContextMenuItemDef[] = [];

  if (ctx.textSelection) {
    const sel = ctx.textSelection;
    items.push(
      {
        label: '复制选中文本',
        shortcut: `${mod}C`,
        onSelect: () => ctx.onCopySelectedText(sel),
      },
      {
        label: '剪切选中文本',
        shortcut: `${mod}X`,
        onSelect: () => ctx.onCutSelectedText(sel),
      },
      {
        label: '粘贴文本',
        shortcut: `${mod}V`,
        onSelect: () => ctx.onPasteSelectedText(sel),
      },
      { type: 'divider' }
    );
  }

  if (ctx.isRoot) {
    items.push(
      {
        label: '添加一级分支',
        shortcut: 'Enter',
        onSelect: () => ctx.onAddChild(),
      },
      { type: 'divider' },
      {
        label: '复制大纲全文',
        onSelect: () => ctx.onCopyNode(),
      },
      {
        label: '粘贴为一级分支',
        onSelect: () => ctx.onPasteAsChild(),
      },
      { type: 'divider' },
      {
        label: '设置优先级...',
        onSelect: () => ctx.onOpenMeta('priority'),
      },
      {
        label: '设置进度...',
        onSelect: () => ctx.onOpenMeta('progress'),
      },
      {
        label: '管理标签...',
        onSelect: () => ctx.onOpenMeta('tag'),
      },
      { type: 'divider' }
    );

    if (ctx.hasChildren) {
      items.push(
        {
          label: '展开全部节点',
          onSelect: () => ctx.onExpandSubtree(),
        },
        {
          label: '收起全部下级分支',
          onSelect: () => ctx.onCollapseSubtree(),
        }
      );
    }

    items.push({
      label: '在脑图中定位中心主题',
      onSelect: () => ctx.onLocateInMindmap(),
    });

    return items;
  }

  // Non-root outline node menu
  items.push(
    {
      label: '添加子节点',
      onSelect: () => ctx.onAddChild(),
    },
    {
      label: '下方插入同级',
      shortcut: 'Enter',
      onSelect: () => ctx.onAddSibling('after'),
    },
    {
      label: '上方插入同级',
      shortcut: `${shift}Enter`,
      onSelect: () => ctx.onAddSibling('before'),
    },
    {
      label: '插入父节点',
      onSelect: () => ctx.onInsertParent(),
    },
    { type: 'divider' },
    {
      label: '缩进一层',
      shortcut: 'Tab',
      disabled: !ctx.canIndent,
      onSelect: () => ctx.onIndent(),
    },
    {
      label: '反缩进一层',
      shortcut: `${shift}Tab`,
      disabled: !ctx.canOutdent,
      onSelect: () => ctx.onOutdent(),
    },
    {
      label: '上移一项',
      shortcut: `${alt}↑`,
      disabled: !ctx.canMoveUp,
      onSelect: () => ctx.onMoveUp(),
    },
    {
      label: '下移一项',
      shortcut: `${alt}↓`,
      disabled: !ctx.canMoveDown,
      onSelect: () => ctx.onMoveDown(),
    },
    { type: 'divider' },
    {
      label: '剪切节点',
      onSelect: () => ctx.onCutNode(),
    },
    {
      label: '复制节点（含子树）',
      onSelect: () => ctx.onCopyNode(),
    },
    {
      label: '粘贴为子节点',
      onSelect: () => ctx.onPasteAsChild(),
    },
    { type: 'divider' },
    {
      label: '设置优先级...',
      onSelect: () => ctx.onOpenMeta('priority'),
    },
    {
      label: '设置进度...',
      onSelect: () => ctx.onOpenMeta('progress'),
    },
    {
      label: '管理标签...',
      onSelect: () => ctx.onOpenMeta('tag'),
    },
    { type: 'divider' }
  );

  if (ctx.hasChildren) {
    items.push(
      {
        label: ctx.isCollapsed ? '展开当前节点' : '折叠当前节点',
        shortcut: `${mod}/`,
        onSelect: () => ctx.onToggleCollapse(),
      },
      {
        label: '展开全部下级',
        onSelect: () => ctx.onExpandSubtree(),
      },
      {
        label: '收起全部下级',
        onSelect: () => ctx.onCollapseSubtree(),
      }
    );
  }

  items.push(
    {
      label: '在脑图中定位此节点',
      onSelect: () => ctx.onLocateInMindmap(),
    },
    { type: 'divider' }
  );

  if (ctx.hasChildren) {
    items.push({
      label: '仅删除当前节点（保留子节点）',
      onSelect: () => ctx.onDeletePromoteChildren(),
    });
  }

  items.push({
    label: '删除节点',
    danger: true,
    onSelect: () => ctx.onDeleteNode(),
  });

  return items;
}

/**
 * Builds the outliner-tailored right-click context menu for blank whitespace in Outline Mode.
 */
export function buildOutlineBlankMenuItems(ctx: OutlineBlankMenuContext): ContextMenuItemDef[] {
  const { mod, shift } = getPlatformShortcutLabels();
  return [
    {
      label: '添加一级分支',
      onSelect: () => ctx.onAddTopBranch(),
    },
    {
      label: '粘贴到根节点',
      onSelect: () => ctx.onPasteToRoot(),
    },
    { type: 'divider' },
    {
      label: '展开全部节点',
      disabled: !ctx.hasBranches,
      onSelect: () => ctx.onExpandAll(),
    },
    {
      label: '收起全部下级分支',
      disabled: !ctx.hasBranches,
      onSelect: () => ctx.onCollapseAll(),
    },
    { type: 'divider' },
    {
      label: '撤销',
      shortcut: `${mod}Z`,
      disabled: !ctx.canUndo,
      onSelect: () => ctx.onUndo(),
    },
    {
      label: '重做',
      shortcut: `${mod}${shift}Z`,
      disabled: !ctx.canRedo,
      onSelect: () => ctx.onRedo(),
    },
    { type: 'divider' },
    {
      label: '切换回脑图模式',
      shortcut: `${mod}\\`,
      onSelect: () => ctx.onSwitchToMindmap(),
    },
  ];
}
