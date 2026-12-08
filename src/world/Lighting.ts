import { hasLineOfSight, raycastDistance } from '../engine/Physics';
import type {
  Building,
  HazardZone,
  PlagueHeart,
  Segment,
  StreetLamp,
  Vec2,
} from '../types/game';

export class Lighting {
  private lightCanvas: HTMLCanvasElement;
  private lightCtx: CanvasRenderingContext2D;

  constructor() {
    this.lightCanvas = document.createElement('canvas');
    const ctx = this.lightCanvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not initialize 2D context for lighting');
    }
    this.lightCtx = ctx;
  }

  public ensureSize(width: number, height: number): void {
    if (this.lightCanvas.width !== width || this.lightCanvas.height !== height) {
      this.lightCanvas.width = Math.max(1, width);
      this.lightCanvas.height = Math.max(1, height);
    }
  }

  /**
   * Computes atmospheric darkness alpha from time of day (0..1).
   * Starts at moody dusk (~0.66) so the flashlight shines without obscuring navigation.
   */
  public getAmbientDarkness(dayTime: number): number {
    // 0.0 = midnight, 0.25 = dawn, 0.5 = noon, 0.75 = dusk
    const wave = Math.cos(dayTime * Math.PI * 2); // +1 at midnight, -1 at noon
    return 0.48 + (wave + 1) * 0.19; // ranges 0.48 (day/overcast) .. 0.86 (night)
  }

  public isPointVisibleToPlayer(
    playerPos: Vec2,
    targetPos: Vec2,
    segments: Segment[],
    maxRange = 640,
  ): boolean {
    const dx = targetPos.x - playerPos.x;
    const dy = targetPos.y - playerPos.y;
    const d = Math.hypot(dx, dy);
    if (d > maxRange) return false;
    if (d < 46) return true;
    return hasLineOfSight(playerPos, targetPos, segments);
  }

  public render(
    mainCtx: CanvasRenderingContext2D,
    camX: number,
    camY: number,
    viewW: number,
    viewH: number,
    playerPos: Vec2,
    playerAngle: number,
    flashlightOn: boolean,
    segments: Segment[],
    streetLamps: StreetLamp[],
    hazards: HazardZone[],
    plagueHearts: PlagueHeart[],
    buildings: Building[],
    dayTime: number,
    timeSeconds: number,
  ): void {
    this.ensureSize(viewW, viewH);
    const lctx = this.lightCtx;
    const darkness = this.getAmbientDarkness(dayTime);

    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, viewW, viewH);
    lctx.fillStyle = `rgba(6, 10, 16, ${darkness.toFixed(3)})`;
    lctx.fillRect(0, 0, viewW, viewH);

    // Filter segments near player for fast raycasting
    const nearSegments: Segment[] = [];
    const cullR = 520;
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      if (
        (Math.abs(s.x1 - playerPos.x) < cullR && Math.abs(s.y1 - playerPos.y) < cullR) ||
        (Math.abs(s.x2 - playerPos.x) < cullR && Math.abs(s.y2 - playerPos.y) < cullR)
      ) {
        nearSegments.push(s);
      }
    }

    // Punch light holes with destination-out
    lctx.globalCompositeOperation = 'destination-out';

    const px = playerPos.x - camX;
    const py = playerPos.y - camY;

    // 1. Personal awareness halo (360 deg clipped by walls)
    const haloRays = 54;
    const haloDist = 135;
    lctx.save();
    lctx.beginPath();
    for (let i = 0; i <= haloRays; i++) {
      const a = (i / haloRays) * Math.PI * 2;
      const distHit = raycastDistance(playerPos, a, haloDist, nearSegments);
      const rx = px + Math.cos(a) * distHit;
      const ry = py + Math.sin(a) * distHit;
      if (i === 0) lctx.moveTo(rx, ry);
      else lctx.lineTo(rx, ry);
    }
    lctx.closePath();
    const haloGrad = lctx.createRadialGradient(px, py, 14, px, py, haloDist);
    haloGrad.addColorStop(0, 'rgba(255,255,255,0.92)');
    haloGrad.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    haloGrad.addColorStop(1, 'rgba(255,255,255,0)');
    lctx.fillStyle = haloGrad;
    lctx.fill();
    lctx.restore();

    // 2. Flashlight directional cone
    if (flashlightOn) {
      const fov = 0.94; // ~54 degrees
      const coneRange = 470;
      const rays = 64;
      const startA = playerAngle - fov * 0.5;

      lctx.save();
      lctx.beginPath();
      lctx.moveTo(px, py);
      for (let i = 0; i <= rays; i++) {
        const a = startA + (i / rays) * fov;
        const distHit = raycastDistance(playerPos, a, coneRange, nearSegments);
        const rx = px + Math.cos(a) * distHit;
        const ry = py + Math.sin(a) * distHit;
        lctx.lineTo(rx, ry);
      }
      lctx.closePath();
      const coneGrad = lctx.createRadialGradient(px, py, 12, px, py, coneRange);
      coneGrad.addColorStop(0, 'rgba(255,255,255,1)');
      coneGrad.addColorStop(0.65, 'rgba(255,255,255,0.88)');
      coneGrad.addColorStop(1, 'rgba(255,255,255,0)');
      lctx.fillStyle = coneGrad;
      lctx.fill();
      lctx.restore();
    }

    // 3. Streetlamps + Home Base safe glow
    for (const lamp of streetLamps) {
      const sx = lamp.pos.x - camX;
      const sy = lamp.pos.y - camY;
      if (sx < -lamp.radius || sy < -lamp.radius || sx > viewW + lamp.radius || sy > viewH + lamp.radius) {
        continue;
      }
      const flicker =
        lamp.flickerOffset > 0
          ? 0.92 + 0.08 * Math.sin(timeSeconds * 7.5 + lamp.flickerOffset * 10)
          : 1;
      const r = lamp.radius * flicker;
      const g = lctx.createRadialGradient(sx, sy, 8, sx, sy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.88)');
      g.addColorStop(0.55, 'rgba(255,255,255,0.45)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(sx, sy, r, 0, Math.PI * 2);
      lctx.fill();
    }

    // 4. Fire hazard glows
    for (const h of hazards) {
      if (h.kind !== 'fire') continue;
      const sx = h.pos.x - camX;
      const sy = h.pos.y - camY;
      const r = h.radius * 2.1;
      const g = lctx.createRadialGradient(sx, sy, 6, sx, sy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.95)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(sx, sy, r, 0, Math.PI * 2);
      lctx.fill();
    }

    // 5. Plague Heart crimson pulse inside Old Mill (only if player is near/inside)
    for (const ph of plagueHearts) {
      if (ph.destroyed) continue;
      const b = buildings.find((bld) => bld.id === ph.buildingId);
      if (b && b.roofAlpha > 0.7) continue;
      const sx = ph.pos.x - camX;
      const sy = ph.pos.y - camY;
      const pulse = 135 + Math.sin(ph.pulsePhase) * 24;
      const g = lctx.createRadialGradient(sx, sy, 8, sx, sy, pulse);
      g.addColorStop(0, 'rgba(255,255,255,0.85)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      lctx.fillStyle = g;
      lctx.beginPath();
      lctx.arc(sx, sy, pulse, 0, Math.PI * 2);
      lctx.fill();
    }

    // Composite darkness mask onto main canvas
    mainCtx.drawImage(this.lightCanvas, 0, 0);

    // Subtle warm tint on flashlight beam & streetlamps
    if (flashlightOn) {
      mainCtx.save();
      mainCtx.globalCompositeOperation = 'screen';
      const grad = mainCtx.createRadialGradient(px, py, 10, px, py, 390);
      grad.addColorStop(0, 'rgba(255, 224, 160, 0.10)');
      grad.addColorStop(1, 'rgba(255, 224, 160, 0)');
      mainCtx.fillStyle = grad;
      mainCtx.beginPath();
      mainCtx.moveTo(px, py);
      mainCtx.arc(px, py, 390, playerAngle - 0.44, playerAngle + 0.44);
      mainCtx.closePath();
      mainCtx.fill();
      mainCtx.restore();
    }

    for (const lamp of streetLamps) {
      const sx = lamp.pos.x - camX;
      const sy = lamp.pos.y - camY;
      if (sx < -lamp.radius || sy < -lamp.radius || sx > viewW + lamp.radius || sy > viewH + lamp.radius) {
        continue;
      }
      mainCtx.save();
      mainCtx.globalCompositeOperation = 'screen';
      const g = mainCtx.createRadialGradient(sx, sy, 4, sx, sy, lamp.radius * 0.72);
      g.addColorStop(0, lamp.color);
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      mainCtx.fillStyle = g;
      mainCtx.beginPath();
      mainCtx.arc(sx, sy, lamp.radius * 0.72, 0, Math.PI * 2);
      mainCtx.fill();
      mainCtx.restore();
    }
  }
}
