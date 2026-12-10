import type { SoundEngine } from '../audio/SoundEngine';
import type { Camera } from '../engine/Camera';
import {
  angleDiff,
  dist,
  hasLineOfSight,
  pointInRect,
  resolveCircleCircle,
  resolveCircleRect,
} from '../engine/Physics';
import type {
  Building,
  BushProp,
  Door,
  NPCSurvivor,
  PlagueHeart,
  Rect,
  Segment,
  Survivor,
  Vec2,
  Zombie,
  ZombieType,
} from '../types/game';
import { isPointInWater, resolveWaterAndRockCollisions, type WorldData } from '../world/TileMap';
import type { CombatSystem } from './CombatSystem';
import {
  applyNpcDamage,
  applyPlayerDamage,
  interruptNpcBandage,
  interruptPlayerBandage,
} from './CombatSystem';
import type { NoiseSystem } from './NoiseSystem';
import type { ParticleSystem } from './ParticleSystem';

export interface SavedZombie {
  type: ZombieType;
  variant?: number;
  pos: Vec2;
  homePos: Vec2;
  angle: number;
  hp: number;
  maxHp: number;
  isPlagueGuard: boolean;
  downed: boolean;
  hordeId?: string;
}

export function isInPlayerView(pos: Vec2, camera: Camera, margin = 120): boolean {
  return (
    pos.x >= camera.renderX - margin &&
    pos.x <= camera.renderX + camera.width + margin &&
    pos.y >= camera.renderY - margin &&
    pos.y <= camera.renderY + camera.height + margin
  );
}

interface AreaZone {
  id: string;
  center: Vec2;
  radius: number;
  baseCount: number;
  specials: ZombieType[];
}

const AREA_ZONES: AreaZone[] = [
  // NW Pinewood Forest & Cedar Ridge
  { id: 'zone_trapper_cabin', center: { x: 1320, y: 860 }, radius: 240, baseCount: 4, specials: ['walker'] },
  { id: 'zone_pinecrest_lodge', center: { x: 1960, y: 1680 }, radius: 260, baseCount: 5, specials: ['stalker', 'spitter'] },
  { id: 'zone_timberline_lookout', center: { x: 2560, y: 780 }, radius: 250, baseCount: 4, specials: ['screamer', 'stalker'] },
  { id: 'zone_cedar_store', center: { x: 3620, y: 1080 }, radius: 260, baseCount: 5, specials: ['bloater', 'cinder'] },
  { id: 'zone_bridgehead_n', center: { x: 4280, y: 1260 }, radius: 240, baseCount: 5, specials: ['spitter', 'feral'] },
  // West-Central Oakwood Suburbs
  { id: 'zone_valley_mart', center: { x: 820, y: 2420 }, radius: 260, baseCount: 5, specials: ['screamer'] },
  { id: 'zone_elm_st', center: { x: 1520, y: 2740 }, radius: 250, baseCount: 5, specials: ['walker', 'spitter'] },
  { id: 'zone_oakwood_clinic', center: { x: 2560, y: 2460 }, radius: 260, baseCount: 5, specials: ['plague', 'bloater'] },
  { id: 'zone_brenner_hw', center: { x: 1840, y: 3880 }, radius: 250, baseCount: 5, specials: ['cinder', 'screamer'] },
  { id: 'zone_maple_culdesac', center: { x: 2770, y: 3880 }, radius: 270, baseCount: 6, specials: ['feral', 'plague'] },
  { id: 'zone_westgate_pd', center: { x: 3740, y: 3360 }, radius: 260, baseCount: 6, specials: ['spitter', 'cinder'] },
  // SW Miller Farmland & Silos
  { id: 'zone_miller_house', center: { x: 1580, y: 4820 }, radius: 260, baseCount: 5, specials: ['walker', 'screamer'] },
  { id: 'zone_redcrest_barn', center: { x: 2480, y: 5560 }, radius: 280, baseCount: 6, specials: ['juggernaut', 'plague'] },
  { id: 'zone_tractor_shed', center: { x: 1120, y: 6260 }, radius: 250, baseCount: 5, specials: ['bloater', 'stalker'] },
  { id: 'zone_route9_diner', center: { x: 3020, y: 5620 }, radius: 260, baseCount: 5, specials: ['spitter', 'cinder'] },
  { id: 'zone_stjude_chapel', center: { x: 3680, y: 5880 }, radius: 260, baseCount: 5, specials: ['plague', 'feral'] },
  // NE Industrial Rail Yard & Old Mill
  { id: 'zone_lumber_mill', center: { x: 5860, y: 1320 }, radius: 270, baseCount: 6, specials: ['stalker', 'screamer'] },
  { id: 'zone_freight_depot', center: { x: 6920, y: 1120 }, radius: 280, baseCount: 6, specials: ['cinder', 'bloater'] },
  { id: 'zone_guard_post', center: { x: 6760, y: 2040 }, radius: 260, baseCount: 5, specials: ['feral', 'spitter'] },
  { id: 'zone_ironworks_foundry', center: { x: 8140, y: 1420 }, radius: 290, baseCount: 7, specials: ['juggernaut', 'plague', 'cinder'] },
  { id: 'zone_repair_hangar', center: { x: 8620, y: 2880 }, radius: 270, baseCount: 6, specials: ['feral', 'stalker'] },
  // South-Central Flooded Marsh
  { id: 'zone_marsh_triage', center: { x: 6360, y: 3560 }, radius: 250, baseCount: 5, specials: ['spitter', 'bloater'] },
  { id: 'zone_stilt_shack', center: { x: 5440, y: 4220 }, radius: 250, baseCount: 5, specials: ['stalker', 'cinder'] },
  { id: 'zone_marsh_cache', center: { x: 6880, y: 5120 }, radius: 260, baseCount: 5, specials: ['plague', 'spitter'] },
  // SE Military Quarantine & Southport Harbor
  { id: 'zone_fob_alpha', center: { x: 7580, y: 3960 }, radius: 270, baseCount: 6, specials: ['feral', 'cinder'] },
  { id: 'zone_containment_lab', center: { x: 7660, y: 5760 }, radius: 290, baseCount: 7, specials: ['juggernaut', 'plague', 'spitter'] },
  { id: 'zone_southport_armory', center: { x: 8880, y: 5580 }, radius: 280, baseCount: 6, specials: ['feral', 'cinder'] },
  { id: 'zone_harbor_approach', center: { x: 8220, y: 6520 }, radius: 270, baseCount: 6, specials: ['stalker', 'spitter', 'plague'] },
];

export class ZombieAI {
  private nextId = 1;
  public zombies: Zombie[] = [];
  private spawnedZones = new Set<string>();
  private hordeRoutes: Record<string, { waypoints: Vec2[]; idx: number }> = {};
  private nextHordeId = 1;

