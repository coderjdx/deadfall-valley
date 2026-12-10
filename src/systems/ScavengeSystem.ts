import { cloneArmor, cloneMelee, cloneRanged, CONSUMABLE_META, THROWABLE_META } from '../data/catalog';
import type { SoundEngine } from '../audio/SoundEngine';
import { dist, hasLineOfSight } from '../engine/Physics';
import type { FogOfWar } from './FogOfWar';
import type { ParticleSystem } from './ParticleSystem';
import type { NoiseSystem } from './NoiseSystem';
import type {
  Building,
  ConsumableType,
  Container,
  ContainerLootItem,
  Door,
  ExtractionZone,
  HealItemType,
  PlagueHeart,
  Segment,
  Survivor,
  VantagePoint,
  Zombie,
} from '../types/game';

export interface InteractionPrompt {
  kind: 'door' | 'container' | 'vantage' | 'npc' | 'extract' | 'swap';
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

  private isHealConsumable(c?: ConsumableType): c is HealItemType {
    return c === 'bandage' || c === 'medkit';
  }

  private getSwappableIndex(container: Container): number {
    return container.items.findIndex(
      (i) =>
        i.kind === 'melee' ||
        i.kind === 'ranged' ||
        i.kind === 'throwable' ||
        i.kind === 'armor' ||
        i.kind === 'consumable',
    );
  }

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
    extractionZone: ExtractionZone,
    isFastHeld: boolean,
    inputMode: 'desktop' | 'touch' | 'gamepad' = 'desktop',
    solidSegments: Segment[] = [],
    doorLosSegments: Segment[] = [],
  ): InteractionPrompt | null {
    const touchMode = inputMode === 'touch';
    const gpMode = inputMode === 'gamepad';

    if (dist(player.pos, extractionZone.pos) <= extractionZone.interactRadius) {
      if (extractionZone.state === 'idle') {
        return {
          kind: 'extract',
          pos: { x: extractionZone.pos.x, y: extractionZone.pos.y - 38 },
          label: touchMode
            ? 'Hold EVAC to Signal Extraction'
            : gpMode
              ? 'Hold [A] Signal Extraction'
              : 'Hold [E] Signal Extraction',
          subLabel: 'Fires signal flare — hold 25s until evac arrives!',
          progress: extractionZone.signalProgress,
        };
      }
      if (extractionZone.state === 'holding') {
        return {
          kind: 'extract',
          pos: { x: extractionZone.pos.x, y: extractionZone.pos.y - 38 },
          label: `EVAC INBOUND — HOLD OUT (${Math.ceil(extractionZone.holdTimer)}s)`,
          subLabel: 'Defend the Southport Helipad!',
          progress: 1 - extractionZone.holdTimer / Math.max(1, extractionZone.holdDuration),
        };
      }
    }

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
      const swapIdx = this.getSwappableIndex(container);
      if (swapIdx >= 0) {
        const swappable = container.items[swapIdx];
        const sub =
          swappable.kind === 'throwable'
            ? 'Replaces equipped throwable'
            : swappable.kind === 'consumable'
              ? 'Replaces recovery item slot'
              : swappable.kind === 'armor'
                ? 'Equips Armor (replaces current vest)'
                : swappable.kind === 'melee'
                  ? 'Replaces melee weapon'
                  : swappable.weaponId && cloneRanged(swappable.weaponId).slot === 'primary'
                    ? 'Equips in Main Weapon slot'
                    : 'Equips in Sidearm slot';
        return {
          kind: 'swap',
          pos: { x: container.pos.x, y: container.pos.y - 24 },
          label: touchMode
            ? `Tap SWAP for ${swappable.label}`
            : gpMode
              ? `[A] Swap for ${swappable.label}`
              : `[E] Swap for ${swappable.label}`,
          subLabel: sub,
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
    buildings: Building[],
    containers: Container[],
    doors: Door[],
    vantagePoints: VantagePoint[],
    extractionZone: ExtractionZone,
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
    nowSeconds: number,
    onVantageSurveyed: (vp: VantagePoint, stats: SurveyDiscoveryStats) => void,
    onExtractionSignaled?: () => void,
    onProgressChanged?: () => void,
    doorLosSegments: Segment[] = [],
  ): void {
    player.isSearching = false;
    player.isFastSearching = false;

    if (
      extractionZone.state === 'idle' &&
      dist(player.pos, extractionZone.pos) <= extractionZone.interactRadius &&
      eHeld
    ) {
      player.isSearching = true;
      extractionZone.signalProgress = Math.min(1, extractionZone.signalProgress + dt / 1.6);
      this.searchAudioTimer -= dt;
      if (this.searchAudioTimer <= 0) {
        this.searchAudioTimer = 0.34;
        sound.playSearchTick(false);
      }
      if (extractionZone.signalProgress >= 1) {
        onExtractionSignaled?.();
      }
      return;
    }

    const vantage = this.getNearestVantage(player, vantagePoints, segments);
    if (vantage && eHeld) {
      player.isSearching = true;
      vantage.surveyProgress = Math.min(1, vantage.surveyProgress + dt / 2.1);
      this.searchAudioTimer -= dt;
      if (this.searchAudioTimer <= 0) {
        this.searchAudioTimer = 0.36;
        sound.playSearchTick(false);
        noise.emit(player.pos, Math.round(48 * player.stats.stealthNoiseMult), 'player', zombies, segments, nowSeconds);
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

    // Swap weapon or throwable from searched container / fallen human pack
    if (container && container.searched && ePressed) {
      const swapIdx = this.getSwappableIndex(container);
      if (swapIdx >= 0) {
        this.performSwap(player, container, swapIdx, particles, sound);
        onProgressChanged?.();
        return;
      }
    }

    // Door toggle on single E press when not actively starting/finishing a container
    if (ePressed && (!container || container.searched)) {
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
    if (container && !container.searched && eHeld) {
      const fast = !container.isBodyLoot && shiftHeld;
      player.isSearching = true;
      player.isFastSearching = fast;
      const rate = container.isBodyLoot ? 1 / 0.65 : fast ? 1 / 0.95 : 1 / 2.4;
      const prevProg = container.searchProgress;
      container.searchProgress = Math.min(1, container.searchProgress + dt * rate);

      this.searchAudioTimer -= dt;
      if (this.searchAudioTimer <= 0) {
        this.searchAudioTimer = fast ? 0.22 : 0.42;
        sound.playSearchTick(fast);
        const rawSearchNoise = container.isBodyLoot ? 24 : fast ? 115 : 42;
        noise.emit(
          player.pos,
          Math.round(rawSearchNoise * player.stats.stealthNoiseMult),
          'player',
          zombies,
          segments,
          nowSeconds,
        );
      }

      // Fast search crash roll once past 45% (building containers only)
      if (!container.isBodyLoot && fast && !container.crashed && prevProg < 0.45 && container.searchProgress >= 0.45) {
        if (Math.random() < 0.24) {
          container.crashed = true;
          container.searchProgress = Math.max(0.18, container.searchProgress - 0.22);
          player.stunTimer = 0.35;
          sound.playCrashClatter();
          noise.emit(container.pos, 430, 'player', zombies, segments, nowSeconds);
          particles.addFloatingText(container.pos, 'CLATTER!!', '#f97316');
          particles.spawnSparks(container.pos, Math.random() * Math.PI * 2, 10, '#f97316');
        }
      }

      if (container.searchProgress >= 1) {
        this.completeSearch(container, containers, player, buildings, particles, sound, nowSeconds);
        onProgressChanged?.();
      }
    }
  }

  private performSwap(
    player: Survivor,
    container: Container,
    swapIdx: number,
    particles: ParticleSystem,
    sound: SoundEngine,
  ): void {
    const [picked] = container.items.splice(swapIdx, 1);
    if (!picked) return;

    let msg = `EQUIPPED ${picked.label.toUpperCase()}`;
    if (picked.kind === 'melee' && picked.weaponId) {
      const prev = player.meleeWeapon;
      player.meleeWeapon = cloneMelee(picked.weaponId);
      container.items.push({ kind: 'melee', weaponId: prev.id, label: prev.name });
      msg = `EQUIPPED ${player.meleeWeapon.name.toUpperCase()}`;
    } else if (picked.kind === 'ranged' && picked.weaponId) {
      const w = cloneRanged(picked.weaponId);
      if (typeof picked.ammoInMag === 'number') {
        w.ammoInMag = Math.max(0, Math.min(w.magSize, picked.ammoInMag));
      }
      if (w.slot === 'primary') {
        const prev = player.primaryWeapon;
        player.primaryWeapon = w;
        player.activeFirearmSlot = 'primary';
        player.reloadTimer = 0;
        if (prev) {
          container.items.push({ kind: 'ranged', weaponId: prev.id, ammoInMag: prev.ammoInMag, label: prev.name });
        }
      } else {
        const prev = player.sidearmWeapon;
        player.sidearmWeapon = w;
        player.activeFirearmSlot = 'sidearm';
        player.reloadTimer = 0;
        container.items.push({ kind: 'ranged', weaponId: prev.id, ammoInMag: prev.ammoInMag, label: prev.name });
      }
      msg = `EQUIPPED ${w.name.toUpperCase()}`;
    } else if (picked.kind === 'throwable' && picked.throwable) {
      const prev = player.equippedThrowable;
      const prevCount = player.throwableCount;
      const pickedCount = Math.min(5, Math.max(1, picked.count ?? 1));
      player.equippedThrowable = picked.throwable;
      player.throwableCount = pickedCount;
      if (prev && prevCount > 0) {
        container.items.push({
          kind: 'throwable',
          throwable: prev,
          count: prevCount,
          label: `${THROWABLE_META[prev].name} x${prevCount}`,
        });
      }
      msg = `EQUIPPED ${THROWABLE_META[picked.throwable].name.toUpperCase()} x${pickedCount}`;
    } else if (picked.kind === 'consumable' && picked.consumable === 'snacks') {
      const stamGain = 45 * Math.max(1, picked.count ?? 1);
      player.fatigueCap = Math.min(player.maxStamina, player.fatigueCap + Math.round(stamGain * 0.4));
      player.stamina = Math.min(player.fatigueCap, player.stamina + stamGain);
      msg = `ATE SNACK (+${stamGain} STAM)`;
    } else if (picked.kind === 'consumable' && picked.consumable === 'plague_cure') {
      const qty = Math.max(1, picked.count ?? 1);
      player.plagueInfection = 0;
      player.hp = Math.min(player.maxHp, player.hp + 15 * qty);
      msg = 'PLAGUE CURED!';
    } else if (picked.kind === 'consumable' && this.isHealConsumable(picked.consumable)) {
      const prev = player.equippedHeal;
      const prevCount = prev ? player.consumables[prev] : 0;
      const pickedCount = Math.min(5, Math.max(1, picked.count ?? 1));
      if (prev && prev !== picked.consumable) {
        player.consumables[prev] = 0;
      }
      player.equippedHeal = picked.consumable;
      player.consumables[picked.consumable] = pickedCount;
      if (prev && prev !== picked.consumable && prevCount > 0) {
        container.items.push({
          kind: 'consumable',
          consumable: prev,
          count: prevCount,
          label: `${CONSUMABLE_META[prev].short} x${prevCount}`,
        });
      }
      msg = `EQUIPPED ${CONSUMABLE_META[picked.consumable].short.toUpperCase()} x${pickedCount}`;
    } else if (picked.kind === 'armor' && picked.armorId) {
      const arm = cloneArmor(picked.armorId);
      const prev = player.armor;
      player.armor = arm;
      if (prev && prev.armor > 0) {
        container.items.push({ kind: 'armor', armorId: prev.id, label: prev.name });
      }
      msg = `EQUIPPED ${arm.name.toUpperCase()}`;
    }

    particles.addFloatingText(player.pos, msg, '#fde047');
    sound.playDeposit();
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
      if (c.searched) continue;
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
    nowSeconds: number,
  ): void {
    container.searched = true;
    container.searchedAt = nowSeconds;
    container.searchProgress = 1;

    const lootMessages: string[] = [];
    const remainingItems: ContainerLootItem[] = [];

    for (const item of container.items) {
      if (item.kind === 'consumable' && item.consumable) {
        const qty = item.count ?? 1;
        if (item.consumable === 'snacks') {
          if (player.stamina >= player.maxStamina - 5 && player.fatigueCap >= player.maxStamina - 5) {
            remainingItems.push(item);
            lootMessages.push(`${item.label} [E]`);
          } else {
            const stamGain = 45 * qty;
            player.fatigueCap = Math.min(player.maxStamina, player.fatigueCap + Math.round(stamGain * 0.4));
            player.stamina = Math.min(player.fatigueCap, player.stamina + stamGain);
            lootMessages.push(`Ate ${item.label} (+${stamGain} Stamina)`);
          }
        } else if (item.consumable === 'plague_cure') {
          if (player.plagueInfection <= 0 && player.hp >= player.maxHp - 5) {
            remainingItems.push(item);
            lootMessages.push(`${item.label} [E]`);
          } else {
            player.plagueInfection = 0;
            player.hp = Math.min(player.maxHp, player.hp + 15 * qty);
            lootMessages.push('Plague Cured! (+15 HP)');
          }
        } else if (this.isHealConsumable(item.consumable)) {
          const cur = player.equippedHeal;
          if (!cur || player.consumables[cur] <= 0) {
            player.equippedHeal = item.consumable;
            player.consumables[item.consumable] = Math.min(5, qty);
            lootMessages.push(`Equipped ${CONSUMABLE_META[item.consumable].short} x${player.consumables[item.consumable]}`);
          } else if (cur === item.consumable && player.consumables[cur] < 5) {
            player.consumables[cur] = Math.min(5, player.consumables[cur] + qty);
            lootMessages.push(`+${item.label}`);
          } else {
            remainingItems.push(item);
            lootMessages.push(`${item.label} [E]`);
          }
        }
      } else if (item.kind === 'ammo') {
        const qty = item.count ?? 8;
        player.ammoReserve += qty;
        lootMessages.push(item.label || `+${qty} Ammo`);
      } else if (item.kind === 'throwable' && item.throwable) {
        const qty = Math.max(1, item.count ?? 1);
        if (!player.equippedThrowable || player.throwableCount <= 0) {
          player.equippedThrowable = item.throwable;
          player.throwableCount = Math.min(5, qty);
          lootMessages.push(`Equipped ${THROWABLE_META[item.throwable].name} x${player.throwableCount}`);
        } else if (player.equippedThrowable === item.throwable) {
          player.throwableCount = Math.min(5, player.throwableCount + qty);
          lootMessages.push(`+${THROWABLE_META[item.throwable].short} x${qty}`);
        } else {
          remainingItems.push(item);
          lootMessages.push(`${item.label} [E]`);
        }
      } else if (item.kind === 'melee' && item.weaponId) {
        const w = cloneMelee(item.weaponId);
        if (w.damage > player.meleeWeapon.damage) {
          const prev = player.meleeWeapon;
          player.meleeWeapon = w;
          remainingItems.push({ kind: 'melee', weaponId: prev.id, label: prev.name });
          lootMessages.push(`Equipped ${w.name}!`);
        } else {
          remainingItems.push(item);
          lootMessages.push(`${w.name} [E]`);
        }
      } else if (item.kind === 'ranged' && item.weaponId) {
        const w = cloneRanged(item.weaponId);
        if (typeof item.ammoInMag === 'number') {
          w.ammoInMag = Math.max(0, Math.min(w.magSize, item.ammoInMag));
        }
        if (w.slot === 'primary' && !player.primaryWeapon) {
          player.primaryWeapon = w;
          player.activeFirearmSlot = 'primary';
          player.reloadTimer = 0;
          lootMessages.push(`Equipped ${w.name}!`);
        } else {
          remainingItems.push(item);
          lootMessages.push(`${w.name} [E]`);
        }
      } else if (item.kind === 'armor' && item.armorId) {
        const arm = cloneArmor(item.armorId);
        if (!player.armor || arm.armor > player.armor.armor) {
          const prev = player.armor;
          player.armor = arm;
          if (prev && prev.armor > 0) {
            remainingItems.push({ kind: 'armor', armorId: prev.id, label: prev.name });
          }
          lootMessages.push(`Equipped ${arm.name}!`);
        } else {
          remainingItems.push(item);
          lootMessages.push(`${arm.name} [E]`);
        }
      }
    }

    container.items = remainingItems;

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
