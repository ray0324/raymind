import {
  computeEdgeEndpoints,
  computeOrthogonalEdgeGeometry,
  computeTaperedTrunkGeometry,
  formatOrthogonalEdgeSvgPath,
  TextMeasurer,
  type EdgeStyle,
  type LayoutResult,
  type MindmapNodeData,
  type MindmapTreeData,
  type NodeId,
  type PriorityLevel,
} from '@mindmap/core';
import { resolveNodeFillColor, type MindmapTheme } from '@mindmap/theme';
import { strFromU8, unzipSync } from 'fflate';
import { createNodeId } from './document';

let svgTextMeasurer: TextMeasurer | null = null;

function getSvgTextMeasurer(): TextMeasurer {
  if (!svgTextMeasurer) {
    svgTextMeasurer = new TextMeasurer();
  }
  return svgTextMeasurer;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

// ==================== Markdown Bidirectional Converter ====================

export function exportToMarkdown(tree: MindmapTreeData): string {
  const root = tree.nodes[tree.rootId];
  if (!root) return '';

  const lines: string[] = [];
  const formatMeta = (n: MindmapNodeData): string => {
    const parts: string[] = [];
    if (n.priority) parts.push(`[${n.priority}]`);
    if (typeof n.progress === 'number') parts.push(`(${n.progress}%)`);
    if (n.tags && n.tags.length > 0) {
      parts.push(n.tags.map((t) => `#${t}`).join(' '));
    }
    return parts.length > 0 ? ` ${parts.join(' ')}` : '';
  };

  lines.push(`# ${root.text.replace(/\n/g, ' ')}${formatMeta(root)}`);

  const visit = (id: NodeId, depth: number) => {
    const node = tree.nodes[id];
    if (!node) return;
    const indent = '  '.repeat(Math.max(0, depth - 1));
    lines.push(`${indent}- ${node.text.replace(/\n/g, ' ')}${formatMeta(node)}`);
    for (const cid of node.children) {
      visit(cid, depth + 1);
    }
  };

  for (const cid of root.children) {
    visit(cid, 1);
  }

  return lines.join('\n') + '\n';
}

function parseMetaFromText(raw: string): {
  text: string;
  priority?: PriorityLevel;
  progress?: number;
  tags?: string[];
} {
  let text = raw.trim();
  let priority: PriorityLevel | undefined;
  let progress: number | undefined;
  const tags: string[] = [];

  const prioMatch = text.match(/\[(P[0-3])\]/);
  if (prioMatch) {
    priority = prioMatch[1] as PriorityLevel;
    text = text.replace(prioMatch[0], '').trim();
  }

  const progMatch = text.match(/\((\d{1,3})%\)/);
  if (progMatch) {
    progress = Math.max(0, Math.min(100, Number(progMatch[1])));
    text = text.replace(progMatch[0], '').trim();
  }

  text = text.replace(/(?:^|\s)#([^\s#]+)/g, (_m, tag) => {
    tags.push(tag);
    return '';
  }).trim();

  return {
    text: text || raw.trim() || '未命名节点',
    priority,
    progress,
    tags: tags.length > 0 ? tags : undefined,
  };
}