  public spawnInitialPopulation(startSpawn: Vec2): void {
    this.zombies = [];
    this.spawnedZones.clear();
    this.hordeRoutes = {};
    this.nextHordeId = 1;

    // Plague Heart guards + sparse outer forest scouts (>680px from startSpawn)
    const spawns: Array<{ x: number; y: number; type: ZombieType; guard?: boolean }> = [
      { x: 1220, y: 980, type: 'walker' },
      { x: 1080, y: 1260, type: 'walker' },
      { x: 1390, y: 1120, type: 'walker' },

      // Maple Residence Plague Heart Guards (Oakwood Suburbs)
      { x: 2640, y: 3870, type: 'plague', guard: true },
      { x: 2880, y: 3870, type: 'plague', guard: true },
      { x: 3010, y: 3660, type: 'plague', guard: true },

      // Redcrest Barn Plague Heart Guards (Miller Farmland)
      { x: 2380, y: 5470, type: 'plague', guard: true },
      { x: 2580, y: 5470, type: 'plague', guard: true },
      { x: 2790, y: 5300, type: 'plague', guard: true },

      // Ironworks Foundry Plague Heart Guards (Industrial)
      { x: 7980, y: 1400, type: 'plague', guard: true },
      { x: 8260, y: 1400, type: 'plague', guard: true },
      { x: 7790, y: 1140, type: 'plague', guard: true },

      // Bio-Containment Lab Plague Heart Guards (Quarantine)
      { x: 7580, y: 5680, type: 'plague', guard: true },
      { x: 7740, y: 5680, type: 'plague', guard: true },
      { x: 7940, y: 5480, type: 'plague', guard: true },
    ];

    for (const s of spawns) {
      if (dist(s, startSpawn) < 680) continue;
      this.zombies.push(this.createZombie(s.x, s.y, s.type, Boolean(s.guard)));
    }

    // Seed 6 initial roaming hordes patrolling roads & open corridors across the 9600x7200 valley
    this.seedHordePack(
      [
        { x: 1480, y: 1240 },
        { x: 2780, y: 1120 },
        { x: 2780, y: 1960 },
        { x: 1480, y: 1960 },
      ],
      ['walker', 'walker', 'walker', 'plague', 'cinder'],
    );
    this.seedHordePack(
      [
        { x: 1180, y: 3040 },
        { x: 2980, y: 3120 },
        { x: 3960, y: 3340 },
        { x: 2420, y: 3260 },
      ],
      ['walker', 'walker', 'walker', 'stalker', 'spitter'],
    );
    this.seedHordePack(
      [
        { x: 1860, y: 5520 },
        { x: 3420, y: 5580 },
        { x: 3420, y: 4920 },
        { x: 1860, y: 4920 },
      ],
      ['walker', 'walker', 'walker', 'plague', 'juggernaut'],
    );
    this.seedHordePack(
      [
        { x: 6180, y: 1460 },
        { x: 7560, y: 1480 },
        { x: 7560, y: 2340 },
        { x: 6180, y: 2340 },
      ],
      ['walker', 'walker', 'feral', 'cinder', 'spitter'],
    );
    this.seedHordePack(
      [
        { x: 5980, y: 3440 },
        { x: 7160, y: 3820 },
        { x: 7160, y: 4620 },
        { x: 5980, y: 3920 },
      ],
      ['walker', 'walker', 'walker', 'stalker', 'bloater'],
    );
    this.seedHordePack(
      [
        { x: 7980, y: 4920 },
        { x: 8620, y: 5760 },
        { x: 8160, y: 6120 },
        { x: 7920, y: 5360 },
      ],
      ['walker', 'walker', 'plague', 'feral', 'juggernaut'],
    );
  }

  private seedHordePack(waypoints: Vec2[], memberTypes: ZombieType[]): void {
    const hordeId = `horde_${this.nextHordeId++}`;
    this.hordeRoutes[hordeId] = { waypoints: waypoints.map((p) => ({ ...p })), idx: 1 % waypoints.length };
    const origin = waypoints[0];
    memberTypes.forEach((type, i) => {
      const ang = (i / Math.max(1, memberTypes.length)) * Math.PI * 2;
      const rad = i === 0 ? 0 : 28 + (i % 2) * 14;
      const z = this.createZombie(origin.x + Math.cos(ang) * rad, origin.y + Math.sin(ang) * rad, type, false);
      z.hordeId = hordeId;
      z.state = 'wander';
      this.zombies.push(z);
    });
  }

  public exportSpawnedZones(): string[] {
    return Array.from(this.spawnedZones);
  }

  public restoreSpawnedZones(zones?: string[]): void {
    this.spawnedZones.clear();
    if (Array.isArray(zones)) {
      for (const id of zones) {
        if (typeof id === 'string') this.spawnedZones.add(id);
      }
    }
  }

  public exportZombies(): SavedZombie[] {
    const out: SavedZombie[] = [];
    for (const z of this.zombies) {
      if (z.hp <= 0 || z.state === 'executed') continue;
      out.push({
        type: z.type,
        variant: z.variant ?? 0,
        pos: { x: Math.round(z.pos.x * 10) / 10, y: Math.round(z.pos.y * 10) / 10 },
        homePos: { x: Math.round(z.homePos.x), y: Math.round(z.homePos.y) },
        angle: Math.round(z.angle * 1000) / 1000,
        hp: Math.max(1, Math.round(z.hp)),
        maxHp: z.maxHp,
        isPlagueGuard: z.isPlagueGuard,
        downed: z.state === 'downed',
        hordeId: z.hordeId,
      });
    }
    return out;
  }

  public restoreZombies(saved: SavedZombie[]): void {
    this.zombies = [];
    this.nextId = 1;
    for (const s of saved) {
      if (!s || !s.pos || !s.homePos) continue;
      const z = this.createZombie(s.pos.x, s.pos.y, s.type, Boolean(s.isPlagueGuard));
      if (typeof s.variant === 'number') z.variant = s.variant;
      z.maxHp = Math.max(1, s.maxHp || z.maxHp);
      z.hp = Math.max(1, Math.min(z.maxHp, s.hp || z.maxHp));
      z.angle = typeof s.angle === 'number' ? s.angle : z.angle;
      z.homePos = { x: s.homePos.x, y: s.homePos.y };
      z.hordeId = s.hordeId;
      if (z.hordeId && !this.hordeRoutes[z.hordeId]) {
        this.hordeRoutes[z.hordeId] = {
          waypoints: [
            { x: z.homePos.x, y: z.homePos.y },
            { x: Math.max(200, Math.min(9400, z.homePos.x + 560)), y: z.homePos.y },
            {
              x: Math.max(200, Math.min(9400, z.homePos.x + 560)),
              y: Math.max(200, Math.min(7000, z.homePos.y + 480)),
            },
            { x: z.homePos.x, y: Math.max(200, Math.min(7000, z.homePos.y + 480)) },
          ],
          idx: 1,
        };
      }
      if (s.downed) {
        z.state = 'downed';
        z.stateTimer = 4.0;
      } else {
        z.state = 'wander';
      }
      this.zombies.push(z);
    }
  }

  public createZombie(x: number, y: number, type: ZombieType, isPlagueGuard = false): Zombie {
    const stats: Record<ZombieType, { hp: number; speed: number; radius: number }> = {
      walker: { hp: 95, speed: 98 + Math.random() * 16, radius: 13 },
      plague: { hp: 115, speed: 114 + Math.random() * 14, radius: 13 },
      screamer: { hp: 68, speed: 78, radius: 13 },
      bloater: { hp: 85, speed: 72, radius: 16 },
      feral: { hp: 155, speed: 162, radius: 14 },
      juggernaut: { hp: 360, speed: 82, radius: 22 },
      spitter: { hp: 75, speed: 96, radius: 12 },
      stalker: { hp: 82, speed: 175, radius: 11 },
      cinder: { hp: 115, speed: 110, radius: 14 },
    };

    const st = stats[type];
    return {
      id: `z_${this.nextId++}`,
      type,
      variant: type === 'walker' ? Math.floor(Math.random() * 4) : 0,
      state: 'wander',
      pos: { x, y },
      vel: { x: 0, y: 0 },
      angle: Math.random() * Math.PI * 2,
      radius: st.radius,
      hp: st.hp,
      maxHp: st.hp,
      speed: st.speed,
      alertTarget: null,
      alertTimer: 0,
      stateTimer: Math.random() * 2,
      attackCooldown: 0,
      wanderTarget: null,
      hurtFlashTimer: 0,
      homePos: { x, y },
      isPlagueGuard,
      lastHeardTime: -10,
      visibleAlpha: 0,
      walkCycle: Math.random() * Math.PI * 2,
      windupMaxTimer: 0.34,
      attackAnimTimer: 0,
      staggerDir: 0,
      staggerMaxTimer: 0.45,
      isCounterStaggered: false,
      parryStunned: false,
      chargeTimer: 0,
      chargeCooldown: 3.5,
      isChargingWindup: false,
      feralBurstTimer: 0,
      feralBurstCooldown: 1.8,
      ghostTrailTimer: 0,
      attackAnimMaxTimer: 0.24,
      spitCooldown: 2.2,
      cinderExploded: false,
    };
  }

