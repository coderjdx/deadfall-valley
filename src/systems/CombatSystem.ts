import type { SoundEngine } from '../audio/SoundEngine';
import { getActiveFirearm } from '../data/catalog';
import type { Camera } from '../engine/Camera';
import {
  angleDiff,
  dist,
  hasLineOfSight,
  lineCircleIntersect,
  raycastDistance,
} from '../engine/Physics';
import type {
  ActiveDecoy,
  ActiveFinisher,
  ConsumableType,
  HazardZone,
  NPCSurvivor,
  PlagueHeart,
  Projectile,
  Segment,
  Survivor,
  Vec2,
  Zombie,
} from '../types/game';
import type { NoiseSystem } from './NoiseSystem';
import type { ParticleSystem } from './ParticleSystem';

export function interruptPlayerBandage(player: Survivor, particles: ParticleSystem): void {
  if (player.bandageTimer > 0) {
    player.bandageTimer = 0;
    particles.addFloatingText(
      { x: player.pos.x, y: player.pos.y - 18 },
      'HEAL WASTED!',
      '#ef4444',
    );
  }
}

export function applyPlayerDamage(
  player: Survivor,
  rawDamage: number,
  particles: ParticleSystem,
  bypassArmor = false,
): { hpDamage: number; armorAbsorbed: number } {
  const cleanRaw = Math.max(0, rawDamage);
  if (!bypassArmor && player.armor && player.armor.armor > 0 && cleanRaw > 0) {
    const absorbed = Math.min(
      player.armor.armor,
      Math.max(1, Math.round(cleanRaw * player.armor.damageReduction)),
    );
    player.armor.armor = Math.max(0, player.armor.armor - absorbed);
    const hpDamage = Math.max(1, Math.round(cleanRaw - absorbed));
    player.hp = Math.max(0, player.hp - hpDamage);
    if (player.armor.armor <= 0) {
      player.armor = null;
      particles.addFloatingText({ x: player.pos.x, y: player.pos.y - 26 }, 'ARMOR BROKEN!', '#60a5fa');
    }
    return { hpDamage, armorAbsorbed: absorbed };
  }
  const hpDamage = Math.round(cleanRaw);
  player.hp = Math.max(0, player.hp - hpDamage);
  return { hpDamage, armorAbsorbed: 0 };
}

export interface CombatCallbacks {
  onZombieKilled: (z: Zombie, stealth: boolean) => void;
  onPlagueHeartDamaged: (ph: PlagueHeart, damage: number) => void;
  onHostileNpcKilled?: (npc: NPCSurvivor) => void;
  onNpcShot?: (npc: NPCSurvivor, wasHostile: boolean) => void;
  onPlayerShot?: () => void;
}

export class CombatSystem {
  private nextId = 1;
  public projectiles: Projectile[] = [];
  public decoys: ActiveDecoy[] = [];
  public hazards: HazardZone[] = [];
  public hitStopTimer = 0;
  public activeFinisher: ActiveFinisher | null = null;

  public getFinisherKind(
    player: Survivor,
    z: Zombie,
    segments: Segment[],
  ): 'stealth' | 'ground' | 'stagger' | null {
    if (z.hp <= 0 || z.state === 'executed') return null;
    if (z.type === 'juggernaut' && z.state !== 'downed') return null;
    if (z.state === 'downed') {
      return dist(player.pos, z.pos) <= 68 && hasLineOfSight(player.pos, z.pos, segments)
        ? 'ground'
        : null;
    }
    if (z.state === 'staggered' && z.isCounterStaggered && z.type !== 'bloater') {
      return dist(player.pos, z.pos) <= 68 && hasLineOfSight(player.pos, z.pos, segments)
        ? 'stagger'
        : null;
    }
    if (!player.isCrouching || z.type === 'feral' || z.type === 'bloater') return null;
    if (z.state === 'chase' || z.state === 'attack' || z.state === 'windup' || z.state === 'staggered') {
      return null;
    }
    if (dist(player.pos, z.pos) > 64) return null;
    // Must be behind or flanking (not directly in front)
    const toPlayer = Math.atan2(player.pos.y - z.pos.y, player.pos.x - z.pos.x);
    const inFront = Math.abs(angleDiff(z.angle, toPlayer)) < 0.75;
    if (inFront) return null;
    return hasLineOfSight(player.pos, z.pos, segments) ? 'stealth' : null;
  }

  public canStealthKill(player: Survivor, z: Zombie, segments: Segment[]): boolean {
    return this.getFinisherKind(player, z, segments) !== null;
  }

  public findStealthTarget(player: Survivor, zombies: Zombie[], segments: Segment[]): Zombie | null {
    let best: Zombie | null = null;
    let bestD = 72;
    for (const z of zombies) {
      if (!this.canStealthKill(player, z, segments)) continue;
      const d = dist(player.pos, z.pos);
      if (d < bestD) {
        bestD = d;
        best = z;
      }
    }
    return best;
  }

  public performStealthOrFinisher(
    player: Survivor,
    zombies: Zombie[],
    segments: Segment[],
  ): boolean {
    if (
      this.activeFinisher ||
      player.actionLockTimer > 0 ||
      player.dodgeTimer > 0 ||
      player.bandageTimer > 0
    ) {
      return false;
    }
    const target = this.findStealthTarget(player, zombies, segments);
    if (!target) return false;
    const kind = this.getFinisherKind(player, target, segments);
    if (!kind) return false;
    return this.startFinisher(player, target, kind, segments);
  }

