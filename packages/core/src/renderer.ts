import { resolveNodeFillColor, type MindmapTheme } from '@raymind/theme';
import type { Camera } from './camera';
import { DotGridLayer } from './dot-grid';
import type { SpatialIndex } from './spatial-index';
import type {
  DragState,
  EdgeProfile,
  EdgeStyle,
  LayoutNode,
  MarqueeState,
  NodeId,
  Point,
} from './types';

export interface EdgeEndpoints {
  startX: number;
  startY: number;
  cp1X: number;
  cp1Y: number;
  cp2X: number;
  cp2Y: number;
  endX: number;
  endY: number;
}

export interface CubicBezierSegment {
  cp1X: number;
  cp1Y: number;
  cp2X: number;
  cp2Y: number;
  x: number;
  y: number;
}

export interface TaperedTrunkGeometry {
  start: Point;
  forwardSegments: CubicBezierSegment[];
  endCap: Point;
  backwardSegments: CubicBezierSegment[];
}

export interface TaperedOrthogonalTrunkGeometry {
  readonly points: readonly Point[];
}

export interface OrthogonalEdgeGeometry {
  startX: number;
  startY: number;
  cornerX: number;
  arcStartY: number;
  arcEndX: number;
  endX: number;
  endY: number;
  radius: number;
  sweep: 0 | 1;
  isStraight: boolean;
}

const DEFAULT_ORTHOGONAL_RADIUS = 10;

/**
 * Computes an orthogonal branch connector:
 * 1. Horizontal lead-out from parent to shared vertical spine (cornerX)
 * 2. Sharp 90-degree vertical turn toward child Y
 * 3. Rounded (filleted) 90-degree turn horizontally into child
 * Shared between Canvas renderer and SVG exporter for 1:1 visual parity.
 */
export function computeOrthogonalEdgeGeometry(
  e: Pick<EdgeEndpoints, 'startX' | 'startY' | 'endX' | 'endY'>,
  cornerRadius = DEFAULT_ORTHOGONAL_RADIUS
): OrthogonalEdgeGeometry {
  const dx = e.endX - e.startX;
  const dy = e.endY - e.startY;
  const absDx = Math.abs(dx);
  const absDy = Math.abs(dy);
  const dirX = dx >= 0 ? 1 : -1;
  const dirY = dy >= 0 ? 1 : -1;

  if (absDy < 0.5 || absDx < 1) {
    return {
      startX: e.startX,
      startY: e.startY,
      cornerX: e.startX + dx * 0.5,
      arcStartY: e.endY,
      arcEndX: e.endX,
      endX: e.endX,
      endY: e.endY,
      radius: 0,
      sweep: 0,
      isStraight: true,
    };
  }

  const leadX = Math.min(28, absDx * 0.42);
  const cornerX = e.startX + dirX * leadX;
  const remainingX = Math.abs(e.endX - cornerX);
  const radius = Math.min(cornerRadius, absDy, remainingX);
  const arcStartY = e.endY - dirY * radius;
  const arcEndX = cornerX + dirX * radius;
  const sweep: 0 | 1 = dirX * dirY < 0 ? 1 : 0;

  return {
    startX: e.startX,
    startY: e.startY,
    cornerX,
    arcStartY,
    arcEndX,
    endX: e.endX,
    endY: e.endY,
    radius,
    sweep,
    isStraight: false,
  };
}

export function traceOrthogonalEdge(
  path: Pick<CanvasPath, 'moveTo' | 'lineTo' | 'arcTo'>,
  geom: OrthogonalEdgeGeometry
): void {
  path.moveTo(geom.startX, geom.startY);
  if (geom.isStraight) {
    path.lineTo(geom.endX, geom.endY);
    return;
  }
  path.lineTo(geom.cornerX, geom.startY);
  if (Math.abs(geom.arcStartY - geom.startY) > 0.01) {
    path.lineTo(geom.cornerX, geom.arcStartY);
  }
  if (geom.radius > 0.01) {
    path.arcTo(geom.cornerX, geom.endY, geom.arcEndX, geom.endY, geom.radius);
  } else {
    path.lineTo(geom.cornerX, geom.endY);
  }
  if (Math.abs(geom.endX - geom.arcEndX) > 0.01) {
    path.lineTo(geom.endX, geom.endY);
  }
}

export function formatOrthogonalEdgeSvgPath(geom: OrthogonalEdgeGeometry): string {
  if (geom.isStraight) {
    return `M ${geom.startX.toFixed(1)} ${geom.startY.toFixed(1)} L ${geom.endX.toFixed(1)} ${geom.endY.toFixed(1)}`;
  }
  const parts = [
    `M ${geom.startX.toFixed(1)} ${geom.startY.toFixed(1)}`,
    `L ${geom.cornerX.toFixed(1)} ${geom.startY.toFixed(1)}`,
  ];
  if (Math.abs(geom.arcStartY - geom.startY) > 0.05) {
    parts.push(`L ${geom.cornerX.toFixed(1)} ${geom.arcStartY.toFixed(1)}`);
  }
  if (geom.radius > 0.05) {
    parts.push(
      `A ${geom.radius.toFixed(1)} ${geom.radius.toFixed(1)} 0 0 ${geom.sweep} ${geom.arcEndX.toFixed(1)} ${geom.endY.toFixed(1)}`
    );
  } else {
    parts.push(`L ${geom.cornerX.toFixed(1)} ${geom.endY.toFixed(1)}`);
  }
  if (Math.abs(geom.endX - geom.arcEndX) > 0.05) {
    parts.push(`L ${geom.endX.toFixed(1)} ${geom.endY.toFixed(1)}`);
  }
  return parts.join(' ');
}

const TAPER_KNOTS = [0, 0.07, 0.16, 0.3, 0.5, 0.7, 0.84, 0.93, 1] as const;
const ORTHOGONAL_ARC_STEPS = 8;

function getPrimaryTaperHalfWidths(theme: MindmapTheme): { startHalf: number; endHalf: number } {
  return {
    startHalf: Math.max(2.6, theme.edge.trunkWidth * 1.15),
    endHalf: Math.max(1.15, theme.edge.branchWidth * 0.65),
  };
}

/**
 * Builds a C1-smooth perpendicular-normal uniformly tapered Bezier ribbon for primary trunks.
 * Offsetting along the curve's true unit normal (instead of vertical Y-only) eliminates
 * the cos(theta) mid-curve pinching that occurs on steep primary branches.
 * Shared between Canvas renderer and SVG exporter for 1:1 visual parity.
 */
