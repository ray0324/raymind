import { describe, expect, it, vi } from 'vitest';
import { validateAndNormalizeTree } from '@raymind/store';
import {
  buildOutlineBlankMenuItems,
  buildOutlineNodeMenuItems,
  createBlankMindmapTree,
  createWelcomeTemplateTree,
  formatRelativeTime,
  hexToRgbTriplet,
  inferFormatFromFilename,
  sanitizeFilename,
  type OutlineNodeMenuContext,
  type WelcomeTemplateId,
} from '../index';

describe('@raymind/workbench', () => {
  it('Generates structurally valid, cycle-free blank and Welcome quick-start template trees', () => {
    const blank = createBlankMindmapTree();
    const normalizedBlank = validateAndNormalizeTree(blank);
    expect(Object.keys(normalizedBlank.nodes).length).toBe(4);
    expect(normalizedBlank.nodes[normalizedBlank.rootId].children.length).toBe(3);

    const templateIds: WelcomeTemplateId[] = ['project', 'brainstorm', 'reading'];
    for (const id of templateIds) {
      const { label, tree } = createWelcomeTemplateTree(id);
      expect(label.length).toBeGreaterThan(0);

      // Must pass strict tree integrity validation without pruning or throwing
      const normalized = validateAndNormalizeTree(tree);
      expect(Object.keys(normalized.nodes).length).toBe(Object.keys(tree.nodes).length);
      expect(normalized.nodes[normalized.rootId].parentId).toBeNull();
      expect(normalized.nodes[normalized.rootId].children.length).toBeGreaterThanOrEqual(3);

      for (const node of Object.values(normalized.nodes)) {
        expect(node.text.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('Infers supported import formats and sanitizes filenames safely', () => {
    expect(inferFormatFromFilename('roadmap.mindmap')).toBe('json');
    expect(inferFormatFromFilename('roadmap.MINDMAP.JSON')).toBe('json');
    expect(inferFormatFromFilename('plan.xmind')).toBe('xmind');
    expect(inferFormatFromFilename('legacy.MM')).toBe('mm');
    expect(inferFormatFromFilename('outline.md')).toBe('md');
    expect(inferFormatFromFilename('archive.zip')).toBeNull();

    expect(sanitizeFilename('Q3/产品:规划?*<>|\n第二行')).toBe('Q3_产品_规划_第二行');
    expect(sanitizeFilename('   ')).toBe('mindmap');
    expect(sanitizeFilename('a'.repeat(100)).length).toBe(48);
  });

  it('Converts hex colors to RGB triplets and formats relative timestamps', () => {
    expect(hexToRgbTriplet('#FFF')).toBe('255, 255, 255');
    expect(hexToRgbTriplet('#121621')).toBe('18, 22, 33');
    expect(hexToRgbTriplet('invalid')).toBe('245, 246, 247');

    const now = new Date(2026, 5, 15, 12, 0, 0).getTime();
    expect(formatRelativeTime(now - 20_000, now)).toBe('刚刚');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 分钟前');
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3 小时前');
    expect(formatRelativeTime(now - 25 * 3_600_000, now)).toBe('昨天');
    expect(formatRelativeTime(now - 4 * 86_400_000, now)).toBe('4 天前');
    expect(formatRelativeTime(new Date(2026, 0, 5, 9, 0, 0).getTime(), now)).toBe('2026/01/05');
  });

  it('Builds tailored Outline node context menu for root, regular nodes, and text selections', () => {
    const createCtx = (
      overrides: Partial<OutlineNodeMenuContext> = {}
    ): OutlineNodeMenuContext => ({
      isRoot: false,
      hasChildren: false,
      isCollapsed: false,
      canIndent: false,
      canOutdent: false,
      canMoveUp: false,
      canMoveDown: false,
      textSelection: null,
      onCopySelectedText: vi.fn(),
      onCutSelectedText: vi.fn(),
      onPasteSelectedText: vi.fn(),
      onAddChild: vi.fn(),
      onAddSibling: vi.fn(),
      onInsertParent: vi.fn(),
      onIndent: vi.fn(),
      onOutdent: vi.fn(),
      onMoveUp: vi.fn(),
      onMoveDown: vi.fn(),
      onCutNode: vi.fn(),
      onCopyNode: vi.fn(),
      onPasteAsChild: vi.fn(),
      onOpenMeta: vi.fn(),
      onToggleCollapse: vi.fn(),
      onExpandSubtree: vi.fn(),
      onCollapseSubtree: vi.fn(),
      onLocateInMindmap: vi.fn(),
      onDeletePromoteChildren: vi.fn(),
      onDeleteNode: vi.fn(),
      ...overrides,
    });

    // 1. Root node menu omits non-root structural/delete actions and adapts copy/paste copywriting
    const rootCtx = createCtx({ isRoot: true, hasChildren: true });
    const rootItems = buildOutlineNodeMenuItems(rootCtx);
    const rootLabels = rootItems.filter((i) => i.type !== 'divider').map((i) => i.label);
    expect(rootLabels).toContain('添加一级分支');
    expect(rootLabels).toContain('复制大纲全文');
    expect(rootLabels).toContain('粘贴为一级分支');
    expect(rootLabels).toContain('展开全部节点');
    expect(rootLabels).toContain('收起全部下级分支');
    expect(rootLabels).toContain('在脑图中定位中心主题');
    expect(rootLabels).not.toContain('删除节点');
    expect(rootLabels).not.toContain('缩进一层');

    // 2. Non-root branch with children & partial hierarchy capabilities
    const branchCtx = createCtx({
      isRoot: false,
      hasChildren: true,
      isCollapsed: true,
      canIndent: true,
      canOutdent: false,
      canMoveUp: true,
      canMoveDown: false,
    });
    const branchItems = buildOutlineNodeMenuItems(branchCtx);
    const byLabel = (label: string) => branchItems.find((i) => i.label === label);

    expect(byLabel('缩进一层')?.disabled).toBe(false);
    expect(byLabel('反缩进一层')?.disabled).toBe(true);
    expect(byLabel('上移一项')?.disabled).toBe(false);
    expect(byLabel('下移一项')?.disabled).toBe(true);
    expect(byLabel('展开当前节点')).toBeDefined();
    expect(byLabel('仅删除当前节点（保留子节点）')).toBeDefined();
    expect(byLabel('删除节点')?.danger).toBe(true);

    byLabel('设置进度...')?.onSelect?.();
    expect(branchCtx.onOpenMeta).toHaveBeenCalledWith('progress');
    byLabel('仅删除当前节点（保留子节点）')?.onSelect?.();
    expect(branchCtx.onDeletePromoteChildren).toHaveBeenCalledTimes(1);

    // 3. Active text selection inside input prepends inline text clipboard actions
    const selection = { start: 2, end: 5, text: '思维导' };
    const selCtx = createCtx({ textSelection: selection });
    const selItems = buildOutlineNodeMenuItems(selCtx);
    expect(selItems[0]?.label).toBe('复制选中文本');
    expect(selItems[1]?.label).toBe('剪切选中文本');
    expect(selItems[2]?.label).toBe('粘贴文本');
    expect(selItems[3]?.type).toBe('divider');

    selItems[1]?.onSelect?.();
    expect(selCtx.onCutSelectedText).toHaveBeenCalledWith(selection);
  });

  it('Builds Outline blank-area context menu with accurate enablement and callbacks', () => {
    const onUndo = vi.fn();
    const onSwitchToMindmap = vi.fn();
    const items = buildOutlineBlankMenuItems({
      hasBranches: false,
      canUndo: true,
      canRedo: false,
      onAddTopBranch: vi.fn(),
      onPasteToRoot: vi.fn(),
      onExpandAll: vi.fn(),
      onCollapseAll: vi.fn(),
      onUndo,
      onRedo: vi.fn(),
      onSwitchToMindmap,
    });

    const byLabel = (label: string) => items.find((i) => i.label === label);
    expect(byLabel('展开全部节点')?.disabled).toBe(true);
    expect(byLabel('收起全部下级分支')?.disabled).toBe(true);
    expect(byLabel('撤销')?.disabled).toBe(false);
    expect(byLabel('重做')?.disabled).toBe(true);

    byLabel('撤销')?.onSelect?.();
    expect(onUndo).toHaveBeenCalledTimes(1);

    byLabel('切换回脑图模式')?.onSelect?.();
    expect(onSwitchToMindmap).toHaveBeenCalledTimes(1);
  });
});
