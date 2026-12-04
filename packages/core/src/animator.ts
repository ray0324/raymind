import type { CameraState } from './camera';
import type { LayoutNode, NodeId, Point } from './types';

/**
 * Exact cubic-bezier(0.2, 0, 0, 1) ease curve matching standard emphasized ease-out motion spec.
 */
export function cubicBezierEaseOut(t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  // Control points: P0=(0,0), P1=(0.2, 0), P2=(0, 1), P3=(1,1)
  // Solve x(u) = t via 4 Newton-Raphson iterations
  let u = t;
  const cx = 3 * 0.2;
  const bx = 3 * (0 - 0.2) - cx;
  const ax = 1 - cx - bx;

  for (let i = 0; i < 5; i++) {
    const x = ((ax * u + bx) * u + cx) * u - t;
    if (Math.abs(x) < 1e-5) break;
    const dx = (3 * ax * u + 2 * bx) * u + cx;
    if (Math.abs(dx) < 1e-6) break;
    u -= x / dx;
    u = Math.max(0, Math.min(1, u));
  }

  const cy = 0;
  const by = 3 * (1 - 0) - cy;
  const ay = 1 - cy - by;
  return ((ay * u + by) * u + cy) * u;
}

interface NodeAnimTrack {
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

interface CameraAnimTrack {
  from: CameraState;
  to: CameraState;
  startTime: number;
  duration: number;
}

/**
 * Smooth RAF interpolation manager for node reflows (200ms) and camera transitions.
 * Produces zero allocations per frame when idle.
 */
export class Animator {
  private nodeTracks = new Map<NodeId, NodeAnimTrack>();
  private nodeStartTime = 0;
  private nodeDuration = 200;
  private cameraTrack: CameraAnimTrack | null = null;

  public isAnimating(): boolean {
    return this.nodeTracks.size > 0 || this.cameraTrack !== null;
  }

  public startNodeTransition(
    prevPositions: Map<NodeId, Point>,
    nextNodes: Map<NodeId, LayoutNode>,
    duration = 200
  ): void {
    this.nodeTracks.clear();
    // Skip animation on massive trees (>2500 nodes) to preserve instant 60fps responsiveness
    if (nextNodes.size > 2500) return;

    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    this.nodeStartTime = now;
    this.nodeDuration = duration;

    for (const [id, next] of nextNodes) {
      const prev = prevPositions.get(id);
      let fromX = next.x;
      let fromY = next.y;

      if (prev) {
        fromX = prev.x;
        fromY = prev.y;
      } else if (next.parentId) {
        // New or newly expanded node smoothly slides out from its parent
        const parentPrev = prevPositions.get(next.parentId);
        const parentNext = nextNodes.get(next.parentId);
        if (parentPrev) {
          fromX = parentPrev.x;
          fromY = parentPrev.y;
        } else if (parentNext) {
          fromX = parentNext.x;
          fromY = parentNext.y;
        }
      }

      if (Math.abs(fromX - next.x) > 0.5 || Math.abs(fromY - next.y) > 0.5) {
        this.nodeTracks.set(id, { fromX, fromY, toX: next.x, toY: next.y });
      }
    }
  }

  public startCameraTransition(from: CameraState, to: CameraState, duration = 240): void {
    if (
      Math.abs(from.x - to.x) < 0.5 &&
      Math.abs(from.y - to.y) < 0.5 &&
      Math.abs(from.zoom - to.zoom) < 0.001
    ) {
      this.cameraTrack = null;
      return;
    }
    this.cameraTrack = {
      from: { ...from },
      to: { ...to },
      startTime: typeof performance !== 'undefined' ? performance.now() : Date.now(),
      duration,
    };
  }

  public cancelCameraTransition(): void {
    this.cameraTrack = null;
  }

  public cancelAll(): void {
    this.nodeTracks.clear();
    this.cameraTrack = null;
  }

  /**
   * Advances animations at timestamp `now`.
   * Returns whether layout positions changed and/or camera changed.
   */
  public step(
    now: number,
    targetNodes: Map<NodeId, LayoutNode>,
    applyCamera: (state: CameraState) => void
  ): { nodesChanged: boolean; cameraChanged: boolean; interpolatedPos: Map<NodeId, Point> | null } {
    let nodesChanged = false;
    let cameraChanged = false;
    let interpolatedPos: Map<NodeId, Point> | null = null;

    if (this.nodeTracks.size > 0) {
      const elapsed = now - this.nodeStartTime;
      const rawT = Math.min(1, Math.max(0, elapsed / this.nodeDuration));
      const ease = cubicBezierEaseOut(rawT);

      if (rawT >= 1) {
        this.nodeTracks.clear();
        nodesChanged = true;
      } else {
        interpolatedPos = new Map<NodeId, Point>();
        for (const [id, track] of this.nodeTracks) {
          if (!targetNodes.has(id)) continue;
          interpolatedPos.set(id, {
            x: track.fromX + (track.toX - track.fromX) * ease,
            y: track.fromY + (track.toY - track.fromY) * ease,
          });
        }
        nodesChanged = true;
      }
    }

    if (this.cameraTrack) {
      const { from, to, startTime, duration } = this.cameraTrack;
      const rawT = Math.min(1, Math.max(0, (now - startTime) / duration));
      const ease = cubicBezierEaseOut(rawT);
      applyCamera({
        x: from.x + (to.x - from.x) * ease,
        y: from.y + (to.y - from.y) * ease,
        zoom: from.zoom + (to.zoom - from.zoom) * ease,
      });
      cameraChanged = true;
      if (rawT >= 1) {
        this.cameraTrack = null;
      }
    }

    return { nodesChanged, cameraChanged, interpolatedPos };
  }
}