export function computeTaperedTrunkGeometry(
  e: EdgeEndpoints,
  theme: MindmapTheme
): TaperedTrunkGeometry {
  const { startHalf, endHalf } = getPrimaryTaperHalfWidths(theme);
  const deltaHalf = startHalf - endHalf;

  const evalSide = (t: number, side: 1 | -1) => {
    const u = 1 - t;
    const uu = u * u;
    const tt = t * t;

    const px = uu * u * e.startX + 3 * uu * t * e.cp1X + 3 * u * tt * e.cp2X + tt * t * e.endX;
    const py = uu * u * e.startY + 3 * uu * t * e.cp1Y + 3 * u * tt * e.cp2Y + tt * t * e.endY;

    const tx =
      3 * uu * (e.cp1X - e.startX) +
      6 * u * t * (e.cp2X - e.cp1X) +
      3 * tt * (e.endX - e.cp2X);
    const ty =
      3 * uu * (e.cp1Y - e.startY) +
      6 * u * t * (e.cp2Y - e.cp1Y) +
      3 * tt * (e.endY - e.cp2Y);

    const ddx =
      6 * u * (e.cp2X - 2 * e.cp1X + e.startX) + 6 * t * (e.endX - 2 * e.cp2X + e.cp1X);
    const ddy =
      6 * u * (e.cp2Y - 2 * e.cp1Y + e.startY) + 6 * t * (e.endY - 2 * e.cp2Y + e.cp1Y);

    const speed = Math.hypot(tx, ty) || 1e-6;
    const nx = -ty / speed;
    const ny = tx / speed;

    // Linear uniform taper from startHalf (t=0) to endHalf (t=1)
    const clampedU = Math.max(0, u);
    const w = endHalf + deltaHalf * clampedU;
    const dw = -deltaHalf;

    // Analytic Frenet-Serret offset tangent with curvature clamp to prevent cusps on extreme slopes
    const kappa = (tx * ddy - ty * ddx) / (speed * speed * speed);
    const forwardScale = Math.max(0.15, 1 - side * kappa * w);

    return {
      x: px + side * w * nx,
      y: py + side * w * ny,
      dx: forwardScale * tx + side * dw * nx,
      dy: forwardScale * ty + side * dw * ny,
    };
  };

  const upperPts = TAPER_KNOTS.map((t) => evalSide(t, 1));
  const lowerPts = TAPER_KNOTS.map((t) => evalSide(t, -1));

  const forwardSegments: CubicBezierSegment[] = [];
  for (let k = 0; k < TAPER_KNOTS.length - 1; k++) {
    const dt = TAPER_KNOTS[k + 1] - TAPER_KNOTS[k];
    const p0 = upperPts[k];
    const p1 = upperPts[k + 1];
    forwardSegments.push({
      cp1X: p0.x + p0.dx * (dt / 3),
      cp1Y: p0.y + p0.dy * (dt / 3),
      cp2X: p1.x - p1.dx * (dt / 3),
      cp2Y: p1.y - p1.dy * (dt / 3),
      x: p1.x,
      y: p1.y,
    });
  }

  const backwardSegments: CubicBezierSegment[] = [];
  for (let k = TAPER_KNOTS.length - 1; k > 0; k--) {
    const dt = TAPER_KNOTS[k] - TAPER_KNOTS[k - 1];
    const p1 = lowerPts[k];
    const p0 = lowerPts[k - 1];
    backwardSegments.push({
      cp1X: p1.x - p1.dx * (dt / 3),
      cp1Y: p1.y - p1.dy * (dt / 3),
      cp2X: p0.x + p0.dx * (dt / 3),
      cp2Y: p0.y + p0.dy * (dt / 3),
      x: p0.x,
      y: p0.y,
    });
  }

  const lastLower = lowerPts[lowerPts.length - 1];
  return {
    start: { x: upperPts[0].x, y: upperPts[0].y },
    forwardSegments,
    endCap: { x: lastLower.x, y: lastLower.y },
    backwardSegments,
  };
}

export function traceTaperedTrunk(
  path: Pick<CanvasPath, 'moveTo' | 'bezierCurveTo' | 'lineTo' | 'closePath'>,
  geom: TaperedTrunkGeometry
): void {
  path.moveTo(geom.start.x, geom.start.y);
  for (let s = 0; s < geom.forwardSegments.length; s++) {
    const seg = geom.forwardSegments[s];
    path.bezierCurveTo(seg.cp1X, seg.cp1Y, seg.cp2X, seg.cp2Y, seg.x, seg.y);
  }
  path.lineTo(geom.endCap.x, geom.endCap.y);
  for (let s = 0; s < geom.backwardSegments.length; s++) {
    const seg = geom.backwardSegments[s];
    path.bezierCurveTo(seg.cp1X, seg.cp1Y, seg.cp2X, seg.cp2Y, seg.x, seg.y);
  }
  path.closePath();
}

export function formatTaperedTrunkSvgPath(geom: TaperedTrunkGeometry): string {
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
  return cmds.join(' ');
}

/**
 * Builds an arc-length uniformly tapered closed ribbon for orthogonal primary trunks:
 * tapers linearly by true path arc length through the horizontal lead-out, sharp 90-degree
 * vertical spine, rounded fillet arc, and final horizontal entry.
 * Shared between Canvas renderer and SVG exporter for 1:1 visual parity.
 */
