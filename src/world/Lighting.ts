import { angleDiff, hasLineOfSight, raycastDistance } from '../engine/Physics';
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

  private smoothstep(edge0: number, edge1: number, x: number): number {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  /**
   * Returns normalized daylight factor: 0.0 = full night, 1.0 = full midday sun.
   * Timeline: 0.00-0.22 Night, 0.22-0.36 Dawn, 0.36-0.68 Day, 0.68-0.84 Dusk, 0.84-1.00 Night.
   */
  public getDaylightFactor(dayTime: number): number {
    const t = ((dayTime % 1) + 1) % 1;
    if (t < 0.22 || t >= 0.84) return 0;
    if (t < 0.36) return this.smoothstep(0.22, 0.36, t);
    if (t < 0.68) return 1;
    return 1 - this.smoothstep(0.68, 0.84, t);
  }

  /**
   * Computes atmospheric darkness alpha from time of day (0..1).
   * Bright clear daylight (0.06) vs deep pitch night (0.94).
   */
  public getAmbientDarkness(dayTime: number): number {
    const daylight = this.getDaylightFactor(dayTime);
    return 0.94 - daylight * 0.88;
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

  public isPointVisibleWithLighting(
    playerPos: Vec2,
    playerAngle: number,
    flashlightOn: boolean,
    dayTime: number,
    targetPos: Vec2,
    segments: Segment[],
    streetLamps: StreetLamp[],
    hazards: HazardZone[],
  ): boolean {
    const daylight = this.getDaylightFactor(dayTime);
    const baseRange = 125 + daylight * 555; // 680px in daylight, 125px at night
    const dx = targetPos.x - playerPos.x;
    const dy = targetPos.y - playerPos.y;
    const d = Math.hypot(dx, dy);

    if (d < 46) return true;

    let effectiveRange = baseRange;
    if (flashlightOn) {
      const targetAngle = Math.atan2(dy, dx);
      if (Math.abs(angleDiff(playerAngle, targetAngle)) <= 0.52) {
        effectiveRange = Math.max(effectiveRange, 470);
      }
    }

    if (d <= 540 && daylight < 0.75) {
      const lampStrength = Math.max(0, Math.min(1, 1 - daylight * 1.45));
      let litExternally = false;

      if (lampStrength > 0.2) {
        for (let i = 0; i < streetLamps.length; i++) {
          const lamp = streetLamps[i];
          const lx = targetPos.x - lamp.pos.x;
          const ly = targetPos.y - lamp.pos.y;
          const lr = lamp.radius * 0.9;
          if (lx * lx + ly * ly <= lr * lr) {
            litExternally = true;
            break;
          }
        }
      }

      if (!litExternally) {
        for (let i = 0; i < hazards.length; i++) {
          const h = hazards[i];
          if (h.kind !== 'fire') continue;
          const hx = targetPos.x - h.pos.x;
          const hy = targetPos.y - h.pos.y;
          const hr = h.radius * 2.1;
          if (hx * hx + hy * hy <= hr * hr) {
            litExternally = true;
            break;
          }
        }
      }

      if (litExternally) {
        effectiveRange = Math.max(effectiveRange, 540);
      }
    }

    if (d > effectiveRange) return false;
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
    const daylight = this.getDaylightFactor(dayTime);
    const twilight = 4 * daylight * (1 - daylight); // peaks at 1.0 during dawn & dusk
    const darkness = this.getAmbientDarkness(dayTime);
    const lampStrength = Math.max(0, Math.min(1, 1 - daylight * 1.45));

    // Blend ambient shadow color smoothly: midnight navy -> twilight dusk -> subtle daytime shade
    const nightWeight = Math.max(0, 1 - daylight - twilight * 0.5);
    const rTint = Math.round(nightWeight * 3 + twilight * 26 + daylight * 12);
    const gTint = Math.round(nightWeight * 6 + twilight * 16 + daylight * 18);
    const bTint = Math.round(nightWeight * 14 + twilight * 20 + daylight * 28);

    lctx.globalCompositeOperation = 'source-over';
    lctx.clearRect(0, 0, viewW, viewH);
    lctx.fillStyle = `rgba(${rTint}, ${gTint}, ${bTint}, ${darkness.toFixed(3)})`;
    lctx.fillRect(0, 0, viewW, viewH);

    // Filter segments near player for fast raycasting
    const haloDist = 92 + daylight * 428; // 92px tight night halo -> 520px open daylight vision
    const nearSegments: Segment[] = [];
    const cullR = Math.max(540, haloDist + 40);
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
    const haloRays = 60;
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
    haloGrad.addColorStop(0, 'rgba(255,255,255,0.96)');
    haloGrad.addColorStop(0.6, 'rgba(255,255,255,0.65)');
    haloGrad.addColorStop(1, 'rgba(255,255,255,0)');
    lctx.fillStyle = haloGrad;
    lctx.fill();
    lctx.restore();

    // 2. Flashlight directional cone (dramatically extends nighttime reach)
    if (flashlightOn) {
      const fov = 0.96; // ~55 degrees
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
      coneGrad.addColorStop(0.68, 'rgba(255,255,255,0.9)');
      coneGrad.addColorStop(1, 'rgba(255,255,255,0)');
      lctx.fillStyle = coneGrad;
      lctx.fill();
      lctx.restore();
    }

    // 3. Streetlamps + Home Base safe glow (active during dusk/night)
    if (lampStrength > 0.02) {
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
        g.addColorStop(0, `rgba(255,255,255,${(0.9 * lampStrength).toFixed(3)})`);
        g.addColorStop(0.55, `rgba(255,255,255,${(0.48 * lampStrength).toFixed(3)})`);
        g.addColorStop(1, 'rgba(255,255,255,0)');
        lctx.fillStyle = g;
        lctx.beginPath();
        lctx.arc(sx, sy, r, 0, Math.PI * 2);
        lctx.fill();
      }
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

    // 5. Plague Heart crimson pulse inside buildings (when roof is faded/nearby)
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

    // Sunlit daytime warmth & golden-hour dawn/dusk atmospheric wash
    if (daylight > 0.25) {
      mainCtx.save();
      mainCtx.globalCompositeOperation = 'screen';
      mainCtx.fillStyle = `rgba(255, 246, 218, ${(daylight * 0.085).toFixed(3)})`;
      mainCtx.fillRect(0, 0, viewW, viewH);
      mainCtx.restore();
    }

    if (twilight > 0.05) {
      mainCtx.save();
      mainCtx.globalCompositeOperation = 'screen';
      mainCtx.fillStyle = `rgba(245, 140, 62, ${(twilight * 0.11).toFixed(3)})`;
      mainCtx.fillRect(0, 0, viewW, viewH);
      mainCtx.restore();
    }

    // Warm tint on flashlight beam (strong at night/dusk, subtle during bright day)
    if (flashlightOn) {
      const beamAlpha = 0.025 + (1 - daylight) * 0.125;
      mainCtx.save();
      mainCtx.globalCompositeOperation = 'screen';
      const grad = mainCtx.createRadialGradient(px, py, 10, px, py, 410);
      grad.addColorStop(0, `rgba(255, 224, 160, ${beamAlpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255, 224, 160, 0)');
      mainCtx.fillStyle = grad;
      mainCtx.beginPath();
      mainCtx.moveTo(px, py);
      mainCtx.arc(px, py, 410, playerAngle - 0.46, playerAngle + 0.46);
      mainCtx.closePath();
      mainCtx.fill();
      mainCtx.restore();
    }

    if (lampStrength > 0.02) {
      for (const lamp of streetLamps) {
        const sx = lamp.pos.x - camX;
        const sy = lamp.pos.y - camY;
        if (sx < -lamp.radius || sy < -lamp.radius || sx > viewW + lamp.radius || sy > viewH + lamp.radius) {
          continue;
        }
        mainCtx.save();
        mainCtx.globalCompositeOperation = 'screen';
        mainCtx.globalAlpha = lampStrength;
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
}
