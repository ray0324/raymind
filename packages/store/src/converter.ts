import {
  computeEdgeEndpoints,
  computeOrthogonalEdgeGeometry,
  computeTaperedOrthogonalTrunkGeometry,
  computeTaperedTrunkGeometry,
  formatOrthogonalEdgeSvgPath,
  formatTaperedOrthogonalTrunkSvgPath,
  formatTaperedTrunkSvgPath,
  TextMeasurer,
  type EdgeProfile,
  type EdgeStyle,
  type LayoutResult,
  type MindmapNodeData,
  type MindmapTreeData,
  type NodeId,
  type PriorityLevel,
} from '@raymind/core';
import { resolveNodeFillColor, type ColorMode, type MindmapTheme } from '@raymind/theme';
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

const MAX_IMPORT_DEPTH = 256;
const MAX_IMPORT_NODES = 100_000;
const MAX_XMIND_CONTENT_BYTES = 32 * 1024 * 1024;
const VALID_PRIORITIES = new Set<PriorityLevel>(['P0', 'P1', 'P2', 'P3']);

function safeFromCodePoint(code: number): string {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return '';
  // Reject lone UTF-16 surrogate code points
  if (code >= 0xd800 && code <= 0xdfff) return '';
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

function unescapeXml(str: string): string {
  return str.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_m, entity: string) => {
    if (entity === 'amp') return '&';
    if (entity === 'lt') return '<';
    if (entity === 'gt') return '>';
    if (entity === 'quot') return '"';
    if (entity === 'apos') return "'";
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      return safeFromCodePoint(Number.parseInt(entity.slice(2), 16));
    }
    if (entity.startsWith('#')) {
      return safeFromCodePoint(Number.parseInt(entity.slice(1), 10));
    }
    return '';
  });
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
  edgeStyle: EdgeStyle = 'curve',
  edgeProfile: EdgeProfile = 'uniform'
): string {
  const bbox = layout.contentBBox;
  const width = Math.ceil(Math.max(240, bbox.maxX - bbox.minX + padding * 2));
  const height = Math.ceil(Math.max(140, bbox.maxY - bbox.minY + padding * 2));
  const offsetX = padding - bbox.minX;
  const offsetY = padding - bbox.minY;

  const edgeParts: string[] = [];
  const nodeParts: string[] = [];

  for (const node of layout.nodes.values()) {
    // Incoming edge (curve or orthogonal × uniform stroke or tapered primary trunk)
    if (node.parentId) {
      const parent = layout.nodes.get(node.parentId);
      if (parent) {
        const e = computeEdgeEndpoints(parent, node, theme, null);
        if (edgeStyle === 'orthogonal') {
          const ortho = computeOrthogonalEdgeGeometry(e);
          if (node.depth === 1 && edgeProfile === 'tapered') {
            const d = formatTaperedOrthogonalTrunkSvgPath(
              computeTaperedOrthogonalTrunkGeometry(ortho, theme)
            );
            edgeParts.push(`<path d="${d}" fill="${node.branchColor.main}"/>`);
          } else {
            const sw = node.depth === 1 ? theme.edge.trunkWidth : theme.edge.branchWidth;
            const d = formatOrthogonalEdgeSvgPath(ortho);
            edgeParts.push(
              `<path d="${d}" fill="none" stroke="${node.branchColor.main}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`
            );
          }
        } else if (node.depth === 1 && edgeProfile === 'tapered') {
          const d = formatTaperedTrunkSvgPath(computeTaperedTrunkGeometry(e, theme));
          edgeParts.push(`<path d="${d}" fill="${node.branchColor.main}"/>`);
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
  let rejectedOversize = false;
  const files = unzipSync(new Uint8Array(buffer), {
    filter: (file) => {
      if (file.name !== 'content.json') return false;
      if (file.originalSize > MAX_XMIND_CONTENT_BYTES) {
        rejectedOversize = true;
        return false;
      }
      return true;
    },
  });
  if (rejectedOversize) {
    throw new Error('Invalid .xmind file: content.json exceeds safety size limit (32 MB).');
  }
  const contentBytes = files['content.json'];
  if (!contentBytes) {
    throw new Error('Invalid .xmind file: content.json not found (requires XMind Zen / XMind 2020+).');
  }
  if (contentBytes.byteLength > MAX_XMIND_CONTENT_BYTES) {
    throw new Error('Invalid .xmind file: content.json exceeds safety size limit (32 MB).');
  }

  const sheets = JSON.parse(strFromU8(contentBytes)) as Array<{ rootTopic?: XMindTopic }>;
  const rootTopic = sheets?.[0]?.rootTopic;
  if (!rootTopic) {
    throw new Error('Invalid .xmind file: rootTopic missing in content.json.');
  }

  const nodes: Record<NodeId, MindmapNodeData> = {};
  let nodeCount = 0;

  const convertTopic = (topic: XMindTopic, parentId: NodeId | null, depth: number): NodeId => {
    if (depth > MAX_IMPORT_DEPTH) {
      throw new Error(`Invalid .xmind file: hierarchy depth exceeds ${MAX_IMPORT_DEPTH}.`);
    }
    if (++nodeCount > MAX_IMPORT_NODES) {
      throw new Error(`Invalid .xmind file: node count exceeds ${MAX_IMPORT_NODES}.`);
    }
    const id = createNodeId(parentId ? 'xm' : 'root');
    const attached = Array.isArray(topic.children?.attached) ? topic.children.attached : [];
    const labels = Array.isArray(topic.labels)
      ? topic.labels.filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
      : [];
    const node: MindmapNodeData = {
      id,
      parentId,
      text: (typeof topic.title === 'string' ? topic.title : '未命名主题').trim() || '未命名主题',
      collapsed: topic.branch === 'folded' && parentId !== null ? true : undefined,
      priority: mapXMindPriority(topic.markers),
      progress: mapXMindProgress(topic.markers),
      tags: labels.length > 0 ? labels : undefined,
      children: [],
    };
    nodes[id] = node;
    for (const child of attached) {
      if (child && typeof child === 'object') {
        node.children.push(convertTopic(child, id, depth + 1));
      }
    }
    return id;
  };

  const rootId = convertTopic(rootTopic, null, 0);
  return { rootId, nodes };
}

// ==================== FreeMind (.mm XML) Importer ====================

interface XmlElement {
  tag: string;
  attrs: Record<string, string>;
  children: Array<XmlElement | string>;
}

function parseXmlDocument(raw: string): XmlElement | null {
  const xml = raw.replace(/^\uFEFF/, '');
  const len = xml.length;
  const stack: XmlElement[] = [];
  let root: XmlElement | null = null;
  let i = 0;

  while (i < len) {
    const lt = xml.indexOf('<', i);
    if (lt === -1) {
      const text = xml.slice(i);
      if (stack.length > 0 && text.length > 0) {
        stack[stack.length - 1].children.push(unescapeXml(text));
      }
      break;
    }

    if (lt > i && stack.length > 0) {
      stack[stack.length - 1].children.push(unescapeXml(xml.slice(i, lt)));
    }

    // Comment <!-- ... -->
    if (xml.startsWith('<!--', lt)) {
      const end = xml.indexOf('-->', lt + 4);
      i = end === -1 ? len : end + 3;
      continue;
    }

    // CDATA <![CDATA[ ... ]]>
    if (xml.startsWith('<![CDATA[', lt)) {
      const end = xml.indexOf(']]>', lt + 9);
      const data = end === -1 ? xml.slice(lt + 9) : xml.slice(lt + 9, end);
      if (stack.length > 0 && data.length > 0) {
        stack[stack.length - 1].children.push(data);
      }
      i = end === -1 ? len : end + 3;
      continue;
    }

    // Processing instruction <? ... ?>
    if (xml.startsWith('<?', lt)) {
      const end = xml.indexOf('?>', lt + 2);
      i = end === -1 ? len : end + 2;
      continue;
    }

    // DOCTYPE or other <! ... > declaration
    if (xml.startsWith('<!', lt)) {
      const end = xml.indexOf('>', lt + 2);
      i = end === -1 ? len : end + 1;
      continue;
    }

    // Closing tag </tag>
    if (xml[lt + 1] === '/') {
      const end = xml.indexOf('>', lt + 2);
      if (end === -1) break;
      const closeName = xml.slice(lt + 2, end).trim().toLowerCase();
      for (let s = stack.length - 1; s >= 0; s--) {
        if (stack[s].tag === closeName) {
          stack.length = s;
          break;
        }
      }
      i = end + 1;
      continue;
    }

    // Opening or self-closing tag <tag attr="val" ... />
    let p = lt + 1;
    while (p < len && /\s/.test(xml[p])) p++;
    const nameStart = p;
    while (p < len && !/[\s/>]/.test(xml[p])) p++;
    const tag = xml.slice(nameStart, p).toLowerCase();
    if (!tag) {
      i = lt + 1;
      continue;
    }

    const attrs: Record<string, string> = {};
    let selfClosing = false;

    while (p < len) {
      while (p < len && /\s/.test(xml[p])) p++;
      if (p >= len) break;

      if (xml[p] === '>') {
        p++;
        break;
      }
      if (xml[p] === '/' && xml[p + 1] === '>') {
        selfClosing = true;
        p += 2;
        break;
      }

      const attrStart = p;
      while (p < len && !/[\s=/>]/.test(xml[p])) p++;
      const attrName = xml.slice(attrStart, p).toLowerCase();

      while (p < len && /\s/.test(xml[p])) p++;
      let attrVal = '';
      if (xml[p] === '=') {
        p++;
        while (p < len && /\s/.test(xml[p])) p++;
        const quote = xml[p];
        if (quote === '"' || quote === "'") {
          p++;
          const valStart = p;
          while (p < len && xml[p] !== quote) p++;
          attrVal = unescapeXml(xml.slice(valStart, p));
          if (p < len) p++;
        } else {
          const valStart = p;
          while (p < len && !/[\s/>]/.test(xml[p])) p++;
          attrVal = unescapeXml(xml.slice(valStart, p));
        }
      }
      if (attrName) {
        attrs[attrName] = attrVal;
      }
    }

    const el: XmlElement = { tag, attrs, children: [] };
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(el);
    } else if (!root) {
      root = el;
    }

    if (!selfClosing) {
      stack.push(el);
    }
    i = p;
  }

  return root;
}

function extractXmlPlainText(el: XmlElement): string {
  const parts: string[] = [];
  const blockTags = new Set(['p', 'div', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'tr']);
  const pushNewline = () => {
    const last = parts[parts.length - 1];
    if (parts.length > 0 && last !== '\n' && !last.endsWith('\n')) {
      parts.push('\n');
    }
  };

  const walk = (node: XmlElement | string) => {
    if (typeof node === 'string') {
      parts.push(node);
      return;
    }
    if (node.tag === 'head' || node.tag === 'style' || node.tag === 'script') return;
    if (node.tag === 'br') {
      parts.push('\n');
      return;
    }
    const isBlock = blockTags.has(node.tag);
    if (isBlock) pushNewline();
    for (const child of node.children) {
      walk(child);
    }
    if (isBlock) pushNewline();
  };

  walk(el);
  return parts
    .join('')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function mapFreemindPriority(icons: string[]): PriorityLevel | undefined {
  for (const builtin of icons) {
    if (builtin === 'full-1') return 'P0';
    if (builtin === 'full-2') return 'P1';
    if (builtin === 'full-3') return 'P2';
    if (builtin === 'full-4') return 'P3';
  }
  return undefined;
}

function mapFreemindProgress(icons: string[]): number | undefined {
  const map: Record<string, number> = {
    '0%': 0,
    '25%': 25,
    '50%': 50,
    '75%': 75,
    '100%': 100,
    button_ok: 100,
    yes: 100,
  };
  for (const builtin of icons) {
    if (builtin in map) return map[builtin];
  }
  return undefined;
}

export function importFromFreemind(xml: string): MindmapTreeData {
  const docRoot = parseXmlDocument(xml);
  if (!docRoot) {
    throw new Error('Invalid FreeMind (.mm) file: empty or malformed XML.');
  }

  const rootNodeEl =
    docRoot.tag === 'node'
      ? docRoot
      : docRoot.tag === 'map'
        ? docRoot.children.find(
            (c): c is XmlElement => typeof c !== 'string' && c.tag === 'node'
          )
        : null;

  if (!rootNodeEl) {
    throw new Error('Invalid FreeMind (.mm) file: root <node> not found inside <map>.');
  }

  const nodes: Record<NodeId, MindmapNodeData> = {};
  let nodeCount = 0;

  const convertNode = (
    el: XmlElement,
    parentId: NodeId | null,
    depth: number
  ): NodeId => {
    if (depth > MAX_IMPORT_DEPTH) {
      throw new Error(`Invalid FreeMind (.mm) file: hierarchy depth exceeds ${MAX_IMPORT_DEPTH}.`);
    }
    if (++nodeCount > MAX_IMPORT_NODES) {
      throw new Error(`Invalid FreeMind (.mm) file: node count exceeds ${MAX_IMPORT_NODES}.`);
    }
    const id = createNodeId(parentId ? 'fm' : 'root');
    const childElements = el.children.filter((c): c is XmlElement => typeof c !== 'string');

    const icons = childElements
      .filter((c) => c.tag === 'icon' && typeof c.attrs.builtin === 'string')
      .map((c) => c.attrs.builtin.toLowerCase());

    let text = (el.attrs.text ?? '').trim();
    let note: string | undefined;

    for (const child of childElements) {
      if (child.tag === 'richcontent') {
        const type = (child.attrs.type ?? '').toUpperCase();
        if (type === 'NODE' && !text) {
          text = extractXmlPlainText(child);
        } else if (type === 'NOTE') {
          const noteText = extractXmlPlainText(child);
          if (noteText) note = noteText;
        }
      }
    }

    if (!note && el.attrs.link) {
      note = el.attrs.link.trim() || undefined;
    }

    const pos = (el.attrs.position ?? '').toLowerCase();
    const side =
      depth === 1 && (pos === 'left' || pos === 'right') ? pos : undefined;

    const collapsed =
      parentId !== null && (el.attrs.folded ?? '').toLowerCase() === 'true'
        ? true
        : undefined;

    const node: MindmapNodeData = {
      id,
      parentId,
      text: text || '未命名主题',
      collapsed,
      side,
      priority: mapFreemindPriority(icons),
      progress: mapFreemindProgress(icons),
      note,
      children: [],
    };
    nodes[id] = node;

    for (const child of childElements) {
      if (child.tag === 'node') {
        node.children.push(convertNode(child, id, depth + 1));
      }
    }
    return id;
  };

  const rootId = convertNode(rootNodeEl, null, 0);

  // Many FreeMind exporters (e.g. Baidu Naotu / XMind / ProcessOn) stamp POSITION="right"
  // on every depth-1 node by default. If all depth-1 nodes share only one side, leave `side`
  // unset so bidirectional Mindmap mode can auto-balance left/right while Right Logic mode
  // still aligns everything to the right.
  const rootNode = nodes[rootId];
  let hasLeft = false;
  let hasRight = false;
  for (const cid of rootNode.children) {
    const side = nodes[cid]?.side;
    if (side === 'left') hasLeft = true;
    else if (side === 'right') hasRight = true;
  }
  if (!(hasLeft && hasRight)) {
    for (const cid of rootNode.children) {
      if (nodes[cid]) {
        nodes[cid].side = undefined;
      }
    }
  }

  return { rootId, nodes };
}

// ==================== JSON & Versioned Document Envelope Serialization ====================

export const MINDMAP_FILE_SCHEMA_VERSION = 1 as const;

export interface MindmapFileMeta {
  title?: string;
  theme?: string;
  colorMode?: ColorMode;
  solidAccent?: string;
  layoutMode?: 'mindmap' | 'right';
  edgeStyle?: EdgeStyle;
  edgeProfile?: EdgeProfile;
  updatedAt?: number;
}

export interface MindmapFileEnvelope {
  schemaVersion: typeof MINDMAP_FILE_SCHEMA_VERSION;
  app: 'raymind';
  meta: MindmapFileMeta;
  tree: MindmapTreeData;
}

export function exportDocumentEnvelope(
  tree: MindmapTreeData,
  meta: MindmapFileMeta = {}
): string {
  const envelope: MindmapFileEnvelope = {
    schemaVersion: MINDMAP_FILE_SCHEMA_VERSION,
    app: 'raymind',
    meta: {
      updatedAt: Date.now(),
      ...meta,
    },
    tree,
  };
  return JSON.stringify(envelope, null, 2);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates and normalizes an untrusted MindmapTreeData object:
 * - Rejects cycles, shared-parent diamonds, malformed `children`, and excessive depth/size
 * - Rebuilds clean `parentId` links, prunes dangling missing child IDs, and sanitizes metadata
 */
export function validateAndNormalizeTree(raw: unknown): MindmapTreeData {
  if (!isPlainRecord(raw) || typeof raw.rootId !== 'string' || !raw.rootId.trim()) {
    throw new Error('Invalid Mindmap JSON format: missing rootId.');
  }
  if (!isPlainRecord(raw.nodes)) {
    throw new Error('Invalid Mindmap JSON format: missing nodes dictionary.');
  }

  const rootId = raw.rootId;
  const rawNodes = raw.nodes;
  if (!Object.prototype.hasOwnProperty.call(rawNodes, rootId) || !isPlainRecord(rawNodes[rootId])) {
    throw new Error('Invalid Mindmap JSON format: root node not found.');
  }

  const cleanNodes: Record<NodeId, MindmapNodeData> = {};
  const visited = new Set<NodeId>();
  const ancestors = new Set<NodeId>();
  let count = 0;

  const walk = (id: NodeId, parentId: NodeId | null, depth: number): void => {
    if (ancestors.has(id)) {
      throw new Error(`Invalid Mindmap JSON format: cycle detected at node "${id}".`);
    }
    if (visited.has(id)) {
      throw new Error(`Invalid Mindmap JSON format: duplicate parent reference to node "${id}".`);
    }
    if (depth > MAX_IMPORT_DEPTH) {
      throw new Error(`Invalid Mindmap JSON format: hierarchy depth exceeds ${MAX_IMPORT_DEPTH}.`);
    }
    if (++count > MAX_IMPORT_NODES) {
      throw new Error(`Invalid Mindmap JSON format: node count exceeds ${MAX_IMPORT_NODES}.`);
    }

    const rawNode = rawNodes[id];
    if (!isPlainRecord(rawNode)) {
      throw new Error(`Invalid Mindmap JSON format: malformed node "${id}".`);
    }
    if (rawNode.children !== undefined && !Array.isArray(rawNode.children)) {
      throw new Error(`Invalid Mindmap JSON format: node "${id}" has non-array children.`);
    }

    visited.add(id);
    ancestors.add(id);

    const rawChildren = Array.isArray(rawNode.children) ? rawNode.children : [];
    const validChildren: NodeId[] = [];
    for (const cid of rawChildren) {
      if (typeof cid !== 'string') continue;
      if (!Object.prototype.hasOwnProperty.call(rawNodes, cid) || !isPlainRecord(rawNodes[cid])) {
        // Silently prune dangling child references from corrupted exports
        continue;
      }
      validChildren.push(cid);
    }

    const priority =
      typeof rawNode.priority === 'string' && VALID_PRIORITIES.has(rawNode.priority as PriorityLevel)
        ? (rawNode.priority as PriorityLevel)
        : undefined;

    const progress =
      typeof rawNode.progress === 'number' && Number.isFinite(rawNode.progress)
        ? Math.max(0, Math.min(100, Math.round(rawNode.progress)))
        : undefined;

    const tags = Array.isArray(rawNode.tags)
      ? rawNode.tags.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      : [];

    const side =
      depth === 1 && (rawNode.side === 'left' || rawNode.side === 'right')
        ? rawNode.side
        : undefined;

    const clean: MindmapNodeData = {
      id,
      parentId,
      text: typeof rawNode.text === 'string' ? rawNode.text : '',
      children: validChildren,
    };
    if (parentId !== null && rawNode.collapsed === true) clean.collapsed = true;
    if (side) clean.side = side;
    if (priority) clean.priority = priority;
    if (progress !== undefined) clean.progress = progress;
    if (tags.length > 0) clean.tags = tags;
    if (typeof rawNode.note === 'string' && rawNode.note.length > 0) clean.note = rawNode.note;

    cleanNodes[id] = clean;

    for (const cid of validChildren) {
      walk(cid, id, depth + 1);
    }

    ancestors.delete(id);
  };

  walk(rootId, null, 0);
  return { rootId, nodes: cleanNodes };
}

export function importDocumentEnvelope(json: string): {
  tree: MindmapTreeData;
  meta?: MindmapFileMeta;
} {
  const parsed = JSON.parse(json) as Partial<MindmapFileEnvelope> & Partial<MindmapTreeData>;
  if (
    isPlainRecord(parsed) &&
    parsed.schemaVersion === MINDMAP_FILE_SCHEMA_VERSION &&
    parsed.tree
  ) {
    return {
      tree: validateAndNormalizeTree(parsed.tree),
      meta: isPlainRecord(parsed.meta) ? (parsed.meta as MindmapFileMeta) : undefined,
    };
  }
  if (isPlainRecord(parsed) && typeof parsed.rootId === 'string') {
    return { tree: validateAndNormalizeTree(parsed) };
  }
  throw new Error('Invalid Mindmap JSON format.');
}

export function exportToJson(tree: MindmapTreeData): string {
  return JSON.stringify(tree, null, 2);
}

export function importFromJson(json: string): MindmapTreeData {
  return importDocumentEnvelope(json).tree;
}
