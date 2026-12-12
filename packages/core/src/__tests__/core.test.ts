import { describe, expect, it } from 'vitest';
import {
  CLASSIC_THEME,
  MINDMAP_THEMES,
  SHARED_CANVAS_DOT_GRID,
  XMIND_CLASSIC_THEME,
  resolveCanvasDotGrid,
} from '@raymind/theme';
import {
  Camera,
  DotGridLayer,
  LayoutEngine,
  SpatialIndex,
  TextMeasurer,
  ThreeLayerRenderer,
  computeOrthogonalEdgeGeometry,
  computeTaperedOrthogonalTrunkGeometry,
  computeTaperedTrunkGeometry,
  cubicBezierEaseOut,
  formatOrthogonalEdgeSvgPath,
  formatTaperedOrthogonalTrunkSvgPath,
  type MindmapNodeData,
  type MindmapTreeData,
} from '../index';

function buildSyntheticTree(count: number): MindmapTreeData {
  const nodes: Record<string, MindmapNodeData> = {
    root: { id: 'root', parentId: null, text: '压测根节点', children: [] },
  };
  const queue = ['root'];
  let seq = 1;
  while (seq < count && queue.length > 0) {
    const pid = queue.shift()!;
    const fanout = pid === 'root' ? 8 : 5;
    for (let i = 0; i < fanout && seq < count; i++) {
      const id = `n_${seq++}`;
      nodes[id] = { id, parentId: pid, text: `节点主题内容 ${id}`, children: [] };
      nodes[pid].children.push(id);
      queue.push(id);
    }
  }
  return { rootId: 'root', nodes };
}

