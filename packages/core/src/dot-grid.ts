import { resolveCanvasDotGrid, type CanvasDotGridSpec, type MindmapTheme } from '@mindmap/theme';
import type { Camera } from './camera';

/**
 * Shared GPU-tiled dot-matrix grid capability decoupled from individual themes.
 * Automatically adapts dot color to the active theme while keeping visibility,
 * spacing, and zoom thresholds consistent across every theme.
 */
export class DotGridLayer {
  private visible: boolean;
  private tileCanvas: HTMLCanvasElement | null = null;
  private patternCache: {
    key: string;
    pattern: CanvasPattern;
    tileSizeCss: number;
  } | null = null;

  constructor(visible = true) {
    this.visible = visible;
  }

  public isVisible(): boolean {
    return this.visible;
  }

  public setVisible(visible: boolean): boolean {
    if (this.visible === visible) return false;
    this.visible = visible;
    return true;
  }

  public invalidateCache(): void {
    this.patternCache = null;
  }

  public render(ctx: CanvasRenderingContext2D, camera: Camera, theme: MindmapTheme): void {
    const { viewportWidth: w, viewportHeight: h, dpr, zoom } = camera;

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    if (this.visible) {
      const grid: CanvasDotGridSpec = resolveCanvasDotGrid(theme);
      if (zoom >= grid.minZoom) {
        const step = grid.spacing * zoom;
        if (step >= 8) {
          const tilePx = Math.max(8, Math.round(step * dpr));
          const tileSizeCss = tilePx / dpr;
          const radius = Math.max(0.85, Math.min(1.6, grid.radius * Math.sqrt(zoom)));
          const cacheKey = `${theme.canvas.background}|${grid.color}|${tilePx}|${dpr}|${radius.toFixed(2)}`;

          if (!this.patternCache || this.patternCache.key !== cacheKey) {
            if (!this.tileCanvas) {
              this.tileCanvas = document.createElement('canvas');
            }
            const tile = this.tileCanvas;
            tile.width = tilePx;
            tile.height = tilePx;
            const tctx = tile.getContext('2d', { alpha: false });
            if (tctx) {
              // Bake opaque canvas background into the tile so the full viewport only fills ONCE
              tctx.fillStyle = theme.canvas.background;
              tctx.fillRect(0, 0, tilePx, tilePx);
              tctx.fillStyle = grid.color;
              tctx.beginPath();
              const c = tilePx * 0.5;
              tctx.arc(c, c, radius * dpr, 0, Math.PI * 2);
              tctx.fill();
              const pattern = ctx.createPattern(tile, 'repeat');
              if (pattern) {
                this.patternCache = { key: cacheKey, pattern, tileSizeCss };
              }
            }
          }

          if (this.patternCache) {
            const { pattern, tileSizeCss: ts } = this.patternCache;
            const ox = (((camera.x - ts * 0.5) % ts) + ts) % ts;
            const oy = (((camera.y - ts * 0.5) % ts) + ts) % ts;
            // Snap to integer device pixels so Skia performs a 1:1 aligned blit with zero subpixel shimmer
            const tx = Math.round((ox - ts) * dpr);
            const ty = Math.round((oy - ts) * dpr);
            ctx.setTransform(1, 0, 0, 1, tx, ty);
            ctx.fillStyle = pattern;
            ctx.fillRect(0, 0, Math.ceil((w + ts * 2) * dpr), Math.ceil((h + ts * 2) * dpr));
            ctx.restore();
            return;
          }
        }
      }
    }

    ctx.fillStyle = theme.canvas.background;
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
}