export function computeTaperedOrthogonalTrunkGeometry(
  geom: OrthogonalEdgeGeometry,
  theme: MindmapTheme
): TaperedOrthogonalTrunkGeometry {
  const { startHalf, endHalf } = getPrimaryTaperHalfWidths(theme);

  if (geom.isStraight) {
    const dx = geom.endX - geom.startX;
    const dy = geom.endY - geom.startY;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    return {
      points: [
        { x: geom.startX + nx * startHalf, y: geom.startY + ny * startHalf },
        { x: geom.endX + nx * endHalf, y: geom.endY + ny * endHalf },
        { x: geom.endX - nx * endHalf, y: geom.endY - ny * endHalf },
        { x: geom.startX - nx * startHalf, y: geom.startY - ny * startHalf },
      ],
    };
  }

  const dirX = geom.endX >= geom.startX ? 1 : -1;
  const dirY = geom.endY >= geom.startY ? 1 : -1;
  const r = Math.max(0, geom.radius);

  const l1 = Math.abs(geom.cornerX - geom.startX);
  const l2 = Math.abs(geom.arcStartY - geom.startY);
  const l3 = Math.PI * 0.5 * r;
  const l4 = Math.abs(geom.endX - geom.arcEndX);
  const totalLen = Math.max(1e-3, l1 + l2 + l3 + l4);

  const widthAt = (s: number): number => {
    const t = Math.max(0, Math.min(1, s / totalLen));
    return startHalf + (endHalf - startHalf) * t;
  };

  const w0 = widthAt(0);
  const w1 = widthAt(l1);
  const w2 = widthAt(l1 + l2);
  const w3 = widthAt(l1 + l2 + l3);
  const w4 = widthAt(totalLen);

  const cx = geom.arcEndX;
  const cy = geom.arcStartY;
  const remainingX = Math.abs(geom.endX - geom.cornerX);

  const pushUnique = (list: Point[], pt: Point) => {
    const prev = list[list.length - 1];
    if (!prev || Math.hypot(pt.x - prev.x, pt.y - prev.y) > 0.05) {
      list.push(pt);
    }
  };

  // Side B: inner Turn 1 -> outer Turn 2 fillet (radius R + w)
  const sideB: Point[] = [];
  pushUnique(sideB, { x: geom.startX, y: geom.startY + dirY * w0 });

  if (r > 0.05) {
    const rOutStart = r + w2;
    const sinMin = l2 < w1 ? Math.min(1, Math.max(0, (w1 - l2) / Math.max(1e-3, rOutStart))) : 0;
    const alphaMin = Math.asin(sinMin);

    if (alphaMin <= 0.001) {
      pushUnique(sideB, {
        x: geom.cornerX - dirX * Math.min(w1, l1),
        y: geom.startY + dirY * w1,
      });
    }

    const alphaSpan = Math.PI * 0.5 - alphaMin;
    const steps = alphaSpan > 0.02 ? ORTHOGONAL_ARC_STEPS : 1;
    for (let i = 0; i <= steps; i++) {
      const alpha = alphaMin + (i / steps) * alphaSpan;
      const frac = alpha / (Math.PI * 0.5);
      const w = widthAt(l1 + l2 + frac * l3);
      const rOut = r + w;
      pushUnique(sideB, {
        x: cx - dirX * rOut * Math.cos(alpha),
        y: cy + dirY * rOut * Math.sin(alpha),
      });
    }
  } else {
    pushUnique(sideB, {
      x: geom.cornerX - dirX * Math.min(w1, l1),
      y: geom.startY + dirY * Math.min(w1, l2),
    });
    pushUnique(sideB, {
      x: geom.cornerX - dirX * w2,
      y: geom.endY + dirY * w3,
    });
  }
  pushUnique(sideB, { x: geom.endX, y: geom.endY + dirY * w4 });

  // Side A: outer Turn 1 -> inner Turn 2 fillet (radius R - w, collapsed cleanly when R <= w)
  const sideA: Point[] = [];
  pushUnique(sideA, { x: geom.startX, y: geom.startY - dirY * w0 });
  pushUnique(sideA, {
    x: geom.cornerX + dirX * Math.min(w1, remainingX),
    y: geom.startY - dirY * w1,
  });

  if (r > w2 + 0.25) {
    for (let i = 0; i <= ORTHOGONAL_ARC_STEPS; i++) {
      const frac = i / ORTHOGONAL_ARC_STEPS;
      const alpha = frac * Math.PI * 0.5;
      const w = widthAt(l1 + l2 + frac * l3);
      const rIn = Math.max(0.1, r - w);
      pushUnique(sideA, {
        x: cx - dirX * rIn * Math.cos(alpha),
        y: cy + dirY * rIn * Math.sin(alpha),
      });
    }
  } else {
    pushUnique(sideA, {
      x: geom.cornerX + dirX * Math.min(Math.max(r, w2), remainingX),
      y: geom.endY - dirY * w3,
    });
  }
  pushUnique(sideA, { x: geom.endX, y: geom.endY - dirY * w4 });

  const points: Point[] = [...sideB];
  for (let i = sideA.length - 1; i >= 0; i--) {
    pushUnique(points, sideA[i]);
  }

  // Enforce consistent CCW winding (negative signed area in screen Y-down coords) across
  // all 4 quadrants and straight trunks so same-color batched Path2D fills (e.g. Solid theme)
  // never self-cancel under the Canvas nonzero winding rule at shared T-junctions.
  let signedArea2 = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    signedArea2 += a.x * b.y - b.x * a.y;
  }
  if (signedArea2 > 0) {
    points.reverse();
  }

  return { points };
}

export function traceTaperedOrthogonalTrunk(
  path: Pick<CanvasPath, 'moveTo' | 'lineTo' | 'closePath'>,
  geom: TaperedOrthogonalTrunkGeometry
): void {
  if (geom.points.length < 3) return;
  path.moveTo(geom.points[0].x, geom.points[0].y);
  for (let i = 1; i < geom.points.length; i++) {
    path.lineTo(geom.points[i].x, geom.points[i].y);
  }
  path.closePath();
}

export function formatTaperedOrthogonalTrunkSvgPath(geom: TaperedOrthogonalTrunkGeometry): string {
  if (geom.points.length < 3) return '';
  const cmds = [
    `M ${geom.points[0].x.toFixed(1)} ${geom.points[0].y.toFixed(1)}`,
    ...geom.points.slice(1).map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
    'Z',
  ];
  return cmds.join(' ');
}

export interface RenderOverlayState {
  selectedIds: ReadonlySet<NodeId>;
  hoveredId: NodeId | null;
  hoveredToggleId: NodeId | null;
  editingId: NodeId | null;
  marquee: MarqueeState | null;
  drag: DragState | null;
}

export interface StaticRenderStats {
  visibleNodes: number;
  drawCalls: number;
  renderMs: number;
}

interface CachedTaperedGeometry<T> {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  geom: T;
}

export function getNodePos(node: LayoutNode, overrides: Map<NodeId, Point> | null): Point {
  if (overrides) {
    const p = overrides.get(node.id);
    if (p) return p;
  }
  return { x: node.x, y: node.y };
}

/**
 * Computes organic cubic Bezier curve endpoints between parent and child.
 * Shared between Canvas renderer and SVG exporter for 1:1 visual parity.
 */
export function computeEdgeEndpoints(
  parent: LayoutNode,
  child: LayoutNode,
  theme: MindmapTheme,
  posOverrides: Map<NodeId, Point> | null = null
): EdgeEndpoints {
  const pPos = getNodePos(parent, posOverrides);
  const cPos = getNodePos(child, posOverrides);
  const isRight = child.side !== 'left';

  // Parent anchor: vertical center for card nodes, bottom underline corner for underline nodes
  const startX = isRight ? pPos.x + parent.width : pPos.x;
  const startY =
    parent.style.shape === 'underline'
      ? pPos.y + parent.height
      : pPos.y + parent.height * 0.5;

  // Child anchor: vertical center for card nodes, bottom underline corner for underline nodes
  const endX = isRight ? cPos.x : cPos.x + child.width;
  const endY =
    child.style.shape === 'underline'
      ? cPos.y + child.height
      : cPos.y + child.height * 0.5;

  const dx = Math.abs(endX - startX);
  const ctrlOffset = Math.max(18, dx * theme.edge.controlRatio);
  const dir = isRight ? 1 : -1;

  return {
    startX,
    startY,
    cp1X: startX + dir * ctrlOffset,
    cp1Y: startY,
    cp2X: endX - dir * ctrlOffset,
    cp2Y: endY,
    endX,
    endY,
  };
}

function traceRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/**
 * Three-layer HTML5 2D Canvas rendering pipeline:
 *  1. Grid Canvas: dot matrix background (redraws only on camera change)
 *  2. Static Content Canvas: Path2D-batched edges & lineage highlights, nodes, underlines, rich badges, LOD
 *  3. Overlay Canvas: hover, selection, marquee, drag ghost & drop indicator
 */
export class ThreeLayerRenderer {
  public readonly gridCanvas: HTMLCanvasElement;
  public readonly staticCanvas: HTMLCanvasElement;
  public readonly overlayCanvas: HTMLCanvasElement;

  private readonly gridCtx: CanvasRenderingContext2D;
  private readonly staticCtx: CanvasRenderingContext2D;
  private readonly overlayCtx: CanvasRenderingContext2D;

