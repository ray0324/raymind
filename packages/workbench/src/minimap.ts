import type { BBox, MindmapEngine } from '@raymind/core';

/**
 * Lightweight native Canvas Minimap with offscreen node-layer caching.
 * Panning/zooming only blits the cached node bitmap + draws the viewport rect (< 0.05ms/frame).
 */
export class MinimapController {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly cacheCanvas: HTMLCanvasElement;
  private readonly cacheCtx: CanvasRenderingContext2D;
  private readonly engine: MindmapEngine;

  private readonly cssW = 204;
  private readonly cssH = 128;
  private readonly dpr: number;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;
  private cachedBounds: BBox = { minX: -200, minY: -120, maxX: 200, maxY: 120 };
  private dragging = false;
  private lastViewportKey = '';
  private visible = true;
  private layoutDirty = false;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(canvas: HTMLCanvasElement, engine: MindmapEngine, initialVisible = true) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Failed to get minimap 2D context');
    this.ctx = ctx;
    this.engine = engine;
    this.visible = initialVisible;

    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.cssW * this.dpr);
    this.canvas.height = Math.round(this.cssH * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.cacheCanvas = document.createElement('canvas');
    this.cacheCanvas.width = this.canvas.width;
    this.cacheCanvas.height = this.canvas.height;
    const cctx = this.cacheCanvas.getContext('2d', { alpha: false });
    if (!cctx) throw new Error('Failed to get minimap cache 2D context');
    this.cacheCtx = cctx;
    this.cacheCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    this.unsubscribers.push(
      this.engine.on('layoutChange', () => {
        if (!this.visible) {
          this.layoutDirty = true;
          return;
        }
        this.rebuildNodesCache();
        this.renderViewportOnly();
      }),
      this.engine.on('themeChange', () => {
        if (!this.visible) {
          this.layoutDirty = true;
          return;
        }
        this.rebuildNodesCache();
        this.renderViewportOnly();
      }),
      this.engine.on('viewportChange', () => {
        if (!this.visible) return;
        this.renderViewportOnly();
      })
    );

    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    window.addEventListener('pointermove', this.handlePointerMove);
    window.addEventListener('pointerup', this.handlePointerUp);

    if (this.visible) {
      this.rebuildNodesCache();
      this.renderViewportOnly();
    } else {
      this.layoutDirty = true;
    }
  }

  public setVisible(visible: boolean): void {
    if (this.visible === visible) return;
    this.visible = visible;
    if (!visible) {
      this.dragging = false;
      return;
    }
    if (this.layoutDirty) {
      this.rebuildNodesCache();
      this.layoutDirty = false;
    }
    this.lastViewportKey = '';
    this.renderViewportOnly();
  }

  private rebuildNodesCache(): void {
    const ctx = this.cacheCtx;
    const layout = this.engine.getLayout();
    const content = layout.contentBBox;
    const theme = this.engine.getTheme();

    const pad = 120;
    const minX = content.minX - pad;
    const minY = content.minY - pad;
    const maxX = content.maxX + pad;
    const maxY = content.maxY + pad;
    this.cachedBounds = { minX, minY, maxX, maxY };

    const worldW = Math.max(1, maxX - minX);
    const worldH = Math.max(1, maxY - minY);
    const innerPad = 8;
    const availW = this.cssW - innerPad * 2;
    const availH = this.cssH - innerPad * 2;

    this.scale = Math.min(availW / worldW, availH / worldH);
    this.offsetX = innerPad + (availW - worldW * this.scale) * 0.5 - minX * this.scale;
    this.offsetY = innerPad + (availH - worldH * this.scale) * 0.5 - minY * this.scale;

    ctx.fillStyle = theme.isDark ? '#161B28' : '#F7F8FA';
    ctx.fillRect(0, 0, this.cssW, this.cssH);
    this.lastViewportKey = '';

    // Draw nodes once into offscreen cache (subsample gracefully if > 3000 nodes)
    const nodes = layout.nodes;
    const stride = nodes.size > 3000 ? Math.ceil(nodes.size / 2200) : 1;
    let idx = 0;

    for (const node of nodes.values()) {
      if (node.depth > 1 && idx++ % stride !== 0) continue;
      const x = node.x * this.scale + this.offsetX;
      const y = node.y * this.scale + this.offsetY;
      const w = Math.max(2, node.width * this.scale);
      const h = Math.max(1.5, node.height * this.scale);
      ctx.fillStyle =
        node.depth === 0
          ? (theme.nodes.root.borderColor ?? theme.nodes.root.backgroundColor)
          : node.branchColor.main;
      ctx.fillRect(x, y, w, h);
    }
  }

  private renderViewportOnly(): void {
    const ctx = this.ctx;
    const theme = this.engine.getTheme();
    const viewport = this.engine.camera.getViewportBBox(0);

    // Draw active viewport rectangle clamped to minimap frame
    const rawX = viewport.minX * this.scale + this.offsetX;
    const rawY = viewport.minY * this.scale + this.offsetY;
    const rawW = (viewport.maxX - viewport.minX) * this.scale;
    const rawH = (viewport.maxY - viewport.minY) * this.scale;

    const vx = Math.max(2, Math.min(this.cssW - 10, rawX));
    const vy = Math.max(2, Math.min(this.cssH - 10, rawY));
    const vw = Math.max(8, Math.min(this.cssW - vx - 2, rawX + rawW - vx));
    const vh = Math.max(8, Math.min(this.cssH - vy - 2, rawY + rawH - vy));

    const key = `${Math.round(vx * 2)}|${Math.round(vy * 2)}|${Math.round(vw * 2)}|${Math.round(vh * 2)}`;
    if (key === this.lastViewportKey) return;
    this.lastViewportKey = key;

    // Blit opaque cached static nodes bitmap in 1 GPU copy (no clearRect needed)
    ctx.drawImage(this.cacheCanvas, 0, 0, this.cssW, this.cssH);

    ctx.fillStyle = theme.interaction.marqueeFill;
    ctx.strokeStyle = theme.interaction.selectionColor;
    ctx.lineWidth = 1.25;
    ctx.fillRect(vx, vy, vw, vh);
    ctx.strokeRect(vx, vy, vw, vh);
  }

  private panCameraToMinimapPoint(clientX: number, clientY: number): void {
    const rect = this.canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;
    const wx = Math.max(
      this.cachedBounds.minX,
      Math.min(this.cachedBounds.maxX, (mx - this.offsetX) / this.scale)
    );
    const wy = Math.max(
      this.cachedBounds.minY,
      Math.min(this.cachedBounds.maxY, (my - this.offsetY) / this.scale)
    );
    this.engine.centerOnWorldPoint(wx, wy, false);
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.dragging = true;
    this.panCameraToMinimapPoint(e.clientX, e.clientY);
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (!this.dragging) return;
    this.panCameraToMinimapPoint(e.clientX, e.clientY);
  };

  private handlePointerUp = (): void => {
    this.dragging = false;
  };

  public destroy(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers.length = 0;
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    window.removeEventListener('pointermove', this.handlePointerMove);
    window.removeEventListener('pointerup', this.handlePointerUp);
  }
}
