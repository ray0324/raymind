import {
  getBranchColor,
  getNodeStyleForDepth,
  type BranchColorToken,
  type MindmapTheme,
} from '@raymind/theme';
import type { TextMeasurer } from './text-measurer';
import type {
  BBox,
  LayoutMode,
  LayoutNode,
  LayoutResult,
  MindmapNodeData,
  MindmapTreeData,
  NodeId,
  NodeSide,
  Rect,
} from './types';

const PRIORITY_BADGE_WIDTH = 28;
const PROGRESS_PIE_SIZE = 14;

/**
 * Two-pass recursive bounding-box layout engine with incremental local reflow.
 * Supports both bidirectional Mindmap and Right Logic Tree modes.
 */
export class LayoutEngine {
  private theme: MindmapTheme;
  private measurer: TextMeasurer;
  private mode: LayoutMode = 'mindmap';

  private lastNodes = new Map<NodeId, LayoutNode>();
  private lastRootId: NodeId = '';
  private lastContentBBox: BBox = { minX: -200, minY: -120, maxX: 200, maxY: 120 };

  constructor(theme: MindmapTheme, measurer: TextMeasurer, mode: LayoutMode = 'mindmap') {
    this.theme = theme;
    this.measurer = measurer;
    this.mode = mode;
  }

  public setTheme(theme: MindmapTheme): void {
    this.theme = theme;
  }

  public setMode(mode: LayoutMode): void {
    this.mode = mode;
  }

  public getMode(): LayoutMode {
    return this.mode;
  }

  public getLastLayout(): LayoutResult {
    return {
      nodes: this.lastNodes,
      rootId: this.lastRootId,
      contentBBox: this.lastContentBBox,
      layoutMs: 0,
    };
  }

  public computeFullLayout(tree: MindmapTreeData): LayoutResult {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const layoutMap = new Map<NodeId, LayoutNode>();
    const rootData = tree.nodes[tree.rootId];

    if (!rootData) {
      const emptyBBox = { minX: -100, minY: -50, maxX: 100, maxY: 50 };
      this.lastNodes = layoutMap;
      this.lastRootId = tree.rootId;
      this.lastContentBBox = emptyBBox;
      return { nodes: layoutMap, rootId: tree.rootId, contentBBox: emptyBBox, layoutMs: 0 };
    }

    // Pass 1: Bottom-up measure & subtreeHeight accumulation
    const rootLayout = this.measureSubtree(
      tree,
      rootData,
      0,
      'center',
      getBranchColor(this.theme, 0),
      layoutMap
    );

    // Split primary branches into right & left groups
    const rightChildren: LayoutNode[] = [];
    const leftChildren: LayoutNode[] = [];

    if (this.mode === 'right') {
      for (const cid of rootLayout.visibleChildren) {
        const child = layoutMap.get(cid);
        if (child) {
          this.assignSideRecursive(child, 'right', layoutMap);
          rightChildren.push(child);
        }
      }
    } else {
      // Bidirectional mindmap: respect explicit child.data.side, otherwise balance cleanly
      let rightWeight = 0;
      let leftWeight = 0;
      rootLayout.visibleChildren.forEach((cid, idx) => {
        const child = layoutMap.get(cid);
        if (!child) return;
        let side: 'left' | 'right';
        if (child.data.side === 'left' || child.data.side === 'right') {
          side = child.data.side;
        } else if (rootLayout.visibleChildren.length <= 3) {
          side = 'right';
        } else if (idx === 0) {
          side = 'right';
        } else if (rightWeight <= leftWeight) {
          side = 'right';
        } else {
          side = 'left';
        }
        this.assignSideRecursive(child, side, layoutMap);
        if (side === 'right') {
          rightChildren.push(child);
          rightWeight += child.subtreeHeight + this.theme.layout.siblingGapPrimary;
        } else {
          leftChildren.push(child);
          leftWeight += child.subtreeHeight + this.theme.layout.siblingGapPrimary;
        }
      });
    }

    // Pass 2: Top-down positioning centered around root (0, 0)
    rootLayout.x = -rootLayout.width * 0.5;
    rootLayout.y = -rootLayout.height * 0.5;

    const rootGap = this.theme.layout.levelGapRoot;
    this.positionChildrenGroup(
      rightChildren,
      rootLayout.x + rootLayout.width + rootGap,
      0,
      'right',
      this.theme.layout.siblingGapPrimary,
      layoutMap
    );
    this.positionChildrenGroup(
      leftChildren,
      rootLayout.x - rootGap,
      0,
      'left',
      this.theme.layout.siblingGapPrimary,
      layoutMap
    );

    // Compute collapse toggle rects & overall content bounding box
    const bbox: BBox = {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };

    for (const node of layoutMap.values()) {
      node.collapseToggleRect = this.computeCollapseToggleRect(node);
      this.expandBBox(bbox, node);
    }

    if (!Number.isFinite(bbox.minX)) {
      bbox.minX = -200;
      bbox.minY = -120;
      bbox.maxX = 200;
      bbox.maxY = 120;
    }

    const layoutMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    this.lastNodes = layoutMap;
    this.lastRootId = tree.rootId;
    this.lastContentBBox = bbox;

    return {
      nodes: layoutMap,
      rootId: tree.rootId,
      contentBBox: bbox,
      layoutMs,
    };
  }

