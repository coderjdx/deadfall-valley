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
  PlagueHeart,
  Rect,
  Segment,
  Survivor,
  Vec2,
  Zombie,
  ZombieType,
} from '../types/game';
import type { CombatSystem } from './CombatSystem';
import { applyPlayerDamage, interruptPlayerBandage } from './CombatSystem';
import type { NoiseSystem } from './NoiseSystem';
import type { ParticleSystem } from './ParticleSystem';

export interface SavedZombie {
  type: ZombieType;
  pos: Vec2;
  homePos: Vec2;
  angle: number;
  hp: number;
  maxHp: number;
  isPlagueGuard: boolean;
  downed: boolean;
}

export class ZombieAI {
  private nextId = 1;
  public zombies: Zombie[] = [];
  private densitySpawnTimer = 0;
  private gunfireHeat = 0;
  private gunfireSpawnCooldown = 0;

  public spawnInitialPopulation(startSpawn: Vec2): void {
    this.zombies = [];
    this.densitySpawnTimer = 0;
    this.gunfireHeat = 0;
    this.gunfireSpawnCooldown = 0;

    // Curated spawns around key POIs + roads for tense stealth-first traversal NW -> SE
    const spawns: Array<{ x: number; y: number; type: ZombieType; guard?: boolean }> = [
      // Near main avenue & Oakwood approaches (formerly safe Oakwood is now overgrown)
      { x: 380, y: 1510, type: 'walker' },
      { x: 480, y: 1240, type: 'walker' },
      { x: 640, y: 1120, type: 'walker' },
      { x: 790, y: 1030, type: 'walker' },
      { x: 930, y: 1190, type: 'walker' },
      { x: 610, y: 890, type: 'walker' },
      { x: 690, y: 1740, type: 'walker' },

      // Valley Mart (NW south of Start Safehouse)
      { x: 340, y: 860, type: 'walker' },
      { x: 480, y: 850, type: 'walker' },
      { x: 430, y: 660, type: 'walker' },
      { x: 320, y: 740, type: 'screamer' },

      // Pine Clinic & Northridge Cell Tower (N)
      { x: 1180, y: 730, type: 'walker' },
      { x: 1300, y: 560, type: 'plague' },
      { x: 1210, y: 450, type: 'walker' },
      { x: 1010, y: 840, type: 'walker' },

      // Miller's Hardware
      { x: 1700, y: 720, type: 'walker' },
      { x: 1640, y: 920, type: 'walker' },
      { x: 1800, y: 660, type: 'screamer' },

      // Maple Residence & Red Star Fuel (Center)
      { x: 1270, y: 1390, type: 'walker' },
      { x: 1180, y: 1200, type: 'walker' },
      { x: 1680, y: 1220, type: 'bloater' },
      { x: 1700, y: 1470, type: 'walker' },
      { x: 1800, y: 1270, type: 'walker' },

      // Hwy 9 & Sheriff Substation (Mid-East)
      { x: 2140, y: 1120, type: 'walker' },
      { x: 2300, y: 1290, type: 'plague' },
      { x: 2540, y: 1460, type: 'walker' },
      { x: 2690, y: 1420, type: 'walker' },
      { x: 2450, y: 1170, type: 'bloater' },

      // Old Mill Plague Zone #1 & Timberline Lookout (North Mid-East)
      { x: 2310, y: 810, type: 'feral' },
      { x: 2380, y: 640, type: 'plague' },
      { x: 2550, y: 760, type: 'plague' },
      { x: 2610, y: 520, type: 'plague', guard: true },
      { x: 2760, y: 480, type: 'plague', guard: true },
      { x: 2690, y: 370, type: 'plague', guard: true },
      { x: 2830, y: 610, type: 'plague', guard: true },
      { x: 2520, y: 350, type: 'walker' },
      { x: 3280, y: 740, type: 'walker' },
      { x: 3390, y: 620, type: 'screamer' },

      // Cedar Auto Shop & Riverside Pharmacy (NE / East)
      { x: 3920, y: 810, type: 'walker' },
      { x: 4040, y: 550, type: 'walker' },
      { x: 3760, y: 540, type: 'bloater' },
      { x: 3790, y: 1460, type: 'walker' },
      { x: 4020, y: 1490, type: 'plague' },
      { x: 3940, y: 1230, type: 'walker' },

      // Ranger Cabin & Elmwood Cottage (West South / SW)
      { x: 460, y: 1840, type: 'walker' },
      { x: 420, y: 2040, type: 'walker' },
      { x: 540, y: 2380, type: 'walker' },
      { x: 440, y: 2610, type: 'walker' },
      { x: 390, y: 2810, type: 'walker' },

      // St. Jude Urgent Care & Southside Mast (South Center)
      { x: 1280, y: 2580, type: 'walker' },
      { x: 1360, y: 2820, type: 'plague' },
      { x: 1520, y: 2740, type: 'walker' },
      { x: 1880, y: 2660, type: 'screamer' },
      { x: 1960, y: 2490, type: 'walker' },

      // Valley Gun & Pawn & Southside Diner (South Mid-East)
      { x: 2590, y: 2560, type: 'walker' },
      { x: 2620, y: 2790, type: 'plague' },
      { x: 3120, y: 2580, type: 'walker' },
      { x: 3160, y: 2820, type: 'bloater' },
      { x: 2860, y: 2380, type: 'walker' },

      // Harbor Freight Depot Plague Zone #2 (SE)
      { x: 3650, y: 2610, type: 'feral' },
      { x: 3780, y: 2490, type: 'plague' },
      { x: 3960, y: 2540, type: 'plague' },
      { x: 4010, y: 2810, type: 'plague', guard: true },
      { x: 4160, y: 2770, type: 'plague', guard: true },
      { x: 4090, y: 2660, type: 'plague', guard: true },
      { x: 4220, y: 2910, type: 'plague', guard: true },
      { x: 3890, y: 2760, type: 'walker' },

      // Roaming avenue zombies
      { x: 1420, y: 1040, type: 'walker' },
      { x: 1020, y: 990, type: 'walker' },
      { x: 830, y: 620, type: 'walker' },
      { x: 2920, y: 1060, type: 'walker' },
      { x: 3560, y: 1020, type: 'plague' },
      { x: 4180, y: 1050, type: 'walker' },
      { x: 1120, y: 2380, type: 'walker' },
      { x: 2140, y: 2350, type: 'walker' },
      { x: 3550, y: 1920, type: 'walker' },
      { x: 840, y: 1850, type: 'walker' },
      // Outer approaches to Southport Evac Helipad (SE)
      { x: 4290, y: 3240, type: 'walker' },
      { x: 4440, y: 3080, type: 'walker' },
      { x: 4380, y: 3480, type: 'plague' },
    ];

    for (const s of spawns) {
      if (dist(s, startSpawn) < 350) continue;
      this.zombies.push(this.createZombie(s.x, s.y, s.type, Boolean(s.guard)));
    }
  }

