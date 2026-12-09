import { getBaseRestPlagueCure } from '../data/baseUpgrades';
import { cloneMelee, cloneRanged, RESOURCE_META } from '../data/catalog';
import type { SoundEngine } from '../audio/SoundEngine';
import { dist, hasLineOfSight } from '../engine/Physics';
import type { FogOfWar } from './FogOfWar';
import type { ParticleSystem } from './ParticleSystem';
import type { NoiseSystem } from './NoiseSystem';
import {
  getWitsCrashChance,
  getWitsNoiseMult,
  getWitsSearchSpeedMult,
} from '../data/skills';
import type {
  Building,
  CommunityState,
  Container,
  Door,
  PlagueHeart,
  Segment,
  SkillId,
  Survivor,
  VantagePoint,
  Zombie,
} from '../types/game';

export interface InteractionPrompt {
  kind: 'door' | 'container' | 'rucksack_swap' | 'locker' | 'vantage' | 'npc';
  pos: { x: number; y: number };
  label: string;
  subLabel?: string;
  progress?: number;
  fastSearch?: boolean;
}

export interface SurveyDiscoveryStats {
  buildings: number;
  containers: number;
  hearts: number;
}

export class ScavengeSystem {
  private searchAudioTimer = 0;

  public getNearestDoor(
    player: Survivor,
    doors: Door[],
    doorLosSegments: Segment[] = [],
    maxDist = 66,
  ): Door | null {
    let best: Door | null = null;
    let bestD = maxDist;
    for (const d of doors) {
      if (d.broken) continue;
      const cx = d.closedRect.x + d.closedRect.w * 0.5;
      const cy = d.closedRect.y + d.closedRect.h * 0.5;
      const doorPos = { x: cx, y: cy };
      const dd = dist(player.pos, doorPos);
      if (dd < bestD && (doorLosSegments.length === 0 || hasLineOfSight(player.pos, doorPos, doorLosSegments))) {
        bestD = dd;
        best = d;
      }
    }
    return best;
  }

  public getNearestContainer(
    player: Survivor,
    containers: Container[],
    solidSegments: Segment[] = [],
    maxDist = 74,
  ): Container | null {
    let best: Container | null = null;
    let bestD = maxDist;
    for (const c of containers) {
      const dd = dist(player.pos, c.pos);
      if (dd < bestD && (solidSegments.length === 0 || hasLineOfSight(player.pos, c.pos, solidSegments))) {
        bestD = dd;
        best = c;
      }
    }
    return best;
  }

  public getNearestVantage(
    player: Survivor,
    vantagePoints: VantagePoint[],
    solidSegments: Segment[] = [],
  ): VantagePoint | null {
    let best: VantagePoint | null = null;
    let bestD = Infinity;
    for (const vp of vantagePoints) {
      if (vp.surveyed) continue;
      const dd = dist(player.pos, vp.pos);
      if (
        dd <= vp.interactRadius &&
        dd < bestD &&
        (solidSegments.length === 0 || hasLineOfSight(player.pos, vp.pos, solidSegments))
      ) {
        bestD = dd;
        best = vp;
      }
    }
    return best;
  }

