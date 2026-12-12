import type { BranchColorToken, NodeStyleToken } from '@raymind/theme';

export type NodeId = string;
export type LayoutMode = 'mindmap' | 'right';
export type EdgeStyle = 'curve' | 'orthogonal';
export type EdgeProfile = 'uniform' | 'tapered';
export type CanvasDragMode = 'pan' | 'select';
export type NodeSide = 'left' | 'right' | 'center';
export type PriorityLevel = 'P0' | 'P1' | 'P2' | 'P3';

export interface MindmapNodeData {
  id: NodeId;
  parentId: NodeId | null;
  text: string;
  children: NodeId[];
  collapsed?: boolean;
  /** Optional explicit side for depth-1 nodes in bidirectional mindmap mode */
  side?: 'left' | 'right';
  priority?: PriorityLevel;
  /** 0 to 100 completion percentage */
  progress?: number;
  tags?: string[];
  branchColorIndex?: number;
  note?: string;
}

export interface MindmapTreeData {
  rootId: NodeId;
  nodes: Record<NodeId, MindmapNodeData>;
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface MeasuredLine {
  text: string;
  width: number;
}

export interface TextMeasureResult {
  lines: MeasuredLine[];
  width: number;
  height: number;
  lineHeight: number;
  baselineOffset: number;
}

export interface LayoutNode {
  id: NodeId;
  parentId: NodeId | null;
  data: MindmapNodeData;
  depth: number;
  side: NodeSide;
  branchColor: BranchColorToken;
  style: NodeStyleToken;
  /** World-space top-left X */
  x: number;
  /** World-space top-left Y */
  y: number;
  width: number;
  height: number;
  /** Height of the entire visible subtree rooted at this node */
  subtreeHeight: number;
  /** Offset of the text block inside the node box */
  textOffsetX: number;
  textOffsetY: number;
  textMeasure: TextMeasureResult;
  /** Extra height occupied by bottom tag pills */
  tagsHeight: number;
  /** Inline leading badges width (priority / progress) */
  leadingWidth: number;
  /** Number of hidden descendants when collapsed */
  hiddenDescendantCount: number;
  /** Visible child IDs in layout order */
  visibleChildren: NodeId[];
  /** World-space hitbox of the collapse/expand toggle pill */
  collapseToggleRect: Rect | null;
}

export interface LayoutResult {
  nodes: Map<NodeId, LayoutNode>;
  rootId: NodeId;
  contentBBox: BBox;
  layoutMs: number;
}

export type DropPosition = 'child' | 'before' | 'after';

export interface DropTarget {
  type: DropPosition;
  targetId: NodeId;
  parentId: NodeId;
  insertIndex: number;
  side: 'left' | 'right';
  indicatorRect: Rect;
  anchorPoint: Point;
}

export interface DragState {
  draggingIds: NodeId[];
  primaryId: NodeId;
  startScreen: Point;
  currentScreen: Point;
  currentWorld: Point;
  active: boolean;
  dropTarget: DropTarget | null;
}

export interface MarqueeState {
  startWorld: Point;
  currentWorld: Point;
  rect: BBox;
}

export interface PerformanceMetrics {
  fps: number;
  totalNodes: number;
  visibleNodes: number;
  drawCalls: number;
  lastLayoutMs: number;
  lastRenderMs: number;
}

export interface ClipboardAdapter {
  readText(): Promise<string | null>;
  writeText(text: string): Promise<void>;
}

/**
 * Decoupled document adapter interface implemented by @raymind/store
 * (or any future Loro CRDT store) so @raymind/core stays framework & store agnostic.
 */
export interface MindmapDocumentAdapter {
  getTree(): MindmapTreeData;
  getNode(id: NodeId): MindmapNodeData | undefined;
  addChild(parentId: NodeId, text?: string, options?: Partial<MindmapNodeData>): NodeId;
  addSibling(siblingId: NodeId, text?: string, position?: 'before' | 'after'): NodeId | null;
  insertParent?(nodeId: NodeId, text?: string): NodeId | null;
  updateNode(id: NodeId, patch: Partial<Omit<MindmapNodeData, 'id' | 'parentId' | 'children'>>): void;
  updateNodes?(
    ids: NodeId[],
    patch: Partial<Omit<MindmapNodeData, 'id' | 'parentId' | 'children'>>
  ): void;
  deleteNodes(ids: NodeId[]): NodeId | null;
  deleteNodePromoteChildren?(nodeId: NodeId): NodeId | null;
  toggleCollapse(id: NodeId): void;
  setSubtreeCollapsed?(nodeId: NodeId, collapsed: boolean): void;
  moveNode(
    nodeId: NodeId,
    newParentId: NodeId,
    insertIndex?: number,
    side?: 'left' | 'right'
  ): boolean;
  insertSubtree(
    parentId: NodeId,
    subtree: Array<{ text: string; children: Array<any> }>
  ): NodeId[];
  undo(): boolean;
  redo(): boolean;
  canUndo(): boolean;
  canRedo(): boolean;
  subscribe(listener: (event: { kind: string; affectedNodeId?: NodeId }) => void): () => void;
}
