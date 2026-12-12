import type { MindmapTreeData } from '@raymind/core';

export type WelcomeTemplateId = 'project' | 'brainstorm' | 'reading';

export function createBlankMindmapTree(): MindmapTreeData {
  return {
    rootId: 'root',
    nodes: {
      root: {
        id: 'root',
        parentId: null,
        text: '中心主题',
        children: ['branch_1', 'branch_2', 'branch_3'],
      },
      branch_1: { id: 'branch_1', parentId: 'root', text: '分支主题 1', children: [] },
      branch_2: { id: 'branch_2', parentId: 'root', text: '分支主题 2', children: [] },
      branch_3: { id: 'branch_3', parentId: 'root', text: '分支主题 3', children: [] },
    },
  };
}

export function createWelcomeTemplateTree(id: WelcomeTemplateId): {
  label: string;
  tree: MindmapTreeData;
} {
  if (id === 'project') {
    return {
      label: '项目规划',
      tree: {
        rootId: 'root',
        nodes: {
          root: {
            id: 'root',
            parentId: null,
            text: 'Q3 产品发布规划',
            children: ['p1', 'p2', 'p3', 'p4'],
          },
          p1: {
            id: 'p1',
            parentId: 'root',
            text: '核心目标',
            priority: 'P0',
            children: ['p1_1', 'p1_2'],
          },
          p1_1: {
            id: 'p1_1',
            parentId: 'p1',
            text: '提升核心流程转化率',
            progress: 60,
            children: [],
          },
          p1_2: {
            id: 'p1_2',
            parentId: 'p1',
            text: '桌面与 Web 双端体验统一',
            progress: 80,
            children: [],
          },
          p2: {
            id: 'p2',
            parentId: 'root',
            text: '关键里程碑',
            priority: 'P1',
            children: ['p2_1', 'p2_2', 'p2_3'],
          },
          p2_1: {
            id: 'p2_1',
            parentId: 'p2',
            text: '需求评审与设计冻结',
            progress: 100,
            children: [],
          },
          p2_2: {
            id: 'p2_2',
            parentId: 'p2',
            text: '核心功能开发与自测',
            progress: 45,
            children: [],
          },
          p2_3: {
            id: 'p2_3',
            parentId: 'p2',
            text: '灰度发布与反馈收集',
            progress: 0,
            children: [],
          },
          p3: {
            id: 'p3',
            parentId: 'root',
            text: '分工协作',
            children: ['p3_1', 'p3_2'],
          },
          p3_1: {
            id: 'p3_1',
            parentId: 'p3',
            text: '设计与交互规范',
            tags: ['设计'],
            children: [],
          },
          p3_2: {
            id: 'p3_2',
            parentId: 'p3',
            text: '研发与自动化回归',
            tags: ['研发'],
            children: [],
          },
          p4: {
            id: 'p4',
            parentId: 'root',
            text: '风险与应对',
            priority: 'P2',
            children: ['p4_1', 'p4_2'],
          },
          p4_1: { id: 'p4_1', parentId: 'p4', text: '外部依赖排期缓冲', children: [] },
          p4_2: { id: 'p4_2', parentId: 'p4', text: '大文档性能压测验收', children: [] },
        },
      },
    };
  }

  if (id === 'brainstorm') {
    return {
      label: '头脑风暴',
      tree: {
        rootId: 'root',
        nodes: {
          root: {
            id: 'root',
            parentId: null,
            text: '创意发散主题',
            children: ['b1', 'b2', 'b3', 'b4'],
          },
          b1: { id: 'b1', parentId: 'root', text: '用户痛点', children: ['b1_1', 'b1_2'] },
          b1_1: { id: 'b1_1', parentId: 'b1', text: '信息分散难以快速串联', children: [] },
          b1_2: { id: 'b1_2', parentId: 'b1', text: '切换工具打断思考心流', children: [] },
          b2: { id: 'b2', parentId: 'root', text: '灵感方向', children: ['b2_1', 'b2_2'] },
          b2_1: {
            id: 'b2_1',
            parentId: 'b2',
            text: '极简无干扰的聚焦模式',
            tags: ['灵感'],
            children: [],
          },
          b2_2: {
            id: 'b2_2',
            parentId: 'b2',
            text: '脑图与大纲即时双向切换',
            tags: ['亮点'],
            children: [],
          },
          b3: { id: 'b3', parentId: 'root', text: '可行性评估', children: ['b3_1', 'b3_2'] },
          b3_1: {
            id: 'b3_1',
            parentId: 'b3',
            text: '高价值 · 低成本优先落地',
            priority: 'P0',
            children: [],
          },
          b3_2: {
            id: 'b3_2',
            parentId: 'b3',
            text: '远期探索项纳入观察池',
            priority: 'P2',
            children: [],
          },
          b4: { id: 'b4', parentId: 'root', text: '下一步验证', children: ['b4_1', 'b4_2'] },
          b4_1: { id: 'b4_1', parentId: 'b4', text: '快速构建可交互原型', children: [] },
          b4_2: { id: 'b4_2', parentId: 'b4', text: '邀请核心用户试用反馈', children: [] },
        },
      },
    };
  }

  return {
    label: '读书笔记',
    tree: {
      rootId: 'root',
      nodes: {
        root: {
          id: 'root',
          parentId: null,
          text: '《书名》核心笔记',
          children: ['r1', 'r2', 'r3', 'r4'],
        },
        r1: { id: 'r1', parentId: 'root', text: '核心观点', children: ['r1_1', 'r1_2'] },
        r1_1: { id: 'r1_1', parentId: 'r1', text: '作者提出的关键假设与底层逻辑', children: [] },
        r1_2: {
          id: 'r1_2',
          parentId: 'r1',
          text: '颠覆既有认知的洞察点',
          tags: ['启发'],
          children: [],
        },
        r2: { id: 'r2', parentId: 'root', text: '章节框架', children: ['r2_1', 'r2_2'] },
        r2_1: { id: 'r2_1', parentId: 'r2', text: '第一部分：问题定义与背景', children: [] },
        r2_2: { id: 'r2_2', parentId: 'r2', text: '第二部分：方法论与案例拆解', children: [] },
        r3: { id: 'r3', parentId: 'root', text: '金句摘录', children: ['r3_1'] },
        r3_1: {
          id: 'r3_1',
          parentId: 'r3',
          text: '记录最打动自己的原文与页码',
          tags: ['摘录'],
          children: [],
        },
        r4: { id: 'r4', parentId: 'root', text: '行动清单', children: ['r4_1', 'r4_2'] },
        r4_1: {
          id: 'r4_1',
          parentId: 'r4',
          text: '本周可落地实践的一个习惯',
          priority: 'P1',
          progress: 25,
          children: [],
        },
        r4_2: { id: 'r4_2', parentId: 'r4', text: '结合自身工作场景做复盘', children: [] },
      },
    },
  };
}