  public getPrompt(
    player: Survivor,
    containers: Container[],
    doors: Door[],
    vantagePoints: VantagePoint[],
    isFastHeld: boolean,
    inputMode: 'desktop' | 'touch' | 'gamepad' = 'desktop',
    solidSegments: Segment[] = [],
    doorLosSegments: Segment[] = [],
  ): InteractionPrompt | null {
    const touchMode = inputMode === 'touch';
    const gpMode = inputMode === 'gamepad';
    const vantage = this.getNearestVantage(player, vantagePoints, solidSegments);
    if (vantage) {
      return {
        kind: 'vantage',
        pos: { x: vantage.pos.x, y: vantage.pos.y - 34 },
        label: touchMode
          ? `Hold CLIMB to Survey ${vantage.name}`
          : gpMode
            ? `Hold [A] Climb & Survey ${vantage.name}`
            : `Hold [E] Climb & Survey ${vantage.name}`,
        subLabel: touchMode
          ? `Reveals ${vantage.sectorName} on Map`
          : gpMode
            ? `Reveals ${vantage.sectorName} on Map [View]`
            : `Reveals ${vantage.sectorName} on Map [M]`,
        progress: vantage.surveyProgress,
      };
    }

    const container = this.getNearestContainer(player, containers, solidSegments);
    if (container) {
      if (container.isSupplyLocker) {
        return {
          kind: 'locker',
          pos: { x: container.pos.x, y: container.pos.y - 26 },
          label: player.rucksack
            ? touchMode
              ? `Tap DEPOSIT (${player.rucksack.label})`
              : gpMode
                ? `[A] Deposit ${player.rucksack.label}`
                : `[E] Deposit ${player.rucksack.label}`
            : touchMode
              ? 'Tap REST & Resupply'
              : gpMode
                ? '[Y] Rest & Resupply'
                : '[H] Rest & Resupply',
          subLabel: player.rucksack
            ? touchMode
              ? 'Tap REST to Heal & Resupply'
              : gpMode
                ? '[Y] Rest & Resupply'
                : '[H] Rest & Resupply'
            : 'Safe Zone Supply Locker',
        };
      }
      if (!container.searched) {
        if (container.isBodyLoot) {
          const preview = container.items.map((i) => i.label).slice(0, 2).join(' • ');
          return {
            kind: 'container',
            pos: { x: container.pos.x, y: container.pos.y - 24 },
            label: touchMode
              ? `Hold LOOT to Search ${container.label}`
              : gpMode
                ? `Hold [A] Loot ${container.label}`
                : `Hold [E] Loot ${container.label}`,
            subLabel: preview || 'Fallen gear & ammunition',
            progress: container.searchProgress,
          };
        }
        return {
          kind: 'container',
          pos: { x: container.pos.x, y: container.pos.y - 24 },
          label: isFastHeld
            ? touchMode
              ? `Fast Searching ${container.label}...`
              : gpMode
                ? `[LB+A] Fast Search ${container.label}`
                : `[Shift+E] Fast Search ${container.label}`
            : touchMode
              ? `Hold LOOT to Search ${container.label}`
              : gpMode
                ? `Hold [A] Search ${container.label}`
                : `Hold [E] Search ${container.label}`,
          subLabel: isFastHeld
            ? 'High noise risk!'
            : touchMode
              ? 'Hold FAST for quick noisy search'
              : gpMode
                ? 'Hold [LB+A] for Fast Search'
                : 'Hold [Shift+E] for Fast Search',
          progress: container.searchProgress,
          fastSearch: isFastHeld,
        };
      }
      if (container.containsRucksack) {
        return {
          kind: 'rucksack_swap',
          pos: { x: container.pos.x, y: container.pos.y - 24 },
          label: player.rucksack
            ? touchMode
              ? `Tap SWAP for ${container.containsRucksack.label}`
              : gpMode
                ? `[A] Swap for ${container.containsRucksack.label}`
                : `[E] Swap for ${container.containsRucksack.label}`
            : touchMode
              ? `Tap SWAP to Take ${container.containsRucksack.label}`
              : gpMode
                ? `[A] Take ${container.containsRucksack.label}`
                : `[E] Take ${container.containsRucksack.label}`,
        };
      }
    }

    const door = this.getNearestDoor(player, doors, doorLosSegments);
    if (door) {
      const cx = door.closedRect.x + door.closedRect.w * 0.5;
      const cy = door.closedRect.y + door.closedRect.h * 0.5;
      return {
        kind: 'door',
        pos: { x: cx, y: cy - 22 },
        label: door.isOpen
          ? touchMode
            ? 'Tap DOOR to Close'
            : gpMode
              ? '[A] Close Door'
              : '[E] Close Door'
          : touchMode
            ? 'Tap DOOR to Open'
            : gpMode
              ? '[A] Open Door'
              : '[E] Open Door',
      };
    }

    return null;
  }