describe('@raymind/core', () => {
  it('Camera preserves anchor point on zoomAt and clamps zoom to [0.1, 4.0]', () => {
    const cam = new Camera(1200, 800, 2);
    cam.setState({ x: 300, y: 200, zoom: 1 });
    const anchorScreen = { x: 450, y: 310 };
    const worldBefore = cam.screenToWorld(anchorScreen.x, anchorScreen.y);

    cam.zoomAt(anchorScreen.x, anchorScreen.y, 1.8);
    const worldAfter = cam.screenToWorld(anchorScreen.x, anchorScreen.y);

    expect(worldAfter.x).toBeCloseTo(worldBefore.x, 4);
    expect(worldAfter.y).toBeCloseTo(worldBefore.y, 4);

    cam.setZoomAt(0, 0, 99);
    expect(cam.zoom).toBe(4.0);
    cam.setZoomAt(0, 0, 0.001);
    expect(cam.zoom).toBe(0.1);
  });

  it('TextMeasurer wraps long CJK/English text cleanly and caches results', () => {
    const measurer = new TextMeasurer();
    const res1 = measurer.measureText('这是一段用于测试高性能无限画布思维导图自动换行的长文本内容 with English words', {
      fontFamily: CLASSIC_THEME.fontFamily,
      fontSize: 14,
      fontWeight: 400,
      lineHeight: 21,
      maxWidth: 160,
    });
    expect(res1.lines.length).toBeGreaterThan(2);
    expect(res1.height).toBe(res1.lines.length * 21);

    const res2 = measurer.measureText('这是一段用于测试高性能无限画布思维导图自动换行的长文本内容 with English words', {
      fontFamily: CLASSIC_THEME.fontFamily,
      fontSize: 14,
      fontWeight: 400,
      lineHeight: 21,
      maxWidth: 160,
    });
    expect(res2).toBe(res1);
  });

  it('LayoutEngine supports bidirectional & right modes and incremental local reflow', () => {
    const measurer = new TextMeasurer();
    const layoutEngine = new LayoutEngine(CLASSIC_THEME, measurer, 'mindmap');
    const tree = buildSyntheticTree(25);

    const full = layoutEngine.computeFullLayout(tree);
    expect(full.nodes.size).toBe(25);

    const root = full.nodes.get('root')!;
    const sides = new Set(root.visibleChildren.map((cid) => full.nodes.get(cid)!.side));
    expect(sides.has('right')).toBe(true);
    expect(sides.has('left')).toBe(true);

    // Mutate one node to be multi-line and verify incremental reflow updates without full recompute
    const targetId = root.visibleChildren[0];
    const beforeH = full.nodes.get(targetId)!.height;
    tree.nodes[targetId].text = '第一行内容\n第二行内容\n第三行内容\n第四行内容';

    const inc = layoutEngine.incrementalReflow(tree, targetId);
    expect(inc.fullRecomputed).toBe(false);
    expect(inc.changedNodes.length).toBeGreaterThan(0);
    expect(inc.result.nodes.get(targetId)!.height).toBeGreaterThan(beforeH);

    // Switch to right logic mode
    layoutEngine.setMode('right');
    const rightLayout = layoutEngine.computeFullLayout(tree);
    for (const cid of rightLayout.nodes.get('root')!.visibleChildren) {
      expect(rightLayout.nodes.get(cid)!.side).toBe('right');
    }
  });

  it('Handles 10,000-node layout & R-Tree viewport culling efficiently', () => {
    const measurer = new TextMeasurer();
    const layoutEngine = new LayoutEngine(CLASSIC_THEME, measurer, 'mindmap');
    const spatial = new SpatialIndex();
    const tree = buildSyntheticTree(10_000);

    const result = layoutEngine.computeFullLayout(tree);
    expect(result.nodes.size).toBe(10_000);

    spatial.rebuild(result.nodes.values());

    // Query a typical 1280x800 viewport around root
    const t0 = performance.now();
    const visible = spatial.queryViewport({ minX: -640, minY: -400, maxX: 640, maxY: 400 });
    const queryMs = performance.now() - t0;

    expect(visible.length).toBeGreaterThan(0);
    expect(visible.length).toBeLessThan(500); // Massive viewport culling!
    expect(queryMs).toBeLessThan(20);

    // Hit-test root at (0, 0)
    const rootHit = spatial.hitTestNode(0, 0);
    expect(rootHit?.id).toBe('root');
  });

  it('cubicBezierEaseOut satisfies boundary & monotonicity conditions', () => {
    expect(cubicBezierEaseOut(0)).toBe(0);
    expect(cubicBezierEaseOut(1)).toBe(1);
    const mid = cubicBezierEaseOut(0.5);
    expect(mid).toBeGreaterThan(0.5);
    expect(mid).toBeLessThan(1);
  });

  it('computeTaperedTrunkGeometry preserves smooth non-pinched mid-curve thickness on steep branches', () => {
    const samplePath = (start: { x: number; y: number }, segs: ReturnType<typeof computeTaperedTrunkGeometry>['forwardSegments']) => {
      const pts = [start];
      let x0 = start.x;
      let y0 = start.y;
      for (const s of segs) {
        for (let i = 1; i <= 8; i++) {
          const t = i / 8;
          const u = 1 - t;
          pts.push({
            x: u ** 3 * x0 + 3 * u ** 2 * t * s.cp1X + 3 * u * t ** 2 * s.cp2X + t ** 3 * s.x,
            y: u ** 3 * y0 + 3 * u ** 2 * t * s.cp1Y + 3 * u * t ** 2 * s.cp2Y + t ** 3 * s.y,
          });
        }
        x0 = s.x;
        y0 = s.y;
      }
      return pts;
    };

    const dx = XMIND_CLASSIC_THEME.layout.levelGapRoot;
    const ctrl = dx * XMIND_CLASSIC_THEME.edge.controlRatio;

    for (const [dir, dy] of [
      [1, 0],
      [1, 240],
      [1, -240],
      [-1, 240],
      [-1, -240],
    ] as const) {
      const geom = computeTaperedTrunkGeometry(
        {
          startX: 0,
          startY: 0,
          cp1X: dir * ctrl,
          cp1Y: 0,
          cp2X: dir * (dx - ctrl),
          cp2Y: dy,
          endX: dir * dx,
          endY: dy,
        },
        XMIND_CLASSIC_THEME
      );

      const upper = samplePath(geom.start, geom.forwardSegments);
      const lower = samplePath(geom.endCap, geom.backwardSegments);

      let minThickness = Infinity;
      for (const p of upper) {
        let nearest = Infinity;
        for (const q of lower) {
          const d = Math.hypot(p.x - q.x, p.y - q.y);
          if (d < nearest) nearest = d;
        }
        if (nearest < minThickness) minThickness = nearest;
      }

      const midUpper = upper[Math.floor(upper.length / 2)];
      let midThickness = Infinity;
      for (const q of lower) {
        const d = Math.hypot(midUpper.x - q.x, midUpper.y - q.y);
        if (d < midThickness) midThickness = d;
      }

      // True normal offset prevents cos(theta) pinching: mid-curve stays ~4.5px, never collapsing below end width (~2.6px)
      expect(midThickness).toBeGreaterThan(4.0);
      expect(minThickness).toBeGreaterThan(2.4);
    }
  });

  it('computeOrthogonalEdgeGeometry generates horizontal lead-out, sharp first turn, and filleted second turn across all quadrants', () => {
    // Straight horizontal case
    const flat = computeOrthogonalEdgeGeometry({ startX: 0, startY: 50, endX: 60, endY: 50 });
    expect(flat.isStraight).toBe(true);
    expect(formatOrthogonalEdgeSvgPath(flat)).toBe('M 0.0 50.0 L 60.0 50.0');

    // Four quadrants: (dirX, dirY) -> expected SVG arc sweep flag
    const cases: Array<{ startX: number; startY: number; endX: number; endY: number; sweep: 0 | 1 }> = [
      { startX: 0, startY: 0, endX: 60, endY: 80, sweep: 0 }, // right & down: ╰──
      { startX: 0, startY: 0, endX: 60, endY: -80, sweep: 1 }, // right & up: ╭──
      { startX: 0, startY: 0, endX: -60, endY: 80, sweep: 1 }, // left & down: ──╯
      { startX: 0, startY: 0, endX: -60, endY: -80, sweep: 0 }, // left & up: ──╮
    ];

    for (const c of cases) {
      const g = computeOrthogonalEdgeGeometry(c, 10);
      expect(g.isStraight).toBe(false);
      expect(g.radius).toBe(10);
      expect(g.sweep).toBe(c.sweep);
      const d = formatOrthogonalEdgeSvgPath(g);
      // Horizontal lead-out -> vertical segment -> circular arc fillet -> final horizontal segment
      expect(d).toMatch(/^M .+ L .+ L .+ A 10\.0 10\.0 0 0 [01] .+ L .+$/);
    }

    // Clamps fillet radius when vertical delta is smaller than requested corner radius
    const tight = computeOrthogonalEdgeGeometry({ startX: 0, startY: 0, endX: 60, endY: 4 }, 10);
    expect(tight.radius).toBe(4);
    expect(tight.arcStartY).toBe(0);
  });

  it('computeTaperedOrthogonalTrunkGeometry uniformly tapers primary orthogonal trunks across all quadrants and tight deltas', () => {
    // 1. Straight horizontal trapezoid
    const straightOrtho = computeOrthogonalEdgeGeometry({ startX: 0, startY: 50, endX: 70, endY: 50 });
    const straightTaper = computeTaperedOrthogonalTrunkGeometry(straightOrtho, XMIND_CLASSIC_THEME);
    expect(straightTaper.points.length).toBe(4);
    const startSpan = Math.abs(straightTaper.points[0].y - straightTaper.points[3].y);
    const endSpan = Math.abs(straightTaper.points[1].y - straightTaper.points[2].y);
    expect(startSpan).toBeGreaterThan(endSpan * 2);

    // 2. Four quadrants + steep + tight vertical deltas (dy=4, dy=2)
    const cases = [
      { startX: 0, startY: 0, endX: 72, endY: 200 },
      { startX: 0, startY: 0, endX: 72, endY: -200 },
      { startX: 0, startY: 0, endX: -72, endY: 200 },
      { startX: 0, startY: 0, endX: -72, endY: -200 },
      { startX: 0, startY: 0, endX: 72, endY: 4 },
      { startX: 0, startY: 0, endX: 72, endY: 2 },
    ];

    for (const c of cases) {
      const ortho = computeOrthogonalEdgeGeometry(c, 10);
      const ribbon = computeTaperedOrthogonalTrunkGeometry(ortho, XMIND_CLASSIC_THEME);
      expect(ribbon.points.length).toBeGreaterThanOrEqual(6);

      // First and last vertices sit at startX with thick startSpan; midpoint sits at endX with slender endSpan
      const atStart = ribbon.points.filter((p) => Math.abs(p.x - c.startX) < 0.01);
      const atEnd = ribbon.points.filter((p) => Math.abs(p.x - c.endX) < 0.01);
      expect(atStart.length).toBe(2);
      expect(atEnd.length).toBe(2);
      const thickStart = Math.abs(atStart[0].y - atStart[1].y);
      const thinEnd = Math.abs(atEnd[0].y - atEnd[1].y);
      expect(thickStart).toBeGreaterThan(7.0);
      expect(thinEnd).toBeGreaterThan(2.4);
      expect(thickStart).toBeGreaterThan(thinEnd * 2);

      // Valid closed SVG path
      const svgD = formatTaperedOrthogonalTrunkSvgPath(ribbon);
      expect(svgD).toMatch(/^M .+ Z$/);

      // Consistent CCW winding (negative signed area) across all quadrants prevents nonzero self-cancellation in Solid theme
      let signedArea2 = 0;
      for (let i = 0; i < ribbon.points.length; i++) {
        const a = ribbon.points[i];
        const b = ribbon.points[(i + 1) % ribbon.points.length];
        signedArea2 += a.x * b.y - b.x * a.y;
      }
      expect(signedArea2).toBeLessThan(0);
    }

    // Straight horizontal ribbons (left & right) also share the same CCW winding
    for (const endX of [70, -70]) {
      const s = computeTaperedOrthogonalTrunkGeometry(
        computeOrthogonalEdgeGeometry({ startX: 0, startY: 50, endX, endY: 50 }),
        XMIND_CLASSIC_THEME
      );
      let area2 = 0;
      for (let i = 0; i < s.points.length; i++) {
        const a = s.points[i];
        const b = s.points[(i + 1) % s.points.length];
        area2 += a.x * b.y - b.x * a.y;
      }
      expect(area2).toBeLessThan(0);
    }
  });

  it('Shared DotGridLayer & resolveCanvasDotGrid work consistently across all themes', () => {
    for (const theme of MINDMAP_THEMES) {
      const spec = resolveCanvasDotGrid(theme);
      expect(spec.color).toMatch(/^#/);
      expect(spec.spacing).toBe(SHARED_CANVAS_DOT_GRID.spacing);
      expect(spec.radius).toBe(SHARED_CANVAS_DOT_GRID.radius);
      expect(spec.minZoom).toBe(SHARED_CANVAS_DOT_GRID.minZoom);
    }

    // Fallback dotColor when a custom theme omits dotColor
    const customLight = {
      ...CLASSIC_THEME,
      isDark: false,
      canvas: { background: '#FFFFFF', lodMinZoom: 0.3 },
    };
    const customDark = {
      ...CLASSIC_THEME,
      isDark: true,
      canvas: { background: '#0F172A', lodMinZoom: 0.3 },
    };
    expect(resolveCanvasDotGrid(customLight).color).toBe(SHARED_CANVAS_DOT_GRID.lightColor);
    expect(resolveCanvasDotGrid(customDark).color).toBe(SHARED_CANVAS_DOT_GRID.darkColor);

    const grid = new DotGridLayer(true);
    expect(grid.isVisible()).toBe(true);
    expect(grid.setVisible(true)).toBe(false);
    expect(grid.setVisible(false)).toBe(true);
    expect(grid.isVisible()).toBe(false);
  });

  it('Selected ancestor lineage highlight preserves original sibling edge z-order and stays behind node cards', () => {
    const measurer = new TextMeasurer();
    const layout = new LayoutEngine(CLASSIC_THEME, measurer, 'right').computeFullLayout({
      rootId: 'root',
      nodes: {
        root: { id: 'root', parentId: null, text: 'Root', children: ['b0', 'b1', 'b2'] },
        b0: { id: 'b0', parentId: 'root', text: 'Branch 0', children: [] },
        b1: { id: 'b1', parentId: 'root', text: 'Branch 1', children: [] },
        b2: { id: 'b2', parentId: 'root', text: 'Branch 2', children: [] },
      },
    });

    const visibleNodes = Array.from(layout.nodes.values());
    const rootColor = layout.nodes.get('root')!.style.backgroundColor;
    const b1Color = layout.nodes.get('b1')!.branchColor.main;
    const b2Color = layout.nodes.get('b2')!.branchColor.main;
    expect(b1Color).not.toBe(b2Color);

    const prevPath2D = globalThis.Path2D;
    class MockPath2D {
      public ops = 0;
      moveTo() { this.ops++; }
      lineTo() { this.ops++; }
      bezierCurveTo() { this.ops++; }
      quadraticCurveTo() { this.ops++; }
      closePath() { this.ops++; }
    }
    (globalThis as unknown as { Path2D: typeof MockPath2D }).Path2D = MockPath2D;

    try {
      for (const edgeProfile of ['tapered', 'uniform'] as const) {
        for (const zoom of [1, 4]) {
          const events: Array<{
            op: 'fill' | 'stroke';
            color: string;
            alpha: number;
            lineWidth: number;
            hasPath: boolean;
          }> = [];
          const ctxState = {
            fillStyle: '',
            strokeStyle: '',
            globalAlpha: 1,
            lineWidth: 1,
            lineCap: 'butt',
            lineJoin: 'miter',
            font: '',
            textBaseline: 'alphabetic',
            shadowColor: '',
            shadowBlur: 0,
            shadowOffsetY: 0,
          };
          const stack: Array<typeof ctxState> = [];
          const mockCtx = {
            get fillStyle() { return ctxState.fillStyle; },
            set fillStyle(v: string) { ctxState.fillStyle = v; },
            get strokeStyle() { return ctxState.strokeStyle; },
            set strokeStyle(v: string) { ctxState.strokeStyle = v; },
            get globalAlpha() { return ctxState.globalAlpha; },
            set globalAlpha(v: number) { ctxState.globalAlpha = v; },
            get lineWidth() { return ctxState.lineWidth; },
            set lineWidth(v: number) { ctxState.lineWidth = v; },
            get lineCap() { return ctxState.lineCap; },
            set lineCap(v: string) { ctxState.lineCap = v; },
            get lineJoin() { return ctxState.lineJoin; },
            set lineJoin(v: string) { ctxState.lineJoin = v; },
            get font() { return ctxState.font; },
            set font(v: string) { ctxState.font = v; },
            get textBaseline() { return ctxState.textBaseline; },
            set textBaseline(v: string) { ctxState.textBaseline = v; },
            get shadowColor() { return ctxState.shadowColor; },
            set shadowColor(v: string) { ctxState.shadowColor = v; },
            get shadowBlur() { return ctxState.shadowBlur; },
            set shadowBlur(v: number) { ctxState.shadowBlur = v; },
            get shadowOffsetY() { return ctxState.shadowOffsetY; },
            set shadowOffsetY(v: number) { ctxState.shadowOffsetY = v; },
            save() { stack.push({ ...ctxState }); },
            restore() { Object.assign(ctxState, stack.pop()); },
            beginPath() {},
            moveTo() {},
            lineTo() {},
            arcTo() {},
            quadraticCurveTo() {},
            closePath() {},
            fillRect() {},
            fillText() {},
            measureText() { return { width: 20 }; },
            fill(path?: unknown) {
              events.push({
                op: 'fill',
                color: ctxState.fillStyle,
                alpha: ctxState.globalAlpha,
                lineWidth: ctxState.lineWidth,
                hasPath: Boolean(path),
              });
            },
            stroke(path?: unknown) {
              events.push({
                op: 'stroke',
                color: ctxState.strokeStyle,
                alpha: ctxState.globalAlpha,
                lineWidth: ctxState.lineWidth,
                hasPath: Boolean(path),
              });
            },
          } as unknown as CanvasRenderingContext2D;

          const rendererStub = Object.create(ThreeLayerRenderer.prototype) as ThreeLayerRenderer;
          Object.assign(rendererStub as unknown as Record<string, unknown>, {
            theme: CLASSIC_THEME,
            edgeStyle: 'curve',
            edgeProfile,
            taperedCurveCache: new WeakMap(),
            taperedOrthoCache: new WeakMap(),
            tagWidthCache: new Map(),
          });

          rendererStub.renderSceneToContext(
            mockCtx,
            visibleNodes,
            layout.nodes,
            null,
            null,
            false,
            zoom,
            false,
            'b1'
          );

          // Selected b1 highlight (translucent glow stroke) must paint strictly BEFORE later sibling b2's edge
          // and strictly BEFORE the root node card fill, with a visible translucent rim even at 4x zoom.
          const b1HighlightIdx = events.findIndex(
            (ev) => ev.op === 'stroke' && ev.hasPath && ev.color === b1Color && ev.alpha < 1
          );
          const b1OpaqueStroke = events.find(
            (ev) => ev.op === 'stroke' && ev.hasPath && ev.color === b1Color && ev.alpha === 1
          );
          const b2EdgeOp = edgeProfile === 'tapered' ? 'fill' : 'stroke';
          const b2EdgeIdx = events.findIndex(
            (ev) => ev.op === b2EdgeOp && ev.hasPath && ev.color === b2Color && ev.alpha === 1
          );
          const rootCardFillIdx = events.findIndex(
            (ev) => ev.op === 'fill' && !ev.hasPath && ev.color === rootColor
          );

          expect(b1HighlightIdx).toBeGreaterThanOrEqual(0);
          expect(b1OpaqueStroke).toBeDefined();
          expect(events[b1HighlightIdx].lineWidth - b1OpaqueStroke!.lineWidth).toBeGreaterThanOrEqual(4);
          expect(b2EdgeIdx).toBeGreaterThan(b1HighlightIdx);
          expect(rootCardFillIdx).toBeGreaterThan(b2EdgeIdx);
        }
      }
    } finally {
      (globalThis as unknown as { Path2D: typeof Path2D }).Path2D = prevPath2D;
    }
  });

  it('TextMeasurer isolates cache entries by fontFamily and performs true LRU eviction', () => {
    const measurer = new TextMeasurer(2);
    const baseOpts = {
      fontSize: 14,
      fontWeight: 500,
      lineHeight: 20,
      maxWidth: 200,
    };

    const aSans = measurer.measureText('Alpha', { ...baseOpts, fontFamily: 'sans-serif' });
    const aMono = measurer.measureText('Alpha', { ...baseOpts, fontFamily: 'monospace' });
    // Distinct fontFamily entries must not collide in cache
    expect(aSans).not.toBe(aMono);
    expect(measurer.getCacheSize()).toBe(2);

    // Touch aSans to promote it to MRU; inserting Beta should evict aMono (LRU), keeping aSans cached
    expect(measurer.measureText('Alpha', { ...baseOpts, fontFamily: 'sans-serif' })).toBe(aSans);
    measurer.measureText('Beta', { ...baseOpts, fontFamily: 'sans-serif' });
    expect(measurer.getCacheSize()).toBe(2);

    expect(measurer.measureText('Alpha', { ...baseOpts, fontFamily: 'sans-serif' })).toBe(aSans);
    const aMonoReloaded = measurer.measureText('Alpha', { ...baseOpts, fontFamily: 'monospace' });
    expect(aMonoReloaded).not.toBe(aMono);

    measurer.clearCache();
    expect(measurer.getCacheSize()).toBe(0);
  });
});