  public startFinisher(
    player: Survivor,
    target: Zombie,
    kind: 'stealth' | 'ground' | 'stagger' | 'combo',
    segments: Segment[],
  ): boolean {
    if (!hasLineOfSight(player.pos, target.pos, segments)) {
      return false;
    }

    const wasCrouching = player.isCrouching;
    const duration = kind === 'stealth' ? 0.42 : 0.48;

    player.pendingMelee = null;
    player.meleeBuffered = false;
    player.parryTimer = 0;
    player.swingAnimTimer = 0;
    player.actionLockTimer = duration;
    player.finisherTimer = duration;

    if (kind !== 'stealth') {
      player.isCrouching = false;
    }

    const angleToTarget = Math.atan2(target.pos.y - player.pos.y, target.pos.x - player.pos.x);
    player.angle = angleToTarget;

    let anchorPos: Vec2;
    if (kind === 'stealth') {
      anchorPos = {
        x: target.pos.x - Math.cos(target.angle) * 24,
        y: target.pos.y - Math.sin(target.angle) * 24,
      };
    } else {
      anchorPos = {
        x: target.pos.x - Math.cos(angleToTarget) * 22,
        y: target.pos.y - Math.sin(angleToTarget) * 22,
      };
    }

    // Clamp finisher anchor so player never teleports/clips across a wall or fence
    const adx = anchorPos.x - player.pos.x;
    const ady = anchorPos.y - player.pos.y;
    const aDist = Math.hypot(adx, ady);
    if (aDist > 1) {
      const aAngle = Math.atan2(ady, adx);
      const hitDist = raycastDistance(player.pos, aAngle, aDist + player.radius, segments);
      if (hitDist < aDist + player.radius) {
        const safeDist = Math.max(0, hitDist - player.radius - 3);
        anchorPos = {
          x: player.pos.x + Math.cos(aAngle) * safeDist,
          y: player.pos.y + Math.sin(aAngle) * safeDist,
        };
      }
    }

    target.state = 'executed';
    target.parryStunned = false;
    target.vel.x = 0;
    target.vel.y = 0;

    this.activeFinisher = {
      kind,
      target,
      timer: duration,
      duration,
      startPos: { x: player.pos.x, y: player.pos.y },
      anchorPos,
      angle: angleToTarget,
      impactTriggered: false,
      wasCrouching,
    };
    return true;
  }

  public performParry(
    player: Survivor,
    zombies: Zombie[],
    segments: Segment[],
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
  ): boolean {
    if (
      player.parryCooldown > 0 ||
      player.parryTimer > 0 ||
      player.dodgeTimer > 0 ||
      player.stunTimer > 0 ||
      player.actionLockTimer > 0 ||
      player.bandageTimer > 0 ||
      player.isAiming ||
      this.activeFinisher !== null
    ) {
      return false;
    }

    player.pendingMelee = null;
    player.meleeBuffered = false;
    player.swingAnimTimer = 0;
    player.isCrouching = false;
    player.parryDuration = 0.28;
    player.parryTimer = 0.28;
    player.parryCooldown = 0.62;
    sound.playParrySwing();

    // Check if an attacker is already in the late parry window
    for (const z of zombies) {
      if (z.hp <= 0 || z.type === 'screamer' || z.type === 'bloater') continue;
      if (z.state === 'windup' && z.stateTimer <= 0.3) {
        const d = dist(player.pos, z.pos);
        if (d <= z.radius + player.radius + 42 && hasLineOfSight(player.pos, z.pos, segments)) {
          this.triggerParrySuccess(z, player, particles, sound, camera);
          return true;
        }
      }
    }

    return true;
  }

  public triggerParrySuccess(
    z: Zombie,
    player: Survivor,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
  ): void {
    const ang = Math.atan2(z.pos.y - player.pos.y, z.pos.x - player.pos.x);
    z.state = 'staggered';
    z.stateTimer = 1.5;
    z.staggerMaxTimer = 1.5;
    z.staggerDir = ang;
    z.isCounterStaggered = true;
    z.parryStunned = true;
    z.attackCooldown = 1.7;
    z.vel.x = Math.cos(ang) * 185;
    z.vel.y = Math.sin(ang) * 185;

    player.stamina = Math.min(player.fatigueCap, player.stamina + 14);
    player.parryCooldown = 0.16;
    player.parryTimer = 0;
    player.angle = ang;

    sound.playParrySuccess();
    particles.spawnImpactRing(z.pos, 42, '#38bdf8', 3.4);
    particles.spawnImpactRing(z.pos, 28, '#facc15', 2.4);
    particles.spawnSparks(
      { x: (player.pos.x + z.pos.x) * 0.5, y: (player.pos.y + z.pos.y) * 0.5 },
      ang,
      12,
      '#7dd3fc',
    );
    particles.addFloatingText({ x: z.pos.x, y: z.pos.y - 18 }, 'PARRIED!', '#38bdf8');
    camera.addShake(0.28);
    this.hitStopTimer = 0.075;
  }

  public performMelee(
    player: Survivor,
    zombies: Zombie[],
    segments: Segment[],
    particles: ParticleSystem,
  ): boolean {
    if (
      player.actionLockTimer > 0 ||
      player.reloadTimer > 0 ||
      player.bandageTimer > 0 ||
      this.activeFinisher !== null ||
      player.parryTimer > 0
    ) {
      return false;
    }

    if (player.attackCooldown > 0 || player.pendingMelee !== null) {
      if (player.attackCooldown <= 0.24 && !player.isAiming) {
        player.meleeBuffered = true;
      }
      return false;
    }

    // 4th-hit Finisher if 3-hit combo was landed
    if (player.comboStep === 3) {
      let target: Zombie | null = null;
      if (player.comboTargetId) {
        const cand = zombies.find((z) => z.id === player.comboTargetId);
        if (
          cand &&
          cand.hp > 0 &&
          cand.type !== 'bloater' &&
          cand.state !== 'executed' &&
          dist(player.pos, cand.pos) <= 84 &&
          hasLineOfSight(player.pos, cand.pos, segments)
        ) {
          target = cand;
        }
      }
      if (!target) {
        let bestD = 84;
        for (const z of zombies) {
          if (z.hp <= 0 || z.type === 'bloater' || z.state === 'executed') continue;
          if (z.state !== 'staggered' && z.state !== 'downed') continue;
          const d = dist(player.pos, z.pos);
          if (d < bestD && hasLineOfSight(player.pos, z.pos, segments)) {
            bestD = d;
            target = z;
          }
        }
      }
      player.comboStep = 0;
      player.comboTargetId = null;
      player.comboResetTimer = 0;
      player.meleeBuffered = false;
      if (target) {
        return this.startFinisher(player, target, 'combo', segments);
      }
    }

    // Attacking always forces the survivor out of stealth crouch
    player.isCrouching = false;
    player.meleeBuffered = false;

    const w = player.meleeWeapon;
    const comboIndex = Math.min(2, player.comboStep);
    const isHeavy = comboIndex === 2;
    const rawCost = isHeavy ? Math.round(w.staminaCost * 1.25) : w.staminaCost;
    const baseCost = Math.max(4, Math.round(rawCost * player.stats.staminaCostMult));
    const exhausted = player.stamina < baseCost * 0.4 || player.exhaustedTimer > 0;

    if (exhausted) {
      particles.addFloatingText(player.pos, 'EXHAUSTED!', '#fbbf24');
    } else {
      player.stamina = Math.max(0, player.stamina - baseCost);
      player.staminaRegenDelay = 0.62;
      if (player.stamina <= 0.5) {
        player.exhaustedTimer = 1.4;
        particles.addFloatingText(player.pos, 'EXHAUSTED!', '#f97316');
      }
    }

    const speedMult = exhausted ? 1.45 : 1;
    const totalDuration = w.swingSpeed * speedMult;
    const windup = w.windupTime * speedMult;

    player.lastSwingDir = comboIndex === 0 ? 1 : comboIndex === 1 ? -1 : 0;
    player.comboResetTimer = totalDuration + 0.72;
    player.swingAnimDuration = totalDuration;
    player.swingAnimTimer = totalDuration;
    player.attackCooldown = totalDuration + (isHeavy ? 0.08 : 0.02);

    player.pendingMelee = {
      timer: windup,
      maxTimer: windup,
      angle: player.angle,
      comboIndex,
      isHeavy,
      exhausted,
    };

    return true;
  }