  public spawnPlagueWave(
    center: Vec2,
    count: number,
    camera?: Camera,
    worldW = 4800,
    worldH = 3600,
  ): void {
    const capped = Math.min(6, Math.max(3, count));
    const minOffScreen = camera
      ? Math.max(580, Math.hypot(camera.width, camera.height) * 0.52 + 120)
      : 420;
    for (let i = 0; i < capped; i++) {
      const baseAngle = (i / capped) * Math.PI * 2 + Math.random() * 0.5;
      let sx = center.x + Math.cos(baseAngle) * 140;
      let sy = center.y + Math.sin(baseAngle) * 140;
      if (camera) {
        for (let attempt = 0; attempt < 16; attempt++) {
          const a = baseAngle + attempt * 0.45;
          const r = minOffScreen + Math.random() * 180;
          const cx = Math.max(60, Math.min(worldW - 60, center.x + Math.cos(a) * r));
          const cy = Math.max(60, Math.min(worldH - 60, center.y + Math.sin(a) * r));
          if (!isInPlayerView({ x: cx, y: cy }, camera, 120)) {
            sx = cx;
            sy = cy;
            break;
          }
        }
        if (isInPlayerView({ x: sx, y: sy }, camera, 120)) continue;
      }
      const type: ZombieType =
        i === 0 && capped >= 5 ? (Math.random() < 0.5 ? 'cinder' : 'spitter') : 'plague';
      const z = this.createZombie(sx, sy, type, true);
      z.state = 'chase';
      z.alertTarget = { x: center.x, y: center.y };
      z.alertTimer = 14;
      this.zombies.push(z);
    }
  }