  /**
   * Incremental local reflow when a single node's content (text/badges/tags) changes.
   * Walks only along the affected node's subtree and ancestor chain instead of recomputing
   * the entire graph. Falls back to full layout if the node isn't in the cached layout map.
   */
  public incrementalReflow(
    tree: MindmapTreeData,
    nodeId: NodeId
  ): { result: LayoutResult; changedNodes: LayoutNode[]; fullRecomputed: boolean } {
    const t0 = typeof performance !== 'undefined' ? performance.now() : Date.now();
    const existing = this.lastNodes.get(nodeId);
    const freshData = tree.nodes[nodeId];

    if (!existing || !freshData || this.lastRootId !== tree.rootId) {
      const full = this.computeFullLayout(tree);
      return { result: full, changedNodes: Array.from(full.nodes.values()), fullRecomputed: true };
    }

    const changed = new Set<LayoutNode>();
    const oldWidth = existing.width;
    const oldHeight = existing.height;

    existing.data = freshData;
    this.measureSingleNodeBox(existing);
    changed.add(existing);

    const dw = existing.width - oldWidth;
    const dh = existing.height - oldHeight;

    // 1. Horizontal shift for width delta
    if (Math.abs(dw) > 0.01) {
      if (existing.side === 'center') {
        existing.x = -existing.width * 0.5;
        for (const cid of existing.visibleChildren) {
          const child = this.lastNodes.get(cid);
          if (!child) continue;
          const shiftX = child.side === 'right' ? dw * 0.5 : -dw * 0.5;
          this.shiftSubtree(child, shiftX, 0, changed);
        }
      } else if (existing.side === 'right') {
        for (const cid of existing.visibleChildren) {
          const child = this.lastNodes.get(cid);
          if (child) this.shiftSubtree(child, dw, 0, changed);
        }
      } else {
        existing.x -= dw;
        for (const cid of existing.visibleChildren) {
          const child = this.lastNodes.get(cid);
          if (child) this.shiftSubtree(child, -dw, 0, changed);
        }
      }
    }

    // 2. Vertical ancestor-chain reflow for height delta
    if (Math.abs(dh) > 0.01) {
      if (existing.side === 'center') {
        existing.y = -existing.height * 0.5;
      } else {
        // Recompute subtreeHeight bottom-up along ancestor chain and reposition affected sibling groups
        let current: LayoutNode | undefined = existing;
        while (current) {
          const prevSubtreeH = current.subtreeHeight;
          const nextSubtreeH = this.recomputeSubtreeHeight(current);
          current.subtreeHeight = nextSubtreeH;

          // If current node itself grew taller than its children, center it within its own subtree
          if (current.id === existing.id && Math.abs(nextSubtreeH - prevSubtreeH) < 0.01) {
            existing.y -= dh * 0.5;
            changed.add(existing);
            break;
          }

          const parentId = current.parentId;
          if (!parentId) break;
          const parent = this.lastNodes.get(parentId);
          if (!parent) break;

          // Reposition sibling group on the same side as current
          const siblingGap =
            parent.depth === 0
              ? this.theme.layout.siblingGapPrimary
              : this.theme.layout.siblingGapSecondary;

          const siblings = parent.visibleChildren
            .map((cid) => this.lastNodes.get(cid))
            .filter((n): n is LayoutNode => Boolean(n && n.side === current!.side));

          const centerY = parent.y + parent.height * 0.5;
          this.repositionVerticalGroup(siblings, centerY, siblingGap, changed);

          if (Math.abs(nextSubtreeH - prevSubtreeH) < 0.01) {
            break;
          }
          current = parent;
        }
      }
    }

    // Update collapse toggle rects for changed nodes & refresh bbox
    for (const n of changed) {
      n.collapseToggleRect = this.computeCollapseToggleRect(n);
    }

    const bbox: BBox = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
    for (const n of this.lastNodes.values()) {
      this.expandBBox(bbox, n);
    }
    if (Number.isFinite(bbox.minX)) {
      this.lastContentBBox = bbox;
    }

    const layoutMs = (typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0;
    return {
      result: {
        nodes: this.lastNodes,
        rootId: this.lastRootId,
        contentBBox: this.lastContentBBox,
        layoutMs,
      },
      changedNodes: Array.from(changed),
      fullRecomputed: false,
    };
  }

  private measureSubtree(
    tree: MindmapTreeData,
    data: MindmapNodeData,
    depth: number,
    side: NodeSide,
    branchColor: BranchColorToken,
    layoutMap: Map<NodeId, LayoutNode>
  ): LayoutNode {
    const style = getNodeStyleForDepth(this.theme, depth);
    const layoutNode: LayoutNode = {
      id: data.id,
      parentId: data.parentId,
      data,
      depth,
      side,
      branchColor,
      style,
      x: 0,
      y: 0,
      width: 0,
      height: 0,
      subtreeHeight: 0,
      textOffsetX: 0,
      textOffsetY: 0,
      textMeasure: { lines: [], width: 0, height: style.lineHeight, lineHeight: style.lineHeight, baselineOffset: style.fontSize },
      tagsHeight: 0,
      leadingWidth: 0,
      hiddenDescendantCount: 0,
      visibleChildren: [],
      collapseToggleRect: null,
    };

    this.measureSingleNodeBox(layoutNode);
    layoutMap.set(data.id, layoutNode);

    if (data.collapsed && depth > 0) {
      layoutNode.hiddenDescendantCount = this.countDescendants(tree, data.id);
      layoutNode.subtreeHeight = layoutNode.height;
      return layoutNode;
    }

    const gap =
      depth === 0 ? this.theme.layout.siblingGapPrimary : this.theme.layout.siblingGapSecondary;

    let childrenTotalHeight = 0;
    let visibleCount = 0;

    for (let i = 0; i < data.children.length; i++) {
      const childId = data.children[i];
      const childData = tree.nodes[childId];
      if (!childData) continue;

      const childColor =
        depth === 0
          ? getBranchColor(this.theme, childData.branchColorIndex ?? i)
          : branchColor;

      const childLayout = this.measureSubtree(
        tree,
        childData,
        depth + 1,
        side === 'center' ? 'right' : side,
        childColor,
        layoutMap
      );
      layoutNode.visibleChildren.push(childId);
      if (visibleCount > 0) childrenTotalHeight += gap;
      childrenTotalHeight += childLayout.subtreeHeight;
      visibleCount++;
    }

    layoutNode.subtreeHeight = Math.max(layoutNode.height, childrenTotalHeight);
    return layoutNode;
  }

  private measureSingleNodeBox(node: LayoutNode): void {
    const { style, data } = node;
    const badgeGap = this.theme.layout.badgeGap;

    let leadingWidth = 0;
    if (data.priority) {
      leadingWidth += PRIORITY_BADGE_WIDTH + badgeGap;
    }
    if (typeof data.progress === 'number') {
      leadingWidth += PROGRESS_PIE_SIZE + badgeGap;
    }

    const maxTextWidth = Math.max(40, style.maxWidth - style.paddingX * 2 - leadingWidth);
    const textMeasure = this.measurer.measureText(data.text, {
      fontFamily: this.theme.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
      maxWidth: maxTextWidth,
    });

    let tagsHeight = 0;
    let tagsRowWidth = 0;
    if (data.tags && data.tags.length > 0) {
      tagsHeight = this.theme.layout.tagHeight + 6;
      for (let i = 0; i < data.tags.length; i++) {
        const tw = this.measurer.measureWidth(
          data.tags[i],
          this.theme.tag.fontSize,
          500,
          this.theme.fontFamily
        );
        tagsRowWidth += Math.ceil(tw) + this.theme.tag.paddingX * 2 + (i > 0 ? 5 : 0);
      }
    }

    const contentWidth = Math.max(leadingWidth + textMeasure.width, tagsRowWidth);
    const width = Math.max(style.minWidth, Math.min(style.maxWidth, Math.ceil(contentWidth + style.paddingX * 2)));
    const height = Math.ceil(style.paddingY * 2 + textMeasure.height + tagsHeight);

    node.leadingWidth = leadingWidth;
    node.textMeasure = textMeasure;
    node.tagsHeight = tagsHeight;
    node.textOffsetX = style.paddingX + leadingWidth;
    node.textOffsetY = style.paddingY;
    node.width = width;
    node.height = height;
  }

  private assignSideRecursive(
    node: LayoutNode,
    side: 'left' | 'right',
    layoutMap: Map<NodeId, LayoutNode>
  ): void {
    node.side = side;
    for (const cid of node.visibleChildren) {
      const child = layoutMap.get(cid);
      if (child) this.assignSideRecursive(child, side, layoutMap);
    }
  }

  private positionChildrenGroup(
    children: LayoutNode[],
    anchorX: number,
    parentCenterY: number,
    side: 'left' | 'right',
    siblingGap: number,
    layoutMap: Map<NodeId, LayoutNode>
  ): void {
    if (children.length === 0) return;

    let totalHeight = 0;
    for (let i = 0; i < children.length; i++) {
      if (i > 0) totalHeight += siblingGap;
      totalHeight += children[i].subtreeHeight;
    }

    let cursorY = parentCenterY - totalHeight * 0.5;
    const branchGap = this.theme.layout.levelGapBranch;

    for (const child of children) {
      const childCenterY = cursorY + child.subtreeHeight * 0.5;
      child.y = childCenterY - child.height * 0.5;
      child.x = side === 'right' ? anchorX : anchorX - child.width;

      if (child.visibleChildren.length > 0) {
        const grandChildren: LayoutNode[] = [];
        for (const gcid of child.visibleChildren) {
          const gc = layoutMap.get(gcid);
          if (gc) grandChildren.push(gc);
        }
        const nextAnchorX =
          side === 'right' ? child.x + child.width + branchGap : child.x - branchGap;
        this.positionChildrenGroup(
          grandChildren,
          nextAnchorX,
          childCenterY,
          side,
          this.theme.layout.siblingGapSecondary,
          layoutMap
        );
      }

      cursorY += child.subtreeHeight + siblingGap;
    }
  }

  private repositionVerticalGroup(
    siblings: LayoutNode[],
    centerY: number,
    siblingGap: number,
    changed: Set<LayoutNode>
  ): void {
    if (siblings.length === 0) return;
    let totalHeight = 0;
    for (let i = 0; i < siblings.length; i++) {
      if (i > 0) totalHeight += siblingGap;
      totalHeight += siblings[i].subtreeHeight;
    }
    let cursorY = centerY - totalHeight * 0.5;
    for (const sib of siblings) {
      const targetCenterY = cursorY + sib.subtreeHeight * 0.5;
      const targetY = targetCenterY - sib.height * 0.5;
      const dy = targetY - sib.y;
      if (Math.abs(dy) > 0.01) {
        this.shiftSubtree(sib, 0, dy, changed);
      }
      cursorY += sib.subtreeHeight + siblingGap;
    }
  }

  private shiftSubtree(
    node: LayoutNode,
    dx: number,
    dy: number,
    changed: Set<LayoutNode>
  ): void {
    node.x += dx;
    node.y += dy;
    changed.add(node);
    for (const cid of node.visibleChildren) {
      const child = this.lastNodes.get(cid);
      if (child) this.shiftSubtree(child, dx, dy, changed);
    }
  }

  private recomputeSubtreeHeight(node: LayoutNode): number {
    if (node.visibleChildren.length === 0) return node.height;
    const gap =
      node.depth === 0
        ? this.theme.layout.siblingGapPrimary
        : this.theme.layout.siblingGapSecondary;

    if (node.depth === 0) {
      let leftH = 0;
      let rightH = 0;
      let lc = 0;
      let rc = 0;
      for (const cid of node.visibleChildren) {
        const c = this.lastNodes.get(cid);
        if (!c) continue;
        if (c.side === 'left') {
          if (lc > 0) leftH += gap;
          leftH += c.subtreeHeight;
          lc++;
        } else {
          if (rc > 0) rightH += gap;
          rightH += c.subtreeHeight;
          rc++;
        }
      }
      return Math.max(node.height, leftH, rightH);
    }

    let total = 0;
    for (let i = 0; i < node.visibleChildren.length; i++) {
      const c = this.lastNodes.get(node.visibleChildren[i]);
      if (!c) continue;
      if (i > 0) total += gap;
      total += c.subtreeHeight;
    }
    return Math.max(node.height, total);
  }

  private computeCollapseToggleRect(node: LayoutNode): Rect | null {
    if (node.depth === 0 || node.data.children.length === 0) return null;
    const badge = this.theme.collapseBadge;
    const anchorY =
      node.style.shape === 'underline' ? node.y + node.height : node.y + node.height * 0.5;
    const w = node.data.collapsed
      ? Math.max(badge.minWidth, String(node.hiddenDescendantCount).length * 7 + 12)
      : 16;
    const h = node.data.collapsed ? badge.height : 16;
    const x =
      node.side === 'left'
        ? node.x - badge.offset - w
        : node.x + node.width + badge.offset;
    return {
      x,
      y: anchorY - h * 0.5,
      width: w,
      height: h,
    };
  }

  private countDescendants(tree: MindmapTreeData, nodeId: NodeId): number {
    const node = tree.nodes[nodeId];
    if (!node) return 0;
    let count = 0;
    const stack = [...node.children];
    while (stack.length > 0) {
      const currId = stack.pop()!;
      const curr = tree.nodes[currId];
      if (!curr) continue;
      count++;
      for (let i = 0; i < curr.children.length; i++) {
        stack.push(curr.children[i]);
      }
    }
    return count;
  }

  private expandBBox(bbox: BBox, node: LayoutNode): void {
    if (node.x < bbox.minX) bbox.minX = node.x;
    if (node.y < bbox.minY) bbox.minY = node.y;
    if (node.x + node.width > bbox.maxX) bbox.maxX = node.x + node.width;
    if (node.y + node.height > bbox.maxY) bbox.maxY = node.y + node.height;
    const r = node.collapseToggleRect;
    if (r) {
      if (r.x < bbox.minX) bbox.minX = r.x;
      if (r.y < bbox.minY) bbox.minY = r.y;
      if (r.x + r.width > bbox.maxX) bbox.maxX = r.x + r.width;
      if (r.y + r.height > bbox.maxY) bbox.maxY = r.y + r.height;
    }
  }
}
