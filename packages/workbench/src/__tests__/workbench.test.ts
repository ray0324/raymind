import { describe, expect, it } from 'vitest';
import { validateAndNormalizeTree } from '@raymind/store';
import {
  createBlankMindmapTree,
  createWelcomeTemplateTree,
  formatRelativeTime,
  hexToRgbTriplet,
  inferFormatFromFilename,
  sanitizeFilename,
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
});
