import type {
  Decal,
  DyingCorpse,
  FloatingText,
  GhostAfterimage,
  ImpactRing,
  MeleeArcEffect,
  Particle,
  Vec2,
  Zombie,
} from '../types/game';

export class ParticleSystem {
  public particles: Particle[] = [];
  public decals: Decal[] = [];
  public floatingTexts: FloatingText[] = [];
  public meleeArcs: MeleeArcEffect[] = [];
  public ghosts: GhostAfterimage[] = [];
  public corpses: DyingCorpse[] = [];
  public impactRings: ImpactRing[] = [];

  public spawnBlood(pos: Vec2, dirAngle: number, count = 8, isPlague = false): void {
    const color = isPlague ? '#b52336' : '#8f1d24';
    for (let i = 0; i < count; i++) {
      const a = dirAngle + (Math.random() - 0.5) * 1.1;
      const spd = 60 + Math.random() * 190;
      const life = 0.24 + Math.random() * 0.28;
      this.particles.push({
        pos: { x: pos.x, y: pos.y },
        vel: { x: Math.cos(a) * spd, y: Math.sin(a) * spd },
        size: 2 + Math.random() * 3.2,
        color,
        alpha: 0.95,
        life,
        maxLife: life,
        drag: 5.5,
      });
    }
    this.addDecal(pos, isPlague ? 'plague' : 'blood', 9 + Math.random() * 10);
  }

  public spawnSparks(pos: Vec2, angle: number, count = 6, color = '#ffd166'): void {
    for (let i = 0; i < count; i++) {
      const a = angle + (Math.random() - 0.5) * 1.4;
      const spd = 90 + Math.random() * 210;
      const life = 0.14 + Math.random() * 0.16;
      this.particles.push({
        pos: { x: pos.x, y: pos.y },
        vel: { x: Math.cos(a) * spd, y: Math.sin(a) * spd },
        size: 1.8 + Math.random() * 2,
        color,
        alpha: 1,
        life,
        maxLife: life,
        drag: 4,
      });
    }
  }

  public spawnDust(pos: Vec2, moveAngle: number, count = 3): void {
    for (let i = 0; i < count; i++) {
      const a = moveAngle + Math.PI + (Math.random() - 0.5) * 1.2;
      const spd = 18 + Math.random() * 44;
      const life = 0.22 + Math.random() * 0.2;
      this.particles.push({
        pos: {
          x: pos.x + (Math.random() - 0.5) * 8,
          y: pos.y + (Math.random() - 0.5) * 8,
        },
        vel: { x: Math.cos(a) * spd, y: Math.sin(a) * spd },
        size: 2.5 + Math.random() * 3,
        color: '#9ca3af',
        alpha: 0.34,
        life,
        maxLife: life,
        drag: 4.5,
      });
    }
  }

  public spawnShellCasing(pos: Vec2, gunAngle: number): void {
    const ejectAngle = gunAngle + Math.PI * 0.5 + (Math.random() - 0.5) * 0.45;
    const spd = 65 + Math.random() * 45;
    const life = 0.48;
    this.particles.push({
      pos: { x: pos.x, y: pos.y },
      vel: { x: Math.cos(ejectAngle) * spd, y: Math.sin(ejectAngle) * spd },
      size: 2.1,
      color: '#eab308',
      alpha: 0.92,
      life,
      maxLife: life,
      drag: 7.5,
    });
  }

  public spawnEmber(pos: Vec2, radius: number, kind: 'fire' | 'toxic' | 'acid'): void {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * radius * 0.85;
    const life = 0.4 + Math.random() * 0.45;
    const color =
      kind === 'fire'
        ? Math.random() < 0.5
          ? '#ff7b29'
          : '#ffd166'
        : kind === 'acid'
          ? Math.random() < 0.5
            ? '#a3e635'
            : '#bef264'
          : '#8ac926';
    this.particles.push({
      pos: { x: pos.x + Math.cos(a) * r, y: pos.y + Math.sin(a) * r },
      vel: { x: (Math.random() - 0.5) * 24, y: -18 - Math.random() * 32 },
      size: kind === 'fire' ? 3 + Math.random() * 4 : 4 + Math.random() * 5,
      color,
      alpha: kind === 'fire' ? 0.85 : kind === 'acid' ? 0.72 : 0.48,
      life,
      maxLife: life,
      drag: 1.5,
    });
  }

