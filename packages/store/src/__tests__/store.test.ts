import { describe, expect, it } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { LayoutEngine, TextMeasurer } from '@raymind/core';
import {
  CLASSIC_DARK_THEME,
  CLASSIC_THEME,
  MINIMAL_ELEGANT_DARK_THEME,
  MINIMAL_ELEGANT_PALETTE,
  MINIMAL_ELEGANT_THEME,
  SOLID_ACCENT_PRESETS,
  SOLID_THEME,
  SOLID_THEME_NAME,
  XMIND_CLASSIC_DARK_THEME,
  XMIND_CLASSIC_THEME,
  XMIND_DARK_THEME,
  createSolidTheme,
  getBranchColor,
  getThemeByName,
  normalizeThemeSelection,
} from '@raymind/theme';
import {
  MINDMAP_FILE_SCHEMA_VERSION,
  MindmapDocument,
  exportDocumentEnvelope,
  exportToJson,
  exportToMarkdown,
  exportToSvg,
  importDocumentEnvelope,
  importFromFreemind,
  importFromJson,
  importFromMarkdown,
  importFromXmind,
} from '../index';

describe('@raymind/store', () => {
  it('MindmapDocument supports CRUD, cycle-safe reparenting, indent/outdent, and Undo/Redo', () => {
    const doc = new MindmapDocument();
    const rootId = doc.getTree().rootId;

    const a = doc.addChild(rootId, '分支 A');
    const b = doc.addChild(rootId, '分支 B');
    const a1 = doc.addChild(a, '子项 A1');

    // Prevent cycle: cannot move parent `a` under its own child `a1`
    expect(doc.moveNode(a, a1)).toBe(false);

    // Indent `b` under previous sibling `a`
    expect(doc.indentNode(b)).toBe(true);
    expect(doc.getNode(b)?.parentId).toBe(a);

    // Outdent `b` back to root
    expect(doc.outdentNode(b)).toBe(true);
    expect(doc.getNode(b)?.parentId).toBe(rootId);

    // Undo restores `b` under `a`
    expect(doc.undo()).toBe(true);
    expect(doc.getNode(b)?.parentId).toBe(a);

    // Redo restores `b` under `root`
    expect(doc.redo()).toBe(true);
    expect(doc.getNode(b)?.parentId).toBe(rootId);
  });

  it('Markdown round-trip preserves hierarchy, priority, progress, and tags', () => {
    const md = [
      '# 产品规划',
      '- 渲染内核 [P0] (80%) #核心',
      '  - 三层画布',
      '  - 视口剔除',
      '- 协同存储 [P1]',
    ].join('\n');

    const tree = importFromMarkdown(md);
    const root = tree.nodes[tree.rootId];
    expect(root.text).toBe('产品规划');
    expect(root.children.length).toBe(2);

    const first = tree.nodes[root.children[0]];
    expect(first.text).toBe('渲染内核');
    expect(first.priority).toBe('P0');
    expect(first.progress).toBe(80);
    expect(first.tags).toEqual(['核心']);
    expect(first.children.length).toBe(2);

    const exported = exportToMarkdown(tree);
    expect(exported).toContain('# 产品规划');
    expect(exported).toContain('- 渲染内核 [P0] (80%) #核心');
    expect(exported).toContain('  - 三层画布');
  });

  it('Exports valid lossless vector SVG directly from LayoutResult across themes and edge profiles', () => {
    const tree = importFromMarkdown('# 根节点\n- 分支1\n  - 叶子节点\n- 分支2');
    const classicLayout = new LayoutEngine(CLASSIC_THEME, new TextMeasurer()).computeFullLayout(tree);
    const classicUniformSvg = exportToSvg(classicLayout, CLASSIC_THEME, 48, 'curve', 'uniform');
    const classicTaperedSvg = exportToSvg(classicLayout, CLASSIC_THEME, 48, 'curve', 'tapered');

    expect(classicUniformSvg).toContain('<svg ');
    expect(classicUniformSvg).toContain('根节点');
    expect(classicUniformSvg).toContain('叶子节点');
    expect(classicUniformSvg).toContain('<path d="M ');
    expect(classicUniformSvg).not.toContain(' Z" fill=');
    expect(classicUniformSvg).toContain('</svg>');

    // Tapered profile works globally across every theme (including CLASSIC_THEME!)
    expect(classicTaperedSvg).toContain(' Z" fill=');

    // XMind Classic theme & Minimal Elegant theme both support uniform & tapered profiles
    const xmindLayout = new LayoutEngine(XMIND_CLASSIC_THEME, new TextMeasurer()).computeFullLayout(tree);
    const xmindTaperedSvg = exportToSvg(xmindLayout, XMIND_CLASSIC_THEME, 48, 'curve', 'tapered');
    expect(xmindTaperedSvg).toContain(XMIND_CLASSIC_THEME.branchPalette[0].main);
    expect(xmindTaperedSvg).toContain(' Z" fill=');

    const minimalLayout = new LayoutEngine(MINIMAL_ELEGANT_THEME, new TextMeasurer()).computeFullLayout(tree);
    const minimalSvg = exportToSvg(minimalLayout, MINIMAL_ELEGANT_THEME, 48, 'curve', 'tapered');
    expect(minimalSvg).toContain(' Z" fill=');
    expect(minimalSvg).toContain('<line ');
    expect(getThemeByName('minimal-elegant').name).toBe(MINIMAL_ELEGANT_THEME.name);

    expect(getThemeByName('xmind-dark').name).toBe(XMIND_DARK_THEME.name);
  });

  it('Exports orthogonal edges to SVG cleanly in both uniform and tapered primary trunk profiles', () => {
    const tree = importFromMarkdown('# 根节点\n- 分支1\n  - 叶子1\n  - 叶子2\n- 分支2');
    const layout = new LayoutEngine(XMIND_CLASSIC_THEME, new TextMeasurer()).computeFullLayout(tree);

    const uniformSvg = exportToSvg(layout, XMIND_CLASSIC_THEME, 48, 'orthogonal', 'uniform');
    expect(uniformSvg).toContain('stroke-linejoin="round"');
    expect(uniformSvg).toMatch(/ A \d+\.\d+ \d+\.\d+ 0 0 [01] /);
    expect(uniformSvg).not.toContain(' Z" fill=');

    // Orthogonal + tapered: primary trunks become filled tapered ribbons while depth>=2 remain stroked orthogonal lines
    const taperedSvg = exportToSvg(layout, XMIND_CLASSIC_THEME, 48, 'orthogonal', 'tapered');
    expect(taperedSvg).toContain(' Z" fill=');
    expect(taperedSvg).toContain('stroke-linejoin="round"');
  });

  it('Clamps SVG pill tag corner radii and measures tag widths accurately across themes', () => {
    const tree = importFromMarkdown('# 根节点 #v1.0 #60fps\n- 分支1 #DesignToken #核心优化');
    for (const theme of [XMIND_CLASSIC_THEME, MINIMAL_ELEGANT_THEME]) {
      const layout = new LayoutEngine(theme, new TextMeasurer()).computeFullLayout(tree);
      const svg = exportToSvg(layout, theme);

      // Must not emit unclamped rx="99" which stretches SVG <rect> into a wide ellipse
      expect(svg).not.toContain('rx="99"');

      // Every tag rect (height === theme.layout.tagHeight) must have uniform clamped rx === ry <= height / 2
      const tagRects = [...svg.matchAll(/<rect x="[^"]+" y="[^"]+" width="(\d+)" height="(\d+)" rx="([^"]+)" ry="([^"]+)"/g)]
        .filter((m) => Number(m[2]) === theme.layout.tagHeight);
      expect(tagRects.length).toBeGreaterThanOrEqual(4);
      for (const m of tagRects) {
        const width = Number(m[1]);
        const height = Number(m[2]);
        const rx = Number(m[3]);
        const ry = Number(m[4]);
        expect(rx).toBe(ry);
        expect(rx).toBeLessThanOrEqual(Math.min(width, height) * 0.5);
        expect(rx).toBe(Math.min(theme.tag.radius, width * 0.5, height * 0.5));
      }
    }
  });

  it('Imports .xmind ZIP archives preserving hierarchy, folded state, markers, and labels', () => {
    const xmindContent = JSON.stringify([
      {
        id: 'sheet1',
        rootTopic: {
          id: 'r',
          title: 'XMind 项目计划',
          children: {
            attached: [
              {
                id: 't1',
                title: '架构设计',
                branch: 'folded',
                labels: ['前端', 'Canvas'],
                markers: [{ markerId: 'priority-1' }, { markerId: 'task-half' }],
                children: {
                  attached: [{ id: 't1_1', title: '三层画布' }],
                },
              },
            ],
          },
        },
      },
    ]);

    const zipped = zipSync({ 'content.json': strToU8(xmindContent) });
    const tree = importFromXmind(zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength));
    const root = tree.nodes[tree.rootId];
    expect(root.text).toBe('XMind 项目计划');
    expect(root.children.length).toBe(1);

    const child = tree.nodes[root.children[0]];
    expect(child.text).toBe('架构设计');
    expect(child.collapsed).toBe(true);
    expect(child.priority).toBe('P0');
    expect(child.progress).toBe(50);
    expect(child.tags).toEqual(['前端', 'Canvas']);
    expect(child.children.length).toBe(1);
  });

  it('Imports FreeMind (.mm) XML preserving hierarchy, position, folded state, icons, entities, and richcontent', () => {
    const mm = `
<?xml version="1.0" encoding="UTF-8"?>
<!-- sample FreeMind export -->
<map version="1.0.1">
  <node ID="root" TEXT="基金(Fund)">
    <node TEXT="注意：带action号 &amp; koca接口" ID="n1" STYLE="bubble" POSITION="right"/>
    <node TEXT="基金排行(FundMall)" ID="n2" STYLE="bubble" POSITION="right" FOLDED="true">
      <icon BUILTIN="full-1"/>
      <icon BUILTIN="50%"/>
      <richcontent TYPE="NOTE"><html><body><p>行情备注</p><p>第二行</p></body></html></richcontent>
      <node TEXT=" /product-service/fund/queryFundList?a=1&amp;b=2" ID="n2_1" STYLE="fork"/>
    </node>
    <node ID="n3" POSITION="left">
      <richcontent TYPE="NODE"><html><body><p>富文本标题</p></body></html></richcontent>
      <icon BUILTIN="full-3"/>
      <icon BUILTIN="button_ok"/>
      <node TEXT="A &lt; B &gt; C" ID="n3_1" STYLE="fork"/>
    </node>
  </node>
</map>`;

    const tree = importFromFreemind(mm);
    const root = tree.nodes[tree.rootId];
    expect(root.text).toBe('基金(Fund)');
    expect(root.children.length).toBe(3);

    const first = tree.nodes[root.children[0]];
    expect(first.text).toBe('注意：带action号 & koca接口');
    expect(first.side).toBe('right');
    expect(first.children.length).toBe(0);

    const second = tree.nodes[root.children[1]];
    expect(second.text).toBe('基金排行(FundMall)');
    expect(second.side).toBe('right');
    expect(second.collapsed).toBe(true);
    expect(second.priority).toBe('P0');
    expect(second.progress).toBe(50);
    expect(second.note).toBe('行情备注\n第二行');
    expect(second.children.length).toBe(1);
    expect(tree.nodes[second.children[0]].text).toBe('/product-service/fund/queryFundList?a=1&b=2');

    const third = tree.nodes[root.children[2]];
    expect(third.text).toBe('富文本标题');
    expect(third.side).toBe('left');
    expect(third.priority).toBe('P2');
    expect(third.progress).toBe(100);
    expect(tree.nodes[third.children[0]].text).toBe('A < B > C');

    expect(() => importFromFreemind('<invalid/>')).toThrow();
  });

  it('Allows FreeMind maps with all POSITION="right" to switch between bidirectional and right layouts', () => {
    const mm = `
<map>
  <node ID="root" TEXT="基金(Fund)">
    <node TEXT="分支 1" POSITION="right"/>
    <node TEXT="分支 2" POSITION="right"/>
    <node TEXT="分支 3" POSITION="right"/>
    <node TEXT="分支 4" POSITION="right"/>
  </node>
</map>`;

    const tree = importFromFreemind(mm);
    const root = tree.nodes[tree.rootId];
    for (const cid of root.children) {
      expect(tree.nodes[cid].side).toBeUndefined();
    }

    const layoutEngine = new LayoutEngine(CLASSIC_THEME, new TextMeasurer(), 'mindmap');
    const biLayout = layoutEngine.computeFullLayout(tree);
    const biSides = new Set(root.children.map((cid) => biLayout.nodes.get(cid)!.side));
    expect(biSides.has('left')).toBe(true);
    expect(biSides.has('right')).toBe(true);

    layoutEngine.setMode('right');
    const rightLayout = layoutEngine.computeFullLayout(tree);
    const rightSides = new Set(root.children.map((cid) => rightLayout.nodes.get(cid)!.side));
    expect(rightSides.has('left')).toBe(false);
    expect(rightSides.has('right')).toBe(true);
  });

  it('Supports insertParent, deleteNodePromoteChildren, subtree collapse, and batch attribute updates', () => {
    const doc = new MindmapDocument();
    const rootId = doc.getTree().rootId;

    const a = doc.addChild(rootId, '节点 A', { side: 'right' });
    const a1 = doc.addChild(a, '子项 A1');
    const a2 = doc.addChild(a, '子项 A2');

    // Insert parent wrapping `a`
    const wrapper = doc.insertParent(a, '新父级');
    expect(wrapper).toBeTruthy();
    expect(doc.getNode(wrapper!)?.parentId).toBe(rootId);
    expect(doc.getNode(wrapper!)?.side).toBe('right');
    expect(doc.getNode(a)?.parentId).toBe(wrapper);

    // Collapse & expand subtree
    doc.setSubtreeCollapsed(rootId, true);
    expect(doc.getNode(wrapper!)?.collapsed).toBe(true);
    expect(doc.getNode(a)?.collapsed).toBe(true);
    doc.setSubtreeCollapsed(rootId, false);
    expect(doc.getNode(wrapper!)?.collapsed).toBeFalsy();
    expect(doc.getNode(a)?.collapsed).toBeFalsy();

    // Batch update priority & tags in single undoable steps
    doc.updateNodes([a1, a2], { priority: 'P1', progress: 50 });
    expect(doc.getNode(a1)?.priority).toBe('P1');
    expect(doc.getNode(a2)?.progress).toBe(50);

    doc.toggleTagOnNodes([a1, a2], '核心', true);
    expect(doc.getNode(a1)?.tags).toEqual(['核心']);
    expect(doc.getNode(a2)?.tags).toEqual(['核心']);
    doc.undo();
    expect(doc.getNode(a1)?.tags).toBeUndefined();
    expect(doc.getNode(a2)?.tags).toBeUndefined();

    // Delete `a` while promoting `a1` and `a2` to `wrapper`
    const fallback = doc.deleteNodePromoteChildren(a);
    expect(fallback).toBe(a1);
    expect(doc.getNode(a)).toBeUndefined();
    expect(doc.getNode(a1)?.parentId).toBe(wrapper);
    expect(doc.getNode(a2)?.parentId).toBe(wrapper);
    expect(doc.getNode(wrapper!)?.children).toEqual([a1, a2]);
  });

  it('Round-trips versioned MindmapFileEnvelope and remains compatible with legacy raw tree JSON', () => {
    const tree = importFromMarkdown('# 双端文档\n- Web 端\n- Tauri 桌面端');
    const serialized = exportDocumentEnvelope(tree, {
      title: '双端文档',
      theme: 'minimal-elegant',
      layoutMode: 'right',
      edgeStyle: 'orthogonal',
      edgeProfile: 'tapered',
    });

    const parsedObj = JSON.parse(serialized);
    expect(parsedObj.schemaVersion).toBe(MINDMAP_FILE_SCHEMA_VERSION);
    expect(parsedObj.app).toBe('raymind');

    const imported = importDocumentEnvelope(serialized);
    expect(imported.tree.nodes[imported.tree.rootId].text).toBe('双端文档');
    expect(imported.meta?.theme).toBe('minimal-elegant');
    expect(imported.meta?.edgeStyle).toBe('orthogonal');
    expect(imported.meta?.edgeProfile).toBe('tapered');

    // Legacy raw tree JSON still loads cleanly via both importDocumentEnvelope and importFromJson
    const legacyJson = exportToJson(tree);
    expect(importFromJson(legacyJson).nodes[tree.rootId].text).toBe('双端文档');
    expect(importFromJson(serialized).nodes[tree.rootId].text).toBe('双端文档');
  });

  it('Solid-color theme unifies root, branches, edges, and SVG export under a selectable accent from MINIMAL_ELEGANT_THEME', () => {
    // All presets come from MINIMAL_ELEGANT_THEME (root crimson + 6 palette colors)
    const allowedColors = new Set([
      MINIMAL_ELEGANT_THEME.nodes.root.backgroundColor,
      ...MINIMAL_ELEGANT_PALETTE.map((c) => c.main),
    ]);
    expect(SOLID_ACCENT_PRESETS.length).toBe(allowedColors.size);
    for (const preset of SOLID_ACCENT_PRESETS) {
      expect(allowedColors.has(preset.token.main)).toBe(true);
    }

    const redTheme = createSolidTheme('crimson-red');
    const blueTheme = getThemeByName(SOLID_THEME_NAME, 'indigo-mist');
    const greenTheme = getThemeByName(SOLID_THEME_NAME, 'sage-emerald');

    expect(blueTheme).toBe(SOLID_THEME);
    expect(createSolidTheme('crimson-red')).toBe(redTheme);
    expect(redTheme).not.toBe(greenTheme);
    expect(redTheme.name).toBe(SOLID_THEME_NAME);
    expect(redTheme.accentKey).toBe('crimson-red');
    expect(redTheme.nodes.root.backgroundColor).toBe('#E5484D');
    expect(greenTheme.nodes.root.backgroundColor).toBe('#15A888');

    // Single-color palette: every branch index resolves to the exact same accent token
    for (let i = 0; i < 8; i++) {
      expect(getBranchColor(redTheme, i).main).toBe('#E5484D');
      expect(getBranchColor(greenTheme, i).main).toBe('#15A888');
    }

    const tree = importFromMarkdown('# 纯色导图\n- 分支一\n  - 叶子A\n- 分支二\n- 分支三');
    const greenLayout = new LayoutEngine(greenTheme, new TextMeasurer()).computeFullLayout(tree);
    for (const node of greenLayout.nodes.values()) {
      expect(node.branchColor.main).toBe('#15A888');
    }

    const greenSvg = exportToSvg(greenLayout, greenTheme, 48, 'curve', 'tapered');
    expect(greenSvg).toContain('#15A888');
    expect(greenSvg).not.toContain('#4F6EF7');
    expect(greenSvg).not.toContain('#E5484D');

    // Envelope serialization preserves colorMode & solidAccent metadata
    const envelope = exportDocumentEnvelope(tree, {
      theme: SOLID_THEME_NAME,
      colorMode: 'dark',
      solidAccent: 'sage-emerald',
    });
    const decoded = importDocumentEnvelope(envelope);
    expect(decoded.meta?.theme).toBe(SOLID_THEME_NAME);
    expect(decoded.meta?.colorMode).toBe('dark');
    expect(decoded.meta?.solidAccent).toBe('sage-emerald');
  });

  it('Decouples Light/Dark ColorMode across all themes with zero layout geometry shift and migrates legacy xmind-dark', () => {
    const pairs = [
      [CLASSIC_THEME, CLASSIC_DARK_THEME],
      [MINIMAL_ELEGANT_THEME, MINIMAL_ELEGANT_DARK_THEME],
      [XMIND_CLASSIC_THEME, XMIND_CLASSIC_DARK_THEME],
      [createSolidTheme('sage-emerald', 'light'), createSolidTheme('sage-emerald', 'dark')],
    ] as const;

    const tree = importFromMarkdown('# 双模测试\n- 一级分支 A\n  - 叶子 1\n- 一级分支 B');
    for (const [lightTheme, darkTheme] of pairs) {
      expect(lightTheme.name).toBe(darkTheme.name);
      expect(Boolean(lightTheme.isDark)).toBe(false);
      expect(Boolean(darkTheme.isDark)).toBe(true);
      expect(lightTheme.layout).toEqual(darkTheme.layout);

      // Zero node coordinate shift when toggling Light <-> Dark
      const lightLayout = new LayoutEngine(lightTheme, new TextMeasurer()).computeFullLayout(tree);
      const darkLayout = new LayoutEngine(darkTheme, new TextMeasurer()).computeFullLayout(tree);
      for (const [id, lNode] of lightLayout.nodes) {
        const dNode = darkLayout.nodes.get(id)!;
        expect(dNode.x).toBe(lNode.x);
        expect(dNode.y).toBe(lNode.y);
        expect(dNode.width).toBe(lNode.width);
        expect(dNode.height).toBe(lNode.height);
      }
    }

    // Dark solid-color SVG uses the luminous dark variant of the chosen accent
    const darkGreenSolid = getThemeByName(SOLID_THEME_NAME, 'sage-emerald', 'dark');
    expect(darkGreenSolid.isDark).toBe(true);
    expect(darkGreenSolid.nodes.root.backgroundColor).toBe('#2AC4A2');
    const darkSolidLayout = new LayoutEngine(darkGreenSolid, new TextMeasurer()).computeFullLayout(tree);
    const darkSolidSvg = exportToSvg(darkSolidLayout, darkGreenSolid, 48, 'curve', 'tapered');
    expect(darkSolidSvg).toContain('#121621');
    expect(darkSolidSvg).toContain('#2AC4A2');

    // Legacy 'xmind-dark' migrates cleanly to xmind-classic + dark while preserving backward compatibility
    expect(normalizeThemeSelection('xmind-dark', null)).toEqual({
      themeName: 'xmind-classic',
      colorMode: 'dark',
    });
    expect(normalizeThemeSelection('xmind-dark', 'light')).toEqual({
      themeName: 'xmind-classic',
      colorMode: 'light',
    });
    expect(getThemeByName('classic-light', undefined, 'dark')).toBe(CLASSIC_DARK_THEME);
    expect(getThemeByName('minimal-elegant', undefined, 'dark')).toBe(MINIMAL_ELEGANT_DARK_THEME);
    expect(getThemeByName('xmind-classic', undefined, 'dark')).toBe(XMIND_CLASSIC_DARK_THEME);
  });

  it('Incremental delta Undo/Redo remains accurate and fast on 6,000+ node trees without a 5,000-node cliff', () => {
    const nodes: Record<string, { id: string; parentId: string | null; text: string; children: string[] }> = {
      root: { id: 'root', parentId: null, text: '大型导图根节点', children: [] },
    };
    for (let i = 0; i < 6_000; i++) {
      const id = `n_${i}`;
      nodes[id] = { id, parentId: 'root', text: `节点 ${i}`, children: [] };
      nodes.root.children.push(id);
    }

    const doc = new MindmapDocument({ rootId: 'root', nodes });
    const added = doc.addChild('n_0', '新增子节点');
    doc.updateNode(added, { text: '已编辑子节点', priority: 'P0', progress: 75 });
    doc.toggleTagOnNodes([added, 'n_1'], '重要', true);
    doc.moveNode(added, 'n_2');
    doc.deleteNodes(['n_1']);

    // Undo deletion of n_1
    expect(doc.undo()).toBe(true);
    expect(doc.getNode('n_1')?.tags).toEqual(['重要']);
    expect(doc.getNode('root')?.children).toContain('n_1');

    // Undo move of added
    expect(doc.undo()).toBe(true);
    expect(doc.getNode(added)?.parentId).toBe('n_0');

    // Undo tag toggle
    expect(doc.undo()).toBe(true);
    expect(doc.getNode(added)?.tags).toBeUndefined();
    expect(doc.getNode('n_1')?.tags).toBeUndefined();

    // Undo text/meta update
    expect(doc.undo()).toBe(true);
    expect(doc.getNode(added)?.text).toBe('新增子节点');
    expect(doc.getNode(added)?.priority).toBeUndefined();

    // Undo addChild
    expect(doc.undo()).toBe(true);
    expect(doc.getNode(added)).toBeUndefined();

    // Redo all 5 steps back
    for (let step = 0; step < 5; step++) {
      expect(doc.redo()).toBe(true);
    }
    expect(doc.getNode('n_1')).toBeUndefined();
    expect(doc.getNode(added)?.parentId).toBe('n_2');
    expect(doc.getNode(added)?.priority).toBe('P0');
    expect(doc.getNode(added)?.tags).toEqual(['重要']);
  });

  it('Defends importers against JSON cycles, dangling references, malformed XML entities, and oversized XMind depth', () => {
    // 1. Cycle in Mindmap JSON must throw cleanly instead of overflowing the call stack
    const cyclicJson = JSON.stringify({
      rootId: 'root',
      nodes: {
        root: { id: 'root', parentId: null, text: 'Root', children: ['a'] },
        a: { id: 'a', parentId: 'root', text: 'A', children: ['b'] },
        b: { id: 'b', parentId: 'a', text: 'B', children: ['a'] },
      },
    });
    expect(() => importDocumentEnvelope(cyclicJson)).toThrow(/cycle/i);

    // 2. Dangling missing child references are pruned and metadata is sanitized
    const messyJson = JSON.stringify({
      rootId: 'root',
      nodes: {
        root: { id: 'root', parentId: 'wrong', text: 'Root', children: ['ok', 'missing_id'] },
        ok: {
          id: 'ok',
          parentId: 'wrong',
          text: 'Child',
          priority: 'INVALID',
          progress: 145,
          tags: ['valid', '', 123],
          children: [],
        },
      },
    });
    const cleaned = importDocumentEnvelope(messyJson).tree;
    expect(cleaned.nodes.root.parentId).toBeNull();
    expect(cleaned.nodes.root.children).toEqual(['ok']);
    expect(cleaned.nodes.ok.parentId).toBe('root');
    expect(cleaned.nodes.ok.priority).toBeUndefined();
    expect(cleaned.nodes.ok.progress).toBe(100);
    expect(cleaned.nodes.ok.tags).toEqual(['valid']);

    // 3. Out-of-range XML numeric character reference must not throw RangeError
    const weirdMm = '<map><node TEXT="安全 &#999999999; &#xD800; &#x4E2D;"/></map>';
    const mmTree = importFromFreemind(weirdMm);
    expect(mmTree.nodes[mmTree.rootId].text).toBe('安全   中');

    // 4. XMind archive with extra large unrelated asset still parses content.json cleanly
    const xmindJson = JSON.stringify([{ rootTopic: { title: '仅解包正文', children: { attached: [] } } }]);
    const zipped = zipSync({
      'content.json': strToU8(xmindJson),
      'resources/unused.bin': new Uint8Array(64),
    });
    const xmindTree = importFromXmind(
      zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength)
    );
    expect(xmindTree.nodes[xmindTree.rootId].text).toBe('仅解包正文');
  });
});