  private theme: MindmapTheme;
  private edgeStyle: EdgeStyle;
  private edgeProfile: EdgeProfile;
  private readonly dotGrid: DotGridLayer;
  private overlayHasContent = true;
  private taperedCurveCache = new WeakMap<LayoutNode, CachedTaperedGeometry<TaperedTrunkGeometry>>();
  private taperedOrthoCache = new WeakMap<
    LayoutNode,
    CachedTaperedGeometry<TaperedOrthogonalTrunkGeometry>
  >();
  private tagWidthCache = new Map<string, number>();

  constructor(
    container: HTMLElement,
    theme: MindmapTheme,
    edgeStyle: EdgeStyle = 'curve',
    showGrid = true,
    edgeProfile: EdgeProfile = 'uniform'
  ) {
    this.theme = theme;
    this.edgeStyle = edgeStyle;
    this.edgeProfile = edgeProfile;
    this.dotGrid = new DotGridLayer(showGrid);

    this.gridCanvas = this.createLayerCanvas(container, 1);
    this.staticCanvas = this.createLayerCanvas(container, 2);
    this.overlayCanvas = this.createLayerCanvas(container, 3);

    const gCtx = this.gridCanvas.getContext('2d', { alpha: false });
    const sCtx = this.staticCanvas.getContext('2d');
    const oCtx = this.overlayCanvas.getContext('2d');

    if (!gCtx || !sCtx || !oCtx) {
      throw new Error('Failed to acquire 2D canvas rendering contexts.');
    }

    this.gridCtx = gCtx;
    this.staticCtx = sCtx;
    this.overlayCtx = oCtx;
  }

  public setTheme(theme: MindmapTheme): void {
    this.theme = theme;
    this.dotGrid.invalidateCache();
    this.taperedCurveCache = new WeakMap();
    this.taperedOrthoCache = new WeakMap();
    this.tagWidthCache.clear();
  }

  public setShowGrid(show: boolean): void {
    this.dotGrid.setVisible(show);
  }

  public getShowGrid(): boolean {
    return this.dotGrid.isVisible();
  }

  public setEdgeStyle(edgeStyle: EdgeStyle): void {
    this.edgeStyle = edgeStyle;
    this.taperedCurveCache = new WeakMap();
    this.taperedOrthoCache = new WeakMap();
  }

  public getEdgeStyle(): EdgeStyle {
    return this.edgeStyle;
  }

  public setEdgeProfile(edgeProfile: EdgeProfile): void {
    this.edgeProfile = edgeProfile;
    this.taperedCurveCache = new WeakMap();
    this.taperedOrthoCache = new WeakMap();
  }

  public getEdgeProfile(): EdgeProfile {
    return this.edgeProfile;
  }

  public resize(width: number, height: number, dpr: number): void {
    const pw = Math.max(1, Math.round(width * dpr));
    const ph = Math.max(1, Math.round(height * dpr));
    for (const canvas of [this.gridCanvas, this.staticCanvas, this.overlayCanvas]) {
      if (canvas.width !== pw || canvas.height !== ph) {
        canvas.width = pw;
        canvas.height = ph;
        if (canvas === this.overlayCanvas) {
          this.overlayHasContent = false;
        }
      }
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }
  }

  public destroy(): void {
    this.gridCanvas.remove();
    this.staticCanvas.remove();
    this.overlayCanvas.remove();
  }

  /**
   * Layer 1: Background & shared GPU-tiled dot matrix grid across all themes.
   * Runs in < 0.2ms even on 4K Retina displays instead of thousands of per-frame arc() calls.
   */
  public renderGrid(camera: Camera): void {
    this.dotGrid.render(this.gridCtx, camera, this.theme);
  }

  /**
   * Layer 2: Static mindmap content with R-Tree viewport culling,
   * Path2D edge batching, and zoom-based LOD simplification.
   */
  public renderStatic(
    camera: Camera,
    allNodes: Map<NodeId, LayoutNode>,
    spatialIndex: SpatialIndex,
    editingId: NodeId | null,
    posOverrides: Map<NodeId, Point> | null = null,
    fastMotion = false,
    selectedLineageId: NodeId | null = null
  ): StaticRenderStats {
    const t0 = performance.now();
    const ctx = this.staticCtx;
    const { viewportWidth: w, viewportHeight: h, dpr, zoom } = camera;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Apply world-to-screen transform
    ctx.translate(camera.x, camera.y);
    ctx.scale(zoom, zoom);

    // Retrieve visible nodes via R-Tree (when animating, expand padding so moving nodes stay visible)
    const padPx = posOverrides ? 260 : 120;
    const viewportBBox = camera.getViewportBBox(padPx);
    const visibleNodes = posOverrides
      ? this.collectVisibleDuringAnimation(allNodes, viewportBBox, posOverrides)
      : spatialIndex.queryViewport(viewportBBox);

    const isLowDetail = zoom < this.theme.canvas.lodMinZoom;
    const drawCalls = this.renderSceneToContext(
      ctx,
      visibleNodes,
      allNodes,
      editingId,
      posOverrides,
      isLowDetail,
      zoom,
      fastMotion,
      selectedLineageId
    );

    ctx.restore();

    return {
      visibleNodes: visibleNodes.length,
      drawCalls,
      renderMs: performance.now() - t0,
    };
  }