  public addDecal(pos: Vec2, kind: Decal['kind'], radius: number): void {
    this.decals.push({
      pos: { x: pos.x + (Math.random() - 0.5) * 10, y: pos.y + (Math.random() - 0.5) * 10 },
      radius,
      kind,
      angle: Math.random() * Math.PI * 2,
      alpha: kind === 'scorch' ? 0.55 : 0.65,
    });
    if (this.decals.length > 180) {
      this.decals.shift();
    }
  }

  public addFloatingText(pos: Vec2, text: string, color = '#f1f5f9'): void {
    this.floatingTexts.push({
      pos: { x: pos.x, y: pos.y - 18 },
      vel: { x: (Math.random() - 0.5) * 14, y: -36 },
      text,
      color,
      life: 1.15,
      maxLife: 1.15,
    });
  }

  public addMeleeArc(
    pos: Vec2,
    angle: number,
    arcRad: number,
    range: number,
    color: string,
    swingDir: number,
    isHeavy: boolean,
  ): void {
    this.meleeArcs.push({
      pos: { x: pos.x, y: pos.y },
      angle,
      arcRad,
      range,
      color,
      swingDir,
      isHeavy,
      life: isHeavy ? 0.2 : 0.15,
      maxLife: isHeavy ? 0.2 : 0.15,
    });
  }

  public addGhost(ghost: GhostAfterimage): void {
    this.ghosts.push(ghost);
  }

  public addDyingCorpse(z: Zombie, hitAngle: number): void {
    const spd = 95 + Math.random() * 50;
    this.corpses.push({
      pos: { x: z.pos.x, y: z.pos.y },
      vel: { x: Math.cos(hitAngle) * spd, y: Math.sin(hitAngle) * spd },
      angle: z.angle,
      spin: (Math.random() < 0.5 ? -1 : 1) * (2.6 + Math.random() * 2.2),
      type: z.type,
      variant: z.variant,
      life: 0.48,
      maxLife: 0.48,
    });
  }

  public spawnImpactRing(pos: Vec2, maxRadius: number, color: string, lineWidth = 3): void {
    this.impactRings.push({
      pos: { x: pos.x, y: pos.y },
      radius: 6,
      maxRadius,
      color,
      lineWidth,
      life: 0.22,
      maxLife: 0.22,
    });
  }

  public update(dt: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-p.drag * dt);
      p.vel.x *= damp;
      p.vel.y *= damp;
      p.pos.x += p.vel.x * dt;
      p.pos.y += p.vel.y * dt;
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.life -= dt;
      if (ft.life <= 0) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      ft.pos.x += ft.vel.x * dt;
      ft.pos.y += ft.vel.y * dt;
    }

    for (let i = this.meleeArcs.length - 1; i >= 0; i--) {
      this.meleeArcs[i].life -= dt;
      if (this.meleeArcs[i].life <= 0) {
        this.meleeArcs.splice(i, 1);
      }
    }

    for (let i = this.ghosts.length - 1; i >= 0; i--) {
      this.ghosts[i].life -= dt;
      if (this.ghosts[i].life <= 0) {
        this.ghosts.splice(i, 1);
      }
    }

    for (let i = this.corpses.length - 1; i >= 0; i--) {
      const c = this.corpses[i];
      c.life -= dt;
      if (c.life <= 0) {
        this.corpses.splice(i, 1);
        continue;
      }
      const damp = Math.exp(-7.5 * dt);
      c.vel.x *= damp;
      c.vel.y *= damp;
      c.pos.x += c.vel.x * dt;
      c.pos.y += c.vel.y * dt;
      c.angle += c.spin * dt * (c.life / c.maxLife);
    }

    for (let i = this.impactRings.length - 1; i >= 0; i--) {
      const r = this.impactRings[i];
      r.life -= dt;
      if (r.life <= 0) {
        this.impactRings.splice(i, 1);
        continue;
      }
      const prog = 1 - r.life / r.maxLife;
      r.radius = 6 + (r.maxRadius - 6) * (1 - Math.pow(1 - prog, 2));
    }
  }
}