export function importFromMarkdown(markdown: string): MindmapTreeData {
  const rawLines = markdown
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  const rootId = createNodeId('root');
  const nodes: Record<NodeId, MindmapNodeData> = {};

  if (rawLines.length === 0) {
    nodes[rootId] = { id: rootId, parentId: null, text: '中心主题', children: [] };
    return { rootId, nodes };
  }

  // First line as root if heading (# ...) or first top-level item
  const firstLine = rawLines[0];
  const rootHeading = firstLine.match(/^#\s+(.*)$/);
  const rootMeta = parseMetaFromText(rootHeading ? rootHeading[1] : firstLine.replace(/^[-*+]\s+/, ''));
  nodes[rootId] = {
    id: rootId,
    parentId: null,
    text: rootMeta.text,
    priority: rootMeta.priority,
    progress: rootMeta.progress,
    tags: rootMeta.tags,
    children: [],
  };

  // Stack holds (level, nodeId)
  const stack: Array<{ level: number; id: NodeId }> = [{ level: -1, id: rootId }];
  let currentHeadingLevel = 0;

  for (let i = 1; i < rawLines.length; i++) {
    const line = rawLines[i];
    const headingMatch = line.match(/^(#{2,6})\s+(.*)$/);
    const listMatch = line.match(/^(\s*)(?:[-*+]|\d+\.)\s+(.*)$/);

    let level: number;
    let rawText: string;

    if (headingMatch) {
      level = (headingMatch[1].length - 1) * 10;
      currentHeadingLevel = level;
      rawText = headingMatch[2];
    } else if (listMatch) {
      const indentSpaces = listMatch[1].replace(/\t/g, '  ').length;
      level = currentHeadingLevel + 1 + Math.floor(indentSpaces / 2);
      rawText = listMatch[2];
    } else {
      level = currentHeadingLevel + 1;
      rawText = line.trim();
    }

    while (stack.length > 1 && stack[stack.length - 1].level >= level) {
      stack.pop();
    }
    const parentId = stack[stack.length - 1].id;
    const meta = parseMetaFromText(rawText);
    const id = createNodeId();
    nodes[id] = {
      id,
      parentId,
      text: meta.text,
      priority: meta.priority,
      progress: meta.progress,
      tags: meta.tags,
      children: [],
    };
    nodes[parentId].children.push(id);
    stack.push({ level, id });
  }

  return { rootId, nodes };
}

// ==================== High-Fidelity Lossless SVG Exporter ====================

export function exportToSvg(
  layout: LayoutResult,
  theme: MindmapTheme,
  padding = 48,
  edgeStyle: EdgeStyle = 'curve'
): string {
  const bbox = layout.contentBBox;
  const width = Math.ceil(Math.max(240, bbox.maxX - bbox.minX + padding * 2));
  const height = Math.ceil(Math.max(140, bbox.maxY - bbox.minY + padding * 2));
  const offsetX = padding - bbox.minX;
  const offsetY = padding - bbox.minY;

  const edgeParts: string[] = [];
  const nodeParts: string[] = [];

  for (const node of layout.nodes.values()) {
    // Incoming edge (Bezier curve, tapered trunk, or orthogonal rounded-corner line)
    if (node.parentId) {
      const parent = layout.nodes.get(node.parentId);
      if (parent) {
        const e = computeEdgeEndpoints(parent, node, theme, null);
        if (edgeStyle === 'orthogonal') {
          const sw = node.depth === 1 ? theme.edge.trunkWidth : theme.edge.branchWidth;
          const d = formatOrthogonalEdgeSvgPath(computeOrthogonalEdgeGeometry(e));
          edgeParts.push(
            `<path d="${d}" fill="none" stroke="${node.branchColor.main}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
          );
        } else if (theme.edge.taperedTrunk && node.depth === 1) {
          const geom = computeTaperedTrunkGeometry(e, theme);
          const cmds = [
            `M ${geom.start.x.toFixed(1)} ${geom.start.y.toFixed(1)}`,
            ...geom.forwardSegments.map(
              (s) =>
                `C ${s.cp1X.toFixed(1)} ${s.cp1Y.toFixed(1)}, ${s.cp2X.toFixed(1)} ${s.cp2Y.toFixed(1)}, ${s.x.toFixed(1)} ${s.y.toFixed(1)}`
            ),
            `L ${geom.endCap.x.toFixed(1)} ${geom.endCap.y.toFixed(1)}`,
            ...geom.backwardSegments.map(
              (s) =>
                `C ${s.cp1X.toFixed(1)} ${s.cp1Y.toFixed(1)}, ${s.cp2X.toFixed(1)} ${s.cp2Y.toFixed(1)}, ${s.x.toFixed(1)} ${s.y.toFixed(1)}`
            ),
            'Z',
          ];
          edgeParts.push(`<path d="${cmds.join(' ')}" fill="${node.branchColor.main}"/>`);
        } else {
          const sw = node.depth === 1 ? theme.edge.trunkWidth : theme.edge.branchWidth;
          edgeParts.push(
            `<path d="M ${e.startX.toFixed(1)} ${e.startY.toFixed(1)} C ${e.cp1X.toFixed(1)} ${e.cp1Y.toFixed(1)}, ${e.cp2X.toFixed(1)} ${e.cp2Y.toFixed(1)}, ${e.endX.toFixed(1)} ${e.endY.toFixed(1)}" fill="none" stroke="${node.branchColor.main}" stroke-width="${sw}" stroke-linecap="round"/>`
          );
        }
      }
    }

    // Underline for depth >= 2
    if (node.style.shape === 'underline') {
      const uy = (node.y + node.height).toFixed(1);
      edgeParts.push(
        `<line x1="${node.x.toFixed(1)}" y1="${uy}" x2="${(node.x + node.width).toFixed(1)}" y2="${uy}" stroke="${node.branchColor.main}" stroke-width="${theme.edge.underlineWidth}" stroke-linecap="round"/>`
      );
    }

    // Node card
    const isInvertedCard =
      node.style.inverted ?? (node.depth === 0 || node.style.fillMode === 'branch');
    if (node.style.shape === 'card') {
      const filterAttr = node.depth <= 1 ? ' filter="url(#card-shadow)"' : '';
      const strokeColor =
        node.style.borderColor ??
        (node.depth === 0 ? 'rgba(255,255,255,0.22)' : node.branchColor.main);
      const strokeAttr =
        node.style.borderWidth > 0
          ? ` stroke="${strokeColor}" stroke-width="${node.style.borderWidth}"`
          : '';
      const fillColor = resolveNodeFillColor(node.style, node.branchColor);
      const cardRadius = Math.min(node.style.borderRadius, node.width * 0.5, node.height * 0.5);
      nodeParts.push(
        `<rect x="${node.x.toFixed(1)}" y="${node.y.toFixed(1)}" width="${node.width.toFixed(1)}" height="${node.height.toFixed(1)}" rx="${cardRadius.toFixed(1)}" ry="${cardRadius.toFixed(1)}" fill="${fillColor}"${strokeAttr}${filterAttr}/>`
      );
    }

    // Leading priority badge
    let cursorX = node.x + node.style.paddingX;
    const centerY = node.y + node.style.paddingY + node.style.lineHeight * 0.5;
    if (node.data.priority) {
      const pt = theme.priorities[node.data.priority];
      const badgeBg = isInvertedCard ? 'rgba(255,255,255,0.92)' : pt.bg;
      nodeParts.push(
        `<rect x="${cursorX.toFixed(1)}" y="${(centerY - 9).toFixed(1)}" width="28" height="18" rx="4" ry="4" fill="${badgeBg}"/>`,
        `<text x="${(cursorX + 14).toFixed(1)}" y="${(centerY + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="${pt.color}">${pt.label}</text>`
      );
      cursorX += 28 + theme.layout.badgeGap;
    }

    // Leading progress pie
    if (typeof node.data.progress === 'number') {
      const pct = Math.max(0, Math.min(100, node.data.progress));
      const r = 7;
      const cx = cursorX + r;
      const cy = centerY;
      const bg = isInvertedCard ? 'rgba(255,255,255,0.28)' : theme.isDark ? 'rgba(255,255,255,0.14)' : '#EFF0F1';
      const fg = isInvertedCard ? '#FFFFFF' : node.branchColor.main;
      nodeParts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${bg}"/>`);
      if (pct >= 100) {
        nodeParts.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${r}" fill="${fg}"/>`);
      } else if (pct > 0) {
        const angle = (pct / 100) * Math.PI * 2 - Math.PI * 0.5;
        const ex = cx + r * Math.cos(angle);
        const ey = cy + r * Math.sin(angle);
        const largeArc = pct > 50 ? 1 : 0;
        nodeParts.push(
          `<path d="M ${cx.toFixed(1)} ${cy.toFixed(1)} L ${cx.toFixed(1)} ${(cy - r).toFixed(1)} A ${r} ${r} 0 ${largeArc} 1 ${ex.toFixed(1)} ${ey.toFixed(1)} Z" fill="${fg}"/>`
        );
      }
      cursorX += r * 2 + theme.layout.badgeGap;
    }

    // Multi-line text
    const tx = node.x + node.textOffsetX;
    const baseY = node.y + node.textOffsetY + node.textMeasure.baselineOffset;
    node.textMeasure.lines.forEach((line, idx) => {
      if (!line.text) return;
      const ly = baseY + idx * node.textMeasure.lineHeight;
      nodeParts.push(
        `<text x="${tx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="${node.style.fontSize}" font-weight="${node.style.fontWeight}" fill="${node.style.textColor}">${escapeXml(line.text)}</text>`
      );
    });

    // Tags
    if (node.data.tags && node.data.tags.length > 0) {
      const tagMeasurer = getSvgTextMeasurer();
      let tagX = node.x + node.style.paddingX;
      const tagY = node.y + node.style.paddingY + node.textMeasure.height + 5;
      const tagH = theme.layout.tagHeight;
      for (const tag of node.data.tags) {
        const textW = tagMeasurer.measureWidth(tag, theme.tag.fontSize, 500, theme.fontFamily);
        const tw = Math.ceil(textW) + theme.tag.paddingX * 2;
        if (tagX + tw > node.x + node.width - node.style.paddingX + 4) break;
        const tagRadius = Math.min(theme.tag.radius, tw * 0.5, tagH * 0.5);
        const bg = isInvertedCard ? 'rgba(255,255,255,0.20)' : theme.tag.bg;
        const fg = isInvertedCard ? '#FFFFFF' : theme.tag.color;
        nodeParts.push(
          `<rect x="${tagX.toFixed(1)}" y="${tagY.toFixed(1)}" width="${tw}" height="${tagH}" rx="${tagRadius.toFixed(1)}" ry="${tagRadius.toFixed(1)}" fill="${bg}"/>`,
          `<text x="${(tagX + theme.tag.paddingX).toFixed(1)}" y="${(tagY + tagH - 5).toFixed(1)}" font-size="${theme.tag.fontSize}" font-weight="500" fill="${fg}">${escapeXml(tag)}</text>`
        );
        tagX += tw + 5;
      }
    }

    // Collapsed count capsule
    if (node.data.collapsed && node.hiddenDescendantCount > 0 && node.collapseToggleRect) {
      const r = node.collapseToggleRect;
      const midY = r.y + r.height * 0.5;
      const x1 = node.side === 'left' ? node.x : node.x + node.width;
      const x2 = node.side === 'left' ? r.x + r.width : r.x;
      const badgeRadius = Math.min(r.width * 0.5, r.height * 0.5);
      nodeParts.push(
        `<line x1="${x1.toFixed(1)}" y1="${midY.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${midY.toFixed(1)}" stroke="${node.branchColor.main}" stroke-width="${theme.edge.branchWidth}"/>`,
        `<rect x="${r.x.toFixed(1)}" y="${r.y.toFixed(1)}" width="${r.width.toFixed(1)}" height="${r.height.toFixed(1)}" rx="${badgeRadius.toFixed(1)}" ry="${badgeRadius.toFixed(1)}" fill="${theme.collapseBadge.bg}" stroke="${node.branchColor.main}" stroke-width="1.5"/>`,
        `<text x="${(r.x + r.width * 0.5).toFixed(1)}" y="${(midY + 3.8).toFixed(1)}" text-anchor="middle" font-size="${theme.collapseBadge.fontSize}" font-weight="600" fill="${node.branchColor.main}">${node.hiddenDescendantCount}</text>`
      );
    }
  }

  return [
    `<?xml version="1.0" encoding="UTF-8"?>`,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `  <defs>`,
    `    <filter id="card-shadow" x="-15%" y="-15%" width="130%" height="140%">`,
    `      <feDropShadow dx="0" dy="2" stdDeviation="4" flood-color="#1F2329" flood-opacity="0.07"/>`,
    `    </filter>`,
    `    <style>text { font-family: ${escapeXml(theme.fontFamily)}; }</style>`,
    `  </defs>`,
    `  <rect width="100%" height="100%" fill="${theme.canvas.background}"/>`,
    `  <g transform="translate(${offsetX.toFixed(1)}, ${offsetY.toFixed(1)})">`,
    `    <g id="edges">${edgeParts.join('')}</g>`,
    `    <g id="nodes">${nodeParts.join('')}</g>`,
    `  </g>`,
    `</svg>`,
  ].join('\n');
}

// ==================== XMind (.xmind ZIP content.json) Importer ====================

interface XMindTopic {
  id?: string;
  title?: string;
  branch?: 'folded' | 'unfolded';
  labels?: string[];
  markers?: Array<{ markerId?: string }>;
  children?: {
    attached?: XMindTopic[];
  };
}

function mapXMindPriority(markers?: Array<{ markerId?: string }>): PriorityLevel | undefined {
  if (!markers) return undefined;
  for (const m of markers) {
    if (m.markerId === 'priority-1') return 'P0';
    if (m.markerId === 'priority-2') return 'P1';
    if (m.markerId === 'priority-3') return 'P2';
    if (m.markerId === 'priority-4') return 'P3';
  }
  return undefined;
}

function mapXMindProgress(markers?: Array<{ markerId?: string }>): number | undefined {
  if (!markers) return undefined;
  const map: Record<string, number> = {
    'task-start': 0,
    'task-oct': 15,
    'task-quarter': 25,
    'task-3oct': 40,
    'task-half': 50,
    'task-5oct': 65,
    'task-3quar': 75,
    'task-7oct': 90,
    'task-done': 100,
  };
  for (const m of markers) {
    if (m.markerId && m.markerId in map) return map[m.markerId];
  }
  return undefined;
}

export function importFromXmind(buffer: ArrayBuffer): MindmapTreeData {
  const files = unzipSync(new Uint8Array(buffer));
  const contentBytes = files['content.json'];
  if (!contentBytes) {
    throw new Error('Invalid .xmind file: content.json not found (requires XMind Zen / XMind 2020+).');
  }

  const sheets = JSON.parse(strFromU8(contentBytes)) as Array<{ rootTopic?: XMindTopic }>;
  const rootTopic = sheets?.[0]?.rootTopic;
  if (!rootTopic) {
    throw new Error('Invalid .xmind file: rootTopic missing in content.json.');
  }

  const nodes: Record<NodeId, MindmapNodeData> = {};

  const convertTopic = (topic: XMindTopic, parentId: NodeId | null): NodeId => {
    const id = createNodeId(parentId ? 'xm' : 'root');
    const attached = topic.children?.attached ?? [];
    const node: MindmapNodeData = {
      id,
      parentId,
      text: (topic.title ?? '未命名主题').trim() || '未命名主题',
      collapsed: topic.branch === 'folded' && parentId !== null ? true : undefined,
      priority: mapXMindPriority(topic.markers),
      progress: mapXMindProgress(topic.markers),
      tags: topic.labels && topic.labels.length > 0 ? [...topic.labels] : undefined,
      children: [],
    };
    nodes[id] = node;
    for (const child of attached) {
      node.children.push(convertTopic(child, id));
    }
    return id;
  };

  const rootId = convertTopic(rootTopic, null);
  return { rootId, nodes };
}

// ==================== JSON Serialization ====================

export function exportToJson(tree: MindmapTreeData): string {
  return JSON.stringify(tree, null, 2);
}

export function importFromJson(json: string): MindmapTreeData {
  const parsed = JSON.parse(json) as MindmapTreeData;
  if (!parsed || typeof parsed.rootId !== 'string' || !parsed.nodes?.[parsed.rootId]) {
    throw new Error('Invalid Mindmap JSON format.');
  }
  return parsed;
}