  /**
   * Shared scene painter reused by both live Canvas rendering and offscreen high-res PNG export.
   */
  public renderSceneToContext(
    ctx: CanvasRenderingContext2D,
    visibleNodes: LayoutNode[],
    allNodes: Map<NodeId, LayoutNode>,
    editingId: NodeId | null,
    posOverrides: Map<NodeId, Point> | null,
    isLowDetail: boolean,
    zoom = 1,
    fastMotion = false,
    selectedLineageId: NodeId | null = null
  ): number {
    let drawCalls = 0;

    // Build selected ancestor lineage set so lineage highlights render in each edge's exact
    // natural z-order (preserving sibling branch stacking AND staying cleanly behind all node cards).
    let lineageIds: Set<NodeId> | null = null;
    if (selectedLineageId) {
      let curr = allNodes.get(selectedLineageId);
      if (curr && curr.depth > 0) {
        lineageIds = new Set<NodeId>();
        while (curr && curr.depth > 0) {
          lineageIds.add(curr.id);
          curr = curr.parentId ? allNodes.get(curr.parentId) : undefined;
        }
      }
    }

    // 1. Batch cubic Bezier curves & underlines by (color, lineWidth) into Path2D objects
    const edgeBatches = new Map<
      string,
      { color: string; width: number; path: Path2D; highlightPath: Path2D | null }
    >();
    const taperedBatches = new Map<
      string,
      { color: string; path: Path2D; highlightPath: Path2D | null }
    >();
    const drawnEdges = new Set<NodeId>();

    const getBatch = (color: string, width: number) => {
      const key = `${color}|${width}`;
      let batch = edgeBatches.get(key);
      if (!batch) {
        batch = { color, width, path: new Path2D(), highlightPath: null };
        edgeBatches.set(key, batch);
      }
      return batch;
    };

    const getTaperedBatch = (color: string) => {
      let batch = taperedBatches.get(color);
      if (!batch) {
        batch = { color, path: new Path2D(), highlightPath: null };
        taperedBatches.set(color, batch);
      }
      return batch;
    };

    const addEdge = (parent: LayoutNode, child: LayoutNode) => {
      if (drawnEdges.has(child.id)) return;
      drawnEdges.add(child.id);
      const e = computeEdgeEndpoints(parent, child, this.theme, posOverrides);
      const isLineage = lineageIds !== null && lineageIds.has(child.id);

      if (this.edgeStyle === 'orthogonal') {
        const ortho = computeOrthogonalEdgeGeometry(e);
        if (child.depth === 1 && this.edgeProfile === 'tapered') {
          const batch = getTaperedBatch(child.branchColor.main);
          const cached = !posOverrides ? this.taperedOrthoCache.get(child) : undefined;
          let geom: TaperedOrthogonalTrunkGeometry;
          if (
            cached &&
            cached.startX === e.startX &&
            cached.startY === e.startY &&
            cached.endX === e.endX &&
            cached.endY === e.endY
          ) {
            geom = cached.geom;
          } else {
            geom = computeTaperedOrthogonalTrunkGeometry(ortho, this.theme);
            if (!posOverrides) {
              this.taperedOrthoCache.set(child, {
                startX: e.startX,
                startY: e.startY,
                endX: e.endX,
                endY: e.endY,
                geom,
              });
            }
          }
          traceTaperedOrthogonalTrunk(batch.path, geom);
          if (isLineage) {
            if (!batch.highlightPath) batch.highlightPath = new Path2D();
            traceTaperedOrthogonalTrunk(batch.highlightPath, geom);
          }
          return;
        }
        const lineWidth =
          child.depth === 1 ? this.theme.edge.trunkWidth : this.theme.edge.branchWidth;
        const batch = getBatch(child.branchColor.main, lineWidth);
        traceOrthogonalEdge(batch.path, ortho);
        if (isLineage) {
          if (!batch.highlightPath) batch.highlightPath = new Path2D();
          traceOrthogonalEdge(batch.highlightPath, ortho);
        }
        return;
      }

      if (child.depth === 1 && this.edgeProfile === 'tapered') {
        const batch = getTaperedBatch(child.branchColor.main);
        const cached = !posOverrides ? this.taperedCurveCache.get(child) : undefined;
        let geom: TaperedTrunkGeometry;
        if (
          cached &&
          cached.startX === e.startX &&
          cached.startY === e.startY &&
          cached.endX === e.endX &&
          cached.endY === e.endY
        ) {
          geom = cached.geom;
        } else {
          geom = computeTaperedTrunkGeometry(e, this.theme);
          if (!posOverrides) {
            this.taperedCurveCache.set(child, {
              startX: e.startX,
              startY: e.startY,
              endX: e.endX,
              endY: e.endY,
              geom,
            });
          }
        }
        traceTaperedTrunk(batch.path, geom);
        if (isLineage) {
          if (!batch.highlightPath) batch.highlightPath = new Path2D();
          traceTaperedTrunk(batch.highlightPath, geom);
        }
        return;
      }

      const lineWidth =
        child.depth === 1 ? this.theme.edge.trunkWidth : this.theme.edge.branchWidth;
      const batch = getBatch(child.branchColor.main, lineWidth);
      batch.path.moveTo(e.startX, e.startY);
      batch.path.bezierCurveTo(e.cp1X, e.cp1Y, e.cp2X, e.cp2Y, e.endX, e.endY);
      if (isLineage) {
        if (!batch.highlightPath) batch.highlightPath = new Path2D();
        batch.highlightPath.moveTo(e.startX, e.startY);
        batch.highlightPath.bezierCurveTo(e.cp1X, e.cp1Y, e.cp2X, e.cp2Y, e.endX, e.endY);
      }
    };

    for (let i = 0; i < visibleNodes.length; i++) {
      const node = visibleNodes[i];

      // Incoming edge from parent
      if (node.parentId) {
        const parent = allNodes.get(node.parentId);
        if (parent) addEdge(parent, node);
      }

      // Outgoing edges to visible children (ensures lines crossing viewport stay connected)
      for (let c = 0; c < node.visibleChildren.length; c++) {
        const child = allNodes.get(node.visibleChildren[c]);
        if (child) addEdge(node, child);
      }

      // Batch underline segment for depth >= 2 nodes
      if (node.style.shape === 'underline') {
        const pos = getNodePos(node, posOverrides);
        const batch = getBatch(node.branchColor.main, this.theme.edge.underlineWidth);
        const y = pos.y + node.height;
        batch.path.moveTo(pos.x, y);
        batch.path.lineTo(pos.x + node.width, y);
        if (lineageIds !== null && lineageIds.has(node.id)) {
          if (!batch.highlightPath) batch.highlightPath = new Path2D();
          batch.highlightPath.moveTo(pos.x, y);
          batch.highlightPath.lineTo(pos.x + node.width, y);
        }
      }
    }

    // Ensure any offscreen ancestor edge along the selected lineage crossing the viewport is drawn
    if (lineageIds !== null) {
      for (const id of lineageIds) {
        if (drawnEdges.has(id)) continue;
        const child = allNodes.get(id);
        if (!child || !child.parentId) continue;
        const parent = allNodes.get(child.parentId);
        if (parent) addEdge(parent, child);
      }
    }

    // Keep halo width proportional in world space when zooming in (zoom >= 1) so the
    // translucent rim never shrinks or gets swallowed by the opaque core, while still
    // compensating when zooming out (zoom < 1) so it stays legible.
    const glowScale = 1 / Math.max(0.5, Math.min(1, zoom));
    const taperedCoreExpand = 0.8;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (const tb of taperedBatches.values()) {
      if (tb.highlightPath) {
        ctx.save();
        ctx.strokeStyle = tb.color;
        ctx.globalAlpha = 0.26;
        ctx.lineWidth = taperedCoreExpand + 4.8 * glowScale;
        ctx.stroke(tb.highlightPath);
        ctx.globalAlpha = 1;
        ctx.lineWidth = taperedCoreExpand;
        ctx.stroke(tb.highlightPath);
        ctx.restore();
        drawCalls += 2;
      }
      ctx.fillStyle = tb.color;
      ctx.fill(tb.path);
      drawCalls++;
    }

    for (const batch of edgeBatches.values()) {
      ctx.strokeStyle = batch.color;
      if (batch.highlightPath) {
        ctx.save();
        ctx.globalAlpha = 0.24;
        ctx.lineWidth = this.theme.edge.ancestorHighlightWidth + 4.4 * glowScale;
        ctx.stroke(batch.highlightPath);
        ctx.restore();
        drawCalls++;
      }
      ctx.lineWidth = batch.width;
      ctx.stroke(batch.path);
      drawCalls++;
      if (batch.highlightPath) {
        ctx.lineWidth = this.theme.edge.ancestorHighlightWidth;
        ctx.stroke(batch.highlightPath);
        drawCalls++;
      }
    }

    // 2. Render nodes (LOD simplified blocks at zoom < 0.3, full detail otherwise)
    if (isLowDetail) {
      for (let i = 0; i < visibleNodes.length; i++) {
        const node = visibleNodes[i];
        const pos = getNodePos(node, posOverrides);
        if (node.depth === 0) {
          ctx.fillStyle = node.style.borderColor ?? node.style.backgroundColor;
          traceRoundedRect(ctx, pos.x, pos.y, node.width, node.height, node.style.borderRadius);
          ctx.fill();
          drawCalls++;
        } else if (node.style.shape === 'card') {
          ctx.fillStyle = node.branchColor.main;
          traceRoundedRect(ctx, pos.x, pos.y, node.width, node.height, node.style.borderRadius);
          ctx.fill();
          drawCalls++;
        } else {
          // Minimal color bar for underline nodes in extreme zoom-out
          ctx.fillStyle = node.branchColor.soft;
          ctx.fillRect(pos.x, pos.y + 3, node.width, Math.max(6, node.height - 6));
          drawCalls++;
        }
      }
      return drawCalls;
    }

    // Count only cards that actually define a drop shadow (depth 0 & 1) rather than all visible
    // nodes, so scrolling or having many secondary nodes never disables card shadows.
    // Keep true Gaussian shadowBlur active even during scroll/pan for typical mindmaps (<= 24
    // shadowed cards on screen); only switch to a fast 3-layer soft spread shadow in extreme
    // high-density scenes so shadows remain visually consistent at locked 60-120fps.
    let shadowedCardCount = 0;
    for (let i = 0; i < visibleNodes.length; i++) {
      const s = visibleNodes[i].style;
      if (s.shape === 'card' && s.shadowColor) shadowedCardCount++;
    }
    const maxGaussianCards = fastMotion ? 24 : 40;
    const allowGaussianShadow = shadowedCardCount <= maxGaussianCards;
    let currentFont = '';
    ctx.textBaseline = 'alphabetic';

    for (let i = 0; i < visibleNodes.length; i++) {
      const node = visibleNodes[i];
      const pos = getNodePos(node, posOverrides);
      const { style } = node;

      // 2a. Card background & subtle diffuse shadow
      const isInvertedCard = style.inverted ?? (node.depth === 0 || style.fillMode === 'branch');
      if (style.shape === 'card') {
        if (style.shadowColor) {
          if (allowGaussianShadow) {
            ctx.save();
            ctx.shadowColor = style.shadowColor;
            ctx.shadowBlur = style.shadowBlur ?? 10;
            ctx.shadowOffsetX = 0;
            ctx.shadowOffsetY = style.shadowOffsetY ?? 2;
            ctx.fillStyle = resolveNodeFillColor(style, node.branchColor);
            traceRoundedRect(ctx, pos.x, pos.y, node.width, node.height, style.borderRadius);
            ctx.fill();
            ctx.restore();
            drawCalls++;
          } else {
            // Fast 3-layer concentric soft spread shadow for extreme card densities (no Gaussian stall)
            const blur = style.shadowBlur ?? 10;
            const offsetY = style.shadowOffsetY ?? 2;
            ctx.save();
            ctx.fillStyle = style.shadowColor;
            const spreads = [blur * 0.52, blur * 0.3, blur * 0.12];
            const alphas = [0.28, 0.48, 0.75];
            for (let k = 0; k < 3; k++) {
              const sp = spreads[k];
              ctx.globalAlpha = alphas[k];
              traceRoundedRect(
                ctx,
                pos.x - sp,
                pos.y + offsetY - sp * 0.5,
                node.width + sp * 2,
                node.height + sp * 1.4,
                style.borderRadius + sp * 0.75
              );
              ctx.fill();
            }
            ctx.restore();
            ctx.fillStyle = resolveNodeFillColor(style, node.branchColor);
            traceRoundedRect(ctx, pos.x, pos.y, node.width, node.height, style.borderRadius);
            ctx.fill();
            drawCalls += 4;
          }
        } else {
          ctx.fillStyle = resolveNodeFillColor(style, node.branchColor);
          traceRoundedRect(ctx, pos.x, pos.y, node.width, node.height, style.borderRadius);
          ctx.fill();
          drawCalls++;
        }

        if (style.borderWidth > 0 && node.id !== editingId) {
          ctx.strokeStyle =
            style.borderColor ??
            (node.depth === 0 ? 'rgba(255,255,255,0.22)' : node.branchColor.main);
          ctx.lineWidth = style.borderWidth;
          traceRoundedRect(ctx, pos.x, pos.y, node.width, node.height, style.borderRadius);
          ctx.stroke();
          drawCalls++;
        }
      } else if (node.id === editingId) {
        // Give underline nodes a clean card backdrop while actively editing
        ctx.save();
        ctx.fillStyle = this.theme.interaction.underlineEditBg ?? '#FFFFFF';
        traceRoundedRect(ctx, pos.x, pos.y, node.width, node.height, Math.max(6, style.borderRadius));
        ctx.fill();
        ctx.restore();
        drawCalls++;
      }

      // 2b. Leading badges (priority P0-P3 & progress pie)
      let badgeCursorX = pos.x + style.paddingX;
      const badgeCenterY = pos.y + style.paddingY + style.lineHeight * 0.5;

      if (node.data.priority) {
        const pToken = this.theme.priorities[node.data.priority];
        const pw = 28;
        const ph = 18;
        ctx.fillStyle = isInvertedCard ? 'rgba(255,255,255,0.92)' : pToken.bg;
        traceRoundedRect(ctx, badgeCursorX, badgeCenterY - ph * 0.5, pw, ph, 4);
        ctx.fill();

        const badgeFont = `600 11px ${this.theme.fontFamily}`;
        if (currentFont !== badgeFont) {
          ctx.font = badgeFont;
          currentFont = badgeFont;
        }
        ctx.fillStyle = pToken.color;
        ctx.textAlign = 'center';
        ctx.fillText(pToken.label, badgeCursorX + pw * 0.5, badgeCenterY + 3.8);
        ctx.textAlign = 'left';
        badgeCursorX += pw + this.theme.layout.badgeGap;
        drawCalls += 2;
      }

      if (typeof node.data.progress === 'number') {
        const pct = Math.max(0, Math.min(100, node.data.progress));
        const r = 7;
        const cx = badgeCursorX + r;
        const cy = badgeCenterY;

        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fillStyle = isInvertedCard
          ? 'rgba(255,255,255,0.28)'
          : this.theme.isDark
            ? 'rgba(255,255,255,0.14)'
            : '#EFF0F1';
        ctx.fill();

        if (pct > 0) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.arc(cx, cy, r, -Math.PI * 0.5, -Math.PI * 0.5 + (Math.PI * 2 * pct) / 100);
          ctx.closePath();
          ctx.fillStyle = isInvertedCard ? '#FFFFFF' : node.branchColor.main;
          ctx.fill();
        }
        badgeCursorX += r * 2 + this.theme.layout.badgeGap;
        drawCalls += 2;
      }

      // 2c. Crisp multi-line text (skipped while DOM overlay is actively editing this node)
      if (node.id !== editingId) {
        const font = `${style.fontWeight} ${style.fontSize}px ${this.theme.fontFamily}`;
        if (currentFont !== font) {
          ctx.font = font;
          currentFont = font;
        }
        ctx.fillStyle = style.textColor;
        const lines = node.textMeasure.lines;
        const textX = pos.x + node.textOffsetX;
        const baseY = pos.y + node.textOffsetY + node.textMeasure.baselineOffset;

        for (let l = 0; l < lines.length; l++) {
          if (lines[l].text.length > 0) {
            ctx.fillText(lines[l].text, textX, baseY + l * node.textMeasure.lineHeight);
          }
        }
        drawCalls++;
      }

      // 2d. Tag pills row
      if (node.data.tags && node.data.tags.length > 0) {
        const tagFont = `500 ${this.theme.tag.fontSize}px ${this.theme.fontFamily}`;
        if (currentFont !== tagFont) {
          ctx.font = tagFont;
          currentFont = tagFont;
        }
        let tagX = pos.x + style.paddingX;
        const tagY = pos.y + style.paddingY + node.textMeasure.height + 5;
        const tagH = this.theme.layout.tagHeight;

        for (const tag of node.data.tags) {
          let tw = this.tagWidthCache.get(tag);
          if (tw === undefined) {
            tw = Math.ceil(ctx.measureText(tag).width) + this.theme.tag.paddingX * 2;
            if (this.tagWidthCache.size > 500) this.tagWidthCache.clear();
            this.tagWidthCache.set(tag, tw);
          }
          if (tagX + tw > pos.x + node.width - style.paddingX + 4) break;
          ctx.fillStyle = isInvertedCard ? 'rgba(255,255,255,0.20)' : this.theme.tag.bg;
          traceRoundedRect(ctx, tagX, tagY, tw, tagH, this.theme.tag.radius);
          ctx.fill();

          ctx.fillStyle = isInvertedCard ? '#FFFFFF' : this.theme.tag.color;
          ctx.fillText(tag, tagX + this.theme.tag.paddingX, tagY + tagH - 5);
          tagX += tw + 5;
          drawCalls += 2;
        }
      }

      // 2e. Collapse count capsule badge (always shown when node is collapsed)
      if (node.data.collapsed && node.hiddenDescendantCount > 0 && node.collapseToggleRect) {
        const r = node.collapseToggleRect;
        const dx = pos.x - node.x;
        const dy = pos.y - node.y;
        const rx = r.x + dx;
        const ry = r.y + dy;

        // Short connector stub between node edge and capsule
        const stubY = ry + r.height * 0.5;
        ctx.strokeStyle = node.branchColor.main;
        ctx.lineWidth = this.theme.edge.branchWidth;
        ctx.beginPath();
        if (node.side === 'left') {
          ctx.moveTo(pos.x, stubY);
          ctx.lineTo(rx + r.width, stubY);
        } else {
          ctx.moveTo(pos.x + node.width, stubY);
          ctx.lineTo(rx, stubY);
        }
        ctx.stroke();

        // Capsule pill
        ctx.fillStyle = this.theme.collapseBadge.bg;
        ctx.strokeStyle = node.branchColor.main;
        ctx.lineWidth = 1.5;
        traceRoundedRect(ctx, rx, ry, r.width, r.height, r.height * 0.5);
        ctx.fill();
        ctx.stroke();

        const pillFont = `600 ${this.theme.collapseBadge.fontSize}px ${this.theme.fontFamily}`;
        if (currentFont !== pillFont) {
          ctx.font = pillFont;
          currentFont = pillFont;
        }
        ctx.fillStyle = node.branchColor.main;
        ctx.textAlign = 'center';
        ctx.fillText(
          String(node.hiddenDescendantCount),
          rx + r.width * 0.5,
          ry + r.height * 0.5 + 3.8
        );
        ctx.textAlign = 'left';
        drawCalls += 3;
      }
    }

