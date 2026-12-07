import RBush from 'rbush';
import type { BBox, LayoutNode, NodeId } from './types';

interface SpatialItem extends BBox {
  id: NodeId;
  node: LayoutNode;
}

const TOGGLE_HIT_PAD = 3;

/**
 * R-Tree spatial index powered by rbush.
 * Reduces viewport culling, hit-testing, and marquee selection from O(N) to O(log N).
 */
export class SpatialIndex {
  private tree = new RBush<SpatialItem>(16);
  private itemsById = new Map<NodeId, SpatialItem>();

  public rebuild(nodes: Iterable<LayoutNode>): void {
    this.tree.clear();
    this.itemsById.clear();

    const items: SpatialItem[] = [];
    for (const node of nodes) {
      const item = this.createItem(node);
      items.push(item);
      this.itemsById.set(node.id, item);
    }
    this.tree.load(items);
  }

  public updateNodes(nodes: Iterable<LayoutNode>): void {
    for (const node of nodes) {
      const prev = this.itemsById.get(node.id);
      if (prev) {
        this.tree.remove(prev);
      }
      const next = this.createItem(node);
      this.itemsById.set(node.id, next);
      this.tree.insert(next);
    }
  }

  public queryViewport(bbox: BBox): LayoutNode[] {
    const hits = this.tree.search(bbox);
    const result = new Array<LayoutNode>(hits.length);
    for (let i = 0; i < hits.length; i++) {
      result[i] = hits[i].node;
    }
    return result;
  }

  public queryMarquee(bbox: BBox): LayoutNode[] {
    const hits = this.tree.search(bbox);
    const result: LayoutNode[] = [];
    for (let i = 0; i < hits.length; i++) {
      const n = hits[i].node;
      // Strict intersection with node body (excluding collapse toggle margin)
      if (
        n.x <= bbox.maxX &&
        n.x + n.width >= bbox.minX &&
        n.y <= bbox.maxY &&
        n.y + n.height >= bbox.minY
      ) {
        result.push(n);
      }
    }
    return result;
  }

  public hitTestNode(wx: number, wy: number, pad = 2): LayoutNode | null {
    const hits = this.tree.search({
      minX: wx - pad,
      minY: wy - pad,
      maxX: wx + pad,
      maxY: wy + pad,
    });
    let best: LayoutNode | null = null;
    for (let i = 0; i < hits.length; i++) {
      const n = hits[i].node;
      if (
        wx >= n.x - pad &&
        wx <= n.x + n.width + pad &&
        wy >= n.y - pad &&
        wy <= n.y + n.height + pad
      ) {
        if (!best || n.depth >= best.depth) {
          best = n;
        }
      }
    }
    return best;
  }

  public hitTestCollapseToggle(
    wx: number,
    wy: number,
    filter?: (node: LayoutNode) => boolean
  ): LayoutNode | null {
    const hits = this.tree.search({
      minX: wx - TOGGLE_HIT_PAD,
      minY: wy - TOGGLE_HIT_PAD,
      maxX: wx + TOGGLE_HIT_PAD,
      maxY: wy + TOGGLE_HIT_PAD,
    });
    for (let i = 0; i < hits.length; i++) {
      const n = hits[i].node;
      const r = n.collapseToggleRect;
      if (!r) continue;
      if (filter && !filter(n)) continue;
      if (
        wx >= r.x - TOGGLE_HIT_PAD &&
        wx <= r.x + r.width + TOGGLE_HIT_PAD &&
        wy >= r.y - TOGGLE_HIT_PAD &&
        wy <= r.y + r.height + TOGGLE_HIT_PAD
      ) {
        return n;
      }
    }
    return null;
  }

  public findNearestInRadius(wx: number, wy: number, radius: number): LayoutNode[] {
    const hits = this.tree.search({
      minX: wx - radius,
      minY: wy - radius,
      maxX: wx + radius,
      maxY: wy + radius,
    });
    return hits.map((h) => h.node);
  }

  private createItem(node: LayoutNode): SpatialItem {
    let minX = node.x;
    let minY = node.y;
    let maxX = node.x + node.width;
    let maxY = node.y + node.height;

    const r = node.collapseToggleRect;
    if (r) {
      if (r.x < minX) minX = r.x;
      if (r.y < minY) minY = r.y;
      if (r.x + r.width > maxX) maxX = r.x + r.width;
      if (r.y + r.height > maxY) maxY = r.y + r.height;
    }

    return { minX, minY, maxX, maxY, id: node.id, node };
  }
}