  private findOpenSpawnPos(
    center: Vec2,
    minR: number,
    maxR: number,
    worldW: number,
    worldH: number,
    buildings: Building[],
    walls: Rect[],
    fences: Rect[],
    startSpawn: Vec2,
    preferAngle?: number,
    camera?: Camera,
    world?: WorldData,
  ): Vec2 | null {
    for (let attempt = 0; attempt < 24; attempt++) {
      const a =
        preferAngle !== undefined && attempt < 12
          ? preferAngle + (Math.random() - 0.5) * 2.2
          : Math.random() * Math.PI * 2;
      const r = minR + Math.random() * (maxR - minR);
      const x = Math.max(50, Math.min(worldW - 50, center.x + Math.cos(a) * r));
      const y = Math.max(50, Math.min(worldH - 50, center.y + Math.sin(a) * r));
      const candidate = { x, y };

      if (dist(candidate, startSpawn) < 420) continue;
      if (camera && isInPlayerView(candidate, camera, 125)) continue;
      if (world && isPointInWater(world, x, y, 28)) continue;

      let blocked = false;
      for (const b of buildings) {
        if (
          pointInRect(candidate, {
            x: b.bounds.x - 24,
            y: b.bounds.y - 24,
            w: b.bounds.w + 48,
            h: b.bounds.h + 48,
          })
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      for (const w of walls) {
        if (
          pointInRect(candidate, {
            x: w.x - 18,
            y: w.y - 18,
            w: w.w + 36,
            h: w.h + 36,
          })
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      for (const f of fences) {
        if (
          pointInRect(candidate, {
            x: f.x - 18,
            y: f.y - 18,
            w: f.w + 36,
            h: f.h + 36,
          })
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;

      return candidate;
    }
    return null;
  }

  public updateAreaPreSpawns(
    player: Survivor,
    camera: Camera,
    companionCount: number,
    buildings: Building[],
    walls: Rect[],
    fences: Rect[],
    startSpawn: Vec2,
    worldW: number,
    worldH: number,
    world?: WorldData,
  ): void {
    if (!player.alive) return;
    const aliveZombies = this.zombies.filter((z) => z.hp > 0 && z.state !== 'executed');
    const maxWorldZombies = 130 + companionCount * 10;
    if (aliveZombies.length >= maxWorldZombies) return;

    for (const zone of AREA_ZONES) {
      if (this.spawnedZones.has(zone.id)) continue;
      if (this.zombies.length >= maxWorldZombies) break;
      const d = dist(player.pos, zone.center);
      if (d > 1650) continue;
      if (isInPlayerView(zone.center, camera, 140)) continue;

      const total = Math.min(
        maxWorldZombies - this.zombies.length,
        Math.round(zone.baseCount + Math.min(3, companionCount)),
      );
      if (total <= 0) break;

      let placed = 0;
      for (let i = 0; i < total; i++) {
        const type: ZombieType =
          i < zone.specials.length
            ? zone.specials[i]
            : Math.random() < 0.2
              ? 'plague'
              : 'walker';
        const pos = this.findOpenSpawnPos(
          zone.center,
          25,
          zone.radius,
          worldW,
          worldH,
          buildings,
          walls,
          fences,
          startSpawn,
          undefined,
          camera,
          world,
        );
        if (!pos) continue;
        this.zombies.push(this.createZombie(pos.x, pos.y, type, false));
        placed += 1;
      }

      if (placed > 0) {
        this.spawnedZones.add(zone.id);
      }
    }

    // Keep up to 3 active roaming hordes off-screen across the valley
    const activeHordes = new Set(
      aliveZombies.map((z) => z.hordeId).filter((id): id is string => Boolean(id)),
    );
    if (activeHordes.size < 3 && this.zombies.length <= maxWorldZombies - 6) {
      const anchor = this.findOpenSpawnPos(
        player.pos,
        Math.max(880, Math.hypot(camera.width, camera.height) * 0.56 + 140),
        1520,
        worldW,
        worldH,
        buildings,
        walls,
        fences,
        startSpawn,
        undefined,
        camera,
        world,
      );
      if (anchor) {
        const specialPool: ZombieType[] = ['spitter', 'stalker', 'cinder', 'feral'];
        const sp = specialPool[Math.floor(Math.random() * specialPool.length)];
        const dest: Vec2 = {
          x: Math.max(240, Math.min(worldW - 240, anchor.x + (Math.random() - 0.5) * 1100)),
          y: Math.max(240, Math.min(worldH - 240, anchor.y + (Math.random() - 0.5) * 1100)),
        };
        const hordeId = `horde_${this.nextHordeId++}`;
        this.hordeRoutes[hordeId] = { waypoints: [anchor, dest], idx: 1 };
        const pack: ZombieType[] = ['walker', 'walker', 'walker', 'plague', sp];
        for (const t of pack) {
          const p = this.findOpenSpawnPos(
            anchor,
            18,
            78,
            worldW,
            worldH,
            buildings,
            walls,
            fences,
            startSpawn,
            undefined,
            camera,
            world,
          );
          if (!p) continue;
          const z = this.createZombie(p.x, p.y, t, false);
          z.hordeId = hordeId;
          this.zombies.push(z);
        }
      }
    }
  }

  public spawnExtractionWave(
    center: Vec2,
    worldW: number,
    worldH: number,
    waveIndex: number,
    companionCount = 0,
    camera?: Camera,
    world?: WorldData,
  ): void {
    const count = 4 + Math.min(3, Math.floor(waveIndex * 0.6)) + Math.min(3, companionCount);
    const minR = camera
      ? Math.max(660, Math.hypot(camera.width, camera.height) * 0.55 + 140)
      : 540;
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0.5;
      // Approach from West/NW/North open Quarantine approaches toward Southport Helipad, strictly off-screen & dry land
      let sx = center.x;
      let sy = center.y;
      let valid = false;
      for (let attempt = 0; attempt < 24; attempt++) {
        const a = Math.PI * (0.86 + t * 0.62) + (Math.random() - 0.5) * 0.28 + attempt * 0.14;
        const r = minR + Math.random() * 180;
        sx = Math.max(80, Math.min(worldW - 80, center.x + Math.cos(a) * r));
        sy = Math.max(80, Math.min(worldH - 80, center.y + Math.sin(a) * r));
        if (world && isPointInWater(world, sx, sy, 30)) continue;
        if (
          world &&
          world.buildings.some((b) =>
            pointInRect({ x: sx, y: sy }, {
              x: b.bounds.x - 28,
              y: b.bounds.y - 28,
              w: b.bounds.w + 56,
              h: b.bounds.h + 56,
            }),
          )
        ) {
          continue;
        }
        if (!camera || !isInPlayerView({ x: sx, y: sy }, camera, 120)) {
          valid = true;
          break;
        }
      }
      if (!valid) continue;

      let type: ZombieType = 'walker';
      if (waveIndex === 3 && i === 0) {
        type = 'juggernaut';
      } else if (waveIndex === 6 && (i === 0 || i === 1)) {
        type = 'juggernaut';
      } else if ((waveIndex === 1 || waveIndex === 4) && i === 0) {
        type = 'feral';
      } else if ((waveIndex === 2 || waveIndex === 5) && i === 1) {
        type = 'cinder';
      } else if (i === count - 1) {
        type = waveIndex % 2 === 0 ? 'spitter' : 'stalker';
      } else if (i % 2 === 1) {
        type = 'plague';
      }

      const z = this.createZombie(sx, sy, type, false);
      z.state = 'chase';
      z.alertTarget = { x: center.x, y: center.y };
      z.alertTimer = 28;
      this.zombies.push(z);
    }
  }

  private isPlayerInBush(player: Survivor, bushes: BushProp[]): boolean {
    if (!player.isCrouching) return false;
    for (const b of bushes) {
      if (dist(player.pos, b.pos) <= b.radius) return true;
    }
    return false;
  }

  public update(
    dt: number,
    player: Survivor,
    walls: Rect[],
    fences: Rect[],
    doors: Door[],
    bushes: BushProp[],
    plagueHearts: PlagueHeart[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    combat: CombatSystem,
    worldW: number,
    worldH: number,
    nowSeconds: number,
    solidSegments: Segment[] = segments,
    world?: WorldData,
    playerInSmoke = false,
    onBleedKill?: (z: Zombie) => void,
    npcs: NPCSurvivor[] = [],
    onNpcKilled?: (npc: NPCSurvivor) => void,
  ): void {
    const playerHiddenInBush = this.isPlayerInBush(player, bushes);
    const recruitedAllies = npcs.filter(
      (n) => n.alive && !n.controlledByPlayer && n.faction === 'community' && n.recruited,
    );

    // Cleanup dead zombies (trigger Cinder blast if killed outside CombatSystem)
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      const dead = this.zombies[i];
      if (dead.hp <= 0) {
        if (dead.type === 'cinder' && !dead.cinderExploded) {
          combat.triggerCinderExplosion(
            dead,
            player,
            this.zombies,
            segments,
            noise,
            particles,
            sound,
            camera,
            nowSeconds,
            recruitedAllies,
            onNpcKilled,
          );
        }
        this.zombies.splice(i, 1);
      }
    }

    // Advance roaming horde patrol routes smoothly
    for (const [hordeId, route] of Object.entries(this.hordeRoutes)) {
      const members = this.zombies.filter((z) => z.hordeId === hordeId && (z.state === 'idle' || z.state === 'wander'));
      if (members.length === 0) continue;
      const target = route.waypoints[route.idx];
      const cx = members.reduce((sum, m) => sum + m.pos.x, 0) / members.length;
      const cy = members.reduce((sum, m) => sum + m.pos.y, 0) / members.length;
      if (dist({ x: cx, y: cy }, target) < 110) {
        route.idx = (route.idx + 1) % route.waypoints.length;
      }
    }

    for (const z of this.zombies) {
      if (z.hurtFlashTimer > 0) z.hurtFlashTimer = Math.max(0, z.hurtFlashTimer - dt);
      if (z.attackCooldown > 0) z.attackCooldown = Math.max(0, z.attackCooldown - dt);
      if (z.attackAnimTimer > 0) z.attackAnimTimer = Math.max(0, z.attackAnimTimer - dt);
      if ((z.chargeCooldown ?? 0) > 0) z.chargeCooldown = Math.max(0, (z.chargeCooldown ?? 0) - dt);
      if ((z.spitCooldown ?? 0) > 0) z.spitCooldown = Math.max(0, (z.spitCooldown ?? 0) - dt);
      if ((z.feralBurstTimer ?? 0) > 0) z.feralBurstTimer = Math.max(0, (z.feralBurstTimer ?? 0) - dt);
      if ((z.feralBurstCooldown ?? 0) > 0) z.feralBurstCooldown = Math.max(0, (z.feralBurstCooldown ?? 0) - dt);
      if ((z.ghostTrailTimer ?? 0) > 0) z.ghostTrailTimer = Math.max(0, (z.ghostTrailTimer ?? 0) - dt);

      if ((z.bleedTimer ?? 0) > 0 && z.hp > 0) {
        z.bleedTimer = Math.max(0, (z.bleedTimer ?? 0) - dt);
        z.hp -= (z.bleedDps ?? 0) * dt;
        if (Math.random() < dt * 7) {
          particles.spawnBlood(z.pos, z.angle + Math.PI, 2, z.type === 'plague');
        }
        if (z.hp <= 0) {
          particles.addDyingCorpse(z, z.angle);
          onBleedKill?.(z);
          continue;
        }
      }

      // Dormant culling: idle/wandering distant zombies outside 1700px skip heavy steering/LOS/collisions
      const roughDistSq =
        (z.pos.x - player.pos.x) * (z.pos.x - player.pos.x) +
        (z.pos.y - player.pos.y) * (z.pos.y - player.pos.y);
      if (roughDistSq > 1700 * 1700 && (z.state === 'idle' || z.state === 'wander') && !z.hordeId) {
        continue;
      }

      if (z.type === 'cinder' && z.hp > 0 && Math.random() < 0.14) {
        particles.spawnEmber(z.pos, 10, 'fire');
      }

      // Update executed, downed, or staggered states
      if (z.state === 'executed') {
        z.feralBurstTimer = 0;
        z.isChargingWindup = false;
        z.vel.x *= Math.exp(-12 * dt);
        z.vel.y *= Math.exp(-12 * dt);
        if (!combat.activeFinisher || combat.activeFinisher.target !== z) {
          z.state = z.hp <= 0 ? 'downed' : 'staggered';
          z.stateTimer = 0.4;
          z.staggerMaxTimer = 0.4;
          z.isCounterStaggered = false;
        }
        continue;
      }

      if (z.state === 'downed' || z.state === 'staggered') {
        z.feralBurstTimer = 0;
        z.isChargingWindup = false;
        z.stateTimer -= dt;
        z.vel.x *= Math.exp(-8 * dt);
        z.vel.y *= Math.exp(-8 * dt);
        this.moveAndCollide(z, dt, walls, fences, doors, worldW, worldH, world);
        if (z.stateTimer <= 0) {
          z.isCounterStaggered = false;
          z.parryStunned = false;
          z.state = z.alertTarget ? 'chase' : 'wander';
        }
        continue;
      }

      // Active Juggernaut bull charge (breaks closed doors & bowls through)
      if ((z.chargeTimer ?? 0) > 0) {
        z.chargeTimer = Math.max(0, (z.chargeTimer ?? 0) - dt);
        z.vel.x = Math.cos(z.angle) * 245;
        z.vel.y = Math.sin(z.angle) * 245;
        this.moveAndCollide(z, dt, walls, fences, doors, worldW, worldH, world);
        z.walkCycle += 245 * dt * 0.085;
        if (Math.random() < 0.5) particles.spawnDust(z.pos, z.angle + Math.PI, 1);
        if ((z.ghostTrailTimer ?? 0) <= 0 && z.visibleAlpha > 0.2) {
          z.ghostTrailTimer = 0.08;
          particles.addGhost({
            pos: { x: z.pos.x, y: z.pos.y },
            angle: z.angle,
            spriteKey: 'zombie_juggernaut',
            scaleX: 1.14,
            scaleY: 0.92,
            life: 0.2,
            maxLife: 0.2,
          });
        }

        for (const door of doors) {
          if (door.isOpen || door.broken) continue;
          const cx = door.closedRect.x + door.closedRect.w * 0.5;
          const cy = door.closedRect.y + door.closedRect.h * 0.5;
          if (dist(z.pos, { x: cx, y: cy }) <= z.radius + 28) {
            door.hp = 0;
            door.broken = true;
            door.isOpen = true;
            particles.addFloatingText({ x: cx, y: cy }, 'SMASHED!', '#ef4444');
            particles.spawnSparks({ x: cx, y: cy }, z.angle, 8, '#d97706');
            camera.addShake(0.24);
          }
        }

        const dToP = dist(z.pos, player.pos);
        if (
          player.alive &&
          player.dodgeTimer <= 0 &&
          dToP <= z.radius + player.radius + 14 &&
          hasLineOfSight(z.pos, player.pos, solidSegments)
        ) {
          this.damagePlayer(z, player, particles, sound, camera, combat, this.zombies, segments, noise, nowSeconds);
          player.vel.x += Math.cos(z.angle) * 260;
          player.vel.y += Math.sin(z.angle) * 260;
          z.chargeTimer = 0;
          z.attackCooldown = 1.35;
        } else {
          for (const ally of recruitedAllies) {
            if (!ally.alive) continue;
            if (
              dist(z.pos, ally.pos) <= z.radius + ally.radius + 14 &&
              hasLineOfSight(z.pos, ally.pos, solidSegments)
            ) {
              this.damageNpc(
                z,
                ally,
                player,
                particles,
                sound,
                combat,
                this.zombies,
                segments,
                noise,
                nowSeconds,
                onNpcKilled,
              );
              ally.vel.x += Math.cos(z.angle) * 260;
              ally.vel.y += Math.sin(z.angle) * 260;
              z.chargeTimer = 0;
              z.attackCooldown = 1.35;
              break;
            }
          }
        }
        continue;
      }

      // Check sight of player & recruited community survivors
      const dToPlayer = dist(z.pos, player.pos);
      let sightRange = z.type === 'feral' ? 350 : 250;
      if (player.isCrouching) sightRange *= 0.62;
      if (playerHiddenInBush) sightRange *= 0.45;
      if (player.flashlightOn && !playerHiddenInBush) sightRange *= 1.15;
      sightRange *= player.stats.stealthDetectMult;

      const angleToPlayer = Math.atan2(player.pos.y - z.pos.y, player.pos.x - z.pos.x);
      const fov = z.type === 'feral' ? 2.4 : 1.75;
      const inFov = Math.abs(angleDiff(z.angle, angleToPlayer)) <= fov * 0.5 || dToPlayer < 48;

      const canSeePlayer =
        player.alive &&
        !(playerInSmoke && dToPlayer > 85) &&
        dToPlayer <= sightRange &&
        inFov &&
        hasLineOfSight(z.pos, player.pos, segments);

      let seenAlly: NPCSurvivor | null = null;
      let seenAllyDist = Infinity;
      let closestAlly: NPCSurvivor | null = null;
      let closestAllyDist = Infinity;
      const allySightBase = (z.type === 'feral' ? 340 : 245) * (player.isCrouching ? 0.85 : 1);
      for (const ally of recruitedAllies) {
        if (!ally.alive) continue;
        const dAlly = dist(z.pos, ally.pos);
        if (dAlly < closestAllyDist) {
          closestAllyDist = dAlly;
          closestAlly = ally;
        }
        const allyInSmoke = combat.isPointInSmoke(ally.pos);
        const angAlly = Math.atan2(ally.pos.y - z.pos.y, ally.pos.x - z.pos.x);
        const inFovAlly = Math.abs(angleDiff(z.angle, angAlly)) <= fov * 0.5 || dAlly < 48;
        if (
          !(allyInSmoke && dAlly > 85) &&
          dAlly <= allySightBase &&
          inFovAlly &&
          hasLineOfSight(z.pos, ally.pos, segments) &&
          dAlly < seenAllyDist
        ) {
          seenAllyDist = dAlly;
          seenAlly = ally;
        }
      }

      let targetPos = player.pos;
      let dToTarget = dToPlayer;
      let angleToTarget = angleToPlayer;
      let canSeeTarget = canSeePlayer;

      if (seenAlly && (!canSeePlayer || seenAllyDist < dToPlayer)) {
        targetPos = seenAlly.pos;
        dToTarget = seenAllyDist;
        angleToTarget = Math.atan2(seenAlly.pos.y - z.pos.y, seenAlly.pos.x - z.pos.x);
        canSeeTarget = true;
      } else if (!canSeePlayer && closestAlly && (!player.alive || closestAllyDist < dToPlayer)) {
        targetPos = closestAlly.pos;
        dToTarget = closestAllyDist;
        angleToTarget = Math.atan2(closestAlly.pos.y - z.pos.y, closestAlly.pos.x - z.pos.x);
      }

      if (!canSeeTarget && playerInSmoke && dToPlayer > 85 && z.state === 'chase') {
        z.alertTimer = Math.min(z.alertTimer, 0.35);
      }

      if (canSeeTarget) {
        if (z.state !== 'chase' && z.state !== 'windup' && z.state !== 'attack' && Math.random() < 0.35) {
          sound.playZombieGroan();
        }
        z.alertTarget = { x: targetPos.x, y: targetPos.y };
        z.alertTimer = 4.5;
        if (z.state !== 'windup' && z.state !== 'attack') {
          z.state = 'chase';
        }
      }

      // Screamer special windup -> shriek
      if (z.type === 'screamer' && z.state === 'chase' && dToTarget < 250 && canSeeTarget) {
        z.state = 'windup';
        z.stateTimer = 0.95;
        z.windupMaxTimer = 0.95;
        sound.playAttackTelegraph();
        particles.addFloatingText(z.pos, 'SCREAMER!', '#facc15');
      }

      if (z.state === 'windup') {
        z.stateTimer -= dt;
        z.angle = angleToTarget;
        z.vel.x *= Math.exp(-10 * dt);
        z.vel.y *= Math.exp(-10 * dt);
        if (z.stateTimer <= 0) {
          if (z.type === 'screamer') {
            sound.playScreamerShriek();
            noise.emit(z.pos, 660, 'zombie', this.zombies, segments, nowSeconds);
            particles.addFloatingText(z.pos, 'SHRIEK!!', '#ef4444');
            particles.spawnImpactRing(z.pos, 95, '#facc15', 3.2);
            particles.spawnImpactRing(z.pos, 165, '#ef4444', 2.4);
            camera.addShake(0.26);
            z.attackAnimTimer = 0.36;
            z.attackAnimMaxTimer = 0.36;
            if (dToPlayer < 175 && player.dodgeTimer <= 0) {
              player.stunTimer = Math.max(player.stunTimer, 0.55);
              particles.addFloatingText(player.pos, 'STUNNED!', '#fbbf24');
              interruptPlayerBandage(player, particles);
            }
            for (const ally of recruitedAllies) {
              if (!ally.alive) continue;
              if (dist(z.pos, ally.pos) < 175) {
                ally.staggerTimer = Math.max(ally.staggerTimer, 0.55);
                particles.addFloatingText(ally.pos, 'STUNNED!', '#fbbf24');
                interruptNpcBandage(ally, particles);
              }
            }
            z.state = 'chase';
            z.attackCooldown = 4.5;
          } else if (z.type === 'spitter') {
            z.attackAnimTimer = 0.28;
            z.attackAnimMaxTimer = 0.28;
            particles.spawnSparks(z.pos, z.angle, 9, '#a3e635');
            particles.spawnImpactRing(z.pos, 26, '#a3e635', 2.2);
            if (player.alive || seenAlly || closestAlly) {
              combat.spawnAcidSpit(z.pos, { x: targetPos.x, y: targetPos.y });
              sound.playBloaterPop();
            }
            z.spitCooldown = 3.8;
            z.state = 'chase';
            z.attackCooldown = 1.1;
          } else if (z.type === 'juggernaut' && z.isChargingWindup) {
            z.isChargingWindup = false;
            z.chargeTimer = 0.68;
            z.chargeCooldown = 6.5;
            z.state = 'chase';
            particles.spawnImpactRing(z.pos, 48, '#ef4444', 3.2);
          } else if (
            player.parryTimer > 0 &&
            dToPlayer <= z.radius + player.radius + 34 &&
            player.alive &&
            hasLineOfSight(z.pos, player.pos, solidSegments)
          ) {
            z.isChargingWindup = false;
            combat.triggerParrySuccess(z, player, particles, sound, camera);
          } else {
            // Melee lunge / slam / claw completion
            z.isChargingWindup = false;
            const animDur = z.type === 'juggernaut' ? 0.32 : 0.24;
            z.attackAnimTimer = animDur;
            z.attackAnimMaxTimer = animDur;
            const lungeVel = z.type === 'juggernaut' ? 130 : z.type === 'feral' || z.type === 'stalker' ? 210 : 165;
            z.vel.x = Math.cos(z.angle) * lungeVel;
            z.vel.y = Math.sin(z.angle) * lungeVel;

            // Archetype attack arcs & FX
            if (z.type === 'feral') {
              particles.addMeleeArc(z.pos, z.angle, 1.5, z.radius + 26, '#ef4444', 1, false);
              particles.addMeleeArc(z.pos, z.angle, 1.5, z.radius + 24, '#fca5a5', -1, false);
            } else if (z.type === 'stalker') {
              particles.addMeleeArc(z.pos, z.angle, 1.55, z.radius + 28, '#67e8f9', 1, false);
              particles.addMeleeArc(z.pos, z.angle, 1.55, z.radius + 26, '#38bdf8', -1, false);
            } else if (z.type === 'cinder') {
              particles.addMeleeArc(z.pos, z.angle, 1.5, z.radius + 26, '#f97316', 1, false);
              particles.spawnSparks(z.pos, z.angle, 8, '#fb923c');
            } else if (z.type === 'juggernaut') {
              particles.addMeleeArc(z.pos, z.angle, 2.1, z.radius + 32, '#dc2626', 1, false);
              particles.spawnImpactRing(z.pos, 56, '#ef4444', 3.5);
              camera.addShake(0.22);
            } else {
              particles.addMeleeArc(z.pos, z.angle, 1.25, z.radius + 20, 'rgba(248, 113, 113, 0.55)', 1, false);
            }

            const reachBonus = z.type === 'juggernaut' ? 24 : 20;
            if (
              dToPlayer <= z.radius + player.radius + reachBonus &&
              player.dodgeTimer <= 0 &&
              player.alive &&
              hasLineOfSight(z.pos, player.pos, solidSegments)
            ) {
              this.damagePlayer(z, player, particles, sound, camera, combat, this.zombies, segments, noise, nowSeconds);
            }
            for (const ally of recruitedAllies) {
              if (!ally.alive || z.hp <= 0) continue;
              if (
                dist(z.pos, ally.pos) <= z.radius + ally.radius + reachBonus &&
                hasLineOfSight(z.pos, ally.pos, solidSegments)
              ) {
                this.damageNpc(
                  z,
                  ally,
                  player,
                  particles,
                  sound,
                  combat,
                  this.zombies,
                  segments,
                  noise,
                  nowSeconds,
                  onNpcKilled,
                );
              }
            }
            z.state = 'chase';
            z.attackCooldown = z.type === 'feral' || z.type === 'stalker' ? 0.65 : 1.05;
          }
        }
        continue;
      }

      // Bloater proximity detonation
      if (z.type === 'bloater') {
        const popsPlayer =
          player.alive &&
          dToPlayer < z.radius + player.radius + 20 &&
          hasLineOfSight(z.pos, player.pos, solidSegments);
        let popsAlly = false;
        if (!popsPlayer) {
          for (const ally of recruitedAllies) {
            if (!ally.alive) continue;
            if (
              dist(z.pos, ally.pos) < z.radius + ally.radius + 20 &&
              hasLineOfSight(z.pos, ally.pos, solidSegments)
            ) {
              popsAlly = true;
              break;
            }
          }
        }
        if (popsPlayer || popsAlly) {
          z.hp = 0;
          combat.triggerBloaterPop(z, player, this.zombies, segments, noise, particles, sound, nowSeconds);
          continue;
        }
      }

      // Movement & state decision
      let moveTarget: Vec2 | null = null;
      let moveSpeed = z.speed;

      if (z.state === 'chase') {
        if (!canSeeTarget) {
          z.alertTimer -= dt;
          if (z.alertTimer <= 0 || !z.alertTarget) {
            z.state = 'wander';
            z.alertTarget = null;
          } else {
            moveTarget = z.alertTarget;
          }
        } else {
          z.alertTarget = { x: targetPos.x, y: targetPos.y };
          moveTarget = z.alertTarget;
        }

        // Juggernaut telegraphed charge windup
        if (
          z.type === 'juggernaut' &&
          canSeeTarget &&
          dToTarget >= 110 &&
          dToTarget <= 300 &&
          (z.chargeCooldown ?? 0) <= 0
        ) {
          z.state = 'windup';
          z.isChargingWindup = true;
          z.stateTimer = 0.65;
          z.windupMaxTimer = 0.65;
          sound.playAttackTelegraph();
          particles.addFloatingText(z.pos, 'CHARGING!', '#ef4444');
          continue;
        }

        // Spitter ranged acid spit windup & kiting
        if (
          z.type === 'spitter' &&
          canSeeTarget &&
          dToTarget >= 115 &&
          dToTarget <= 295 &&
          (z.spitCooldown ?? 0) <= 0
        ) {
          z.state = 'windup';
          z.isChargingWindup = false;
          z.stateTimer = 0.72;
          z.windupMaxTimer = 0.72;
          sound.playAttackTelegraph();
          particles.addFloatingText(z.pos, 'ACID SPIT!', '#a3e635');
          continue;
        }

        // Feral short-burst sprinting (triggers periodic 0.85s predatory sprints)
        if (
          z.type === 'feral' &&
          canSeeTarget &&
          dToTarget >= 95 &&
          dToTarget <= 340 &&
          (z.feralBurstCooldown ?? 0) <= 0 &&
          (z.feralBurstTimer ?? 0) <= 0
        ) {
          z.feralBurstTimer = 0.85;
          z.feralBurstCooldown = 3.2 + Math.random() * 1.1;
          sound.playZombieGroan();
          particles.spawnImpactRing(z.pos, 32, '#f87171', 2.4);
          particles.spawnDust(z.pos, z.angle + Math.PI, 4);
        }

        if (z.type === 'feral' && (z.feralBurstTimer ?? 0) > 0) {
          moveSpeed = 295;
          if ((z.ghostTrailTimer ?? 0) <= 0 && z.visibleAlpha > 0.2) {
            z.ghostTrailTimer = 0.065;
            particles.addGhost({
              pos: { x: z.pos.x, y: z.pos.y },
              angle: z.angle,
              spriteKey: 'zombie_feral',
              scaleX: 1.24,
              scaleY: 0.82,
              life: 0.18,
              maxLife: 0.18,
            });
            particles.spawnDust(z.pos, z.angle + Math.PI, 2);
          }
        }

        if (z.type === 'spitter' && moveTarget) {
          if (dToTarget < 110) {
            moveTarget = {
              x: z.pos.x - (targetPos.x - z.pos.x),
              y: z.pos.y - (targetPos.y - z.pos.y),
            };
          } else if (dToTarget <= 230 && (z.spitCooldown ?? 0) > 0) {
            moveSpeed *= 0.45;
          }
        } else if (z.type === 'stalker' && moveTarget && dToTarget > 110 && dToTarget < 310) {
          const sign = z.id.charCodeAt(z.id.length - 1) % 2 === 0 ? 1 : -1;
          const perpX = -Math.sin(angleToTarget) * sign * 65;
          const perpY = Math.cos(angleToTarget) * sign * 65;
          moveTarget = { x: moveTarget.x + perpX, y: moveTarget.y + perpY };
        }

        // Start melee windup if close to player or a recruited ally
        const meleeExtra = z.type === 'juggernaut' ? 22 : 16;
        let inMeleeRange =
          player.alive &&
          dToPlayer <= z.radius + player.radius + meleeExtra &&
          hasLineOfSight(z.pos, player.pos, solidSegments);
        if (!inMeleeRange) {
          for (const ally of recruitedAllies) {
            if (!ally.alive) continue;
            if (
              dist(z.pos, ally.pos) <= z.radius + ally.radius + meleeExtra &&
              hasLineOfSight(z.pos, ally.pos, solidSegments)
            ) {
              inMeleeRange = true;
              break;
            }
          }
        }
        if (inMeleeRange && z.attackCooldown <= 0 && z.type !== 'screamer') {
          z.state = 'windup';
          z.isChargingWindup = false;
          z.feralBurstTimer = 0;
          z.stateTimer = z.type === 'feral' || z.type === 'stalker' ? 0.36 : z.type === 'juggernaut' ? 0.62 : 0.56;
          z.windupMaxTimer = z.stateTimer;
          sound.playAttackTelegraph();
          continue;
        }
      } else if (z.state === 'investigate') {
        moveTarget = z.alertTarget;
        moveSpeed *= 0.88;
        z.alertTimer -= dt;
        if (!moveTarget || dist(z.pos, moveTarget) < 24 || z.alertTimer <= 0) {
          z.state = 'wander';
          z.alertTarget = null;
        }
      } else {
        // Roaming hordes march along street routes; locals wander near homePos
        const hordeRoute = z.hordeId ? this.hordeRoutes[z.hordeId] : undefined;
        if (hordeRoute) {
          moveSpeed *= 0.58;
          const wp = hordeRoute.waypoints[hordeRoute.idx];
          const slotOffsetAngle = (z.id.charCodeAt(z.id.length - 1) % 6) * (Math.PI / 3);
          moveTarget = {
            x: wp.x + Math.cos(slotOffsetAngle) * 26,
            y: wp.y + Math.sin(slotOffsetAngle) * 26,
          };
          z.homePos = { x: moveTarget.x, y: moveTarget.y };
        } else {
          moveSpeed *= 0.36;
          z.stateTimer -= dt;
          if (!z.wanderTarget || z.stateTimer <= 0 || dist(z.pos, z.wanderTarget) < 16) {
            const a = Math.random() * Math.PI * 2;
            const r = 35 + Math.random() * 90;
            z.wanderTarget = { x: z.homePos.x + Math.cos(a) * r, y: z.homePos.y + Math.sin(a) * r };
            z.stateTimer = 2.5 + Math.random() * 3.5;
          }
          moveTarget = z.wanderTarget;
        }
      }

      if ((z.slideTimer ?? 0) > 0) {
        z.slideTimer = Math.max(0, (z.slideTimer ?? 0) - dt);
      }

      if (moveTarget) {
        const dx = moveTarget.x - z.pos.x;
        const dy = moveTarget.y - z.pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 4) {
          let moveAngle = Math.atan2(dy, dx);
          if ((z.slideTimer ?? 0) > 0) {
            moveAngle += (z.slideDir ?? 1) * 1.15;
          }
          const diff = angleDiff(z.angle, moveAngle);
          z.angle += diff * Math.min(1, dt * 8);
          z.vel.x = Math.cos(moveAngle) * moveSpeed;
          z.vel.y = Math.sin(moveAngle) * moveSpeed;
        }
      } else {
        z.vel.x *= Math.exp(-8 * dt);
        z.vel.y *= Math.exp(-8 * dt);
      }

      const preX = z.pos.x;
      const preY = z.pos.y;
      this.moveAndCollide(z, dt, walls, fences, doors, worldW, worldH, world);
      if (
        (z.state === 'chase' || z.state === 'investigate') &&
        moveTarget &&
        dist(z.pos, moveTarget) > z.radius + 30
      ) {
        const moved = Math.hypot(z.pos.x - preX, z.pos.y - preY);
        if (moved < moveSpeed * dt * 0.25) {
          z.slideDir = z.slideDir ? -z.slideDir : (z.id.charCodeAt(z.id.length - 1) % 2 === 0 ? 1 : -1);
          z.slideTimer = 0.65;
        }
      }

      const zSpeed = Math.hypot(z.vel.x, z.vel.y);
      if (zSpeed > 15) {
        const cycleRate =
          z.type === 'feral'
            ? (z.feralBurstTimer ?? 0) > 0
              ? 0.145
              : 0.11
            : z.type === 'stalker'
              ? 0.105
              : z.type === 'juggernaut'
                ? 0.068
                : 0.078;
        z.walkCycle += zSpeed * dt * cycleRate;
        if (z.type === 'feral' && ((z.feralBurstTimer ?? 0) > 0 || Math.random() < 0.25)) {
          particles.spawnDust(z.pos, z.angle + Math.PI, 1);
        } else if (
          z.type === 'stalker' &&
          z.state === 'chase' &&
          zSpeed > 120 &&
          (z.ghostTrailTimer ?? 0) <= 0 &&
          z.visibleAlpha > 0.15
        ) {
          z.ghostTrailTimer = 0.11;
          particles.addGhost({
            pos: { x: z.pos.x, y: z.pos.y },
            angle: z.angle,
            spriteKey: 'zombie_stalker',
            scaleX: 1.08,
            scaleY: 0.92,
            life: 0.14,
            maxLife: 0.14,
          });
        } else if (z.type === 'spitter' && zSpeed > 25 && Math.random() < 0.08) {
          particles.spawnEmber(z.pos, 8, 'acid');
        } else if (z.type === 'bloater' && Math.random() < 0.1) {
          particles.spawnEmber(z.pos, 12, 'toxic');
        } else if (z.type === 'juggernaut' && zSpeed > 35 && Math.abs(Math.sin(z.walkCycle)) > 0.96) {
          particles.spawnDust(z.pos, z.angle + Math.PI, 1);
        }
      }

      // Bash closed doors when chasing/investigating
      if (z.state === 'chase' || z.state === 'investigate') {
        for (const door of doors) {
          if (door.isOpen || door.broken) continue;
          const cx = door.closedRect.x + door.closedRect.w * 0.5;
          const cy = door.closedRect.y + door.closedRect.h * 0.5;
          if (dist(z.pos, { x: cx, y: cy }) < z.radius + 22 && z.attackCooldown <= 0) {
            door.hp -= 25;
            z.attackCooldown = 0.85;
            sound.playMeleeHit(false);
            particles.spawnSparks({ x: cx, y: cy }, Math.random() * Math.PI * 2, 4, '#d97706');
            if (door.hp <= 0) {
              door.broken = true;
              door.isOpen = true;
              particles.addFloatingText({ x: cx, y: cy }, 'DOOR BROKEN!', '#f97316');
              noise.emit({ x: cx, y: cy }, 240, 'zombie', this.zombies, segments, nowSeconds);
            }
          }
        }
      }

      // Avoid overlapping Plague Hearts
      for (const ph of plagueHearts) {
        if (!ph.destroyed) {
          resolveCircleCircle(z.pos, z.radius, ph.pos, ph.radius, true);
        }
      }
    }

    // Zombie-zombie soft separation (skip distant dormant zombies for 9600x7200 speed)
    const maxSepSq = 1550 * 1550;
    for (let i = 0; i < this.zombies.length; i++) {
      const zi = this.zombies[i];
      const dxp = zi.pos.x - player.pos.x;
      const dyp = zi.pos.y - player.pos.y;
      if (dxp * dxp + dyp * dyp > maxSepSq) continue;
      for (let j = i + 1; j < this.zombies.length; j++) {
        resolveCircleCircle(
          zi.pos,
          zi.radius,
          this.zombies[j].pos,
          this.zombies[j].radius,
          false,
        );
      }
    }
  }

  private damagePlayer(
    z: Zombie,
    player: Survivor,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    combat: CombatSystem,
    zombies: Zombie[],
    segments: Segment[],
    noise: NoiseSystem,
    nowSeconds: number,
  ): void {
    if (player.finisherTimer > 0) return; // i-frames during choreographed takedowns

    const dmgMap: Record<ZombieType, number> = {
      walker: 14,
      plague: 18,
      screamer: 10,
      bloater: 22,
      feral: 24,
      juggernaut: 32,
      spitter: 14,
      stalker: 20,
      cinder: 18,
    };
    const dmg = dmgMap[z.type];
    const interrupted = player.pendingMelee !== null || player.isSearching;
    const { hpDamage, armorAbsorbed } = applyPlayerDamage(player, dmg, particles);
    player.hurtFlashTimer = 0.28;
    player.stunTimer = Math.max(player.stunTimer, 0.28);
    player.pendingMelee = null;
    player.meleeBuffered = false;
    player.isCrouching = false;
    interruptPlayerBandage(player, particles);
    combat.hitStopTimer = Math.max(combat.hitStopTimer, 0.05);
    sound.playHurt();
    camera.addShake(0.36);

    const ang = Math.atan2(player.pos.y - z.pos.y, player.pos.x - z.pos.x);
    player.vel.x += Math.cos(ang) * 185;
    player.vel.y += Math.sin(ang) * 185;

    particles.spawnImpactRing(player.pos, 34, armorAbsorbed > 0 ? '#38bdf8' : '#ef4444', 3);
    particles.spawnBlood(player.pos, ang, 8, false);
    particles.addFloatingText(
      player.pos,
      armorAbsorbed > 0 ? `-${hpDamage} (ARM -${armorAbsorbed})` : `-${hpDamage}`,
      '#ef4444',
    );
    if (interrupted) {
      particles.addFloatingText({ x: player.pos.x, y: player.pos.y - 16 }, 'STAGGERED!', '#fbbf24');
    }

    if (z.type === 'plague') {
      player.plagueInfection = Math.min(100, player.plagueInfection + 16);
      particles.addFloatingText(
        { x: player.pos.x, y: player.pos.y - 14 },
        '+PLAGUE!',
        '#fb7185',
      );
    }

    if (z.type === 'bloater') {
      z.hp = 0;
      combat.triggerBloaterPop(z, player, zombies, segments, noise, particles, sound, nowSeconds);
    }
  }

  private damageNpc(
    z: Zombie,
    npc: NPCSurvivor,
    player: Survivor,
    particles: ParticleSystem,
    sound: SoundEngine,
    combat: CombatSystem,
    zombies: Zombie[],
    segments: Segment[],
    noise: NoiseSystem,
    nowSeconds: number,
    onNpcKilled?: (npc: NPCSurvivor) => void,
  ): void {
    const dmgMap: Record<ZombieType, number> = {
      walker: 14,
      plague: 18,
      screamer: 10,
      bloater: 22,
      feral: 24,
      juggernaut: 32,
      spitter: 14,
      stalker: 20,
      cinder: 18,
    };
    const dmg = dmgMap[z.type];
    const { hpDamage, armorAbsorbed } = applyNpcDamage(npc, dmg, particles);
    npc.hurtFlashTimer = 0.28;
    npc.staggerTimer = Math.max(npc.staggerTimer, 0.24);
    npc.telegraphTimer = 0;
    npc.aimTargetPos = null;
    interruptNpcBandage(npc, particles);
    if (dist(npc.pos, player.pos) < 520) {
      sound.playHurt();
    }

    const ang = Math.atan2(npc.pos.y - z.pos.y, npc.pos.x - z.pos.x);
    npc.vel.x += Math.cos(ang) * 155;
    npc.vel.y += Math.sin(ang) * 155;

    particles.spawnImpactRing(npc.pos, 28, armorAbsorbed > 0 ? '#38bdf8' : '#ef4444', 2.6);
    particles.spawnBlood(npc.pos, ang, 7, false);
    particles.addFloatingText(
      npc.pos,
      armorAbsorbed > 0 ? `-${hpDamage} (ARM -${armorAbsorbed})` : `-${hpDamage}`,
      '#ef4444',
    );

    if (z.type === 'plague') {
      npc.plagueInfection = Math.min(100, npc.plagueInfection + 16);
      particles.addFloatingText({ x: npc.pos.x, y: npc.pos.y - 14 }, '+PLAGUE!', '#fb7185');
    }

    if (z.type === 'bloater') {
      z.hp = 0;
      combat.triggerBloaterPop(z, player, zombies, segments, noise, particles, sound, nowSeconds);
    }

    if (npc.plagueInfection >= 100 && npc.hp > 0) {
      npc.hp = 0;
      particles.addFloatingText(npc.pos, 'SUCCUMBED TO PLAGUE!', '#e11d48');
    }
    if (npc.hp <= 0) {
      onNpcKilled?.(npc);
    }
  }

  private moveAndCollide(
    z: Zombie,
    dt: number,
    walls: Rect[],
    fences: Rect[],
    doors: Door[],
    worldW: number,
    worldH: number,
    world?: WorldData,
  ): void {
    const dx = z.vel.x * dt;
    const dy = z.vel.y * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5));
    const sx = dx / steps;
    const sy = dy / steps;
    for (let i = 0; i < steps; i++) {
      z.pos.x += sx;
      z.pos.y += sy;
      this.resolveWorldCollision(z, walls, fences, doors, worldW, worldH, world);
    }
  }

  private resolveWorldCollision(
    z: Zombie,
    walls: Rect[],
    fences: Rect[],
    doors: Door[],
    worldW: number,
    worldH: number,
    world?: WorldData,
  ): void {
    for (const w of walls) {
      resolveCircleRect(z.pos, z.radius, w);
    }
    for (const f of fences) {
      resolveCircleRect(z.pos, z.radius, f);
    }
    for (const d of doors) {
      if (!d.isOpen && !d.broken) {
        resolveCircleRect(z.pos, z.radius, d.rect);
      }
    }
    if (world) {
      resolveWaterAndRockCollisions(world, z.pos, z.radius);
    }
    z.pos.x = Math.max(z.radius, Math.min(worldW - z.radius, z.pos.x));
    z.pos.y = Math.max(z.radius, Math.min(worldH - z.radius, z.pos.y));
  }
}
