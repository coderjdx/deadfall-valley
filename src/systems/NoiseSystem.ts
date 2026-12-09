import { dist, hasLineOfSight } from '../engine/Physics';
import type { NoiseRipple, Segment, Vec2, Zombie } from '../types/game';

export class NoiseSystem {
  private nextId = 1;
  public ripples: NoiseRipple[] = [];
  public playerNoiseLevel = 0; // 0..1 rolling meter for HUD

  public emit(
    pos: Vec2,
    radius: number,
    source: NoiseRipple['source'],
    zombies: Zombie[],
    segments: Segment[],
    nowSeconds: number,
  ): void {
    const isSuppressedGun = source === 'gunfire' && radius <= 200;
    const colorMap: Record<NoiseRipple['source'], string> = {
      player: radius > 300 ? '#f97316' : '#cbd5e1',
      gunfire: isSuppressedGun ? '#38bdf8' : '#ef4444',
      zombie: '#ef4444',
      decoy: '#facc15',
      explosion: '#fb923c',
    };

    this.ripples.push({
      id: this.nextId++,
      pos: { x: pos.x, y: pos.y },
      radius: 10,
      maxRadius: radius,
      alpha: isSuppressedGun ? 0.56 : 0.78,
      color: colorMap[source],
      source,
    });

    if (source === 'player' || source === 'gunfire') {
      const denom = isSuppressedGun ? 900 : source === 'gunfire' ? 540 : 620;
      this.playerNoiseLevel = Math.min(1, Math.max(this.playerNoiseLevel, radius / denom));
    }

    // Alert existing zombies within effective radius (never spawn new zombies on noise)
    for (const z of zombies) {
      if (z.state === 'downed' || z.state === 'executed') continue;
      const d = dist(z.pos, pos);
      if (d > radius) continue;

      const los = hasLineOfSight(pos, z.pos, segments);
      const effectiveRadius = los
        ? radius
        : isSuppressedGun
          ? radius * 0.52
          : source === 'gunfire'
            ? radius * 0.88
            : radius * 0.62;
      if (d > effectiveRadius) continue;

      // Decoys override chasing unless zombie is right on top of player
      if (source === 'decoy') {
        z.alertTarget = { x: pos.x, y: pos.y };
        z.alertTimer = 5.5;
        z.state = 'investigate';
        z.lastHeardTime = nowSeconds;
      } else if (source === 'gunfire') {
        if (d <= effectiveRadius * 0.72) {
          z.alertTarget = { x: pos.x, y: pos.y };
          z.alertTimer = 11.0;
          if (z.state !== 'windup' && z.state !== 'attack' && z.state !== 'staggered') {
            z.state = 'chase';
          }
          z.lastHeardTime = nowSeconds;
        } else if (z.state === 'idle' || z.state === 'wander' || z.state === 'investigate') {
          z.alertTarget = { x: pos.x, y: pos.y };
          z.alertTimer = 11.5;
          z.state = 'investigate';
          z.lastHeardTime = nowSeconds;
        } else if (z.state === 'chase') {
          z.alertTarget = { x: pos.x, y: pos.y };
          z.alertTimer = Math.max(z.alertTimer, 9.5);
          z.lastHeardTime = nowSeconds;
        }
      } else if (z.state === 'idle' || z.state === 'wander' || z.state === 'investigate') {
        z.alertTarget = { x: pos.x, y: pos.y };
        z.alertTimer = 6.5;
        z.state = 'investigate';
        z.lastHeardTime = nowSeconds;
      } else if (z.state === 'chase' && source === 'player' && nowSeconds - z.lastHeardTime > 0.5) {
        z.alertTarget = { x: pos.x, y: pos.y };
        z.lastHeardTime = nowSeconds;
      }
    }
  }

  public update(dt: number): void {
    this.playerNoiseLevel = Math.max(0, this.playerNoiseLevel - dt * 0.65);

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      const speed = Math.max(210, r.maxRadius * 1.9);
      r.radius += speed * dt;
      const t = r.radius / r.maxRadius;
      r.alpha = Math.max(0, (1 - t) * 0.72);
      if (r.radius >= r.maxRadius) {
        this.ripples.splice(i, 1);
      }
    }
  }
}
