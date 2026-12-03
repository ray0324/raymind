import type { MindmapNodeData, MindmapTreeData, NodeId, PriorityLevel } from '@mindmap/core';

interface SeedNode {
  text: string;
  side?: 'left' | 'right';
  priority?: PriorityLevel;
  progress?: number;
  tags?: string[];
  collapsed?: boolean;
  children?: SeedNode[];
}

function buildTreeFromSeed(seed: SeedNode): MindmapTreeData {
  const nodes: Record<NodeId, MindmapNodeData> = {};
  let seq = 1;

  const visit = (item: SeedNode, parentId: NodeId | null): NodeId => {
    const id = parentId === null ? 'root' : `node_${seq++}`;
    const node: MindmapNodeData = {
      id,
      parentId,
      text: item.text,
      side: item.side,
      priority: item.priority,
      progress: item.progress,
      tags: item.tags,
      collapsed: item.collapsed,
      children: [],
    };
    nodes[id] = node;
    if (item.children) {
      for (const child of item.children) {
        node.children.push(visit(child, id));
      }
    }
    return id;
  };

  const rootId = visit(seed, null);
  return { rootId, nodes };
}

export function createFeishuArchitectureSample(): MindmapTreeData {
  return buildTreeFromSeed({
    text: '高性能无限画布思维导图',
    tags: ['v1.0', '60fps'],
    children: [
      {
        text: '三层 Canvas 渲染引擎',
        side: 'right',
        priority: 'P0',
        progress: 100,
        children: [
          {
            text: '底层 Grid Canvas',
            children: [
              { text: '点阵背景 #DEE0E3，静止零重绘' },
              { text: 'zoom < 0.35 自动隐藏点阵' },
            ],
          },
          {
            text: '中间层 Static Content Canvas',
            children: [
              { text: 'rbush R-Tree 视口剔除 O(log N)', tags: ['核心优化'] },
              { text: '同色同宽 Bezier Path2D 批处理' },
              { text: '远景 LOD（zoom < 0.3 简化色块）' },
            ],
          },
          {
            text: '顶层 Interaction Overlay',
            children: [
              { text: '祖先路径溯源高亮' },
              { text: '框选矩形与磁吸虚线占位框' },
            ],
          },
        ],
      },
      {
        text: '视觉规范与零抖动编辑',
        side: 'right',
        priority: 'P0',
        progress: 90,
        children: [
          { text: '6 色彩虹分支自动继承', tags: ['Design Token'] },
          { text: '一二级微阴影卡片 + 三级下划线模式' },
          {
            text: 'DOM 浮层双态零抖动编辑',
            children: [
              { text: '离屏 Canvas TextMeasurer 精确测量' },
              { text: '中文 IME composition 状态锁防误触' },
            ],
          },
        ],
      },
      {
        text: '增量自动布局与微动效',
        side: 'right',
        priority: 'P1',
        progress: 85,
        children: [
          { text: '双阶段递归包围盒（双向导图 / 逻辑图）' },
          { text: '编辑文本时沿祖先链增量局部重排' },
          { text: '200ms cubic-bezier(0.2, 0, 0, 1) 位移缓动' },
        ],
      },
      {
        text: '状态模型与多视图生态',
        side: 'left',
        priority: 'P1',
        progress: 80,
        children: [
          { text: '解耦 DocumentAdapter（预留 Loro CRDT）', tags: ['可扩展'] },
          { text: 'Undo / Redo 历史栈 + IndexedDB 自动保存' },
          { text: '画布 ⇄ 大纲视图毫秒级双向同步' },
        ],
      },
      {
        text: '高保真导入导出与剪贴板',
        side: 'left',
        priority: 'P2',
        progress: 100,
        children: [
          { text: '无损矢量 SVG 导出（共享 LayoutNode）' },
          { text: '2x 离屏全图高清 PNG 导出' },
          { text: '支持 .xmind 压缩包与 Markdown 互转' },
          { text: '粘贴多行缩进大纲自动拆树' },
        ],
      },
      {
        text: '未来演进路线（点击数字胶囊展开）',
        side: 'left',
        priority: 'P3',
        progress: 25,
        collapsed: true,
        children: [
          { text: '接入 Loro Movable Tree 多人实时协同' },
          { text: 'AI 流式发散子节点与长文一键转导图' },
          { text: 'Tauri v2 原生桌面端打包' },
          { text: '概要大括号与自定义节点图片缩略图' },
        ],
      },
    ],
  });
}

const SAMPLE_TOPICS = [
  '渲染管线优化',
  '空间索引查询',
  '增量包围盒计算',
  '视口剔除策略',
  'Path2D 批量合批',
  'Retina 像素对齐',
  '交互状态机',
  '拖拽磁吸定位',
  '大纲双向同步',
  '离线持久化缓存',
  'CRDT 冲突消解',
  'SVG 矢量导出',
];

/**
 * Generates a realistic balanced mindmap of `targetCount` nodes (e.g. 500, 3000, 10000)
 * for live 60fps stress testing.
 */
export function generateStressTree(targetCount: number): MindmapTreeData {
  const rootId = 'root';
  const nodes: Record<NodeId, MindmapNodeData> = {
    [rootId]: {
      id: rootId,
      parentId: null,
      text: `超大规模性能压测（${targetCount.toLocaleString()} 节点）`,
      tags: ['R-Tree', 'LOD', 'Path2D'],
      children: [],
    },
  };

  let created = 1;
  const primaryCount = Math.min(12, Math.max(6, Math.round(Math.pow(targetCount, 0.28))));
  const queue: Array<{ id: NodeId; depth: number }> = [];

  for (let i = 0; i < primaryCount && created < targetCount; i++) {
    const id = `s_${created++}`;
    nodes[id] = {
      id,
      parentId: rootId,
      text: `主干模块 ${i + 1} · ${SAMPLE_TOPICS[i % SAMPLE_TOPICS.length]}`,
      side: i % 2 === 0 ? 'right' : 'left',
      priority: i < 4 ? (`P${i}` as PriorityLevel) : undefined,
      children: [],
    };
    nodes[rootId].children.push(id);
    queue.push({ id, depth: 1 });
  }

  let cursor = 0;
  while (created < targetCount && cursor < queue.length) {
    const current = queue[cursor++];
    const fanout = current.depth === 1 ? 6 : current.depth === 2 ? 5 : 4;
    for (let j = 0; j < fanout && created < targetCount; j++) {
      const id = `s_${created++}`;
      const topic = SAMPLE_TOPICS[(created + j) % SAMPLE_TOPICS.length];
      nodes[id] = {
        id,
        parentId: current.id,
        text: `${topic} #${created}`,
        children: [],
      };
      nodes[current.id].children.push(id);
      if (current.depth < 4) {
        queue.push({ id, depth: current.depth + 1 });
      }
    }
  }

  return { rootId, nodes };
}