  public update(
    dt: number,
    player: Survivor,
    community: CommunityState,
    buildings: Building[],
    containers: Container[],
    doors: Door[],
    vantagePoints: VantagePoint[],
    plagueHearts: PlagueHeart[],
    fog: FogOfWar,
    zombies: Zombie[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    ePressed: boolean,
    eHeld: boolean,
    shiftHeld: boolean,
    hPressed: boolean,
    nowSeconds: number,
    onVantageSurveyed: (vp: VantagePoint, stats: SurveyDiscoveryStats) => void,
    onProgressChanged?: () => void,
    onSkillXp?: (skill: SkillId, xp: number) => void,
    doorLosSegments: Segment[] = [],
  ): void {
    player.isSearching = false;
    player.isFastSearching = false;

    const vantage = this.getNearestVantage(player, vantagePoints, segments);
    if (vantage && eHeld) {
      player.isSearching = true;
      vantage.surveyProgress = Math.min(1, vantage.surveyProgress + dt / 2.1);
      this.searchAudioTimer -= dt;
      if (this.searchAudioTimer <= 0) {
        this.searchAudioTimer = 0.36;
        sound.playSearchTick(false);
        noise.emit(player.pos, 48, 'player', zombies, segments, nowSeconds);
      }
      if (vantage.surveyProgress >= 1) {
        this.completeVantageSurvey(
          vantage,
          buildings,
          containers,
          plagueHearts,
          fog,
          particles,
          sound,
          onVantageSurveyed,
        );
      }
      return;
    }

    const container = this.getNearestContainer(player, containers, segments);

    if (container && container.isSupplyLocker) {
      if (ePressed && player.rucksack) {
        const res = player.rucksack.resource;
        community.resources[res] += player.rucksack.amount;
        const meta = RESOURCE_META[res];
        particles.addFloatingText(
          player.pos,
          `+${player.rucksack.amount} ${meta.short} DEPOSITED`,
          meta.color,
        );
        player.rucksack = null;
        sound.playDeposit();
        onProgressChanged?.();
        return;
      }
      if (hPressed) {
        player.fatigueCap = player.maxStamina;
        player.hp = player.maxHp;
        player.stamina = player.maxStamina;
        const plagueCure = getBaseRestPlagueCure(community.baseUpgrades);
        player.plagueInfection = Math.max(0, player.plagueInfection - plagueCure);
        let msg = 'RESTED & HEALED';
        if ((community.baseUpgrades.workshop ?? 0) >= 1) {
          player.meleeWeapon.durability = player.meleeWeapon.maxDurability;
          msg = 'RESTED & REPAIRED';
        }
        if (player.ammoReserve < 18 && community.resources.ammo > 0) {
          community.resources.ammo -= 1;
          player.ammoReserve += 12;
          msg = 'RESTED +12 AMMO';
        }
        particles.addFloatingText(player.pos, msg, '#6ee7b7');
        sound.playDeposit();
        onProgressChanged?.();
        return;
      }
    }

    // Rucksack pickup / swap on already searched container
    if (container && container.searched && container.containsRucksack && ePressed) {
      const prev = player.rucksack;
      player.rucksack = container.containsRucksack;
      container.containsRucksack = prev;
      particles.addFloatingText(
        player.pos,
        `EQUIPPED ${player.rucksack.label.toUpperCase()}`,
        RESOURCE_META[player.rucksack.resource].color,
      );
      sound.playDeposit();
      onProgressChanged?.();
      return;
    }

    // Door toggle on single E press when not actively starting/finishing a container
    if (ePressed && (!container || container.isSupplyLocker || container.searched)) {
      const door = this.getNearestDoor(player, doors, doorLosSegments);
      if (door) {
        door.isOpen = !door.isOpen;
        sound.playDoor();
        noise.emit(player.pos, 65, 'player', zombies, segments, nowSeconds);
        onProgressChanged?.();
        return;
      }
    }

    // Hold E to search container
    if (container && !container.isSupplyLocker && !container.searched && eHeld) {
      const fast = !container.isBodyLoot && shiftHeld;
      player.isSearching = true;
      player.isFastSearching = fast;
      const witsSpeed = getWitsSearchSpeedMult(player.skills);
      const witsNoise = getWitsNoiseMult(player.skills);
      const rate = (container.isBodyLoot ? 1 / 0.65 : fast ? 1 / 0.95 : 1 / 2.4) * witsSpeed;
      const prevProg = container.searchProgress;
      container.searchProgress = Math.min(1, container.searchProgress + dt * rate);

      this.searchAudioTimer -= dt;
      if (this.searchAudioTimer <= 0) {
        this.searchAudioTimer = fast ? 0.22 : 0.42;
        sound.playSearchTick(fast);
        noise.emit(
          player.pos,
          Math.round((container.isBodyLoot ? 24 : fast ? 115 : 42) * witsNoise),
          'player',
          zombies,
          segments,
          nowSeconds,
        );
      }

      // Fast search crash roll once past 45% (building containers only)
      if (!container.isBodyLoot && fast && !container.crashed && prevProg < 0.45 && container.searchProgress >= 0.45) {
        if (Math.random() < getWitsCrashChance(player.skills)) {
          container.crashed = true;
          container.searchProgress = Math.max(0.18, container.searchProgress - 0.22);
          player.stunTimer = 0.35;
          sound.playCrashClatter();
          noise.emit(container.pos, Math.round(430 * witsNoise), 'player', zombies, segments, nowSeconds);
          particles.addFloatingText(container.pos, 'CLATTER!!', '#f97316');
          particles.spawnSparks(container.pos, Math.random() * Math.PI * 2, 10, '#f97316');
        }
      }

      if (container.searchProgress >= 1) {
        this.completeSearch(container, containers, player, buildings, particles, sound);
        onSkillXp?.('wits', container.isBodyLoot ? 6 : 14);
        onProgressChanged?.();
      }
    }
  }

  private completeVantageSurvey(
    vp: VantagePoint,
    buildings: Building[],
    containers: Container[],
    plagueHearts: PlagueHeart[],
    fog: FogOfWar,
    particles: ParticleSystem,
    sound: SoundEngine,
    onVantageSurveyed: (vp: VantagePoint, stats: SurveyDiscoveryStats) => void,
  ): void {
    vp.surveyed = true;
    vp.surveyProgress = 1;
    vp.sweepAnimTimer = 1.65;

    let newBuildings = 0;
    for (const b of buildings) {
      const cx = b.bounds.x + b.bounds.w * 0.5;
      const cy = b.bounds.y + b.bounds.h * 0.5;
      if (dist(vp.pos, { x: cx, y: cy }) <= vp.revealRadius && !fog.isRevealed(cx, cy)) {
        newBuildings++;
      }
    }

    let newContainers = 0;
    for (const c of containers) {
      if (c.searched || c.isSupplyLocker) continue;
      if (dist(vp.pos, c.pos) <= vp.revealRadius && !fog.isRevealed(c.pos.x, c.pos.y)) {
        newContainers++;
      }
    }

    let newHearts = 0;
    for (const ph of plagueHearts) {
      if (ph.destroyed) continue;
      if (dist(vp.pos, ph.pos) <= vp.revealRadius && !fog.isRevealed(ph.pos.x, ph.pos.y)) {
        newHearts++;
      }
    }

    fog.revealCircle(vp.pos.x, vp.pos.y, vp.revealRadius);
    sound.playTowerSurvey();
    particles.spawnImpactRing(vp.pos, 110, '#2dd4bf', 3.5);
    particles.addFloatingText(vp.pos, `SECTOR SURVEYED: ${vp.sectorName.toUpperCase()}`, '#5eead4');

    onVantageSurveyed(vp, {
      buildings: newBuildings,
      containers: newContainers,
      hearts: newHearts,
    });
  }

  private completeSearch(
    container: Container,
    allContainers: Container[],
    player: Survivor,
    buildings: Building[],
    particles: ParticleSystem,
    sound: SoundEngine,
  ): void {
    container.searched = true;
    container.searchProgress = 1;

    const lootMessages: string[] = [];

    for (const item of container.items) {
      if (item.kind === 'consumable' && item.consumable) {
        const qty = item.count ?? 1;
        player.consumables[item.consumable] += qty;
        lootMessages.push(`+${item.label}`);
      } else if (item.kind === 'ammo') {
        const qty = item.count ?? 8;
        player.ammoReserve += qty;
        lootMessages.push(item.label || `+${qty} Ammo`);
      } else if (item.kind === 'melee' && item.weaponId) {
        const w = cloneMelee(item.weaponId);
        if (w.damage > player.meleeWeapon.damage) {
          player.stashedMelee.push(player.meleeWeapon);
          player.meleeWeapon = w;
          lootMessages.push(`Equipped ${w.name}!`);
        } else {
          player.stashedMelee.push(w);
          lootMessages.push(`Found ${w.name} [Tab]`);
        }
      } else if (item.kind === 'ranged' && item.weaponId) {
        const w = cloneRanged(item.weaponId);
        if (w.damage > player.rangedWeapon.damage && player.rangedWeapon.id !== w.id) {
          player.stashedRanged.push(player.rangedWeapon);
          player.rangedWeapon = w;
          lootMessages.push(`Equipped ${w.name}!`);
        } else {
          player.stashedRanged.push(w);
          lootMessages.push(`Found ${w.name} [Tab]`);
        }
      }
    }

    if (container.containsRucksack && !player.rucksack) {
      player.rucksack = container.containsRucksack;
      container.containsRucksack = null;
      lootMessages.push(`+ ${player.rucksack.label}`);
    } else if (container.containsRucksack) {
      lootMessages.push(`${container.containsRucksack.label} inside`);
    }

    if (lootMessages.length === 0) {
      lootMessages.push('Empty');
    }

    particles.addFloatingText(container.pos, lootMessages.join(' • '), '#fde047');
    sound.playDeposit();

    // Update building cleared flag if all containers inside are searched
    const b = buildings.find((bld) => bld.id === container.buildingId);
    if (b) {
      b.cleared = b.containers.every((cid) => {
        const c = allContainers.find((item) => item.id === cid);
        return c ? c.searched : true;
      });
    }
  }
}
