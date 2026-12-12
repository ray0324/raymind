import type {
  MindmapDocumentAdapter,
  MindmapNodeData,
  MindmapTreeData,
  NodeId,
} from '@raymind/core';

export interface DocumentChangeEvent {
  kind: 'add' | 'update' | 'delete' | 'move' | 'collapse' | 'undo' | 'redo' | 'replace';
  affectedNodeId?: NodeId;
}

type DocListener = (event: DocumentChangeEvent) => void;

const MAX_HISTORY = 100;

interface HistoryPatch {
  prevRootId: NodeId;
  nextRootId: NodeId;
  /** Snapshots before mutation (`null` means the node did not exist before). */
  before: Map<NodeId, MindmapNodeData | null>;
  /** Snapshots after mutation (`null` means the node was deleted). */
  after: Map<NodeId, MindmapNodeData | null>;
}

let idCounter = 1;
export function createNodeId(prefix = 'n'): NodeId {
  return `${prefix}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;
}

function cloneNode(n: MindmapNodeData): MindmapNodeData {
  return {
    ...n,
    children: [...n.children],
    tags: n.tags ? [...n.tags] : undefined,
  };
}

function cloneTree(tree: MindmapTreeData): MindmapTreeData {
  const nodes: Record<NodeId, MindmapNodeData> = {};
  for (const id of Object.keys(tree.nodes)) {
    nodes[id] = cloneNode(tree.nodes[id]);
  }
  return { rootId: tree.rootId, nodes };
}

/**
 * Pure TypeScript Mindmap Document store with incremental delta Undo/Redo history,
 * cycle-safe reparenting, and multi-view reactive subscriptions.
 * Designed behind MindmapDocumentAdapter so Loro Movable Tree CRDT can drop in seamlessly.
 */
export class MindmapDocument implements MindmapDocumentAdapter {
  private tree: MindmapTreeData;
  private undoStack: HistoryPatch[] = [];
  private redoStack: HistoryPatch[] = [];
  private listeners = new Set<DocListener>();

  constructor(initialTree?: MindmapTreeData) {
    this.tree = initialTree
      ? cloneTree(initialTree)
      : {
          rootId: 'root',
          nodes: {
            root: {
              id: 'root',
              parentId: null,
              text: '中心主题',
              children: [],
            },
          },
        };
  }

  public getTree(): MindmapTreeData {
    return this.tree;
  }

  public getSnapshot(): MindmapTreeData {
    return cloneTree(this.tree);
  }

  public getNode(id: NodeId): MindmapNodeData | undefined {
    return this.tree.nodes[id];
  }

  public subscribe(listener: DocListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  public canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  public canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public replaceTree(nextTree: MindmapTreeData, clearHistory = true): void {
    const cloned = cloneTree(nextTree);
    if (clearHistory) {
      this.undoStack = [];
      this.redoStack = [];
      this.tree = cloned;
    } else {
      const touched = new Set<NodeId>([
        ...Object.keys(this.tree.nodes),
        ...Object.keys(cloned.nodes),
      ]);
      this.recordPatch(touched, () => {
        this.tree = cloned;
      });
    }
    this.emit({ kind: 'replace' });
  }

  public addChild(
    parentId: NodeId,
    text = '新主题',
    options?: Partial<MindmapNodeData>
  ): NodeId {
    const parent = this.tree.nodes[parentId];
    if (!parent) {
      throw new Error(`Parent node not found: ${parentId}`);
    }
    const id = createNodeId();
    this.recordPatch([parentId, id], () => {
      const node: MindmapNodeData = {
        id,
        parentId,
        text,
        children: [],
        ...options,
      };
      this.tree.nodes[id] = node;
      parent.children.push(id);
      if (parent.collapsed) {
        parent.collapsed = false;
      }
    });
    this.emit({ kind: 'add', affectedNodeId: id });
    return id;
  }

  public addSibling(
    siblingId: NodeId,
    text = '新主题',
    position: 'before' | 'after' = 'after'
  ): NodeId | null {
    const sibling = this.tree.nodes[siblingId];
    if (!sibling || !sibling.parentId) return null;
    const parent = this.tree.nodes[sibling.parentId];
    if (!parent) return null;

    const id = createNodeId();
    this.recordPatch([parent.id, id], () => {
      const node: MindmapNodeData = {
        id,
        parentId: parent.id,
        text,
        children: [],
        side: parent.parentId === null ? sibling.side : undefined,
      };
      this.tree.nodes[id] = node;
      const idx = parent.children.indexOf(siblingId);
      const insertAt = position === 'before' ? Math.max(0, idx) : idx + 1;
      parent.children.splice(insertAt, 0, id);
    });
    this.emit({ kind: 'add', affectedNodeId: id });
    return id;
  }

  public insertParent(nodeId: NodeId, text = '新父主题'): NodeId | null {
    const target = this.tree.nodes[nodeId];
    if (!target || !target.parentId) return null;
    const oldParent = this.tree.nodes[target.parentId];
    if (!oldParent) return null;

    const newParentId = createNodeId();
    this.recordPatch([oldParent.id, nodeId, newParentId], () => {
      const newParent: MindmapNodeData = {
        id: newParentId,
        parentId: oldParent.id,
        text,
        children: [nodeId],
        side: oldParent.parentId === null ? target.side : undefined,
      };

      const idx = oldParent.children.indexOf(nodeId);
      if (idx !== -1) {
        oldParent.children.splice(idx, 1, newParentId);
      } else {
        oldParent.children.push(newParentId);
      }

      target.parentId = newParentId;
      delete target.side;
      this.tree.nodes[newParentId] = newParent;
    });
    this.emit({ kind: 'add', affectedNodeId: newParentId });
    return newParentId;
  }

  public updateNode(
    id: NodeId,
    patch: Partial<Omit<MindmapNodeData, 'id' | 'parentId' | 'children'>>
  ): void {
    const node = this.tree.nodes[id];
    if (!node) return;
    this.recordPatch([id], () => {
      Object.assign(node, patch);
    });
    this.emit({ kind: 'update', affectedNodeId: id });
  }

  public updateNodes(
    ids: NodeId[],
    patch: Partial<Omit<MindmapNodeData, 'id' | 'parentId' | 'children'>>
  ): void {
    const valid = Array.from(new Set(ids)).filter((id) => Boolean(this.tree.nodes[id]));
    if (valid.length === 0) return;
    if (valid.length === 1) {
      this.updateNode(valid[0], patch);
      return;
    }
    this.recordPatch(valid, () => {
      for (const id of valid) {
        Object.assign(this.tree.nodes[id], patch);
      }
    });
    this.emit({ kind: 'update' });
  }

  public toggleTagOnNodes(ids: NodeId[], tag: string, add: boolean): void {
    const clean = tag.trim();
    if (!clean) return;
    const valid = Array.from(new Set(ids)).filter((id) => Boolean(this.tree.nodes[id]));
    if (valid.length === 0) return;
    this.recordPatch(valid, () => {
      for (const id of valid) {
        const node = this.tree.nodes[id];
        const set = new Set(node.tags ?? []);
        if (add) set.add(clean);
        else set.delete(clean);
        const next = Array.from(set);
        node.tags = next.length > 0 ? next : undefined;
      }
    });
    this.emit({ kind: 'update', affectedNodeId: valid.length === 1 ? valid[0] : undefined });
  }

  public toggleCollapse(id: NodeId): void {
    const node = this.tree.nodes[id];
    if (!node || node.parentId === null || node.children.length === 0) return;
    this.recordPatch([id], () => {
      node.collapsed = !node.collapsed;
    });
    this.emit({ kind: 'collapse', affectedNodeId: id });
  }

  public setSubtreeCollapsed(nodeId: NodeId, collapsed: boolean): void {
    const root = this.tree.nodes[nodeId];
    if (!root) return;
    const targets: MindmapNodeData[] = [];

    const visit = (id: NodeId, isRootNode: boolean) => {
      const n = this.tree.nodes[id];
      if (!n) return;
      if (!isRootNode && n.parentId !== null && n.children.length > 0) {
        if (Boolean(n.collapsed) !== collapsed) {
          targets.push(n);
        }
      }
      for (const cid of n.children) {
        visit(cid, false);
      }
    };

    visit(nodeId, nodeId === this.tree.rootId);
    if (targets.length === 0) return;

    this.recordPatch(
      targets.map((n) => n.id),
      () => {
        for (const n of targets) {
          n.collapsed = collapsed ? true : undefined;
        }
      }
    );
    this.emit({ kind: 'collapse', affectedNodeId: nodeId });
  }

  public deleteNodePromoteChildren(nodeId: NodeId): NodeId | null {
    const target = this.tree.nodes[nodeId];
    if (!target || !target.parentId) return null;
    const parent = this.tree.nodes[target.parentId];
    if (!parent) return null;

    const promoted = [...target.children];
    const touched = [parent.id, nodeId, ...promoted];
    this.recordPatch(touched, () => {
      const idx = parent.children.indexOf(nodeId);
      for (const cid of promoted) {
        const child = this.tree.nodes[cid];
        if (!child) continue;
        child.parentId = parent.id;
        if (parent.parentId === null && target.side) {
          child.side = target.side;
        }
      }

      if (idx !== -1) {
        parent.children.splice(idx, 1, ...promoted);
      } else {
        parent.children.push(...promoted);
      }

      delete this.tree.nodes[nodeId];
    });
    const fallbackId = promoted[0] ?? parent.id;
    this.emit({ kind: 'delete', affectedNodeId: fallbackId });
    return fallbackId;
  }

  public deleteNodes(ids: NodeId[]): NodeId | null {
    const valid = ids.filter((id) => id !== this.tree.rootId && Boolean(this.tree.nodes[id]));
    if (valid.length === 0) return null;

    // Compute fallback selection before deleting
    const first = this.tree.nodes[valid[0]];
    let fallbackId: NodeId | null = first.parentId;
    if (first.parentId) {
      const parent = this.tree.nodes[first.parentId];
      if (parent) {
        const idx = parent.children.indexOf(first.id);
        const remaining = parent.children.filter((cid) => !valid.includes(cid));
        if (remaining.length > 0) {
          fallbackId = remaining[Math.min(idx, remaining.length - 1)];
        }
      }
    }

    const toDelete = new Set<NodeId>();
    const collectSubtree = (id: NodeId) => {
      if (toDelete.has(id)) return;
      toDelete.add(id);
      const n = this.tree.nodes[id];
      if (!n) return;
      for (const cid of n.children) collectSubtree(cid);
    };
    for (const id of valid) collectSubtree(id);

    const survivingParents = new Set<NodeId>();
    for (const id of toDelete) {
      const n = this.tree.nodes[id];
      if (n && n.parentId && !toDelete.has(n.parentId) && this.tree.nodes[n.parentId]) {
        survivingParents.add(n.parentId);
      }
    }

    this.recordPatch([...toDelete, ...survivingParents], () => {
      for (const pid of survivingParents) {
        const p = this.tree.nodes[pid];
        if (p) {
          p.children = p.children.filter((cid) => !toDelete.has(cid));
        }
      }
      for (const id of toDelete) {
        delete this.tree.nodes[id];
      }
    });

    if (fallbackId && toDelete.has(fallbackId)) {
      fallbackId = this.tree.rootId;
    }
    this.emit({ kind: 'delete', affectedNodeId: fallbackId ?? undefined });
    return fallbackId;
  }

  public moveNode(
    nodeId: NodeId,
    newParentId: NodeId,
    insertIndex?: number,
    side?: 'left' | 'right'
  ): boolean {
    if (nodeId === this.tree.rootId || nodeId === newParentId) return false;
    const node = this.tree.nodes[nodeId];
    const newParent = this.tree.nodes[newParentId];
    if (!node || !newParent || !node.parentId) return false;

    // Cycle check: newParent cannot be a descendant of nodeId
    let curr: MindmapNodeData | undefined = newParent;
    let guard = 0;
    while (curr && guard < 10_000) {
      if (curr.id === nodeId) return false;
      curr = curr.parentId ? this.tree.nodes[curr.parentId] : undefined;
      guard++;
    }

    const oldParent = this.tree.nodes[node.parentId];
    if (!oldParent) return false;

    this.recordPatch([nodeId, oldParent.id, newParentId], () => {
      const oldIdx = oldParent.children.indexOf(nodeId);
      if (oldIdx !== -1) {
        oldParent.children.splice(oldIdx, 1);
      }

      let targetIdx = insertIndex ?? newParent.children.length;
      if (oldParent.id === newParent.id && oldIdx !== -1 && targetIdx > oldIdx) {
        targetIdx--;
      }
      targetIdx = Math.max(0, Math.min(newParent.children.length, targetIdx));

      newParent.children.splice(targetIdx, 0, nodeId);
      node.parentId = newParentId;
      if (newParent.collapsed) {
        newParent.collapsed = false;
      }
      if (newParentId === this.tree.rootId && side) {
        node.side = side;
      } else if (newParentId !== this.tree.rootId) {
        delete node.side;
      }
    });

    this.emit({ kind: 'move', affectedNodeId: nodeId });
    return true;
  }

  /**
   * Outline-friendly indent: moves node to become the last child of its previous sibling.
   */
  public indentNode(nodeId: NodeId): boolean {
    const node = this.tree.nodes[nodeId];
    if (!node || !node.parentId) return false;
    const parent = this.tree.nodes[node.parentId];
    if (!parent) return false;
    const idx = parent.children.indexOf(nodeId);
    if (idx <= 0) return false;
    const prevSiblingId = parent.children[idx - 1];
    return this.moveNode(nodeId, prevSiblingId);
  }

  /**
   * Outline-friendly outdent: promotes node to become the next sibling of its parent.
   */
  public outdentNode(nodeId: NodeId): boolean {
    const node = this.tree.nodes[nodeId];
    if (!node || !node.parentId) return false;
    const parent = this.tree.nodes[node.parentId];
    if (!parent || !parent.parentId) return false;
    const grandParent = this.tree.nodes[parent.parentId];
    if (!grandParent) return false;
    const parentIdx = grandParent.children.indexOf(parent.id);
    return this.moveNode(nodeId, grandParent.id, parentIdx + 1, parent.side);
  }

  public insertSubtree(
    parentId: NodeId,
    subtree: Array<{ text: string; children: Array<any> }>
  ): NodeId[] {
    const parent = this.tree.nodes[parentId];
    if (!parent || subtree.length === 0) return [];

    const topIds: NodeId[] = [];
    this.recordPatch([parentId], (track) => {
      const insertRecursive = (
        pid: NodeId,
        items: Array<{ text: string; children?: Array<any> }>
      ) => {
        const pNode = this.tree.nodes[pid];
        if (!pNode) return;
        for (const item of items) {
          const id = createNodeId();
          track(id);
          this.tree.nodes[id] = {
            id,
            parentId: pid,
            text: item.text || '新主题',
            children: [],
          };
          pNode.children.push(id);
          if (pid === parentId) topIds.push(id);
          if (item.children && item.children.length > 0) {
            insertRecursive(id, item.children);
          }
        }
      };

      insertRecursive(parentId, subtree);
      if (parent.collapsed) parent.collapsed = false;
    });

    this.emit({ kind: 'add', affectedNodeId: topIds[0] });
    return topIds;
  }

  public undo(): boolean {
    const patch = this.undoStack.pop();
    if (!patch) return false;
    this.applyNodeSnapshots(patch.prevRootId, patch.before);
    this.redoStack.push(patch);
    this.emit({ kind: 'undo' });
    return true;
  }

  public redo(): boolean {
    const patch = this.redoStack.pop();
    if (!patch) return false;
    this.applyNodeSnapshots(patch.nextRootId, patch.after);
    this.undoStack.push(patch);
    this.emit({ kind: 'redo' });
    return true;
  }

  private applyNodeSnapshots(
    rootId: NodeId,
    snapshots: Map<NodeId, MindmapNodeData | null>
  ): void {
    this.tree.rootId = rootId;
    for (const [id, snap] of snapshots) {
      if (snap === null) {
        delete this.tree.nodes[id];
      } else {
        this.tree.nodes[id] = cloneNode(snap);
      }
    }
  }

  private recordPatch(
    touchedBefore: Iterable<NodeId>,
    mutate: (track: (id: NodeId) => void) => void
  ): void {
    const prevRootId = this.tree.rootId;
    const before = new Map<NodeId, MindmapNodeData | null>();
    const track = (id: NodeId) => {
      if (before.has(id)) return;
      const existing = this.tree.nodes[id];
      before.set(id, existing ? cloneNode(existing) : null);
    };
    for (const id of touchedBefore) {
      track(id);
    }

    mutate(track);

    const nextRootId = this.tree.rootId;
    const after = new Map<NodeId, MindmapNodeData | null>();
    for (const id of before.keys()) {
      const current = this.tree.nodes[id];
      after.set(id, current ? cloneNode(current) : null);
    }

    this.undoStack.push({ prevRootId, nextRootId, before, after });
    if (this.undoStack.length > MAX_HISTORY) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  private emit(event: DocumentChangeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