  private resolveMeleeImpact(
    pending: NonNullable<Survivor['pendingMelee']>,
    player: Survivor,
    zombies: Zombie[],
    plagueHearts: PlagueHeart[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    callbacks: CombatCallbacks,
    nowSeconds: number,
    hostileNpcs: NPCSurvivor[] = [],
    damageMult = 1,
  ): void {
    const w = player.meleeWeapon;
    const comboMult = pending.comboIndex === 2 ? 1.3 : pending.comboIndex === 1 ? 1.12 : 1.0;
    const dmgScale = (pending.exhausted ? 0.6 : 1.0) * damageMult;
    const swingAngle = player.angle;

    // Step-in lunge on release
    const lunge = pending.exhausted ? 55 : pending.isHeavy ? 145 : 105;
    player.vel.x += Math.cos(swingAngle) * lunge;
    player.vel.y += Math.sin(swingAngle) * lunge;

    sound.playMeleeSwing(w.style === 'blade');
    particles.addMeleeArc(
      player.pos,
      swingAngle,
      w.arcRad,
      w.range,
      pending.isHeavy ? '#facc15' : w.color,
      player.lastSwingDir,
      pending.isHeavy,
    );
    noise.emit(player.pos, 110, 'player', zombies, segments, nowSeconds);

    let hitSomething = false;
    let strongImpact = false;
    let finisherCandidate: Zombie | null = null;

    for (const z of zombies) {
      if (z.hp <= 0 || z.state === 'executed') continue;
      const d = dist(player.pos, z.pos);
      if (d > w.range + z.radius) continue;
      const ang = Math.atan2(z.pos.y - player.pos.y, z.pos.x - player.pos.x);
      if (Math.abs(angleDiff(swingAngle, ang)) > w.arcRad * 0.56) continue;
      if (!hasLineOfSight(player.pos, z.pos, segments)) continue;

      hitSomething = true;
      const wasWindingUp = z.state === 'windup';
      const isJugg = z.type === 'juggernaut';
      const dmg = Math.max(8, Math.round(w.damage * comboMult * dmgScale));
      // Controlled knockback on Hits 1 & 2 keeps enemy inside combo reach
      const kbScale = pending.exhausted ? 0.5 : pending.isHeavy ? 0.72 : 0.52;
      const kb = w.knockback * kbScale * (isJugg ? 0.25 : 1);

      z.hp -= dmg;
      z.hurtFlashTimer = 0.16;
      z.vel.x += Math.cos(ang) * kb;
      z.vel.y += Math.sin(ang) * kb;

      if (z.hp > 0) {
        if (z.type !== 'bloater' && (!isJugg || z.state === 'downed') && !finisherCandidate) {
          finisherCandidate = z;
        }
        if (isJugg) {
          if (z.hp <= 55 && z.state !== 'downed' && (pending.isHeavy || wasWindingUp)) {
            z.state = 'downed';
            z.stateTimer = 2.8;
            z.chargeTimer = 0;
            strongImpact = true;
            particles.spawnImpactRing(z.pos, 42, '#facc15', 3.4);
            particles.addFloatingText(
              { x: z.pos.x, y: z.pos.y - 18 },
              'STAGGERED — EXECUTE!',
              '#facc15',
            );
          }
        } else if (wasWindingUp && !pending.exhausted) {
          z.state = 'staggered';
          z.stateTimer = 1.15;
          z.staggerMaxTimer = 1.15;
          z.staggerDir = ang;
          z.isCounterStaggered = true;
          strongImpact = true;
          particles.spawnImpactRing(z.pos, 34, '#facc15', 3.2);
          particles.addFloatingText(
            { x: z.pos.x, y: z.pos.y - 16 },
            'COUNTER STAGGER!',
            '#facc15',
          );
        } else if (pending.isHeavy && !pending.exhausted && z.type !== 'bloater') {
          // 3rd combo hit heavily staggers enemy to set up the 4th-hit Finisher
          z.state = 'staggered';
          z.stateTimer = 1.6;
          z.staggerMaxTimer = 1.6;
          z.staggerDir = ang;
          z.isCounterStaggered = true;
          strongImpact = true;
          particles.spawnImpactRing(z.pos, 36, '#facc15', 3.2);
          particles.addFloatingText(
            { x: z.pos.x, y: z.pos.y - 16 },
            'FINISHER READY!',
            '#facc15',
          );
        } else {
          // Hits 1 & 2 always stagger to combo cleanly into the next hit
          z.state = 'staggered';
          const stagTime = pending.exhausted ? 0.32 : 0.85;
          z.stateTimer = stagTime;
          z.staggerMaxTimer = stagTime;
          z.staggerDir = ang;
          z.isCounterStaggered = false;
          particles.spawnImpactRing(z.pos, 26, '#fde047', 2.4);
        }
        z.alertTarget = { x: player.pos.x, y: player.pos.y };
      } else {
        strongImpact = true;
        particles.spawnImpactRing(z.pos, 32, '#ef4444', 2.6);
        particles.addDyingCorpse(z, ang);
        callbacks.onZombieKilled(z, false);
      }

      if (z.type === 'bloater' && z.hp <= 0) {
        this.triggerBloaterPop(z, player, zombies, segments, noise, particles, sound, nowSeconds);
      } else if (z.type === 'cinder' && z.hp <= 0) {
        this.triggerCinderExplosion(
          z,
          player,
          zombies,
          segments,
          noise,
          particles,
          sound,
          camera,
          nowSeconds,
        );
      }

      particles.spawnBlood(z.pos, ang, 8, z.type === 'plague');
      particles.spawnSparks(z.pos, ang, 4, '#fde047');
      particles.addFloatingText(z.pos, `-${dmg}`, pending.isHeavy ? '#facc15' : '#f8fafc');
    }

    // Advance combo chain only when hitting an enemy
    if (hitSomething && !pending.exhausted) {
      if (pending.comboIndex < 2) {
        player.comboStep = pending.comboIndex + 1;
        player.comboTargetId = finisherCandidate?.id ?? null;
        player.comboResetTimer = 1.25;
      } else if (finisherCandidate) {
        player.comboStep = 3;
        player.comboTargetId = finisherCandidate.id;
        player.comboResetTimer = 1.55;
      } else {
        player.comboStep = 0;
        player.comboTargetId = null;
      }
    } else if (!hitSomething) {
      player.comboStep = 0;
      player.comboTargetId = null;
    }

    for (const ph of plagueHearts) {
      if (ph.destroyed) continue;
      const d = dist(player.pos, ph.pos);
      if (d > w.range + ph.radius) continue;
      const ang = Math.atan2(ph.pos.y - player.pos.y, ph.pos.x - player.pos.x);
      if (Math.abs(angleDiff(swingAngle, ang)) > w.arcRad * 0.65) continue;
      if (!hasLineOfSight(player.pos, ph.pos, segments)) continue;

      hitSomething = true;
      const dmg = Math.max(8, Math.round(w.damage * comboMult * dmgScale));
      ph.hurtFlashTimer = 0.15;
      callbacks.onPlagueHeartDamaged(ph, dmg);
      particles.spawnBlood(ph.pos, ang, 8, true);
      particles.spawnImpactRing(ph.pos, 32, '#fb7185', 2.5);
      particles.addFloatingText(ph.pos, `-${dmg}`, '#fb7185');
    }

    for (const npc of hostileNpcs) {
      if (!npc.alive) continue;
      const d = dist(player.pos, npc.pos);
      if (d > w.range + npc.radius) continue;
      const ang = Math.atan2(npc.pos.y - player.pos.y, npc.pos.x - player.pos.x);
      if (Math.abs(angleDiff(swingAngle, ang)) > w.arcRad * 0.56) continue;
      if (!hasLineOfSight(player.pos, npc.pos, segments)) continue;

      hitSomething = true;
      const dmg = Math.max(8, Math.round(w.damage * comboMult * dmgScale));
      const kb = w.knockback * 0.55;
      npc.hp -= dmg;
      npc.hurtFlashTimer = 0.16;
      npc.staggerTimer = 0.65;
      npc.telegraphTimer = 0;
      npc.aimTargetPos = null;
      npc.vel.x += Math.cos(ang) * kb;
      npc.vel.y += Math.sin(ang) * kb;
      particles.spawnBlood(npc.pos, ang, 8, false);
      particles.spawnImpactRing(npc.pos, 26, '#fde047', 2.2);
      particles.addFloatingText(npc.pos, `-${dmg}`, pending.isHeavy ? '#facc15' : '#f8fafc');
      if (npc.hp <= 0) {
        strongImpact = true;
        callbacks.onHostileNpcKilled?.(npc);
      }
    }

    if (hitSomething) {
      sound.playMeleeHit(w.style === 'blade');
      camera.addShake(strongImpact || pending.isHeavy ? 0.28 : 0.16);
      this.hitStopTimer = strongImpact || pending.isHeavy ? 0.068 : 0.05;
      w.durability = Math.max(1, w.durability - 1);
    }
  }

  public startReload(player: Survivor, sound: SoundEngine): boolean {
    if (player.bandageTimer > 0 || player.reloadTimer > 0) return false;
    const rw = getActiveFirearm(player);
    if (rw.ammoInMag >= rw.magSize || player.ammoReserve <= 0) return false;
    const reloadSec = rw.reloadTime / Math.max(0.5, player.stats.reloadSpeedMult);
    player.reloadDuration = reloadSec;
    player.reloadTimer = reloadSec;
    sound.playReload();
    return true;
  }

  public performShoot(
    player: Survivor,
    zombies: Zombie[],
    plagueHearts: PlagueHeart[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    callbacks: CombatCallbacks,
    nowSeconds: number,
    shootableNpcs: NPCSurvivor[] = [],
    damageMult = 1,
  ): boolean {
    if (
      player.attackCooldown > 0 ||
      player.reloadTimer > 0 ||
      player.actionLockTimer > 0 ||
      player.bandageTimer > 0 ||
      this.activeFinisher !== null
    ) {
      return false;
    }

    // Firing always breaks crouch
    player.isCrouching = false;

    const rw = getActiveFirearm(player);
    if (rw.ammoInMag <= 0) {
      sound.playEmptyClick();
      player.attackCooldown = 0.25;
      this.startReload(player, sound);
      return false;
    }

    rw.ammoInMag -= 1;
    player.attackCooldown = rw.fireRate;
    player.recoilTimer = 0.14;
    player.muzzleFlashTimer = 0.055;
    const isShotgun = rw.pellets > 1;
    sound.playGunshot(isShotgun, Boolean(rw.suppressed));
    camera.addShake(isShotgun ? 0.34 : 0.18);

    const barrelHit = raycastDistance(player.pos, player.angle, 22, segments);
    const muzzleOffset = Math.max(0, Math.min(20, barrelHit - 2));
    const muzzlePos = {
      x: player.pos.x + Math.cos(player.angle) * muzzleOffset,
      y: player.pos.y + Math.sin(player.angle) * muzzleOffset,
    };
    particles.spawnSparks(muzzlePos, player.angle, isShotgun ? 9 : 5, '#fde047');
    particles.spawnShellCasing(
      {
        x: player.pos.x + Math.cos(player.angle) * 10,
        y: player.pos.y + Math.sin(player.angle) * 10,
      },
      player.angle,
    );
    noise.emit(player.pos, rw.noiseRadius, 'gunfire', zombies, segments, nowSeconds);
    callbacks.onPlayerShot?.();

    const spread = player.isAiming
      ? rw.aimSpreadRad * Math.max(0.35, 1 - player.aimSteadyTimer * 0.7)
      : rw.spreadRad;
    const headshotChance = player.isAiming
      ? Math.min(0.85, 0.22 + player.aimSteadyTimer * 0.48)
      : 0.08;
    const friendlyStruckThisShot = new Set<string>();

    for (let p = 0; p < rw.pellets; p++) {
      const shotAngle = player.angle + (Math.random() - 0.5) * spread;
      const distFromPlayer = raycastDistance(player.pos, shotAngle, rw.range + muzzleOffset, segments);
      const wallDist =
        distFromPlayer <= muzzleOffset + 1
          ? 0
          : Math.min(
              Math.max(0, distFromPlayer - muzzleOffset),
              raycastDistance(muzzlePos, shotAngle, rw.range, segments),
            );
      const endPos = {
        x: muzzlePos.x + Math.cos(shotAngle) * wallDist,
        y: muzzlePos.y + Math.sin(shotAngle) * wallDist,
      };

      // Find closest entity hit along [muzzlePos, endPos]
      let bestT = 1.01;
      let hitZombie: Zombie | null = null;
      let hitHeart: PlagueHeart | null = null;
      let hitNpc: NPCSurvivor | null = null;

      for (const z of zombies) {
        if (z.hp <= 0) continue;
        const t = lineCircleIntersect(muzzlePos, endPos, z.pos, z.radius + 3);
        if (t !== null && t < bestT) {
          bestT = t;
          hitZombie = z;
          hitHeart = null;
          hitNpc = null;
        }
      }

      for (const npc of shootableNpcs) {
        if (!npc.alive) continue;
        const t = lineCircleIntersect(muzzlePos, endPos, npc.pos, npc.radius + 3);
        if (t !== null && t < bestT) {
          bestT = t;
          hitNpc = npc;
          hitZombie = null;
          hitHeart = null;
        }
      }

      for (const ph of plagueHearts) {
        if (ph.destroyed) continue;
        const t = lineCircleIntersect(muzzlePos, endPos, ph.pos, ph.radius + 3);
        if (t !== null && t < bestT) {
          bestT = t;
          hitHeart = ph;
          hitZombie = null;
          hitNpc = null;
        }
      }

      const finalEnd =
        bestT <= 1
          ? {
              x: muzzlePos.x + (endPos.x - muzzlePos.x) * bestT,
              y: muzzlePos.y + (endPos.y - muzzlePos.y) * bestT,
            }
          : endPos;

      // Tracer projectile visual (very fast, dies immediately after 1 tick of trail)
      this.projectiles.push({
        id: this.nextId++,
        pos: finalEnd,
        prevPos: { x: muzzlePos.x, y: muzzlePos.y },
        vel: { x: 0, y: 0 },
        damage: 0,
        headshotChance: 0,
        headshotMult: 1,
        rangeRemaining: 0,
        alive: true,
        flightTime: 0,
        maxFlightTime: 0.06,
      });

      if (hitZombie) {
        const isHeadshot = Math.random() < headshotChance;
        const dmg = Math.round(rw.damage * damageMult * (isHeadshot ? rw.headshotMult : 1));
        const kbMult = hitZombie.type === 'juggernaut' ? 0.22 : 1;
        hitZombie.hp -= dmg;
        hitZombie.hurtFlashTimer = 0.14;
        hitZombie.vel.x += Math.cos(shotAngle) * 115 * kbMult;
        hitZombie.vel.y += Math.sin(shotAngle) * 115 * kbMult;
        hitZombie.alertTarget = { x: player.pos.x, y: player.pos.y };
        if (hitZombie.hp > 0) {
          if (hitZombie.type === 'juggernaut') {
            if (hitZombie.hp <= 55 && isHeadshot && hitZombie.state !== 'downed') {
              hitZombie.state = 'downed';
              hitZombie.stateTimer = 2.6;
              hitZombie.chargeTimer = 0;
              particles.spawnImpactRing(hitZombie.pos, 40, '#facc15', 3);
              particles.addFloatingText(
                { x: hitZombie.pos.x, y: hitZombie.pos.y - 18 },
                'STAGGERED — EXECUTE!',
                '#facc15',
              );
            }
          } else if (hitZombie.state !== 'downed') {
            hitZombie.state = 'staggered';
            hitZombie.stateTimer = 0.34;
            hitZombie.staggerMaxTimer = 0.34;
            hitZombie.staggerDir = shotAngle;
            hitZombie.isCounterStaggered = false;
            particles.spawnImpactRing(hitZombie.pos, 22, '#fde047', 2);
          }
        } else {
          particles.addDyingCorpse(hitZombie, shotAngle);
          callbacks.onZombieKilled(hitZombie, false);
          if (hitZombie.type === 'bloater') {
            this.triggerBloaterPop(
              hitZombie,
              player,
              zombies,
              segments,
              noise,
              particles,
              sound,
              nowSeconds,
            );
          } else if (hitZombie.type === 'cinder') {
            this.triggerCinderExplosion(
              hitZombie,
              player,
              zombies,
              segments,
              noise,
              particles,
              sound,
              camera,
              nowSeconds,
            );
          }
        }
        particles.spawnBlood(hitZombie.pos, shotAngle, isHeadshot ? 11 : 6, hitZombie.type === 'plague');
        particles.addFloatingText(
          hitZombie.pos,
          isHeadshot ? `HEADSHOT -${dmg}` : `-${dmg}`,
          isHeadshot ? '#facc15' : '#f8fafc',
        );
      } else if (hitNpc) {
        const wasHostile =
          hitNpc.faction === 'militia' || Boolean(hitNpc.hostileToPlayer) || friendlyStruckThisShot.has(hitNpc.id);
        const isHeadshot = Math.random() < headshotChance;
        const dmg = Math.round(rw.damage * damageMult * (isHeadshot ? 1.5 : 1));
        hitNpc.hp -= dmg;
        hitNpc.hurtFlashTimer = 0.16;
        hitNpc.staggerTimer = 0.28;
        hitNpc.telegraphTimer = 0;
        hitNpc.aimTargetPos = null;
        hitNpc.vel.x += Math.cos(shotAngle) * 110;
        hitNpc.vel.y += Math.sin(shotAngle) * 110;
        particles.spawnBlood(hitNpc.pos, shotAngle, isHeadshot ? 11 : 6, false);
        particles.addFloatingText(
          hitNpc.pos,
          isHeadshot ? `HEADSHOT -${dmg}` : `-${dmg}`,
          isHeadshot ? '#facc15' : '#f8fafc',
        );
        if (hitNpc.hp <= 0) {
          callbacks.onHostileNpcKilled?.(hitNpc);
        } else if (!wasHostile) {
          friendlyStruckThisShot.add(hitNpc.id);
          callbacks.onNpcShot?.(hitNpc, false);
        }
      } else if (hitHeart) {
        const dmg = Math.round(rw.damage * damageMult);
        hitHeart.hurtFlashTimer = 0.14;
        callbacks.onPlagueHeartDamaged(hitHeart, dmg);
        particles.spawnBlood(finalEnd, shotAngle, 7, true);
        particles.addFloatingText(hitHeart.pos, `-${dmg}`, '#fb7185');
      } else if (wallDist < rw.range) {
        particles.spawnSparks(finalEnd, shotAngle + Math.PI, 4, '#cbd5e1');
      }
    }

    return true;
  }

  public useConsumable(
    player: Survivor,
    type: ConsumableType,
    particles: ParticleSystem,
    sound: SoundEngine,
  ): boolean {
    if (player.consumables[type] <= 0) {
      particles.addFloatingText(player.pos, 'NONE LEFT', '#94a3b8');
      return false;
    }

    if (type === 'bandage' || type === 'medkit') {
      if (player.bandageTimer > 0) return false;
      if (player.hp >= player.maxHp && (type === 'bandage' || player.plagueInfection <= 0)) {
        particles.addFloatingText(player.pos, 'HP FULL', '#94a3b8');
        return false;
      }
      if (player.dodgeTimer > 0 || player.stunTimer > 0 || this.activeFinisher !== null) {
        return false;
      }
      player.consumables[type] -= 1;
      if (player.consumables[type] <= 0 && player.equippedHeal === type) {
        player.equippedHeal = null;
      }
      const baseDur = type === 'medkit' ? 3.0 : 2.4;
      const dur = baseDur / Math.max(0.5, player.stats.bandageSpeedMult);
      player.bandageDuration = dur;
      player.bandageTimer = dur;
      player.pendingHealAmount = type === 'medkit' ? 85 : 38;
      player.pendingHealCuresPlague = type === 'medkit' ? 100 : 0;
      player.isAiming = false;
      player.isSprinting = false;
      player.pendingMelee = null;
      player.meleeBuffered = false;
      particles.addFloatingText(
        player.pos,
        type === 'medkit' ? 'APPLYING MEDKIT...' : 'BANDAGING...',
        type === 'medkit' ? '#34d399' : '#38bdf8',
      );
      sound.playSearchTick(false);
      return true;
    }

    if (type === 'snacks') {
      player.consumables.snacks -= 1;
      player.fatigueCap = Math.min(player.maxStamina, player.fatigueCap + 22);
      player.stamina = Math.min(player.fatigueCap, player.stamina + 58);
      particles.addFloatingText(player.pos, '+58 STAMINA • -FATIGUE', '#90be6d');
      sound.playDeposit();
      return true;
    }

    if (type === 'plague_cure') {
      if (player.plagueInfection <= 0) {
        particles.addFloatingText(player.pos, 'NOT INFECTED', '#94a3b8');
        return false;
      }
      player.consumables.plague_cure -= 1;
      player.plagueInfection = 0;
      particles.addFloatingText(player.pos, 'PLAGUE CURED!', '#6ee7b7');
      sound.playDeposit();
      return true;
    }

    return false;
  }

  public throwSelectedItem(
    player: Survivor,
    targetWorld: Vec2,
    particles: ParticleSystem,
    segments: Segment[] = [],
  ): boolean {
    if (player.bandageTimer > 0 || this.activeFinisher !== null) return false;
    const slot = player.equippedThrowable;
    if (!slot || player.throwableCount <= 0) {
      particles.addFloatingText(player.pos, 'NO THROWABLE', '#94a3b8');
      return false;
    }

    player.isCrouching = false;
    player.throwableCount = Math.max(0, player.throwableCount - 1);
    if (player.throwableCount <= 0) {
      player.equippedThrowable = null;
      player.throwableSelected = false;
    }
    const dx = targetWorld.x - player.pos.x;
    const dy = targetWorld.y - player.pos.y;
    const maxThrow = 340;
    const d = Math.hypot(dx, dy);
    let clampedD = Math.min(maxThrow, Math.max(40, d));
    const a = Math.atan2(dy, dx);
    if (segments.length > 0) {
      const hitDist = raycastDistance(player.pos, a, clampedD + 8, segments);
      if (hitDist < clampedD + 8) {
        clampedD = Math.max(12, hitDist - 12);
      }
    }
    const dest = {
      x: player.pos.x + Math.cos(a) * clampedD,
      y: player.pos.y + Math.sin(a) * clampedD,
    };

    const flight = 0.32 + (clampedD / maxThrow) * 0.22;
    this.projectiles.push({
      id: this.nextId++,
      pos: { x: player.pos.x, y: player.pos.y },
      prevPos: { x: player.pos.x, y: player.pos.y },
      vel: {
        x: (dest.x - player.pos.x) / flight,
        y: (dest.y - player.pos.y) / flight,
      },
      damage: 0,
      headshotChance: 0,
      headshotMult: 1,
      rangeRemaining: 0,
      alive: true,
      isThrowable: true,
      throwType: slot,
      targetPos: dest,
      flightTime: 0,
      maxFlightTime: flight,
    });
    return true;
  }

  public triggerBloaterPop(
    z: Zombie,
    _player: Survivor,
    zombies: Zombie[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    nowSeconds: number,
  ): void {
    sound.playBloaterPop();
    this.hazards.push({
      id: this.nextId++,
      kind: 'toxic',
      pos: { x: z.pos.x, y: z.pos.y },
      radius: 86,
      timer: 6.5,
      maxTimer: 6.5,
      damagePerSec: 18,
    });
    particles.addDecal(z.pos, 'plague', 32);
    particles.addFloatingText(z.pos, 'TOXIC CLOUD!', '#8ac926');
    noise.emit(z.pos, 260, 'zombie', zombies, segments, nowSeconds);
    if (_player.alive && dist(_player.pos, z.pos) <= 86 + _player.radius && _player.dodgeTimer <= 0) {
      interruptPlayerBandage(_player, particles);
    }
  }

  public spawnAcidSpit(from: Vec2, target: Vec2): void {
    const d = dist(from, target);
    const flight = Math.max(0.32, Math.min(0.62, d / 480));
    this.projectiles.push({
      id: this.nextId++,
      pos: { x: from.x, y: from.y },
      prevPos: { x: from.x, y: from.y },
      vel: {
        x: (target.x - from.x) / flight,
        y: (target.y - from.y) / flight,
      },
      damage: 14,
      headshotChance: 0,
      headshotMult: 1,
      rangeRemaining: d + 40,
      alive: true,
      isAcidSpit: true,
      targetPos: { x: target.x, y: target.y },
      flightTime: 0,
      maxFlightTime: flight,
    });
  }

  public triggerCinderExplosion(
    z: Zombie,
    player: Survivor,
    zombies: Zombie[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    nowSeconds: number,
  ): void {
    if (z.cinderExploded) return;
    z.cinderExploded = true;

    sound.playMolotov();
    camera.addShake(0.42);
    this.hazards.push({
      id: this.nextId++,
      kind: 'fire',
      pos: { x: z.pos.x, y: z.pos.y },
      radius: 78,
      timer: 4.5,
      maxTimer: 4.5,
      damagePerSec: 22,
    });
    particles.addDecal(z.pos, 'scorch', 42);
    particles.spawnImpactRing(z.pos, 86, '#f97316', 3.8);
    particles.spawnSparks(z.pos, 0, 20, '#fb923c');
    particles.addFloatingText(z.pos, 'CINDER BLAST!', '#f97316');
    noise.emit(z.pos, 420, 'explosion', zombies, segments, nowSeconds);

    if (player.alive && dist(player.pos, z.pos) <= 82 + player.radius && player.dodgeTimer <= 0) {
      const { hpDamage } = applyPlayerDamage(player, 24, particles);
      player.hurtFlashTimer = 0.28;
      particles.addFloatingText(player.pos, `-${hpDamage} BLAST`, '#f97316');
      interruptPlayerBandage(player, particles);
    }

    for (const other of zombies) {
      if (other.id === z.id || other.hp <= 0 || other.type === 'cinder') continue;
      if (dist(other.pos, z.pos) <= 90 + other.radius) {
        other.hp -= 36;
        other.hurtFlashTimer = 0.14;
      }
    }
  }

  public update(
    dt: number,
    player: Survivor,
    zombies: Zombie[],
    plagueHearts: PlagueHeart[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    callbacks: CombatCallbacks,
    nowSeconds: number,
    hostileNpcs: NPCSurvivor[] = [],
    damageMult = 1,
  ): void {
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
    }

    // Tick delayed melee windup -> impact resolution
    if (player.pendingMelee) {
      player.pendingMelee.timer -= dt;
      if (player.pendingMelee.timer <= 0) {
        const pending = player.pendingMelee;
        player.pendingMelee = null;
        this.resolveMeleeImpact(
          pending,
          player,
          zombies,
          plagueHearts,
          segments,
          noise,
          particles,
          sound,
          camera,
          callbacks,
          nowSeconds,
          hostileNpcs,
          damageMult,
        );
      }
    }

    // Tick choreographed execution / stealth kill
    if (this.activeFinisher) {
      this.updateActiveFinisher(
        dt,
        player,
        zombies,
        segments,
        noise,
        particles,
        sound,
        camera,
        callbacks,
        nowSeconds,
      );
    }

    // Update projectiles / tracers / throwables / acid spit
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.flightTime = (pr.flightTime ?? 0) + dt;
      if (pr.isAcidSpit) {
        pr.prevPos = { x: pr.pos.x, y: pr.pos.y };
        pr.pos.x += pr.vel.x * dt;
        pr.pos.y += pr.vel.y * dt;
        const hitWall = !hasLineOfSight(pr.prevPos, pr.pos, segments);
        if (hitWall || pr.flightTime >= (pr.maxFlightTime ?? 0.5)) {
          const splashPos = hitWall ? pr.prevPos : pr.pos;
          this.hazards.push({
            id: this.nextId++,
            kind: 'acid',
            pos: { x: splashPos.x, y: splashPos.y },
            radius: 54,
            timer: 4.8,
            maxTimer: 4.8,
            damagePerSec: 16,
          });
          particles.spawnImpactRing(splashPos, 54, '#a3e635', 2.8);
          particles.spawnSparks(splashPos, 0, 12, '#bef264');
          if (player.alive && dist(player.pos, splashPos) <= 42 + player.radius && player.dodgeTimer <= 0) {
            const { hpDamage } = applyPlayerDamage(player, 12, particles);
            player.hurtFlashTimer = 0.22;
            particles.addFloatingText(player.pos, `-${hpDamage} ACID!`, '#a3e635');
            interruptPlayerBandage(player, particles);
          }
          this.projectiles.splice(i, 1);
        }
        continue;
      }
      if (!pr.isThrowable) {
        if (pr.flightTime >= (pr.maxFlightTime ?? 0.05)) {
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      pr.prevPos = { x: pr.pos.x, y: pr.pos.y };
      pr.pos.x += pr.vel.x * dt;
      pr.pos.y += pr.vel.y * dt;

      if (pr.flightTime >= (pr.maxFlightTime ?? 0.4)) {
        if (pr.throwType === 'firecracker') {
          this.decoys.push({
            pos: { x: pr.pos.x, y: pr.pos.y },
            timer: 5.5,
            pulseTimer: 0,
          });
          sound.playFirecracker();
          noise.emit(pr.pos, 520, 'decoy', zombies, segments, nowSeconds);
          particles.addFloatingText(pr.pos, 'POP-POP-POP!', '#facc15');
        } else if (pr.throwType === 'molotov') {
          sound.playMolotov();
          camera.addShake(0.28);
          this.hazards.push({
            id: this.nextId++,
            kind: 'fire',
            pos: { x: pr.pos.x, y: pr.pos.y },
            radius: 92,
            timer: 7.0,
            maxTimer: 7.0,
            damagePerSec: 52,
          });
          particles.addDecal(pr.pos, 'scorch', 48);
          particles.spawnSparks(pr.pos, 0, 18, '#ff7b29');
          noise.emit(pr.pos, 410, 'explosion', zombies, segments, nowSeconds);
          // Instant splash damage on Plague Hearts & hostile NPCs
          for (const npc of hostileNpcs) {
            if (!npc.alive) continue;
            if (dist(npc.pos, pr.pos) <= 105) {
              npc.hp -= 80;
              npc.hurtFlashTimer = 0.2;
              particles.addFloatingText(npc.pos, '-80 BURN!', '#fb923c');
              if (npc.hp <= 0) {
                callbacks.onHostileNpcKilled?.(npc);
              }
            }
          }
          for (const ph of plagueHearts) {
            if (!ph.destroyed && dist(ph.pos, pr.pos) <= 105) {
              callbacks.onPlagueHeartDamaged(ph, 95);
              particles.addFloatingText(ph.pos, '-95 BURN!', '#fb923c');
            }
          }
        }
        this.projectiles.splice(i, 1);
      }
    }

    // Update Firecracker decoys
    for (let i = this.decoys.length - 1; i >= 0; i--) {
      const dec = this.decoys[i];
      dec.timer -= dt;
      dec.pulseTimer -= dt;
      if (dec.pulseTimer <= 0) {
        dec.pulseTimer = 0.72;
        sound.playFirecracker();
        noise.emit(dec.pos, 480, 'decoy', zombies, segments, nowSeconds);
        particles.spawnSparks(dec.pos, Math.random() * Math.PI * 2, 5, '#fde047');
      }
      if (dec.timer <= 0) {
        this.decoys.splice(i, 1);
      }
    }

    // Update Hazard Zones (Fire & Bloater Toxic Gas)
    for (let i = this.hazards.length - 1; i >= 0; i--) {
      const h = this.hazards[i];
      h.timer -= dt;
      if (Math.random() < 0.55) {
        particles.spawnEmber(h.pos, h.radius, h.kind);
      }

      if (h.kind === 'fire') {
        for (const z of zombies) {
          if (z.hp <= 0 || z.type === 'cinder') continue;
          if (dist(z.pos, h.pos) <= h.radius + z.radius) {
            z.hp -= h.damagePerSec * dt;
            z.hurtFlashTimer = 0.08;
            if (z.hp <= 0) {
              particles.addDyingCorpse(z, z.angle + Math.PI);
              callbacks.onZombieKilled(z, false);
            }
          }
        }
        for (const npc of hostileNpcs) {
          if (!npc.alive) continue;
          if (dist(npc.pos, h.pos) <= h.radius + npc.radius) {
            npc.hp -= h.damagePerSec * dt;
            npc.hurtFlashTimer = 0.08;
            if (npc.hp <= 0) {
              callbacks.onHostileNpcKilled?.(npc);
            }
          }
        }
        for (const ph of plagueHearts) {
          if (!ph.destroyed && dist(ph.pos, h.pos) <= h.radius + ph.radius) {
            callbacks.onPlagueHeartDamaged(ph, 26 * dt);
          }
        }
      } else if (h.kind === 'acid') {
        if (player.alive && dist(player.pos, h.pos) <= h.radius + player.radius && player.dodgeTimer <= 0) {
          player.hp = Math.max(0, player.hp - h.damagePerSec * dt);
          player.hurtFlashTimer = 0.12;
          interruptPlayerBandage(player, particles);
        }
        for (const z of zombies) {
          if (z.hp <= 0 || z.type === 'spitter') continue;
          if (dist(z.pos, h.pos) <= h.radius + z.radius) {
            z.hp -= 8 * dt;
            z.hurtFlashTimer = 0.06;
            if (z.hp <= 0) {
              particles.addDyingCorpse(z, z.angle + Math.PI);
              callbacks.onZombieKilled(z, false);
              if (z.type === 'cinder') {
                this.triggerCinderExplosion(
                  z,
                  player,
                  zombies,
                  segments,
                  noise,
                  particles,
                  sound,
                  camera,
                  nowSeconds,
                );
              }
            }
          }
        }
      } else if (h.kind === 'toxic' && player.alive) {
        if (dist(player.pos, h.pos) <= h.radius + player.radius && player.dodgeTimer <= 0) {
          player.hp = Math.max(0, player.hp - h.damagePerSec * dt);
          player.plagueInfection = Math.min(100, player.plagueInfection + 12 * dt);
          player.hurtFlashTimer = 0.12;
          interruptPlayerBandage(player, particles);
        }
      }

      if (h.timer <= 0) {
        this.hazards.splice(i, 1);
      }
    }
  }

  private updateActiveFinisher(
    dt: number,
    player: Survivor,
    zombies: Zombie[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    callbacks: CombatCallbacks,
    nowSeconds: number,
  ): void {
    const f = this.activeFinisher;
    if (!f) return;

    f.timer -= dt;
    const progress = Math.min(1, Math.max(0, 1 - f.timer / Math.max(0.05, f.duration)));

    // Smoothly snap survivor into choreographed position
    if (progress <= 0.32) {
      const k = Math.min(1, progress / 0.28);
      const ease = 1 - Math.pow(1 - k, 2);
      player.pos.x = f.startPos.x + (f.anchorPos.x - f.startPos.x) * ease;
      player.pos.y = f.startPos.y + (f.anchorPos.y - f.startPos.y) * ease;
    } else {
      player.pos.x = f.anchorPos.x;
      player.pos.y = f.anchorPos.y;
    }

    const toTarget = Math.atan2(f.target.pos.y - player.pos.y, f.target.pos.x - player.pos.x);
    player.angle = toTarget;

    // Impact beat midway through choreography
    if (!f.impactTriggered && progress >= 0.48) {
      f.impactTriggered = true;
      const t = f.target;
      t.hp = 0;

      const isStealth = f.kind === 'stealth';
      const ringColor = isStealth
        ? '#38bdf8'
        : f.kind === 'combo'
          ? '#facc15'
          : f.kind === 'stagger'
            ? '#fb923c'
            : '#ef4444';
      const label =
        isStealth
          ? 'STEALTH KILL'
          : f.kind === 'combo'
            ? 'COMBO FINISHER!'
            : f.kind === 'stagger'
              ? 'COUNTER FINISH!'
              : 'EXECUTION!';

      sound.playStealthKill();
      if (!isStealth) {
        sound.playMeleeHit(true);
      }

      particles.addMeleeArc(
        player.pos,
        toTarget,
        isStealth ? 1.45 : 1.75,
        56,
        ringColor,
        isStealth ? 1 : 0,
        !isStealth,
      );
      particles.spawnImpactRing(t.pos, f.kind === 'combo' ? 54 : 48, ringColor, 3.5);
      particles.spawnBlood(t.pos, toTarget, f.kind === 'combo' ? 18 : 16, t.type === 'plague');
      particles.spawnSparks(t.pos, toTarget, 7, ringColor);
      particles.addDyingCorpse(t, toTarget);
      particles.addFloatingText(t.pos, label, ringColor);

      noise.emit(t.pos, isStealth ? 38 : 95, 'player', zombies, segments, nowSeconds);
      camera.addShake(isStealth ? 0.24 : 0.36);
      this.hitStopTimer = 0.07;
      callbacks.onZombieKilled(t, isStealth);
      if (t.type === 'bloater') {
        this.triggerBloaterPop(t, player, zombies, segments, noise, particles, sound, nowSeconds);
      } else if (t.type === 'cinder') {
        this.triggerCinderExplosion(
          t,
          player,
          zombies,
          segments,
          noise,
          particles,
          sound,
          camera,
          nowSeconds,
        );
      }
    }

    if (f.timer <= 0) {
      if (f.kind === 'stealth') {
        player.isCrouching = f.wasCrouching;
      } else {
        player.isCrouching = false;
      }
      this.activeFinisher = null;
    }
  }
}