  public exportZombies(): SavedZombie[] {
    const out: SavedZombie[] = [];
    for (const z of this.zombies) {
      if (z.hp <= 0 || z.state === 'executed') continue;
      out.push({
        type: z.type,
        pos: { x: Math.round(z.pos.x * 10) / 10, y: Math.round(z.pos.y * 10) / 10 },
        homePos: { x: Math.round(z.homePos.x), y: Math.round(z.homePos.y) },
        angle: Math.round(z.angle * 1000) / 1000,
        hp: Math.max(1, Math.round(z.hp)),
        maxHp: z.maxHp,
        isPlagueGuard: z.isPlagueGuard,
        downed: z.state === 'downed',
      });
    }
    return out;
  }

  public restoreZombies(saved: SavedZombie[]): void {
    this.zombies = [];
    this.nextId = 1;
    this.densitySpawnTimer = 0;
    this.gunfireHeat = 0;
    this.gunfireSpawnCooldown = 0;
    for (const s of saved) {
      if (!s || !s.pos || !s.homePos) continue;
      const z = this.createZombie(s.pos.x, s.pos.y, s.type, Boolean(s.isPlagueGuard));
      z.maxHp = Math.max(1, s.maxHp || z.maxHp);
      z.hp = Math.max(1, Math.min(z.maxHp, s.hp || z.maxHp));
      z.angle = typeof s.angle === 'number' ? s.angle : z.angle;
      z.homePos = { x: s.homePos.x, y: s.homePos.y };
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
      feral: { hp: 155, speed: 215, radius: 14 },
    };

    const st = stats[type];
    return {
      id: `z_${this.nextId++}`,
      type,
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
    };
  }

