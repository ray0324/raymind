import type { BBox, Point } from './types';

export interface CameraState {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 4.0;

export class Camera {
  /** World origin offset in screen CSS pixels: screenX = worldX * zoom + x */
  public x = 0;
  public y = 0;
  public zoom = 1;
  public viewportWidth = 1280;
  public viewportHeight = 800;
  public dpr = 1;

  constructor(viewportWidth = 1280, viewportHeight = 800, dpr = 1) {
    this.viewportWidth = Math.max(1, viewportWidth);
    this.viewportHeight = Math.max(1, viewportHeight);
    this.dpr = Math.max(1, dpr);
  }

  public setViewport(width: number, height: number, dpr = 1): void {
    this.viewportWidth = Math.max(1, width);
    this.viewportHeight = Math.max(1, height);
    this.dpr = Math.max(1, dpr);
  }

  public getState(): CameraState {
    return { x: this.x, y: this.y, zoom: this.zoom };
  }

  public setState(state: Partial<CameraState>): void {
    if (state.zoom !== undefined) {
      this.zoom = Camera.clampZoom(state.zoom);
    }
    if (state.x !== undefined) this.x = state.x;
    if (state.y !== undefined) this.y = state.y;
  }

  public static clampZoom(z: number): number {
    return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
  }

  public worldToScreen(wx: number, wy: number): Point {
    return {
      x: wx * this.zoom + this.x,
      y: wy * this.zoom + this.y,
    };
  }

  public screenToWorld(sx: number, sy: number): Point {
    return {
      x: (sx - this.x) / this.zoom,
      y: (sy - this.y) / this.zoom,
    };
  }

  public panBy(dxScreen: number, dyScreen: number): void {
    this.x += dxScreen;
    this.y += dyScreen;
  }

  public zoomAt(screenX: number, screenY: number, factor: number): boolean {
    const nextZoom = Camera.clampZoom(this.zoom * factor);
    return this.setZoomAt(screenX, screenY, nextZoom);
  }

  public setZoomAt(screenX: number, screenY: number, targetZoom: number): boolean {
    const nextZoom = Camera.clampZoom(targetZoom);
    if (Math.abs(nextZoom - this.zoom) < 1e-6) return false;
    const worldBefore = this.screenToWorld(screenX, screenY);
    this.zoom = nextZoom;
    this.x = screenX - worldBefore.x * this.zoom;
    this.y = screenY - worldBefore.y * this.zoom;
    return true;
  }

  public getViewportBBox(paddingScreenPx = 80): BBox {
    const padWorld = paddingScreenPx / this.zoom;
    const topLeft = this.screenToWorld(0, 0);
    const bottomRight = this.screenToWorld(this.viewportWidth, this.viewportHeight);
    return {
      minX: topLeft.x - padWorld,
      minY: topLeft.y - padWorld,
      maxX: bottomRight.x + padWorld,
      maxY: bottomRight.y + padWorld,
    };
  }

  public computeFitState(contentBBox: BBox, paddingPx = 72, maxZoom = 1.15): CameraState {
    const contentW = Math.max(1, contentBBox.maxX - contentBBox.minX);
    const contentH = Math.max(1, contentBBox.maxY - contentBBox.minY);
    const availW = Math.max(120, this.viewportWidth - paddingPx * 2);
    const availH = Math.max(120, this.viewportHeight - paddingPx * 2);

    const zoom = Camera.clampZoom(Math.min(maxZoom, availW / contentW, availH / contentH));
    const centerX = (contentBBox.minX + contentBBox.maxX) * 0.5;
    const centerY = (contentBBox.minY + contentBBox.maxY) * 0.5;

    return {
      zoom,
      x: this.viewportWidth * 0.5 - centerX * zoom,
      y: this.viewportHeight * 0.5 - centerY * zoom,
    };
  }

  public computeCenterOnPoint(wx: number, wy: number, targetZoom = this.zoom): CameraState {
    const z = Camera.clampZoom(targetZoom);
    return {
      zoom: z,
      x: this.viewportWidth * 0.5 - wx * z,
      y: this.viewportHeight * 0.5 - wy * z,
    };
  }

  /**
   * Align a world coordinate to the nearest physical device pixel center (+0.5px)
   * for crisp 1px lines on both standard and Retina displays.
   */
  public alignStroke(screenCoord: number): number {
    return (Math.round(screenCoord * this.dpr) + 0.5) / this.dpr;
  }
}