    return drawCalls;
  }

  /**
   * Layer 3: High-frequency interactive overlay.
   * Draws ancestor lineage glow, hover border, collapse button, selection borders,
   * marquee rectangle, drag ghost card, and magnetic drop indicator.
   */
  public renderOverlay(
    camera: Camera,
    allNodes: Map<NodeId, LayoutNode>,
    state: RenderOverlayState,
    posOverrides: Map<NodeId, Point> | null = null
  ): void {
    const hasWork =
      state.selectedIds.size > 0 ||
      state.hoveredId !== null ||
      state.hoveredToggleId !== null ||
      state.editingId !== null ||
      state.marquee !== null ||
      Boolean(state.drag?.active);

    if (!hasWork) {
      if (!this.overlayHasContent) return;
      const ctx = this.overlayCtx;
      ctx.save();
      ctx.setTransform(camera.dpr, 0, 0, camera.dpr, 0, 0);
      ctx.clearRect(0, 0, camera.viewportWidth, camera.viewportHeight);
      ctx.restore();
      this.overlayHasContent = false;
      return;
    }

    this.overlayHasContent = true;
    const ctx = this.overlayCtx;
    const { viewportWidth: w, viewportHeight: h, dpr, zoom } = camera;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    ctx.translate(camera.x, camera.y);
    ctx.scale(zoom, zoom);

    // 1. Hover ring & collapse button affordance
    // (Selected ancestor lineage highlighting is rendered inside Layer 2 at each edge's exact
    // natural z-order so sibling branch stacking and card occlusion remain strictly preserved.)
    if (state.hoveredId && !state.selectedIds.has(state.hoveredId) && !state.drag?.active) {
      const hovered = allNodes.get(state.hoveredId);
      if (hovered) {
        const pos = getNodePos(hovered, posOverrides);
        ctx.strokeStyle = this.theme.interaction.hoverBorderColor;
        ctx.lineWidth = 1.5 / zoom;
        const pad = 2 / zoom;
        traceRoundedRect(
          ctx,
          pos.x - pad,
          pos.y - pad,
          hovered.width + pad * 2,
          hovered.height + pad * 2,
          Math.max(4, hovered.style.borderRadius + pad)
        );
        ctx.stroke();
      }
    }

    // Draw subtle '-' collapse dot on hovered or selected expandable node
    const toggleCandidateId =
      state.hoveredToggleId ??
      state.hoveredId ??
      (state.selectedIds.size === 1 ? Array.from(state.selectedIds)[0] : null);

    if (toggleCandidateId && !state.drag?.active) {
      const node = allNodes.get(toggleCandidateId);
      if (node && !node.data.collapsed && node.collapseToggleRect && node.data.children.length > 0) {
        const pos = getNodePos(node, posOverrides);
        const r = node.collapseToggleRect;
        const rx = r.x + (pos.x - node.x);
        const ry = r.y + (pos.y - node.y);
        const cx = rx + r.width * 0.5;
        const cy = ry + r.height * 0.5;
        const rad = 7.5;

        ctx.save();
        ctx.fillStyle = this.theme.collapseBadge.bg;
        ctx.strokeStyle = node.branchColor.main;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Minus symbol
        ctx.beginPath();
        ctx.moveTo(cx - 3.5, cy);
        ctx.lineTo(cx + 3.5, cy);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 3. Selection & Editing borders (2-pass crisp halo without GPU shadowBlur overhead)
    for (const id of state.selectedIds) {
      if (id === state.editingId) continue;
      const node = allNodes.get(id);
      if (!node) continue;
      const pos = getNodePos(node, posOverrides);
      const pad = 3 / zoom;
      const radius = Math.max(5, node.style.borderRadius + pad);

      ctx.save();
      traceRoundedRect(
        ctx,
        pos.x - pad,
        pos.y - pad,
        node.width + pad * 2,
        node.height + pad * 2,
        radius
      );
      ctx.strokeStyle = this.theme.interaction.selectionShadow;
      ctx.lineWidth = 5.5 / zoom;
      ctx.stroke();
      ctx.strokeStyle = this.theme.interaction.selectionColor;
      ctx.lineWidth = 2 / zoom;
      ctx.stroke();
      ctx.restore();
    }

    // Active editing border: strictly flush with the exact Canvas node geometry (pos.x, pos.y, width, height)
    if (state.editingId) {
      const editNode = allNodes.get(state.editingId);
      if (editNode) {
        const pos = getNodePos(editNode, posOverrides);
        const radius =
          editNode.style.shape === 'card'
            ? editNode.style.borderRadius
            : Math.max(6, editNode.style.borderRadius);
        const invZ = 1 / Math.max(0.5, zoom);
        ctx.save();
        traceRoundedRect(ctx, pos.x, pos.y, editNode.width, editNode.height, radius);
        ctx.strokeStyle = this.theme.interaction.selectionShadow;
        ctx.lineWidth = 5.5 * invZ;
        ctx.stroke();
        ctx.strokeStyle = this.theme.interaction.selectionColor;
        ctx.lineWidth = 2 * invZ;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 4. Marquee selection rectangle
    if (state.marquee) {
      const { minX, minY, maxX, maxY } = state.marquee.rect;
      const mw = maxX - minX;
      const mh = maxY - minY;
      ctx.save();
      ctx.fillStyle = this.theme.interaction.marqueeFill;
      ctx.strokeStyle = this.theme.interaction.marqueeStroke;
      ctx.lineWidth = 1.25 / zoom;
      ctx.fillRect(minX, minY, mw, mh);
      ctx.strokeRect(minX, minY, mw, mh);
      ctx.restore();
    }

    // 5. Drag ghost card & magnetic dashed Drop Indicator (zero layout thrash during drag!)
    if (state.drag && state.drag.active) {
      const primary = allNodes.get(state.drag.primaryId);
      if (state.drag.dropTarget) {
        const dt = state.drag.dropTarget;
        const r = dt.indicatorRect;

        // Magnetic Bezier preview line from parent/target anchor to drop indicator
        const attachX = dt.side === 'right' ? r.x : r.x + r.width;
        const attachY = r.y + r.height * 0.5;
        const dx = Math.abs(attachX - dt.anchorPoint.x);
        const dir = dt.side === 'right' ? 1 : -1;
        const ctrl = Math.max(18, dx * this.theme.edge.controlRatio);

        ctx.save();
        ctx.strokeStyle = this.theme.interaction.dropIndicatorStroke;
        ctx.lineWidth = 2 / Math.min(1.2, zoom);
        ctx.lineJoin = 'round';
        ctx.setLineDash([5 / zoom, 4 / zoom]);
        ctx.beginPath();
        if (this.edgeStyle === 'orthogonal') {
          traceOrthogonalEdge(
            ctx,
            computeOrthogonalEdgeGeometry({
              startX: dt.anchorPoint.x,
              startY: dt.anchorPoint.y,
              endX: attachX,
              endY: attachY,
            })
          );
        } else {
          ctx.moveTo(dt.anchorPoint.x, dt.anchorPoint.y);
          ctx.bezierCurveTo(
            dt.anchorPoint.x + dir * ctrl,
            dt.anchorPoint.y,
            attachX - dir * ctrl,
            attachY,
            attachX,
            attachY
          );
        }
        ctx.stroke();

        // Dashed magnetic drop placeholder card
        ctx.fillStyle = this.theme.interaction.dropIndicatorFill;
        traceRoundedRect(ctx, r.x, r.y, r.width, r.height, 6);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      if (primary) {
        const gx = state.drag.currentWorld.x - primary.width * 0.5;
        const gy = state.drag.currentWorld.y - primary.height * 0.5;
        ctx.save();
        ctx.globalAlpha = this.theme.interaction.ghostOpacity;
        ctx.shadowColor = 'rgba(31, 35, 41, 0.16)';
        ctx.shadowBlur = 16;
        ctx.shadowOffsetY = 6;
        ctx.fillStyle = this.theme.interaction.ghostBg ?? '#FFFFFF';
        ctx.strokeStyle = this.theme.interaction.selectionColor;
        ctx.lineWidth = 1.5;
        traceRoundedRect(ctx, gx, gy, primary.width, primary.height, 8);
        ctx.fill();
        ctx.stroke();

        ctx.shadowColor = 'transparent';
        ctx.fillStyle = this.theme.interaction.ghostTextColor ?? '#1F2329';
        ctx.font = `500 ${primary.style.fontSize}px ${this.theme.fontFamily}`;
        ctx.textBaseline = 'alphabetic';
        const previewText = primary.data.text || '节点';
        const firstLine = primary.textMeasure.lines[0]?.text || previewText;
        ctx.fillText(
          firstLine,
          gx + primary.style.paddingX,
          gy + primary.style.paddingY + primary.textMeasure.baselineOffset
        );
        ctx.restore();
      }
    }

    ctx.restore();
  }

  private collectVisibleDuringAnimation(
    allNodes: Map<NodeId, LayoutNode>,
    bbox: { minX: number; minY: number; maxX: number; maxY: number },
    posOverrides: Map<NodeId, Point>
  ): LayoutNode[] {
    const result: LayoutNode[] = [];
    for (const node of allNodes.values()) {
      const pos = getNodePos(node, posOverrides);
      if (
        pos.x + node.width >= bbox.minX &&
        pos.x <= bbox.maxX &&
        pos.y + node.height >= bbox.minY &&
        pos.y <= bbox.maxY
      ) {
        result.push(node);
      }
    }
    return result;
  }

  private createLayerCanvas(container: HTMLElement, zIndex: number): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.style.position = 'absolute';
    canvas.style.inset = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.zIndex = String(zIndex);
    // Keep all 3 GPU canvas layers non-hit-testable & promoted to dedicated compositor layers;
    // the solid DOM container owns pointer events and CSS cursor state.
    canvas.style.pointerEvents = 'none';
    canvas.style.cursor = 'inherit';
    canvas.style.transform = 'translateZ(0)';
    canvas.style.display = 'block';
    container.appendChild(canvas);
    return canvas;
  }
}