  public spawnPlagueWave(center: Vec2, count: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.5;
      const r = 65 + Math.random() * 55;
      const z = this.createZombie(center.x + Math.cos(a) * r, center.y + Math.sin(a) * r, 'plague', true);
      z.state = 'chase';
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
  ): Vec2 | null {
    for (let attempt = 0; attempt < 14; attempt++) {
      const a =
        preferAngle !== undefined && attempt < 10
          ? preferAngle + (Math.random() - 0.5) * 2.2
          : Math.random() * Math.PI * 2;
      const r = minR + Math.random() * (maxR - minR);
      const x = Math.max(50, Math.min(worldW - 50, center.x + Math.cos(a) * r));
      const y = Math.max(50, Math.min(worldH - 50, center.y + Math.sin(a) * r));
      const candidate = { x, y };

      if (dist(candidate, startSpawn) < 340) continue;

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

  public maintainCompanionDensity(
    dt: number,
    player: Survivor,
    companionCount: number,
    buildings: Building[],
    walls: Rect[],
    fences: Rect[],
    startSpawn: Vec2,
    worldW: number,
    worldH: number,
  ): void {
    this.gunfireHeat = Math.max(0, this.gunfireHeat - dt * 0.14);
    this.gunfireSpawnCooldown = Math.max(0, this.gunfireSpawnCooldown - dt);

    if (companionCount <= 0 || !player.alive) return;

    const maxWorldZombies = 105 + companionCount * 24;
    const targetLocal = 5 + companionCount * 3;

    let localCount = 0;
    for (const z of this.zombies) {
      if (z.hp <= 0 || z.state === 'executed') continue;
      if (dist(z.pos, player.pos) <= 950) {
        localCount += 1;
      }
    }

    this.densitySpawnTimer -= dt;
    if (
      this.densitySpawnTimer <= 0 &&
      localCount < targetLocal &&
      this.zombies.length < maxWorldZombies
    ) {
      this.densitySpawnTimer = Math.max(2.6, 5.2 - companionCount * 0.55);
      const batch = Math.min(
        2 + Math.floor(companionCount / 2),
        targetLocal - localCount,
        maxWorldZombies - this.zombies.length,
      );
      const speed = Math.hypot(player.vel.x, player.vel.y);
      const preferAngle = speed > 25 ? Math.atan2(player.vel.y, player.vel.x) : player.angle;

      for (let i = 0; i < batch; i++) {
        const pos = this.findOpenSpawnPos(
          player.pos,
          540,
          840,
          worldW,
          worldH,
          buildings,
          walls,
          fences,
          startSpawn,
          preferAngle,
        );
        if (!pos) continue;

        const roll = Math.random();
        let type: ZombieType = 'walker';
        if (companionCount >= 3 && roll < 0.06) {
          type = 'feral';
        } else if (companionCount >= 2 && roll < 0.14) {
          type = Math.random() < 0.5 ? 'screamer' : 'bloater';
        } else if (roll < 0.22 + companionCount * 0.05) {
          type = 'plague';
        }

        const z = this.createZombie(pos.x, pos.y, type, false);
        z.state = 'wander';
        this.zombies.push(z);
      }
    }
  }

  public handleGunfireAttraction(
    pos: Vec2,
    radius: number,
    player: Survivor,
    companionCount: number,
    buildings: Building[],
    walls: Rect[],
    fences: Rect[],
    startSpawn: Vec2,
    worldW: number,
    worldH: number,
  ): void {
    if (!player.alive || dist(pos, player.pos) > 950) return;
    this.gunfireHeat = Math.min(6, this.gunfireHeat + radius / 520);
    if (this.gunfireHeat < 1.35 || this.gunfireSpawnCooldown > 0) return;

    const maxWorldZombies = 115 + companionCount * 26;
    if (this.zombies.length >= maxWorldZombies) return;

    const count = Math.min(
      maxWorldZombies - this.zombies.length,
      4 + companionCount,
      Math.max(2, Math.round(this.gunfireHeat * 1.15) + Math.floor(companionCount * 0.6)),
    );

    let spawned = 0;
    for (let i = 0; i < count; i++) {
      const spawnPos = this.findOpenSpawnPos(
        pos,
        470,
        760,
        worldW,
        worldH,
        buildings,
        walls,
        fences,
        startSpawn,
      );
      if (!spawnPos) continue;

      const roll = Math.random();
      let type: ZombieType = 'walker';
      if ((radius >= 900 || companionCount >= 2) && roll < 0.07) {
        type = 'feral';
      } else if (roll < 0.28 + companionCount * 0.04) {
        type = 'plague';
      }

      const z = this.createZombie(spawnPos.x, spawnPos.y, type, false);
      z.state = 'chase';
      z.alertTarget = { x: pos.x, y: pos.y };
      z.alertTimer = 14;
      this.zombies.push(z);
      spawned++;
    }

    if (spawned > 0) {
      this.gunfireHeat = Math.max(0, this.gunfireHeat - 1.35);
      this.gunfireSpawnCooldown = Math.max(3.2, 5.5 - companionCount * 0.45);
    }
  }

  public spawnExtractionWave(
    center: Vec2,
    worldW: number,
    worldH: number,
    waveIndex: number,
    companionCount = 0,
  ): void {
    const count = 4 + (waveIndex >= 2 ? 1 : 0) + Math.round(companionCount * 1.5);
    for (let i = 0; i < count; i++) {
      const t = count > 1 ? i / (count - 1) : 0.5;
      // Approach cleanly from west/north open approaches toward the SE helipad
      const a = Math.PI * (0.72 + t * 0.76) + (Math.random() - 0.5) * 0.16;
      const r = 390 + Math.random() * 120;
      const sx = Math.max(60, Math.min(worldW - 60, center.x + Math.cos(a) * r));
      let sy = Math.max(60, Math.min(worldH - 60, center.y + Math.sin(a) * r));
      if (sx >= 3790 && sx <= 4350 && sy >= 2570 && sy <= 3070) {
        sy = 3135;
      }
      const type: ZombieType =
        waveIndex === 1 && i === 0
          ? 'feral'
          : i % 2 === 1
            ? 'plague'
            : 'walker';
      const z = this.createZombie(sx, sy, type, false);
      z.state = 'chase';
      z.alertTarget = { x: center.x, y: center.y };
      z.alertTimer = 20;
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
  ): void {
    const playerHiddenInBush = this.isPlayerInBush(player, bushes);

    // Cleanup dead zombies
    for (let i = this.zombies.length - 1; i >= 0; i--) {
      if (this.zombies[i].hp <= 0) {
        this.zombies.splice(i, 1);
      }
    }

    for (const z of this.zombies) {
      if (z.hurtFlashTimer > 0) z.hurtFlashTimer = Math.max(0, z.hurtFlashTimer - dt);
      if (z.attackCooldown > 0) z.attackCooldown = Math.max(0, z.attackCooldown - dt);
      if (z.attackAnimTimer > 0) z.attackAnimTimer = Math.max(0, z.attackAnimTimer - dt);

      // Update executed, downed, or staggered states
      if (z.state === 'executed') {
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
        z.stateTimer -= dt;
        z.vel.x *= Math.exp(-8 * dt);
        z.vel.y *= Math.exp(-8 * dt);
        this.moveAndCollide(z, dt, walls, fences, doors, worldW, worldH);
        if (z.stateTimer <= 0) {
          z.isCounterStaggered = false;
          z.parryStunned = false;
          z.state = z.alertTarget ? 'chase' : 'wander';
        }
        continue;
      }

      // Check sight of player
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
        dToPlayer <= sightRange &&
        inFov &&
        hasLineOfSight(z.pos, player.pos, segments);

      if (canSeePlayer) {
        if (z.state !== 'chase' && z.state !== 'windup' && z.state !== 'attack' && Math.random() < 0.35) {
          sound.playZombieGroan();
        }
        z.alertTarget = { x: player.pos.x, y: player.pos.y };
        z.alertTimer = 4.5;
        if (z.state !== 'windup' && z.state !== 'attack') {
          z.state = 'chase';
        }
      }

      // Screamer special windup -> shriek
      if (z.type === 'screamer' && z.state === 'chase' && dToPlayer < 250 && canSeePlayer) {
        z.state = 'windup';
        z.stateTimer = 0.95;
        z.windupMaxTimer = 0.95;
        sound.playAttackTelegraph();
        particles.addFloatingText(z.pos, 'SCREAMER!', '#facc15');
      }

      if (z.state === 'windup') {
        z.stateTimer -= dt;
        z.angle = angleToPlayer;
        z.vel.x *= Math.exp(-10 * dt);
        z.vel.y *= Math.exp(-10 * dt);
        if (z.stateTimer <= 0) {
          if (z.type === 'screamer') {
            sound.playScreamerShriek();
            noise.emit(z.pos, 660, 'zombie', this.zombies, segments, nowSeconds);
            particles.addFloatingText(z.pos, 'SHRIEK!!', '#ef4444');
            camera.addShake(0.26);
            if (dToPlayer < 175 && player.dodgeTimer <= 0) {
              player.stunTimer = Math.max(player.stunTimer, 0.55);
              particles.addFloatingText(player.pos, 'STUNNED!', '#fbbf24');
              interruptPlayerBandage(player, particles);
            }
            z.state = 'chase';
            z.attackCooldown = 4.5;
          } else if (
            player.parryTimer > 0 &&
            dToPlayer <= z.radius + player.radius + 34 &&
            player.alive &&
            hasLineOfSight(z.pos, player.pos, solidSegments)
          ) {
            combat.triggerParrySuccess(z, player, particles, sound, camera);
          } else {
            // Melee lunge / bite completion
            z.attackAnimTimer = 0.24;
            z.vel.x = Math.cos(z.angle) * 165;
            z.vel.y = Math.sin(z.angle) * 165;
            if (
              dToPlayer <= z.radius + player.radius + 20 &&
              player.dodgeTimer <= 0 &&
              player.alive &&
              hasLineOfSight(z.pos, player.pos, solidSegments)
            ) {
              this.damagePlayer(z, player, particles, sound, camera, combat, this.zombies, segments, noise, nowSeconds);
            }
            z.state = 'chase';
            z.attackCooldown = z.type === 'feral' ? 0.65 : 1.05;
          }
        }
        continue;
      }

      // Bloater proximity detonation
      if (
        z.type === 'bloater' &&
        player.alive &&
        dToPlayer < z.radius + player.radius + 20 &&
        hasLineOfSight(z.pos, player.pos, solidSegments)
      ) {
        z.hp = 0;
        combat.triggerBloaterPop(z, player, this.zombies, segments, noise, particles, sound, nowSeconds);
        continue;
      }

      // Movement & state decision
      let moveTarget: Vec2 | null = null;
      let moveSpeed = z.speed;

      if (z.state === 'chase') {
        if (!canSeePlayer) {
          z.alertTimer -= dt;
          if (z.alertTimer <= 0 || !z.alertTarget) {
            z.state = 'wander';
            z.alertTarget = null;
          } else {
            moveTarget = z.alertTarget;
          }
        } else {
          z.alertTarget = { x: player.pos.x, y: player.pos.y };
          moveTarget = z.alertTarget;
        }

        // Start melee windup if close to player
        if (
          player.alive &&
          dToPlayer <= z.radius + player.radius + 16 &&
          z.attackCooldown <= 0 &&
          z.type !== 'screamer' &&
          hasLineOfSight(z.pos, player.pos, solidSegments)
        ) {
          z.state = 'windup';
          z.stateTimer = z.type === 'feral' ? 0.42 : 0.56;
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
        // Wander near homePos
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

      if (moveTarget) {
        const dx = moveTarget.x - z.pos.x;
        const dy = moveTarget.y - z.pos.y;
        const d = Math.hypot(dx, dy);
        if (d > 4) {
          const targetAngle = Math.atan2(dy, dx);
          const diff = angleDiff(z.angle, targetAngle);
          z.angle += diff * Math.min(1, dt * 8);
          z.vel.x = (dx / d) * moveSpeed;
          z.vel.y = (dy / d) * moveSpeed;
        }
      } else {
        z.vel.x *= Math.exp(-8 * dt);
        z.vel.y *= Math.exp(-8 * dt);
      }

      this.moveAndCollide(z, dt, walls, fences, doors, worldW, worldH);

      const zSpeed = Math.hypot(z.vel.x, z.vel.y);
      if (zSpeed > 15) {
        z.walkCycle += zSpeed * dt * (z.type === 'feral' ? 0.11 : 0.078);
        if (z.type === 'feral' && Math.random() < 0.25) {
          particles.spawnDust(z.pos, z.angle, 1);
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

    // Zombie-zombie soft separation
    for (let i = 0; i < this.zombies.length; i++) {
      for (let j = i + 1; j < this.zombies.length; j++) {
        resolveCircleCircle(
          this.zombies[i].pos,
          this.zombies[i].radius,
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

  private moveAndCollide(
    z: Zombie,
    dt: number,
    walls: Rect[],
    fences: Rect[],
    doors: Door[],
    worldW: number,
    worldH: number,
  ): void {
    const dx = z.vel.x * dt;
    const dy = z.vel.y * dt;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 5));
    const sx = dx / steps;
    const sy = dy / steps;
    for (let i = 0; i < steps; i++) {
      z.pos.x += sx;
      z.pos.y += sy;
      this.resolveWorldCollision(z, walls, fences, doors, worldW, worldH);
    }
  }

  private resolveWorldCollision(
    z: Zombie,
    walls: Rect[],
    fences: Rect[],
    doors: Door[],
    worldW: number,
    worldH: number,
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
    z.pos.x = Math.max(z.radius, Math.min(worldW - z.radius, z.pos.x));
    z.pos.y = Math.max(z.radius, Math.min(worldH - z.radius, z.pos.y));
  }
}
