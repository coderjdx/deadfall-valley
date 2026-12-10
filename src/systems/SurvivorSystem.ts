import type { SoundEngine } from '../audio/SoundEngine';
import { CONSUMABLE_META, THROWABLE_META, cloneArmor, cloneMelee, cloneRanged, getActiveFirearm } from '../data/catalog';
import { CHARACTER_ROSTER, cloneStats, getCharacterById } from '../data/characters';
import type { Camera } from '../engine/Camera';
import {
  dist,
  hasLineOfSight,
  lineCircleIntersect,
  pointInRect,
  raycastDistance,
  resolveCircleRect,
} from '../engine/Physics';
import type {
  ArmorDef,
  Building,
  CharacterStats,
  CommunityState,
  ConsumableType,
  Container,
  ContainerLootItem,
  Door,
  FirearmSlot,
  MeleeWeaponDef,
  NPCSurvivor,
  PlagueHeart,
  RangedWeaponDef,
  Rect,
  Segment,
  Survivor,
  SurvivorFaction,
  SurvivorQuest,
  ThrowableType,
  VantagePoint,
  Vec2,
  Zombie,
} from '../types/game';
import { isPointInWater, resolveWaterAndRockCollisions, type WorldData } from '../world/TileMap';
import {
  applyNpcDamage,
  applyPlayerDamage,
  interruptNpcBandage,
  interruptPlayerBandage,
  type CombatSystem,
} from './CombatSystem';
import type { NoiseSystem } from './NoiseSystem';
import type { ParticleSystem } from './ParticleSystem';
import { isInPlayerView } from './ZombieAI';

export interface NPCTracer {
  from: Vec2;
  to: Vec2;
  life: number;
  maxLife: number;
  color: string;
}

export interface SavedNPCState {
  id: string;
  name?: string;
  role?: string;
  faction: SurvivorFaction;
  originFaction?: 'civilian' | 'military' | 'militia';
  campId?: string;
  pos: Vec2;
  homePos: Vec2;
  angle: number;
  hp: number;
  maxHp?: number;
  speed?: number;
  damage?: number;
  fireRange?: number;
  isRanged?: boolean;
  weaponName?: string;
  traits?: string[];
  stats?: CharacterStats;
  armor?: ArmorDef | null;
  recruited: boolean;
  followingPlayer: boolean;
  alive: boolean;
  stamina?: number;
  maxStamina?: number;
  fatigueCap?: number;
  plagueInfection?: number;
  meleeWeapon?: MeleeWeaponDef;
  primaryWeapon?: RangedWeaponDef | null;
  sidearmWeapon?: RangedWeaponDef;
  activeFirearmSlot?: FirearmSlot;
  ammoReserve?: number;
  equippedThrowable?: ThrowableType | null;
  throwableCount?: number;
  consumables?: Record<ConsumableType, number>;
  controlledByPlayer?: boolean;
  friendlyFireHits?: number;
  hostileToPlayer?: boolean;
  isRoamer?: boolean;
  roamGroupId?: string;
  roamTarget?: Vec2 | null;
  roamWaitTimer?: number;
}

export interface SavedQuestState {
  id: string;
  progress: number;
  state: SurvivorQuest['state'];
}

export interface NPCInteractResult {
  message: string;
  color: string;
  bannerTitle?: string;
  bannerSub?: string;
  changed: boolean;
}

export interface SurvivorCallbacks {
  onZombieKilled: (z: Zombie) => void;
  onMilitiaKilled: (npc: NPCSurvivor) => void;
  onPlayerDamaged: () => void;
  onCommunityAllyKilled?: (npc: NPCSurvivor) => void;
  onSpawnNpcLoot?: (npc: NPCSurvivor) => void;
}

export function isNpcHostile(npc: Pick<NPCSurvivor, 'faction' | 'hostileToPlayer'>): boolean {
  return npc.faction === 'militia' || Boolean(npc.hostileToPlayer);
}

export class SurvivorSystem {
  public npcs: NPCSurvivor[] = [];
  public quests: SurvivorQuest[] = [];
  public tracers: NPCTracer[] = [];
  private roamSpawnTimer = 18;
  private nextRoamerNum = 1;
  private lastPlayerGunshotTime = -999;

  public notifyPlayerFiredGun(nowSeconds: number): void {
    this.lastPlayerGunshotTime = nowSeconds;
  }

  public spawnInitialPopulation(
    startSpawn: Vec2 = { x: 295, y: 245 },
    startingCharId = 'char_marcus',
  ): void {
    this.tracers = [];
    this.roamSpawnTimer = 18;
    this.nextRoamerNum = 1;
    this.lastPlayerGunshotTime = -999;

    const starter = getCharacterById(startingCharId);
    const others = CHARACTER_ROSTER.filter((c) => c.id !== starter.id);

    this.quests = others.map((c) => ({
      id: c.quest.id,
      title: c.quest.title,
      description: c.quest.description,
      giverId: c.id,
      giverName: c.name,
      giverFaction: c.originFaction,
      kind: c.quest.kind,
      targetConsumable: c.quest.targetConsumable,
      targetVantageId: c.quest.targetVantageId,
      targetCount: c.quest.targetCount,
      progress: 0,
      state: 'available',
      rewardText: c.quest.rewardText,
    }));

    const starterGun = cloneRanged(starter.primaryId ?? starter.sidearmId);
    this.npcs = [
      // Starting survivor (tracked in Escape Squad roster)
      this.makeNpc({
        id: starter.id,
        name: starter.name,
        role: starter.role,
        faction: 'community',
        originFaction: starter.originFaction,
        campId: 'escape_squad',
        pos: { x: startSpawn.x, y: startSpawn.y },
        hp: starter.maxHp,
        maxStamina: starter.maxStamina,
        speed: starter.npcSpeed,
        damage: starter.npcDamage,
        fireRange: starter.npcFireRange,
        isRanged: starter.npcIsRanged,
        weaponName: starterGun.name,
        traits: [...starter.traits],
        stats: cloneStats(starter.stats),
        armorId: starter.armorId,
        meleeId: starter.meleeId,
        primaryId: starter.primaryId,
        sidearmId: starter.sidearmId,
        ammoReserve: starter.ammoReserve + 14,
        throwable: starter.throwable,
        throwableCount: starter.throwable ? 2 : 0,
        consumables: { ...starter.consumables },
        recruited: true,
        controlledByPlayer: true,
      }),
      // Remaining 7 selectable characters placed across the valley for encounter & recruitment
      ...others.map((c) => {
        const g = cloneRanged(c.primaryId ?? c.sidearmId);
        return this.makeNpc({
          id: c.id,
          name: c.name,
          role: c.role,
          faction: c.originFaction,
          originFaction: c.originFaction,
          campId: c.npcCampId,
          pos: { x: c.npcPos.x, y: c.npcPos.y },
          hp: c.maxHp,
          maxStamina: c.maxStamina,
          speed: c.npcSpeed,
          damage: c.npcDamage,
          fireRange: c.npcFireRange,
          isRanged: c.npcIsRanged,
          weaponName: c.npcIsRanged ? g.name : cloneMelee(c.meleeId).name,
          traits: [...c.traits],
          stats: cloneStats(c.stats),
          armorId: c.armorId,
          meleeId: c.meleeId,
          primaryId: c.primaryId,
          sidearmId: c.sidearmId,
          ammoReserve: c.ammoReserve + 14,
          throwable: c.throwable,
          throwableCount: c.throwable ? 2 : 0,
          consumables: { ...c.consumables },
          questId: c.quest.id,
        });
      }),
      // Static Ironjaw Militia compound raiders spread across the 9600x7200 valley
      this.makeNpc({
        id: 'militia_redstar_1',
        name: 'Ironjaw Raider',
        role: 'Militia Lookout',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_farmland',
        pos: { x: 2560, y: 5620 },
        hp: 95,
        speed: 136,
        damage: 13,
        fireRange: 375,
        isRanged: true,
        weaponName: '9mm Sidearm',
        traits: ['Hostile'],
        sidearmId: 'pistol_9mm',
      }),
      this.makeNpc({
        id: 'militia_redstar_2',
        name: 'Ironjaw Enforcer',
        role: 'Militia Gunman',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_farmland',
        pos: { x: 3120, y: 5680 },
        hp: 105,
        speed: 140,
        damage: 15,
        fireRange: 385,
        isRanged: true,
        weaponName: '.44 Lever Repeater',
        traits: ['Hostile'],
        armorId: 'leather_jacket',
        primaryId: 'lever_action',
        sidearmId: 'pistol_9mm',
      }),
      this.makeNpc({
        id: 'militia_gunpawn_1',
        name: 'Ironjaw Marauder',
        role: 'Militia Rifleman',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_railyard',
        pos: { x: 7260, y: 1540 },
        hp: 110,
        speed: 138,
        damage: 15,
        fireRange: 390,
        isRanged: true,
        weaponName: '5.56 Burst Carbine',
        traits: ['Hostile'],
        armorId: 'leather_jacket',
        primaryId: 'burst_rifle',
        sidearmId: 'machine_pistol',
      }),
      this.makeNpc({
        id: 'militia_gunpawn_2',
        name: 'Ironjaw Captain',
        role: 'Militia Commander',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_quarantine',
        pos: { x: 7980, y: 4860 },
        hp: 128,
        speed: 142,
        damage: 17,
        fireRange: 400,
        isRanged: true,
        weaponName: 'Semi-Auto Shotgun',
        traits: ['Hostile'],
        armorId: 'light_vest',
        primaryId: 'combat_shotgun',
        sidearmId: 'tactical_45',
      }),
    ];

    // Seed initial roaming hostile patrols across corridors of the 9600x7200 valley
    const roamAnchors: Vec2[] = [
      { x: 1840, y: 2040 },
      { x: 3260, y: 2980 },
      { x: 1760, y: 5480 },
      { x: 3820, y: 3440 },
      { x: 6180, y: 1460 },
      { x: 8140, y: 2680 },
      { x: 6940, y: 4920 },
      { x: 8360, y: 5820 },
    ];
    for (const anchor of roamAnchors) {
      this.spawnRoamerUnitOrGroup(anchor, 9600, 7200);
    }
  }

  private spawnRoamerUnitOrGroup(anchor: Vec2, worldW: number, worldH: number): void {
    const isGroup = Math.random() < 0.25;
    const count = isGroup ? (Math.random() < 0.6 ? 2 : 3) : 1;
    const groupId = isGroup ? `roam_grp_${this.nextRoamerNum}` : undefined;
    const patrolAng = Math.random() * Math.PI * 2;
    const patrolDist = 480 + Math.random() * 520;
    const target: Vec2 = {
      x: Math.max(220, Math.min(worldW - 220, anchor.x + Math.cos(patrolAng) * patrolDist)),
      y: Math.max(220, Math.min(worldH - 220, anchor.y + Math.sin(patrolAng) * patrolDist)),
    };

    const loadouts: Array<{
      role: string;
      primaryId: string | null;
      sidearmId: string;
      meleeId: string;
      armorId: string | null;
      isRanged: boolean;
      hp: number;
      damage: number;
      fireRange: number;
    }> = [
      { role: 'Hostile Scavenger', primaryId: null, sidearmId: 'pistol_9mm', meleeId: 'crowbar', armorId: null, isRanged: true, hp: 92, damage: 13, fireRange: 360 },
      { role: 'Hostile Stalker', primaryId: null, sidearmId: 'revolver_357', meleeId: 'machete', armorId: 'leather_jacket', isRanged: true, hp: 98, damage: 15, fireRange: 375 },
      { role: 'Hostile Rifleman', primaryId: 'carbine_22', sidearmId: 'pistol_9mm', meleeId: 'lead_pipe', armorId: 'leather_jacket', isRanged: true, hp: 102, damage: 14, fireRange: 390 },
      { role: 'Hostile Gunman', primaryId: 'smg_9mm', sidearmId: 'pistol_9mm', meleeId: 'tactical_knife', armorId: 'light_vest', isRanged: true, hp: 108, damage: 14, fireRange: 365 },
      { role: 'Hostile Breacher', primaryId: 'pump_shotgun', sidearmId: 'tactical_45', meleeId: 'baseball_bat', armorId: 'light_vest', isRanged: true, hp: 112, damage: 16, fireRange: 335 },
      { role: 'Hostile Enforcer', primaryId: null, sidearmId: 'pistol_9mm', meleeId: 'fire_axe', armorId: 'leather_jacket', isRanged: false, hp: 115, damage: 19, fireRange: 95 },
    ];

    for (let i = 0; i < count; i++) {
      const idx = this.nextRoamerNum++;
      const l = loadouts[Math.floor(Math.random() * loadouts.length)];
      const spreadA = (i / Math.max(1, count)) * Math.PI * 2;
      const offset = count > 1 ? 44 : 0;
      const pos = {
        x: Math.max(60, Math.min(worldW - 60, anchor.x + Math.cos(spreadA) * offset)),
        y: Math.max(60, Math.min(worldH - 60, anchor.y + Math.sin(spreadA) * offset)),
      };
      const wName = l.isRanged
        ? cloneRanged(l.primaryId ?? l.sidearmId).name
        : cloneMelee(l.meleeId).name;
      this.npcs.push(
        this.makeNpc({
          id: `roamer_${idx}`,
          name: isGroup ? `Raider Pack #${idx}` : `Hostile Drifter #${idx}`,
          role: l.role,
          faction: 'militia',
          originFaction: 'militia',
          campId: 'roaming',
          pos,
          hp: l.hp,
          speed: 132 + Math.floor(Math.random() * 12),
          damage: l.damage,
          fireRange: l.fireRange,
          isRanged: l.isRanged,
          weaponName: wName,
          traits: ['Hostile', isGroup ? 'Roaming Pack' : 'Lone Wanderer'],
          armorId: l.armorId,
          meleeId: l.meleeId,
          primaryId: l.primaryId,
          sidearmId: l.sidearmId,
          isRoamer: true,
          roamGroupId: groupId,
          roamTarget: { ...target },
        }),
      );
    }
  }

  private findOpenRoamPos(
    refPos: Vec2,
    minDist: number,
    maxDist: number,
    worldW: number,
    worldH: number,
    buildings: Building[],
    walls: Rect[],
    fences: Rect[],
    startSpawn: Vec2,
    camera?: Camera,
    world?: WorldData,
  ): Vec2 | null {
    for (let attempt = 0; attempt < 28; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const d = minDist + Math.random() * (maxDist - minDist);
      const cand: Vec2 = {
        x: Math.max(110, Math.min(worldW - 110, refPos.x + Math.cos(ang) * d)),
        y: Math.max(110, Math.min(worldH - 110, refPos.y + Math.sin(ang) * d)),
      };
      if (dist(cand, startSpawn) < 580) continue;
      if (camera && isInPlayerView(cand, camera, 120)) continue;
      if (world && isPointInWater(world, cand.x, cand.y, 26)) continue;

      let blocked = false;
      for (const b of buildings) {
        if (
          pointInRect(cand, {
            x: b.bounds.x - 28,
            y: b.bounds.y - 28,
            w: b.bounds.w + 56,
            h: b.bounds.h + 56,
          })
        ) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (const w of walls) {
        if (pointInRect(cand, { x: w.x - 22, y: w.y - 22, w: w.w + 44, h: w.h + 44 })) {
          blocked = true;
          break;
        }
      }
      if (blocked) continue;
      for (const f of fences) {
        if (pointInRect(cand, { x: f.x - 22, y: f.y - 22, w: f.w + 44, h: f.h + 44 })) {
          blocked = true;
          break;
        }
      }
      if (!blocked) return cand;
    }
    return null;
  }

  public maintainRoamingHostiles(
    dt: number,
    player: Survivor,
    buildings: Building[],
    walls: Rect[],
    fences: Rect[],
    startSpawn: Vec2,
    worldW: number,
    worldH: number,
    camera?: Camera,
    world?: WorldData,
  ): void {
    if (!player.alive) return;
    this.roamSpawnTimer -= dt;
    if (this.roamSpawnTimer > 0) return;
    this.roamSpawnTimer = 28 + Math.random() * 10;

    const aliveRoamers = this.npcs.filter((n) => n.alive && n.isRoamer).length;
    const aliveHostiles = this.npcs.filter((n) => n.alive && isNpcHostile(n)).length;
    if (aliveRoamers >= 8 || aliveHostiles >= 14) return;

    const pos = this.findOpenRoamPos(
      player.pos,
      780,
      1250,
      worldW,
      worldH,
      buildings,
      walls,
      fences,
      startSpawn,
      camera,
      world,
    );
    if (pos) {
      this.spawnRoamerUnitOrGroup(pos, worldW, worldH);
    }
  }

  private makeNpc(cfg: {
    id: string;
    name: string;
    role: string;
    faction: SurvivorFaction;
    originFaction: 'civilian' | 'military' | 'militia';
    campId: string;
    pos: Vec2;
    hp: number;
    maxStamina?: number;
    speed: number;
    damage: number;
    fireRange: number;
    isRanged: boolean;
    weaponName: string;
    traits: string[];
    stats?: CharacterStats;
    armorId?: string | null;
    meleeId?: string;
    primaryId?: string | null;
    sidearmId?: string;
    rangedId?: string;
    ammoReserve?: number;
    throwable?: ThrowableType | null;
    throwableCount?: number;
    consumables?: Record<ConsumableType, number>;
    recruited?: boolean;
    controlledByPlayer?: boolean;
    questId?: string;
    isRoamer?: boolean;
    roamGroupId?: string;
    roamTarget?: Vec2 | null;
  }): NPCSurvivor {
    const maxStamina = cfg.maxStamina ?? 100;
    const maxHp = cfg.hp;
    let primaryWeapon: RangedWeaponDef | null = cfg.primaryId ? cloneRanged(cfg.primaryId) : null;
    let sidearmWeapon: RangedWeaponDef = cloneRanged(cfg.sidearmId ?? 'pistol_9mm');
    if (!cfg.primaryId && !cfg.sidearmId && cfg.rangedId) {
      const legacy = cloneRanged(cfg.rangedId);
      if (legacy.slot === 'primary') primaryWeapon = legacy;
      else sidearmWeapon = legacy;
    }
    const activeFirearmSlot: FirearmSlot = primaryWeapon ? 'primary' : 'sidearm';
    return {
      id: cfg.id,
      name: cfg.name,
      role: cfg.role,
      faction: cfg.faction,
      originFaction: cfg.originFaction,
      campId: cfg.campId,
      pos: { x: cfg.pos.x, y: cfg.pos.y },
      vel: { x: 0, y: 0 },
      homePos: { x: cfg.pos.x, y: cfg.pos.y },
      angle: Math.PI * 0.5,
      radius: 13,
      hp: maxHp,
      maxHp,
      stamina: maxStamina,
      maxStamina,
      fatigueCap: maxStamina,
      plagueInfection: 0,
      speed: cfg.speed,
      damage: cfg.damage,
      fireRange: cfg.fireRange,
      fireCooldown: Math.random() * 0.4,
      isRanged: cfg.isRanged,
      weaponName: cfg.weaponName,
      traits: cfg.traits,
      stats: cloneStats(cfg.stats),
      armor: cfg.armorId ? cloneArmor(cfg.armorId) : null,
      meleeWeapon: cloneMelee(cfg.meleeId ?? 'lead_pipe'),
      primaryWeapon,
      sidearmWeapon,
      activeFirearmSlot,
      controlledByPlayer: Boolean(cfg.controlledByPlayer),
      questId: cfg.questId,
      recruited: Boolean(cfg.recruited),
      followingPlayer: false,
      friendlyFireHits: 0,
      hostileToPlayer: false,
      isRoamer: Boolean(cfg.isRoamer),
      roamGroupId: cfg.roamGroupId,
      roamTarget: cfg.roamTarget ? { ...cfg.roamTarget } : null,
      roamWaitTimer: 0,
      alive: true,
      visibleAlpha: 0,
      hurtFlashTimer: 0,
      walkCycle: Math.random() * Math.PI * 2,
      muzzleFlashTimer: 0,
      aimTargetPos: null,
      telegraphTimer: 0,
      staggerTimer: 0,
      calloutText: undefined,
      calloutTimer: 0,
      usingFirearm: cfg.isRanged,
      weaponsFreeTimer: 0,
      ammoReserve: cfg.ammoReserve ?? 24,
      reloadTimer: 0,
      equippedThrowable: cfg.throwable ?? null,
      throwableCount: cfg.throwable ? (cfg.throwableCount ?? 2) : 0,
      throwCooldown: 0,
      lootCooldown: 0,
      consumables: cfg.consumables
        ? { ...cfg.consumables }
        : { bandage: 1, medkit: 0, snacks: 0, plague_cure: 0 },
      bandageTimer: 0,
      bandageDuration: 0,
      pendingHealAmount: 0,
      pendingHealCuresPlague: 0,
    };
  }

  public getHostileNPCs(): NPCSurvivor[] {
    return this.npcs.filter((n) => n.alive && !n.controlledByPlayer && isNpcHostile(n));
  }

  public getShootableNPCs(): NPCSurvivor[] {
    return this.npcs.filter((n) => n.alive && !n.controlledByPlayer);
  }

  public registerPlayerFirearmHit(npc: NPCSurvivor, particles: ParticleSystem): boolean {
    if (!npc.alive || npc.controlledByPlayer || isNpcHostile(npc)) return false;
    npc.friendlyFireHits = (npc.friendlyFireHits ?? 0) + 1;

    if (npc.friendlyFireHits < 3) {
      npc.calloutText =
        npc.friendlyFireHits === 1 ? 'Watch your fire!' : 'Stop shooting me!';
      npc.calloutTimer = 2.4;
      particles.addFloatingText(
        npc.pos,
        `FRIENDLY FIRE (${npc.friendlyFireHits}/3)`,
        npc.friendlyFireHits === 1 ? '#fbbf24' : '#f97316',
      );
      return false;
    }

    npc.hostileToPlayer = true;
    npc.followingPlayer = false;
    npc.recruited = false;
    if (npc.faction === 'community') {
      npc.faction = npc.originFaction === 'military' ? 'military' : 'civilian';
    }
    npc.telegraphTimer = 0.25;
    npc.calloutText = "That's it—you're dead!";
    npc.calloutTimer = 2.8;
    particles.addFloatingText(npc.pos, 'TURNED HOSTILE!', '#ef4444');
    return true;
  }

  public getCommunitySurvivors(): NPCSurvivor[] {
    return this.npcs.filter((n) => n.alive && !n.controlledByPlayer && n.faction === 'community');
  }

  public getAllCommunityRoster(): NPCSurvivor[] {
    return this.npcs.filter((n) => n.faction === 'community');
  }

  public getCommunityCount(): number {
    return this.npcs.filter((n) => n.alive && n.faction === 'community').length;
  }

  public syncPlayerToNpc(player: Survivor): void {
    for (const n of this.npcs) {
      if (n.id === player.id) {
        n.controlledByPlayer = true;
        n.faction = 'community';
        n.recruited = true;
        n.followingPlayer = false;
        n.pos = { x: player.pos.x, y: player.pos.y };
        n.homePos = { x: player.pos.x, y: player.pos.y };
        n.angle = player.angle;
        n.hp = player.hp;
        n.maxHp = player.maxHp;
        n.stamina = player.stamina;
        n.maxStamina = player.maxStamina;
        n.fatigueCap = player.fatigueCap;
        n.plagueInfection = player.plagueInfection;
        n.stats = cloneStats(player.stats);
        n.armor = player.armor ? { ...player.armor } : null;
        n.meleeWeapon = { ...player.meleeWeapon };
        n.primaryWeapon = player.primaryWeapon ? { ...player.primaryWeapon } : null;
        n.sidearmWeapon = { ...player.sidearmWeapon };
        n.activeFirearmSlot = player.activeFirearmSlot;
        n.weaponName = getActiveFirearm(player).name;
        n.alive = player.alive;
      } else {
        n.controlledByPlayer = false;
      }
    }
  }

  public getQuestForNpc(npc: NPCSurvivor): SurvivorQuest | null {
    if (!npc.questId) return null;
    return this.quests.find((q) => q.id === npc.questId) ?? null;
  }

  public toggleFollower(npcId: string): boolean {
    const npc = this.npcs.find((n) => n.id === npcId && n.faction === 'community' && n.alive && !n.controlledByPlayer);
    if (!npc) return false;
    npc.followingPlayer = !npc.followingPlayer;
    if (!npc.followingPlayer) {
      npc.homePos = { x: npc.pos.x, y: npc.pos.y };
    }
    return npc.followingPlayer;
  }

  public getNearestInteractable(
    player: Survivor,
    solidSegments: Segment[] = [],
    maxDist = 78,
  ): NPCSurvivor | null {
    let best: NPCSurvivor | null = null;
    let bestD = maxDist;
    for (const n of this.npcs) {
      if (!n.alive || n.controlledByPlayer || isNpcHostile(n)) continue;
      const d = dist(player.pos, n.pos);
      if (d < bestD && (solidSegments.length === 0 || hasLineOfSight(player.pos, n.pos, solidSegments))) {
        bestD = d;
        best = n;
      }
    }
    return best;
  }

  public getInteractionLabel(
    npc: NPCSurvivor,
    inputMode: 'desktop' | 'touch' | 'gamepad' = 'desktop',
  ): { label: string; subLabel?: string } {
    const prefix = inputMode === 'touch' ? 'Tap TALK' : inputMode === 'gamepad' ? '[A]' : '[E]';
    const q = this.getQuestForNpc(npc);
    if (npc.faction === 'community') {
      return {
        label: `${prefix} ${npc.followingPlayer ? 'Hold Position' : 'Follow Squad'} (${npc.name})`,
        subLabel: `${npc.role} • ${npc.weaponName}`,
      };
    }
    if (q) {
      if (q.state === 'available') {
        return {
          label: `${prefix} Talk to ${npc.name}`,
          subLabel: `Errand: ${q.title}`,
        };
      }
      if (q.state === 'ready') {
        return {
          label: `${prefix} Complete "${q.title}"`,
          subLabel: q.rewardText,
        };
      }
      if (q.state === 'active') {
        return {
          label: `${prefix} ${npc.name} (${q.progress}/${q.targetCount})`,
          subLabel: q.description,
        };
      }
      if (q.state === 'completed' && !npc.recruited) {
        return {
          label: `${prefix} Recruit ${npc.name}`,
          subLabel: 'Join your Escape Squad',
        };
      }
    }
    return {
      label: `${prefix} ${npc.name}`,
      subLabel: npc.faction === 'military' ? 'Government Military FOB' : 'Valley Survivor',
    };
  }

  public syncQuestProgress(
    player: Survivor,
    vantagePoints: VantagePoint[],
    plagueHearts: PlagueHeart[],
  ): void {
    for (const q of this.quests) {
      if (q.state !== 'active' && q.state !== 'ready') continue;
      if (q.kind === 'deliver_consumable' && q.targetConsumable) {
        if (q.targetConsumable === 'bandage') {
          q.progress = Math.min(q.targetCount, player.consumables.bandage + player.consumables.medkit);
        } else {
          q.progress = Math.min(q.targetCount, player.consumables[q.targetConsumable] ?? 0);
        }
      } else if (q.kind === 'survey_vantage' && q.targetVantageId) {
        const vp = vantagePoints.find((v) => v.id === q.targetVantageId);
        q.progress = vp?.surveyed ? 1 : 0;
      } else if (q.kind === 'kill_militia') {
        const deadCount = this.npcs.filter(
          (n) =>
            n.originFaction === 'militia' &&
            !n.alive &&
            (!q.targetCampId || n.campId === q.targetCampId),
        ).length;
        q.progress = Math.min(q.targetCount, deadCount);
      } else if (q.kind === 'destroy_heart') {
        const deadHearts = plagueHearts.filter((ph) => ph.destroyed).length;
        q.progress = Math.min(q.targetCount, deadHearts);
      }
      q.state = q.progress >= q.targetCount ? 'ready' : 'active';
    }
  }

  public interactWithNPC(
    npc: NPCSurvivor,
    player: Survivor,
    _community: CommunityState,
    vantagePoints: VantagePoint[],
    plagueHearts: PlagueHeart[],
    particles: ParticleSystem,
    sound: SoundEngine,
  ): NPCInteractResult {
    if (isNpcHostile(npc)) {
      return { message: `${npc.name} is hostile!`, color: '#ef4444', changed: false };
    }
    this.syncQuestProgress(player, vantagePoints, plagueHearts);
    const q = this.getQuestForNpc(npc);

    if (npc.faction === 'community') {
      const nextFollow = this.toggleFollower(npc.id);
      const msg = nextFollow ? 'FOLLOWING SQUAD!' : 'HOLDING POSITION';
      npc.calloutText = msg;
      npc.calloutTimer = 2.2;
      sound.playDeposit();
      particles.addFloatingText(npc.pos, msg, '#6ee7b7');
      return { message: msg, color: '#6ee7b7', changed: true };
    }

    if (!q) {
      npc.calloutText = 'Stay sharp out there.';
      npc.calloutTimer = 2.2;
      sound.playEmptyClick();
      return { message: 'Stay sharp out there.', color: '#7dd3fc', changed: false };
    }

    if (q.state === 'available') {
      q.state = 'active';
      this.syncQuestProgress(player, vantagePoints, plagueHearts);
      const readyNow = (q.state as SurvivorQuest['state']) === 'ready';
      npc.calloutText = readyNow ? 'You already have it!' : 'Count on you!';
      npc.calloutTimer = 2.5;
      sound.playDeposit();
      return {
        message: q.title,
        color: '#fde047',
        bannerTitle: `ERRAND ACCEPTED: ${q.title.toUpperCase()}`,
        bannerSub: q.description,
        changed: true,
      };
    }

    if (q.state === 'active') {
      npc.calloutText = `${q.progress}/${q.targetCount} complete`;
      npc.calloutTimer = 2.2;
      sound.playEmptyClick();
      particles.addFloatingText(npc.pos, `${q.title}: ${q.progress}/${q.targetCount}`, '#fde047');
      return { message: `${q.progress}/${q.targetCount}`, color: '#fde047', changed: false };
    }

    if (q.state === 'ready') {
      if (q.kind === 'deliver_consumable' && q.targetConsumable) {
        if (q.targetConsumable === 'bandage') {
          if (player.consumables.bandage + player.consumables.medkit < q.targetCount) {
            return { message: 'Need supplies!', color: '#fca5a5', changed: false };
          }
          let rem = q.targetCount;
          const takeB = Math.min(rem, player.consumables.bandage);
          player.consumables.bandage -= takeB;
          rem -= takeB;
          if (rem > 0) {
            player.consumables.medkit = Math.max(0, player.consumables.medkit - rem);
          }
          if (player.equippedHeal && player.consumables[player.equippedHeal] <= 0) {
            player.equippedHeal = null;
          }
        } else {
          if ((player.consumables[q.targetConsumable] ?? 0) < q.targetCount) {
            return { message: 'Need supplies!', color: '#fca5a5', changed: false };
          }
          player.consumables[q.targetConsumable] -= q.targetCount;
        }
      }

      const grantHeal = (preferred: 'bandage' | 'medkit', count: number) => {
        const slot = player.equippedHeal ?? preferred;
        player.equippedHeal = slot;
        player.consumables[slot] = Math.min(5, (player.consumables[slot] ?? 0) + count);
      };

      // Grant field supply rewards
      if (q.id === 'q_elena_meds') {
        player.plagueInfection = 0;
        grantHeal('medkit', 1);
      } else if (q.id === 'q_marcus_tower') {
        player.ammoReserve += 10;
        const vest = cloneArmor('light_vest');
        if (!player.armor || vest.armor > player.armor.armor) player.armor = vest;
      } else if (q.id === 'q_sam_tower') {
        player.ammoReserve += 12;
        grantHeal('bandage', 1);
      } else if (q.id === 'q_nadia_food') {
        grantHeal('bandage', 2);
        if (!player.equippedThrowable || player.throwableCount <= 0) {
          player.equippedThrowable = 'molotov';
          player.throwableCount = 2;
        } else if (player.equippedThrowable === 'molotov') {
          player.throwableCount = Math.min(5, player.throwableCount + 2);
        } else {
          player.ammoReserve += 6;
        }
      } else if (q.id === 'q_ray_militia') {
        player.ammoReserve += 16;
        grantHeal('medkit', 1);
      } else if (q.id === 'q_maya_raiders') {
        grantHeal('medkit', 1);
        player.ammoReserve += 14;
      } else if (q.id === 'q_andre_heart') {
        player.ammoReserve += 20;
        grantHeal('medkit', 1);
      } else if (q.id === 'q_diego_lookout') {
        player.ammoReserve += 16;
        const plate = cloneArmor('tactical_vest');
        if (!player.armor || plate.armor > player.armor.armor) player.armor = plate;
      }

      q.state = 'completed';
      sound.playTowerSurvey();
      particles.spawnImpactRing(npc.pos, 48, '#34d399', 2.8);

      this.recruitNpc(npc, particles);
      return {
        message: `${npc.name} JOINED SQUAD!`,
        color: '#6ee7b7',
        bannerTitle: `SQUADMATE JOINED: ${npc.name.toUpperCase()}`,
        bannerSub: `${q.rewardText} • Moving with your Escape Squad`,
        changed: true,
      };
    }

    if (q.state === 'completed' && !npc.recruited) {
      this.recruitNpc(npc, particles);
      sound.playTowerSurvey();
      return {
        message: `${npc.name} JOINED SQUAD!`,
        color: '#6ee7b7',
        bannerTitle: `SQUADMATE JOINED: ${npc.name.toUpperCase()}`,
        bannerSub: `${npc.name} joined your Escape Squad!`,
        changed: true,
      };
    }

    return { message: 'All set.', color: '#94a3b8', changed: false };
  }

  private recruitNpc(npc: NPCSurvivor, particles: ParticleSystem): void {
    npc.faction = 'community';
    npc.recruited = true;
    npc.followingPlayer = true;
    npc.homePos = { x: npc.pos.x, y: npc.pos.y };
    npc.hp = npc.maxHp;
    this.syncNpcWeaponStats(npc);
    npc.calloutText = 'Right behind you!';
    npc.calloutTimer = 2.4;
    particles.addFloatingText(npc.pos, `${npc.name} JOINED!`, '#6ee7b7');
  }

  public handleNpcKilled(
    npc: NPCSurvivor,
    _player: Survivor,
    particles: ParticleSystem,
    sound: SoundEngine,
    callbacks?: SurvivorCallbacks,
  ): void {
    if (!npc.alive) return;
    npc.alive = false;
    npc.aimTargetPos = null;
    npc.telegraphTimer = 0;

    particles.spawnBlood(npc.pos, npc.angle + Math.PI, 14, false);
    particles.spawnImpactRing(npc.pos, 34, '#ef4444', 2.6);
    sound.playHurt();

    if (npc.faction === 'militia') {
      callbacks?.onMilitiaKilled(npc);
    } else if (npc.faction === 'community') {
      npc.followingPlayer = false;
      callbacks?.onCommunityAllyKilled?.(npc);
    }
    callbacks?.onSpawnNpcLoot?.(npc);
  }

  public update(
    dt: number,
    player: Survivor,
    zombies: Zombie[],
    vantagePoints: VantagePoint[],
    plagueHearts: PlagueHeart[],
    walls: Rect[],
    fences: Rect[],
    doors: Door[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    worldW: number,
    worldH: number,
    nowSeconds: number,
    callbacks: SurvivorCallbacks,
    world?: WorldData,
    playerInSmoke = false,
    containers?: Container[],
    combat?: CombatSystem,
  ): void {
    this.syncQuestProgress(player, vantagePoints, plagueHearts);

    // Fade NPC tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const tr = this.tracers[i];
      tr.life -= dt;
      if (tr.life <= 0) this.tracers.splice(i, 1);
    }

    const activeFollowers = this.npcs.filter(
      (n) => n.alive && !n.controlledByPlayer && n.faction === 'community' && n.followingPlayer,
    );
    const followerSlotMap = new Map<string, number>();
    activeFollowers.forEach((f, idx) => followerSlotMap.set(f.id, idx));

    for (const npc of this.npcs) {
      if (!npc.alive || npc.controlledByPlayer) continue;

      if (npc.hurtFlashTimer > 0) npc.hurtFlashTimer = Math.max(0, npc.hurtFlashTimer - dt);
      if (npc.muzzleFlashTimer > 0) npc.muzzleFlashTimer = Math.max(0, npc.muzzleFlashTimer - dt);
      if (npc.fireCooldown > 0) npc.fireCooldown = Math.max(0, npc.fireCooldown - dt);
      if (npc.staggerTimer > 0) npc.staggerTimer = Math.max(0, npc.staggerTimer - dt);
      if ((npc.reloadTimer ?? 0) > 0) npc.reloadTimer = Math.max(0, (npc.reloadTimer ?? 0) - dt);
      if ((npc.throwCooldown ?? 0) > 0) npc.throwCooldown = Math.max(0, (npc.throwCooldown ?? 0) - dt);
      if ((npc.lootCooldown ?? 0) > 0) npc.lootCooldown = Math.max(0, (npc.lootCooldown ?? 0) - dt);
      if (npc.calloutTimer > 0) {
        npc.calloutTimer = Math.max(0, npc.calloutTimer - dt);
        if (npc.calloutTimer <= 0) npc.calloutText = undefined;
      }

      // Unrecruited neutral civilians/military catch their breath; recruited community followers track real HP, stamina & plague (no invincible regen)
      if (npc.faction === 'community' && npc.recruited) {
        if (npc.plagueInfection >= 100) {
          npc.hp = 0;
          particles.addFloatingText(
            npc.pos,
            `${npc.name.split(' ')[0].toUpperCase()} LOST TO PLAGUE!`,
            '#e11d48',
          );
          this.handleNpcKilled(npc, player, particles, sound, callbacks);
          continue;
        }
        if (npc.hurtFlashTimer <= 0 && (npc.bandageTimer ?? 0) <= 0) {
          npc.stamina = Math.min(npc.fatigueCap, npc.stamina + 9.0 * dt);
        }
      } else if (!isNpcHostile(npc) && npc.hp < npc.maxHp && npc.hurtFlashTimer <= 0) {
        npc.hp = Math.min(npc.maxHp, npc.hp + 4.5 * dt);
      }

      if ((npc.bandageTimer ?? 0) > 0) {
        npc.bandageTimer = Math.max(0, (npc.bandageTimer ?? 0) - dt);
        if (npc.bandageTimer <= 0) {
          npc.bandageTimer = 0;
          const healAmt = npc.pendingHealAmount || 38;
          npc.hp = Math.min(npc.maxHp, npc.hp + healAmt);
          particles.addFloatingText({ x: npc.pos.x, y: npc.pos.y - 22 }, `+${healAmt} HP`, '#4ade80');
          if ((npc.pendingHealCuresPlague ?? 0) > 0 && npc.plagueInfection > 0) {
            npc.plagueInfection = Math.max(0, npc.plagueInfection - (npc.pendingHealCuresPlague ?? 100));
            particles.addFloatingText({ x: npc.pos.x, y: npc.pos.y - 36 }, 'PLAGUE CURED!', '#6ee7b7');
          }
          npc.pendingHealAmount = 0;
          npc.pendingHealCuresPlague = 0;
          npc.calloutText = 'Patched up!';
          npc.calloutTimer = 1.6;
          particles.spawnImpactRing(npc.pos, 18, '#4ade80', 1.6);
          sound.playDeposit();
        }
      }

      if (npc.staggerTimer > 0) {
        npc.vel.x *= Math.exp(-8 * dt);
        npc.vel.y *= Math.exp(-8 * dt);
        npc.telegraphTimer = 0;
        npc.aimTargetPos = null;
        this.moveNpcSubstepped(npc, dt, walls, fences, doors, worldW, worldH, world);
        continue;
      }

      if ((npc.weaponsFreeTimer ?? 0) > 0) {
        npc.weaponsFreeTimer = Math.max(0, (npc.weaponsFreeTimer ?? 0) - dt);
      }

      // Recruited companions enforce firearm stealth discipline:
      // default to melee unless player fired first, >3 zombies target them, or a Juggernaut threatens them.
      const isHostile = isNpcHostile(npc);
      const isCompanion = npc.faction === 'community' && npc.recruited;
      let allowFirearm = npc.isRanged;
      if (isCompanion) {
        let targetingMeCount = 0;
        let targetedByJuggernaut = false;
        for (const z of zombies) {
          if (z.hp <= 0 || z.state === 'executed') continue;
          const aggro = z.state === 'chase' || z.state === 'windup' || z.state === 'attack';
          if (!aggro) continue;
          const dzNpc = dist(z.pos, npc.pos);
          const dzPlayer = dist(z.pos, player.pos);
          const targetingNpc = dzNpc <= 260 && (dzNpc <= dzPlayer + 45 || dzNpc <= 135);
          if (targetingNpc) targetingMeCount += 1;
          if (
            z.type === 'juggernaut' &&
            dzNpc <= 340 &&
            (dzNpc <= dzPlayer + 85 || dzNpc <= 230 || hasLineOfSight(npc.pos, z.pos, segments))
          ) {
            targetedByJuggernaut = true;
          }
        }
        const playerUsedGunFirst = nowSeconds - this.lastPlayerGunshotTime <= 10.0;
        const overwhelmed = targetingMeCount > 3;
        if (overwhelmed || targetedByJuggernaut) {
          npc.weaponsFreeTimer = 3.0;
        }
        allowFirearm =
          this.companionHasUsableAmmo(npc) &&
          (playerUsedGunFirst ||
            overwhelmed ||
            targetedByJuggernaut ||
            (npc.weaponsFreeTimer ?? 0) > 0);
      }
      npc.usingFirearm = allowFirearm;
      const useFirearm = isCompanion ? allowFirearm : npc.isRanged;

      if (
        isCompanion &&
        npc.followingPlayer &&
        player.alive &&
        combat &&
        !npc.aimTargetPos
      ) {
        if (this.tryCompanionTacticalThrow(npc, player, zombies, plagueHearts, segments, combat, particles)) {
          npc.fireCooldown = Math.max(npc.fireCooldown, 0.55);
        }
      }

      // Find nearest valid threat target
      let targetKind: 'player' | 'zombie' | 'npc' | null = null;
      let targetPos: Vec2 | null = null;
      let targetZombie: Zombie | null = null;
      let targetNpc: NPCSurvivor | null = null;
      const sneakMeleeDiscipline = isCompanion && !useFirearm;
      let bestDist = sneakMeleeDiscipline
        ? player.isCrouching && npc.followingPlayer
          ? 155
          : 205
        : npc.fireRange;

      // 1. Hostile humans consider player within sight (blocked by Smoke Canisters)
      if (isHostile && player.alive) {
        const dp = dist(npc.pos, player.pos);
        const detectR = (player.isCrouching ? 275 : 390) * player.stats.stealthDetectMult;
        if (!(playerInSmoke && dp > 95) && dp <= detectR && dp < bestDist && hasLineOfSight(npc.pos, player.pos, segments)) {
          bestDist = dp;
          targetKind = 'player';
          targetPos = player.pos;
          if (npc.roamGroupId) {
            for (const mate of this.npcs) {
              if (mate.alive && mate.roamGroupId === npc.roamGroupId) {
                mate.roamTarget = { x: player.pos.x, y: player.pos.y };
                mate.roamWaitTimer = 0;
              }
            }
          }
        }
      }

      // 2. Hostile humans target non-hostile NPCs; Friendly NPCs target Hostile humans
      for (const other of this.npcs) {
        if (!other.alive || other.id === npc.id) continue;
        const shouldFight = isHostile ? !isNpcHostile(other) : isNpcHostile(other);
        if (!shouldFight) continue;
        const dn = dist(npc.pos, other.pos);
        const maxHostileRange = sneakMeleeDiscipline ? (player.isCrouching ? 155 : 210) : bestDist;
        if (dn < Math.min(bestDist, maxHostileRange) && hasLineOfSight(npc.pos, other.pos, segments)) {
          bestDist = dn;
          targetKind = 'npc';
          targetNpc = other;
          targetPos = other.pos;
          targetZombie = null;
        }
      }

      // 3. All factions shoot/defend against nearby Zombies
      for (const z of zombies) {
        if (z.hp <= 0 || z.state === 'executed') continue;
        const dz = dist(npc.pos, z.pos);
        let zRange = isHostile ? 260 : npc.fireRange;
        if (sneakMeleeDiscipline) {
          if (player.isCrouching && npc.followingPlayer) {
            const zAggro = z.state === 'chase' || z.state === 'windup' || z.state === 'attack';
            zRange = zAggro ? 150 : 85;
          } else {
            zRange = 190;
          }
        }
        if (dz <= zRange && dz < bestDist && hasLineOfSight(npc.pos, z.pos, segments)) {
          bestDist = dz;
          targetKind = 'zombie';
          targetZombie = z;
          targetNpc = null;
          targetPos = z.pos;
        }
      }

      // Telegraph laser shot for Hostile Militia aiming at player
      if (isHostile && npc.telegraphTimer > 0) {
        npc.telegraphTimer -= dt;
        if (targetKind === 'player' && targetPos) {
          npc.angle = Math.atan2(targetPos.y - npc.pos.y, targetPos.x - npc.pos.x);
          npc.aimTargetPos = { x: targetPos.x, y: targetPos.y };
        }
        npc.vel.x *= Math.exp(-10 * dt);
        npc.vel.y *= Math.exp(-10 * dt);
        if (npc.telegraphTimer <= 0 && npc.aimTargetPos) {
          this.fireNpcGun(
            npc,
            npc.aimTargetPos,
            player,
            zombies,
            segments,
            noise,
            particles,
            sound,
            camera,
            nowSeconds,
            callbacks,
          );
          npc.aimTargetPos = null;
          npc.fireCooldown = 1.15 + Math.random() * 0.45;
        }
        this.moveNpcSubstepped(npc, dt, walls, fences, doors, worldW, worldH, world);
        continue;
      }

      const scavengeMatch =
        isCompanion &&
        npc.followingPlayer &&
        player.alive &&
        containers &&
        (npc.bandageTimer ?? 0) <= 0 &&
        (npc.lootCooldown ?? 0) <= 0 &&
        (npc.reloadTimer ?? 0) <= 0 &&
        (!targetKind || bestDist > 165)
          ? this.findBestLeftoverLoot(npc, player, containers, segments, nowSeconds)
          : null;

      if (isCompanion && npc.followingPlayer && (npc.bandageTimer ?? 0) <= 0) {
        this.tryCompanionHealing(npc, targetKind, bestDist, particles, sound);
      }

      // Bandaging companions slow down and hold fire until the heal finishes
      if (isCompanion && (npc.bandageTimer ?? 0) > 0) {
        let evadeAng: number | null = null;
        if (targetKind && targetPos && bestDist < 105) {
          evadeAng = Math.atan2(npc.pos.y - targetPos.y, npc.pos.x - targetPos.x);
        } else if (npc.followingPlayer && player.alive && dist(npc.pos, player.pos) > 95) {
          evadeAng = this.steerAroundWater(npc, player.pos, world);
        }
        if (evadeAng !== null) {
          npc.angle = evadeAng;
          npc.vel.x = Math.cos(evadeAng) * npc.speed * 0.38;
          npc.vel.y = Math.sin(evadeAng) * npc.speed * 0.38;
        } else {
          npc.vel.x *= Math.exp(-10 * dt);
          npc.vel.y *= Math.exp(-10 * dt);
        }
      } else if (scavengeMatch) {
        const dLoot = dist(npc.pos, scavengeMatch.container.pos);
        if (dLoot <= 58) {
          npc.vel.x *= Math.exp(-10 * dt);
          npc.vel.y *= Math.exp(-10 * dt);
          this.collectLeftoverLoot(npc, scavengeMatch, particles, sound);
        } else {
          const ang = this.steerAroundWater(npc, scavengeMatch.container.pos, world);
          npc.angle = ang;
          npc.vel.x = Math.cos(ang) * npc.speed;
          npc.vel.y = Math.sin(ang) * npc.speed;
        }
      } else if (targetKind && targetPos) {
        const ang = Math.atan2(targetPos.y - npc.pos.y, targetPos.x - npc.pos.x);
        npc.angle = ang;

        if (useFirearm) {
          if (bestDist < 125) {
            // Backpedal slightly for spacing
            npc.vel.x = -Math.cos(ang) * npc.speed * 0.6;
            npc.vel.y = -Math.sin(ang) * npc.speed * 0.6;
          } else if (bestDist > 260) {
            const steerAng = this.steerAroundWater(npc, targetPos, world);
            npc.vel.x = Math.cos(steerAng) * npc.speed * 0.8;
            npc.vel.y = Math.sin(steerAng) * npc.speed * 0.8;
          } else {
            npc.vel.x *= Math.exp(-9 * dt);
            npc.vel.y *= Math.exp(-9 * dt);
          }

          if (npc.fireCooldown <= 0 && (!isCompanion || (npc.reloadTimer ?? 0) <= 0)) {
            if (isHostile && targetKind === 'player') {
              npc.telegraphTimer = 0.58;
              npc.aimTargetPos = { x: targetPos.x, y: targetPos.y };
              if (!npc.calloutText && Math.random() < 0.35) {
                npc.calloutText = Math.random() < 0.5 ? 'Ironjaw turf!' : "Light 'em up!";
                npc.calloutTimer = 1.8;
              }
            } else {
              // Friendlies try not to shoot directly through the player or another ally
              let friendlyInLine = false;
              if (!isHostile) {
                if (
                  player.alive &&
                  lineCircleIntersect(npc.pos, targetPos, player.pos, player.radius + 7) !== null
                ) {
                  friendlyInLine = true;
                } else {
                  for (const other of this.npcs) {
                    if (!other.alive || other.id === npc.id || isNpcHostile(other)) continue;
                    if (lineCircleIntersect(npc.pos, targetPos, other.pos, other.radius + 6) !== null) {
                      friendlyInLine = true;
                      break;
                    }
                  }
                }
              }
              if (friendlyInLine) {
                npc.fireCooldown = 0.22;
              } else if (!isCompanion || this.prepareCompanionFirearm(npc)) {
                this.fireNpcGun(
                  npc,
                  targetPos,
                  player,
                  zombies,
                  segments,
                  noise,
                  particles,
                  sound,
                  camera,
                  nowSeconds,
                  callbacks,
                );
                npc.fireCooldown = npc.faction === 'military' ? 0.68 : 0.85;
              }
            }
          }
        } else {
          // Melee engagement (e.g., stealth companions holding fire or melee-only survivors)
          const meleeReach = Math.max(40, Math.min(48, npc.meleeWeapon.range * 0.72));
          if (bestDist > meleeReach) {
            const steerAng = this.steerAroundWater(npc, targetPos, world);
            npc.vel.x = Math.cos(steerAng) * npc.speed;
            npc.vel.y = Math.sin(steerAng) * npc.speed;
          } else {
            npc.vel.x *= Math.exp(-9 * dt);
            npc.vel.y *= Math.exp(-9 * dt);
            if (npc.fireCooldown <= 0) {
              npc.fireCooldown = 0.68;
              const isBlade = npc.meleeWeapon.style === 'blade';
              sound.playMeleeHit(isBlade);
              const meleeDmg = isCompanion
                ? Math.round(npc.meleeWeapon.damage * npc.stats.meleeDamageMult)
                : npc.damage;
              if (isCompanion) {
                noise.emit(npc.pos, 32, 'player', zombies, segments, nowSeconds);
                npc.stamina = Math.max(0, npc.stamina - 9 * npc.stats.staminaCostMult);
                npc.fatigueCap = Math.max(35, npc.fatigueCap - 1.5);
              }
              if (targetZombie && targetZombie.hp > 0) {
                targetZombie.hp -= meleeDmg;
                targetZombie.hurtFlashTimer = 0.14;
                const kbScale = targetZombie.type === 'juggernaut' ? 0.25 : 1;
                targetZombie.vel.x += Math.cos(ang) * 125 * kbScale;
                targetZombie.vel.y += Math.sin(ang) * 125 * kbScale;
                if (targetZombie.hp > 0 && targetZombie.type !== 'juggernaut' && targetZombie.state !== 'downed') {
                  targetZombie.state = 'staggered';
                  targetZombie.stateTimer = 0.28;
                  targetZombie.staggerMaxTimer = 0.28;
                  targetZombie.staggerDir = ang;
                }
                particles.spawnBlood(targetZombie.pos, ang, 6, targetZombie.type === 'plague');
                if (targetZombie.hp <= 0) {
                  particles.addDyingCorpse(targetZombie, ang);
                  callbacks.onZombieKilled(targetZombie);
                }
              } else if (targetKind === 'player' && player.alive && player.dodgeTimer <= 0) {
                const { hpDamage, armorAbsorbed } = applyPlayerDamage(player, npc.damage, particles);
                player.hurtFlashTimer = 0.25;
                camera.addShake(0.24);
                particles.spawnBlood(player.pos, ang, 6, false);
                particles.addFloatingText(
                  player.pos,
                  armorAbsorbed > 0 ? `-${hpDamage} (ARM -${armorAbsorbed})` : `-${hpDamage}`,
                  '#ef4444',
                );
                interruptPlayerBandage(player, particles);
                callbacks.onPlayerDamaged();
              } else if (targetNpc && targetNpc.alive) {
                const { hpDamage } = applyNpcDamage(targetNpc, meleeDmg, particles);
                targetNpc.hurtFlashTimer = 0.14;
                interruptNpcBandage(targetNpc, particles);
                particles.spawnBlood(targetNpc.pos, ang, 6, false);
                particles.addFloatingText(targetNpc.pos, `-${hpDamage}`, '#ef4444');
                if (targetNpc.hp <= 0) {
                  this.handleNpcKilled(targetNpc, player, particles, sound, callbacks);
                }
              }
            }
          }
        }
      } else {
        // Movement when no active combat target
        if (npc.faction === 'community' && npc.followingPlayer && player.alive) {
          const slotIdx = followerSlotMap.get(npc.id) ?? 0;
          const totalFollowers = Math.max(1, activeFollowers.length);
          const slotAngle = player.angle + Math.PI + (slotIdx - (totalFollowers - 1) * 0.5) * 0.65;
          const slotPos = this.findDryFollowSlot(npc, player, slotAngle, world, worldW, worldH);
          const followDist = dist(npc.pos, player.pos);
          const slotDist = dist(npc.pos, slotPos);
          if (followDist > 620) {
            npc.pos.x = slotPos.x;
            npc.pos.y = slotPos.y;
            if (world) resolveWaterAndRockCollisions(world, npc.pos, npc.radius);
            npc.vel.x = 0;
            npc.vel.y = 0;
          } else if (slotDist > 26) {
            const ang = this.steerAroundWater(npc, slotPos, world);
            npc.angle = ang;
            const sprinting = followDist > 180 && npc.stamina > 8;
            const spd = sprinting ? npc.speed * 1.45 : npc.speed;
            if (sprinting) {
              npc.stamina = Math.max(0, npc.stamina - 7 * dt);
              npc.fatigueCap = Math.max(35, npc.fatigueCap - 0.6 * dt);
            }
            npc.vel.x = Math.cos(ang) * spd;
            npc.vel.y = Math.sin(ang) * spd;
          } else {
            npc.vel.x *= Math.exp(-10 * dt);
            npc.vel.y *= Math.exp(-10 * dt);
          }
        } else if (npc.isRoamer) {
          const groupMates = npc.roamGroupId
            ? this.npcs.filter((o) => o.alive && !o.controlledByPlayer && o.roamGroupId === npc.roamGroupId)
            : [npc];
          const leader = groupMates[0] ?? npc;
          if (leader.id === npc.id) {
            if (!npc.roamTarget) {
              if ((npc.roamWaitTimer ?? 0) > 0) {
                npc.roamWaitTimer = Math.max(0, (npc.roamWaitTimer ?? 0) - dt);
                npc.vel.x *= Math.exp(-10 * dt);
                npc.vel.y *= Math.exp(-10 * dt);
              } else {
                let pickedTarget: Vec2 | null = null;
                for (let attempt = 0; attempt < 8; attempt++) {
                  const a = Math.random() * Math.PI * 2;
                  const d = 420 + Math.random() * 580;
                  let tx = Math.max(180, Math.min(worldW - 180, npc.pos.x + Math.cos(a) * d));
                  let ty = Math.max(180, Math.min(worldH - 180, npc.pos.y + Math.sin(a) * d));
                  if (dist({ x: tx, y: ty }, { x: 295, y: 245 }) < 580) {
                    tx = Math.min(worldW - 220, tx + 640);
                    ty = Math.min(worldH - 220, ty + 640);
                  }
                  if (world && isPointInWater(world, tx, ty, 30)) continue;
                  pickedTarget = { x: tx, y: ty };
                  break;
                }
                if (pickedTarget) {
                  npc.roamTarget = pickedTarget;
                } else {
                  npc.roamWaitTimer = 1.0;
                }
              }
            } else {
              const dTgt = dist(npc.pos, npc.roamTarget);
              if (dTgt < 48) {
                npc.roamTarget = null;
                npc.roamWaitTimer = 2.0 + Math.random() * 2.4;
              } else {
                const ang = this.steerAroundWater(npc, npc.roamTarget, world);
                npc.angle = ang;
                npc.vel.x = Math.cos(ang) * npc.speed * 0.62;
                npc.vel.y = Math.sin(ang) * npc.speed * 0.62;
              }
            }
          } else {
            const mateIdx = Math.max(1, groupMates.findIndex((o) => o.id === npc.id));
            const followAng = leader.angle + Math.PI + (mateIdx % 2 === 1 ? -0.65 : 0.65);
            const slotPos = {
              x: Math.max(50, Math.min(worldW - 50, leader.pos.x + Math.cos(followAng) * 46)),
              y: Math.max(50, Math.min(worldH - 50, leader.pos.y + Math.sin(followAng) * 46)),
            };
            const dSlot = dist(npc.pos, slotPos);
            if (dSlot > 24) {
              const ang = this.steerAroundWater(npc, slotPos, world);
              npc.angle = ang;
              npc.vel.x = Math.cos(ang) * npc.speed * 0.72;
              npc.vel.y = Math.sin(ang) * npc.speed * 0.72;
            } else {
              npc.vel.x *= Math.exp(-10 * dt);
              npc.vel.y *= Math.exp(-10 * dt);
            }
          }
        } else {
          const anchor = npc.homePos;
          const dHome = dist(npc.pos, anchor);
          if (dHome > 44) {
            const ang = this.steerAroundWater(npc, anchor, world);
            npc.angle = ang;
            npc.vel.x = Math.cos(ang) * npc.speed * 0.72;
            npc.vel.y = Math.sin(ang) * npc.speed * 0.72;
          } else {
            npc.vel.x *= Math.exp(-10 * dt);
            npc.vel.y *= Math.exp(-10 * dt);
          }
        }
      }

      const spd = Math.hypot(npc.vel.x, npc.vel.y);
      if (spd > 14) {
        npc.walkCycle += spd * dt * 0.075;
      }
      this.moveNpcSubstepped(npc, dt, walls, fences, doors, worldW, worldH, world);
    }
  }

  private fireNpcGun(
    npc: NPCSurvivor,
    targetPos: Vec2,
    player: Survivor,
    zombies: Zombie[],
    segments: Segment[],
    noise: NoiseSystem,
    particles: ParticleSystem,
    sound: SoundEngine,
    camera: Camera,
    nowSeconds: number,
    callbacks: SurvivorCallbacks,
  ): void {
    const isHostile = isNpcHostile(npc);
    const baseAngle = Math.atan2(targetPos.y - npc.pos.y, targetPos.x - npc.pos.x);
    const shotAngle = baseAngle + (Math.random() - 0.5) * (isHostile ? 0.14 : 0.08);
    npc.angle = shotAngle;
    npc.muzzleFlashTimer = 0.07;

    const muzzleClearance = Math.min(
      18,
      Math.max(0, raycastDistance(npc.pos, shotAngle, 18, segments) - 1),
    );
    const muzzle = {
      x: npc.pos.x + Math.cos(shotAngle) * muzzleClearance,
      y: npc.pos.y + Math.sin(shotAngle) * muzzleClearance,
    };
    const wallDist = raycastDistance(muzzle, shotAngle, npc.fireRange + 40, segments);
    const endPos = {
      x: muzzle.x + Math.cos(shotAngle) * wallDist,
      y: muzzle.y + Math.sin(shotAngle) * wallDist,
    };

    let bestT = 1.01;
    let hitType: 'player' | 'zombie' | 'npc' | null = null;
    let hitZombie: Zombie | null = null;
    let hitNpc: NPCSurvivor | null = null;

    // Friendly fire is active for all firearm projectiles
    if (player.alive && player.dodgeTimer <= 0) {
      const t = lineCircleIntersect(muzzle, endPos, player.pos, player.radius + 2);
      if (t !== null && t < bestT) {
        bestT = t;
        hitType = 'player';
      }
    }

    for (const z of zombies) {
      if (z.hp <= 0 || z.state === 'executed') continue;
      const t = lineCircleIntersect(muzzle, endPos, z.pos, z.radius + 3);
      if (t !== null && t < bestT) {
        bestT = t;
        hitType = 'zombie';
        hitZombie = z;
        hitNpc = null;
      }
    }

    for (const other of this.npcs) {
      if (!other.alive || other.id === npc.id) continue;
      const t = lineCircleIntersect(muzzle, endPos, other.pos, other.radius + 3);
      if (t !== null && t < bestT) {
        bestT = t;
        hitType = 'npc';
        hitNpc = other;
        hitZombie = null;
      }
    }

    const finalEnd =
      bestT <= 1
        ? {
            x: muzzle.x + (endPos.x - muzzle.x) * bestT,
            y: muzzle.y + (endPos.y - muzzle.y) * bestT,
          }
        : endPos;

    this.tracers.push({
      from: muzzle,
      to: finalEnd,
      life: 0.08,
      maxLife: 0.08,
      color: isHostile ? '#fb7185' : npc.faction === 'military' ? '#7dd3fc' : '#fde047',
    });

    const activeGun = getActiveFirearm(npc);
    if (npc.faction === 'community' && npc.recruited) {
      activeGun.ammoInMag = Math.max(0, activeGun.ammoInMag - 1);
      if (activeGun.ammoInMag <= 0) {
        this.prepareCompanionFirearm(npc);
      }
    }
    if (npc.visibleAlpha > 0.1 || dist(npc.pos, player.pos) < 550) {
      sound.playGunshot(activeGun.pellets > 1, Boolean(activeGun.suppressed));
    }
    particles.spawnSparks(muzzle, shotAngle, 4, '#fde047');
    const gunNoise = Math.round(activeGun.noiseRadius * 0.85);
    noise.emit(npc.pos, gunNoise, 'gunfire', zombies, segments, nowSeconds);

    if (hitType === 'player') {
      const { hpDamage, armorAbsorbed } = applyPlayerDamage(player, npc.damage, particles);
      player.hurtFlashTimer = 0.25;
      camera.addShake(0.26);
      particles.spawnBlood(player.pos, shotAngle, 6, false);
      particles.addFloatingText(
        player.pos,
        armorAbsorbed > 0 ? `-${hpDamage} (ARM -${armorAbsorbed})` : `-${hpDamage}`,
        '#ef4444',
      );
      interruptPlayerBandage(player, particles);
      callbacks.onPlayerDamaged();
    } else if (hitType === 'zombie' && hitZombie) {
      hitZombie.hp -= npc.damage;
      hitZombie.hurtFlashTimer = 0.14;
      hitZombie.vel.x += Math.cos(shotAngle) * 90;
      hitZombie.vel.y += Math.sin(shotAngle) * 90;
      particles.spawnBlood(hitZombie.pos, shotAngle, 6, hitZombie.type === 'plague');
      if (hitZombie.hp <= 0) {
        particles.addDyingCorpse(hitZombie, shotAngle);
        callbacks.onZombieKilled(hitZombie);
      }
    } else if (hitType === 'npc' && hitNpc) {
      const { hpDamage, armorAbsorbed } = applyNpcDamage(hitNpc, npc.damage, particles);
      hitNpc.hurtFlashTimer = 0.16;
      hitNpc.staggerTimer = 0.22;
      hitNpc.telegraphTimer = 0;
      hitNpc.aimTargetPos = null;
      interruptNpcBandage(hitNpc, particles);
      hitNpc.vel.x += Math.cos(shotAngle) * 90;
      hitNpc.vel.y += Math.sin(shotAngle) * 90;
      particles.spawnBlood(hitNpc.pos, shotAngle, 6, false);
      particles.addFloatingText(
        hitNpc.pos,
        armorAbsorbed > 0 ? `-${hpDamage} (ARM -${armorAbsorbed})` : `-${hpDamage}`,
        '#ef4444',
      );
      if (hitNpc.hp <= 0) {
        this.handleNpcKilled(hitNpc, player, particles, sound, callbacks);
      }
    }
  }

  private syncNpcWeaponStats(npc: NPCSurvivor): void {
    const activeGun = getActiveFirearm(npc);
    npc.weaponName = activeGun.name;
    npc.fireRange = Math.max(250, Math.min(540, Math.round(activeGun.range * 0.88)));
    npc.damage = Math.max(
      10,
      Math.round(activeGun.damage * Math.max(1, activeGun.pellets * 0.55) * npc.stats.firearmDamageMult * 0.65),
    );
  }

  private companionHasUsableAmmo(npc: NPCSurvivor): boolean {
    if ((npc.ammoReserve ?? 0) > 0) return true;
    if (npc.sidearmWeapon.ammoInMag > 0) return true;
    return Boolean(npc.primaryWeapon && npc.primaryWeapon.ammoInMag > 0);
  }

  private prepareCompanionFirearm(npc: NPCSurvivor): boolean {
    const active = getActiveFirearm(npc);
    if (active.ammoInMag > 0) return true;

    const reserve = npc.ammoReserve ?? 0;
    if (reserve > 0) {
      const need = Math.min(active.magSize, reserve);
      active.ammoInMag = need;
      npc.ammoReserve = reserve - need;
      npc.reloadTimer = 1.25 / Math.max(0.5, npc.stats.reloadSpeedMult);
      npc.calloutText = 'Reloading!';
      npc.calloutTimer = 1.4;
      return false;
    }

    const altSlot: FirearmSlot = npc.activeFirearmSlot === 'primary' ? 'sidearm' : 'primary';
    const altGun = altSlot === 'primary' ? npc.primaryWeapon : npc.sidearmWeapon;
    if (altGun && altGun.ammoInMag > 0) {
      npc.activeFirearmSlot = altSlot;
      this.syncNpcWeaponStats(npc);
      npc.calloutText = 'Switching gun!';
      npc.calloutTimer = 1.6;
      return true;
    }

    if (!npc.calloutText) {
      npc.calloutText = 'Out of ammo!';
      npc.calloutTimer = 1.8;
    }
    return false;
  }

  private scoreMelee(w: MeleeWeaponDef): number {
    return (
      w.damage / Math.max(0.22, w.swingSpeed) +
      (w.bleedDps ?? 0) * 1.4 +
      (w.armorBreak ? 14 : 0) +
      (w.stunBonus ?? 0) * 12 +
      w.range * 0.15
    );
  }

  private scoreRanged(w: RangedWeaponDef): number {
    return (
      ((w.damage * (w.pellets > 1 ? w.pellets * 0.55 : 1)) / Math.max(0.14, w.fireRate)) * 0.35 +
      (w.pierce ?? 0) * 16 +
      (w.armorBreak ? 28 : 0) +
      (w.suppressed ? 10 : 0) +
      w.range * 0.04
    );
  }

  private scoreThrowable(t: ThrowableType): number {
    switch (t) {
      case 'frag_grenade':
        return 5;
      case 'pipe_bomb':
        return 4.5;
      case 'molotov':
        return 4.5;
      case 'flashbang':
        return 3.5;
      case 'smoke_bomb':
        return 3;
      case 'firecracker':
        return 2;
    }
  }

  private isCompanionSlotLowAmmo(npc: NPCSurvivor, slot: FirearmSlot): boolean {
    const cur = slot === 'primary' ? npc.primaryWeapon : npc.sidearmWeapon;
    if (!cur) return true;
    const total = cur.ammoInMag + (npc.ammoReserve ?? 0);
    return total <= Math.max(4, Math.ceil(cur.magSize * 0.35));
  }

  private tryCompanionHealing(
    npc: NPCSurvivor,
    targetKind: 'player' | 'zombie' | 'npc' | null,
    bestDist: number,
    particles: ParticleSystem,
    sound: SoundEngine,
  ): void {
    if ((npc.bandageTimer ?? 0) > 0 || npc.staggerTimer > 0) return;
    if (!npc.consumables) {
      npc.consumables = { bandage: 0, medkit: 0, snacks: 0, plague_cure: 0 };
    }
    const c = npc.consumables;
    const shortName = npc.name.split(' ')[0].toUpperCase();

    if (c.plague_cure > 0 && npc.plagueInfection >= 35) {
      c.plague_cure -= 1;
      npc.plagueInfection = 0;
      npc.hp = Math.min(npc.maxHp, npc.hp + 15);
      npc.calloutText = 'Plague cured!';
      npc.calloutTimer = 1.8;
      particles.addFloatingText(npc.pos, `${shortName} CURED PLAGUE!`, '#6ee7b7');
      sound.playDeposit();
      return;
    }

    if (c.snacks > 0 && (npc.stamina < npc.maxStamina * 0.55 || npc.fatigueCap < npc.maxStamina * 0.78)) {
      c.snacks -= 1;
      npc.fatigueCap = Math.min(npc.maxStamina, npc.fatigueCap + 18);
      npc.stamina = Math.min(npc.fatigueCap, npc.stamina + 45);
      npc.calloutText = 'Eating snack!';
      npc.calloutTimer = 1.5;
      particles.addFloatingText(npc.pos, `${shortName} +STAMINA`, '#fde047');
      sound.playDeposit();
      return;
    }

    const canSafelyHeal = !targetKind || bestDist > 125;
    const critical = npc.hp <= npc.maxHp * 0.42 || npc.plagueInfection >= 65;
    if (!canSafelyHeal && !critical) return;

    if (c.medkit > 0 && (npc.hp <= npc.maxHp * 0.55 || npc.plagueInfection >= 50)) {
      c.medkit -= 1;
      const dur = 3.0 / Math.max(0.5, npc.stats.bandageSpeedMult);
      npc.bandageDuration = dur;
      npc.bandageTimer = dur;
      npc.pendingHealAmount = 85;
      npc.pendingHealCuresPlague = 100;
      npc.calloutText = 'Using medkit!';
      npc.calloutTimer = 2.0;
      particles.addFloatingText(npc.pos, `${shortName}: MEDKIT...`, '#34d399');
      sound.playSearchTick(false);
    } else if (c.bandage > 0 && npc.hp <= npc.maxHp * 0.65) {
      c.bandage -= 1;
      const dur = 2.4 / Math.max(0.5, npc.stats.bandageSpeedMult);
      npc.bandageDuration = dur;
      npc.bandageTimer = dur;
      npc.pendingHealAmount = 38;
      npc.pendingHealCuresPlague = 0;
      npc.calloutText = 'Bandaging!';
      npc.calloutTimer = 2.0;
      particles.addFloatingText(npc.pos, `${shortName}: BANDAGING...`, '#38bdf8');
      sound.playSearchTick(false);
    }
  }

  private findBestLeftoverLoot(
    npc: NPCSurvivor,
    player: Survivor,
    containers: Container[],
    segments: Segment[],
    nowSeconds: number,
  ): { container: Container; itemIndex: number; reason: string } | null {
    let best: { container: Container; itemIndex: number; reason: string; score: number } | null = null;
    const reserve = npc.ammoReserve ?? 0;

    for (const c of containers) {
      if (c.items.length === 0) continue;
      // Companions loot already-searched containers (after player grace period) OR unsearched enemy/zombie drops nearby
      const isLeftDrop = Boolean(c.isBodyLoot) && !c.searched;
      if (!c.searched && !isLeftDrop) continue;
      const dNpc = dist(npc.pos, c.pos);
      if (dNpc > 260) continue;
      const dPlayer = dist(player.pos, c.pos);
      if (dPlayer > 340) continue;
      if (isLeftDrop) {
        if (dPlayer < 95) continue;
      } else if (dPlayer < 78 && !(c.searchedAt !== undefined && nowSeconds - c.searchedAt >= 2.8)) {
        continue;
      }
      if (!hasLineOfSight(npc.pos, c.pos, segments)) continue;

      for (let i = 0; i < c.items.length; i++) {
        const item = c.items[i];
        let priority = 0;
        let reason = '';

        if (item.kind === 'consumable' && item.consumable) {
          const cons = npc.consumables ?? { bandage: 0, medkit: 0, snacks: 0, plague_cure: 0 };
          if (item.consumable === 'plague_cure') {
            if (npc.plagueInfection >= 20 || npc.hp <= npc.maxHp * 0.72) {
              priority = 98;
              reason = 'Grabbed plague cure!';
            }
          } else if (item.consumable === 'snacks') {
            if (npc.stamina < npc.maxStamina * 0.72 || npc.fatigueCap < npc.maxStamina * 0.86) {
              priority = 84;
              reason = 'Grabbed snack!';
            }
          } else if (item.consumable === 'medkit') {
            if (cons.medkit < 2) {
              priority = npc.hp <= npc.maxHp * 0.65 || npc.plagueInfection >= 45 ? 92 : 76;
              reason = 'Grabbed medkit!';
            }
          } else if (item.consumable === 'bandage') {
            if (cons.bandage < 3) {
              priority = npc.hp <= npc.maxHp * 0.7 ? 88 : 72;
              reason = 'Grabbed bandage!';
            }
          }
        } else if (item.kind === 'ranged' && item.weaponId) {
          const cand = cloneRanged(item.weaponId);
          if (typeof item.ammoInMag === 'number') {
            cand.ammoInMag = Math.max(0, Math.min(cand.magSize, item.ammoInMag));
          }
          if (cand.ammoInMag <= 0 && reserve <= 0) continue;
          if (cand.slot === 'primary' && !npc.primaryWeapon) {
            priority = 95;
            reason = 'Grabbed primary!';
          } else {
            const cur = cand.slot === 'primary' ? npc.primaryWeapon : npc.sidearmWeapon;
            if (cur) {
              const upgrade =
                this.scoreRanged(cand) > this.scoreRanged(cur) + 4 &&
                (cand.ammoInMag > 0 || reserve > 0);
              const lowAmmoSwap =
                this.isCompanionSlotLowAmmo(npc, cand.slot) &&
                cand.ammoInMag > cur.ammoInMag &&
                cand.ammoInMag >= Math.max(3, Math.ceil(cand.magSize * 0.5));
              if (lowAmmoSwap) {
                priority = 90;
                reason = 'Need loaded gun!';
              } else if (upgrade) {
                priority = 85;
                reason = 'Better firearm!';
              }
            }
          }
        } else if (item.kind === 'ammo') {
          if (reserve < 24) {
            priority = 92;
            reason = 'Grabbed ammo!';
          }
        } else if (item.kind === 'armor' && item.armorId) {
          const cand = cloneArmor(item.armorId);
          if (!npc.armor || cand.armor > npc.armor.armor + 2) {
            priority = 80;
            reason = 'Equipped armor!';
          }
        } else if (item.kind === 'throwable' && item.throwable) {
          const count = npc.throwableCount ?? 0;
          if (!npc.equippedThrowable || count <= 0) {
            priority = 78;
            reason = 'Grabbed throwables!';
          } else if (npc.equippedThrowable === item.throwable && count < 4) {
            priority = 70;
            reason = 'Stocked throwables!';
          } else if (
            count <= 1 &&
            this.scoreThrowable(item.throwable) > this.scoreThrowable(npc.equippedThrowable) + 0.8
          ) {
            priority = 65;
            reason = 'Upgraded throwable!';
          }
        } else if (item.kind === 'melee' && item.weaponId) {
          const cand = cloneMelee(item.weaponId);
          if (this.scoreMelee(cand) > this.scoreMelee(npc.meleeWeapon) + 3) {
            priority = 75;
            reason = 'Better melee!';
          }
        }

        if (priority <= 0) continue;
        const score = priority - dNpc * 0.04;
        if (!best || score > best.score) {
          best = { container: c, itemIndex: i, reason, score };
        }
      }
    }

    return best ? { container: best.container, itemIndex: best.itemIndex, reason: best.reason } : null;
  }

  private collectLeftoverLoot(
    npc: NPCSurvivor,
    match: { container: Container; itemIndex: number; reason: string },
    particles: ParticleSystem,
    sound: SoundEngine,
  ): void {
    const [picked] = match.container.items.splice(match.itemIndex, 1);
    if (!picked) return;

    const shortName = npc.name.split(' ')[0].toUpperCase();
    let customToast = `${shortName} TOOK ${picked.label.toUpperCase()}`;

    const pushBack: ContainerLootItem[] = [];
    if (picked.kind === 'consumable' && picked.consumable) {
      const qty = Math.max(1, picked.count ?? 1);
      if (!npc.consumables) {
        npc.consumables = { bandage: 0, medkit: 0, snacks: 0, plague_cure: 0 };
      }
      if (picked.consumable === 'snacks') {
        const stamGain = 45 * qty;
        npc.fatigueCap = Math.min(npc.maxStamina, npc.fatigueCap + Math.round(stamGain * 0.4));
        npc.stamina = Math.min(npc.fatigueCap, npc.stamina + stamGain);
        customToast = `${shortName} ATE SNACK (+STAM)`;
      } else if (picked.consumable === 'plague_cure') {
        npc.plagueInfection = 0;
        npc.hp = Math.min(npc.maxHp, npc.hp + 15 * qty);
        customToast = `${shortName} CURED PLAGUE!`;
      } else if (picked.consumable === 'medkit') {
        npc.consumables.medkit = Math.min(2, npc.consumables.medkit + qty);
        customToast = `${shortName} TOOK ${CONSUMABLE_META.medkit.short.toUpperCase()}`;
      } else if (picked.consumable === 'bandage') {
        npc.consumables.bandage = Math.min(3, npc.consumables.bandage + qty);
        customToast = `${shortName} TOOK ${CONSUMABLE_META.bandage.short.toUpperCase()}`;
      }
    } else if (picked.kind === 'ranged' && picked.weaponId) {
      const w = cloneRanged(picked.weaponId);
      if (typeof picked.ammoInMag === 'number') {
        w.ammoInMag = Math.max(0, Math.min(w.magSize, picked.ammoInMag));
      }
      if (w.slot === 'primary') {
        const prev = npc.primaryWeapon;
        npc.primaryWeapon = w;
        if (w.ammoInMag > 0 || (npc.ammoReserve ?? 0) > 0) {
          npc.activeFirearmSlot = 'primary';
        }
        if (prev) {
          pushBack.push({ kind: 'ranged', weaponId: prev.id, ammoInMag: prev.ammoInMag, label: prev.name });
        }
      } else {
        const prev = npc.sidearmWeapon;
        npc.sidearmWeapon = w;
        if (w.ammoInMag > 0 && (!npc.primaryWeapon || npc.primaryWeapon.ammoInMag <= 0)) {
          npc.activeFirearmSlot = 'sidearm';
        }
        pushBack.push({ kind: 'ranged', weaponId: prev.id, ammoInMag: prev.ammoInMag, label: prev.name });
      }
      this.syncNpcWeaponStats(npc);
    } else if (picked.kind === 'melee' && picked.weaponId) {
      const prev = npc.meleeWeapon;
      npc.meleeWeapon = cloneMelee(picked.weaponId);
      pushBack.push({ kind: 'melee', weaponId: prev.id, label: prev.name });
    } else if (picked.kind === 'armor' && picked.armorId) {
      const prev = npc.armor;
      npc.armor = cloneArmor(picked.armorId);
      if (prev && prev.armor > 0) {
        pushBack.push({ kind: 'armor', armorId: prev.id, label: prev.name });
      }
    } else if (picked.kind === 'ammo') {
      const qty = Math.max(1, picked.count ?? 8);
      npc.ammoReserve = (npc.ammoReserve ?? 0) + qty;
    } else if (picked.kind === 'throwable' && picked.throwable) {
      const qty = Math.max(1, picked.count ?? 1);
      if (!npc.equippedThrowable || (npc.throwableCount ?? 0) <= 0) {
        npc.equippedThrowable = picked.throwable;
        npc.throwableCount = Math.min(4, qty);
      } else if (npc.equippedThrowable === picked.throwable) {
        npc.throwableCount = Math.min(4, (npc.throwableCount ?? 0) + qty);
      } else {
        const prev = npc.equippedThrowable;
        const prevCount = npc.throwableCount ?? 0;
        npc.equippedThrowable = picked.throwable;
        npc.throwableCount = Math.min(4, qty);
        if (prevCount > 0) {
          pushBack.push({
            kind: 'throwable',
            throwable: prev,
            count: prevCount,
            label: `${THROWABLE_META[prev].name} x${prevCount}`,
          });
        }
      }
    }

    for (const back of pushBack) {
      match.container.items.push(back);
    }
    if (match.container.isBodyLoot && match.container.items.length === 0) {
      match.container.searched = true;
      match.container.searchProgress = 1;
    }

    npc.lootCooldown = 2.6;
    npc.calloutText = match.reason;
    npc.calloutTimer = 2.0;
    particles.addFloatingText(npc.pos, customToast, '#93c5fd');
    sound.playDeposit();
  }

  private tryCompanionTacticalThrow(
    npc: NPCSurvivor,
    player: Survivor,
    zombies: Zombie[],
    plagueHearts: PlagueHeart[],
    segments: Segment[],
    combat: CombatSystem,
    particles: ParticleSystem,
  ): boolean {
    const tType = npc.equippedThrowable;
    const count = npc.throwableCount ?? 0;
    if (!tType || count <= 0 || (npc.throwCooldown ?? 0) > 0 || npc.staggerTimer > 0) {
      return false;
    }

    // Respect stealth when player is crouching and combat is not yet loud/active
    let combatLoud = !player.isCrouching;
    if (!combatLoud) {
      for (const z of zombies) {
        if (z.hp <= 0) continue;
        if (
          (z.state === 'chase' || z.state === 'windup' || z.state === 'attack') &&
          dist(z.pos, npc.pos) <= 240
        ) {
          combatLoud = true;
          break;
        }
      }
    }
    if (!combatLoud) {
      for (const other of this.npcs) {
        if (!other.alive || !isNpcHostile(other)) continue;
        if (
          (other.telegraphTimer > 0 || other.muzzleFlashTimer > 0) &&
          dist(other.pos, player.pos) <= 380
        ) {
          combatLoud = true;
          break;
        }
      }
    }
    if (!combatLoud && tType !== 'smoke_bomb') return false;

    const isClearOfFriendlies = (pos: Vec2, minDist: number): boolean => {
      if (player.alive && dist(pos, player.pos) < minDist) return false;
      for (const ally of this.npcs) {
        if (!ally.alive || isNpcHostile(ally)) continue;
        if (ally.faction === 'community' && dist(pos, ally.pos) < minDist) return false;
      }
      return true;
    };

    let targetPos: Vec2 | null = null;
    let callout = '';

    if (tType === 'smoke_bomb') {
      const dPlayer = dist(npc.pos, player.pos);
      if (dPlayer <= 240 && !combat.isPointInSmoke(player.pos)) {
        let hostileAiming = false;
        for (const h of this.npcs) {
          if (!h.alive || !isNpcHostile(h)) continue;
          if (
            dist(h.pos, player.pos) <= 380 &&
            (h.telegraphTimer > 0 || hasLineOfSight(h.pos, player.pos, segments))
          ) {
            hostileAiming = true;
            break;
          }
        }
        let closeAggro = 0;
        for (const z of zombies) {
          if (z.hp > 0 && (z.state === 'chase' || z.state === 'windup' || z.state === 'attack') && dist(z.pos, player.pos) <= 240) {
            closeAggro += 1;
          }
        }
        const hurtEmergency = (player.hp < player.maxHp * 0.45 || npc.hp < npc.maxHp * 0.45) && closeAggro >= 2;
        if (hostileAiming || hurtEmergency) {
          targetPos = { x: player.pos.x, y: player.pos.y };
          callout = 'Popping smoke!';
        }
      }
    } else if (tType === 'frag_grenade' || tType === 'pipe_bomb' || tType === 'molotov') {
      const safeDist = tType === 'molotov' ? 135 : 185;
      const minRange = tType === 'molotov' ? 120 : 145;
      const maxRange = 320;
      const clusterRadius = tType === 'molotov' ? 78 : 95;
      const minCluster = tType === 'molotov' ? 2 : 3;

      for (const z of zombies) {
        if (z.hp <= 0 || z.type !== 'juggernaut') continue;
        const d = dist(npc.pos, z.pos);
        if (d >= minRange && d <= maxRange && isClearOfFriendlies(z.pos, safeDist) && hasLineOfSight(npc.pos, z.pos, segments)) {
          targetPos = { x: z.pos.x, y: z.pos.y };
          callout = tType === 'frag_grenade' ? 'Frag on Juggernaut!' : tType === 'pipe_bomb' ? 'Pipe bomb out!' : 'Burn the Jugg!';
          break;
        }
      }
      if (!targetPos) {
        for (const ph of plagueHearts) {
          if (ph.destroyed) continue;
          const d = dist(npc.pos, ph.pos);
          if (d >= minRange && d <= maxRange && isClearOfFriendlies(ph.pos, safeDist) && hasLineOfSight(npc.pos, ph.pos, segments)) {
            targetPos = { x: ph.pos.x, y: ph.pos.y };
            callout = tType === 'molotov' ? 'Torching Plague Heart!' : 'Blasting Plague Heart!';
            break;
          }
        }
      }
      if (!targetPos) {
        for (const z of zombies) {
          if (z.hp <= 0 || z.state === 'executed') continue;
          const d = dist(npc.pos, z.pos);
          if (d < minRange || d > maxRange) continue;
          let countNear = 0;
          let sumX = 0;
          let sumY = 0;
          for (const z2 of zombies) {
            if (z2.hp > 0 && dist(z2.pos, z.pos) <= clusterRadius) {
              countNear += 1;
              sumX += z2.pos.x;
              sumY += z2.pos.y;
            }
          }
          if (countNear >= minCluster) {
            const center = { x: sumX / countNear, y: sumY / countNear };
            if (isClearOfFriendlies(center, safeDist) && hasLineOfSight(npc.pos, center, segments)) {
              targetPos = center;
              callout = tType === 'frag_grenade' ? 'Frag out!' : tType === 'pipe_bomb' ? 'Pipe bomb out!' : 'Molotov out!';
              break;
            }
          }
        }
      }
      if (!targetPos) {
        for (const h of this.npcs) {
          if (!h.alive || !isNpcHostile(h)) continue;
          const d = dist(npc.pos, h.pos);
          if (d < minRange || d > maxRange) continue;
          let countNear = 0;
          for (const h2 of this.npcs) {
            if (h2.alive && isNpcHostile(h2) && dist(h2.pos, h.pos) <= 95) countNear += 1;
          }
          if (countNear >= 2 && isClearOfFriendlies(h.pos, safeDist) && hasLineOfSight(npc.pos, h.pos, segments)) {
            targetPos = { x: h.pos.x, y: h.pos.y };
            callout = tType === 'molotov' ? 'Flushing hostiles!' : 'Frag on hostiles!';
            break;
          }
        }
      }
    } else if (tType === 'flashbang') {
      for (const z of zombies) {
        if (z.hp <= 0 || z.state === 'staggered' || z.state === 'downed') continue;
        const d = dist(npc.pos, z.pos);
        if (
          ((z.type === 'feral' && d >= 80 && d <= 260) ||
            (z.type === 'juggernaut' && z.isChargingWindup && d >= 90 && d <= 280)) &&
          hasLineOfSight(npc.pos, z.pos, segments)
        ) {
          targetPos = { x: z.pos.x, y: z.pos.y };
          callout = 'Flash out!';
          break;
        }
      }
      if (!targetPos) {
        for (const h of this.npcs) {
          if (!h.alive || !isNpcHostile(h)) continue;
          const d = dist(npc.pos, h.pos);
          if (d <= 290 && hasLineOfSight(npc.pos, h.pos, segments)) {
            targetPos = { x: h.pos.x, y: h.pos.y };
            callout = 'Blinding hostiles!';
            break;
          }
        }
      }
      if (!targetPos) {
        let clusterRef: Zombie | null = null;
        let closeAggro = 0;
        for (const z of zombies) {
          if (z.hp > 0 && (z.state === 'chase' || z.state === 'windup' || z.state === 'attack') && dist(z.pos, player.pos) <= 185) {
            closeAggro += 1;
            if (!clusterRef && dist(npc.pos, z.pos) <= 280 && hasLineOfSight(npc.pos, z.pos, segments)) {
              clusterRef = z;
            }
          }
        }
        if (closeAggro >= 3 && clusterRef) {
          targetPos = { x: clusterRef.pos.x, y: clusterRef.pos.y };
          callout = 'Flash out!';
        }
      }
    } else if (tType === 'firecracker') {
      let closingCount = 0;
      let tooClose = false;
      let avgX = 0;
      let avgY = 0;
      for (const z of zombies) {
        if (z.hp <= 0) continue;
        const d = dist(z.pos, player.pos);
        if (d <= 55) tooClose = true;
        if (d <= 280) {
          closingCount += 1;
          avgX += z.pos.x;
          avgY += z.pos.y;
        }
      }
      if (closingCount >= 4 && !tooClose) {
        const cx = avgX / closingCount;
        const cy = avgY / closingCount;
        const baseAng = Math.atan2(cy - player.pos.y, cx - player.pos.x);
        for (const offset of [1.1, -1.1, 0]) {
          const throwAng = baseAng + offset;
          const rayClear = raycastDistance(npc.pos, throwAng, 225, segments);
          if (rayClear >= 170) {
            targetPos = {
              x: npc.pos.x + Math.cos(throwAng) * Math.min(210, rayClear - 15),
              y: npc.pos.y + Math.sin(throwAng) * Math.min(210, rayClear - 15),
            };
            callout = 'Drawing them off!';
            break;
          }
        }
      }
    }

    if (!targetPos) return false;
    combat.throwThrowableFrom(npc.pos, targetPos, tType, segments, 330);
    npc.throwableCount = count - 1;
    if (npc.throwableCount <= 0) {
      npc.equippedThrowable = null;
    }
    npc.throwCooldown = 9.5;
    npc.angle = Math.atan2(targetPos.y - npc.pos.y, targetPos.x - npc.pos.x);
    npc.calloutText = callout || `Throwing ${THROWABLE_META[tType].short}!`;
    npc.calloutTimer = 2.0;
    const shortName = npc.name.split(' ')[0].toUpperCase();
    particles.addFloatingText(npc.pos, `${shortName}: ${npc.calloutText.toUpperCase()}`, '#f59e0b');
    return true;
  }

  private findDryFollowSlot(
    npc: NPCSurvivor,
    player: Survivor,
    slotAngle: number,
    world: WorldData | undefined,
    worldW: number,
    worldH: number,
  ): Vec2 {
    const offsets = [0, 0.55, -0.55, 1.15, -1.15, 1.85, -1.85, Math.PI];
    for (const off of offsets) {
      const a = slotAngle + off;
      const cx = Math.max(40, Math.min(worldW - 40, player.pos.x + Math.cos(a) * 68));
      const cy = Math.max(40, Math.min(worldH - 40, player.pos.y + Math.sin(a) * 68));
      if (!world || !isPointInWater(world, cx, cy, npc.radius + 4)) {
        return { x: cx, y: cy };
      }
    }
    return { x: player.pos.x, y: player.pos.y };
  }

  private steerAroundWater(npc: NPCSurvivor, desiredPos: Vec2, world?: WorldData): number {
    const baseAng = Math.atan2(desiredPos.y - npc.pos.y, desiredPos.x - npc.pos.x);
    if (!world) return baseAng;

    const hitsWaterAlong = (ang: number, d1 = 32, d2 = 58): boolean => {
      const p1x = npc.pos.x + Math.cos(ang) * d1;
      const p1y = npc.pos.y + Math.sin(ang) * d1;
      if (isPointInWater(world, p1x, p1y, npc.radius + 2)) return true;
      const p2x = npc.pos.x + Math.cos(ang) * d2;
      const p2y = npc.pos.y + Math.sin(ang) * d2;
      return isPointInWater(world, p2x, p2y, npc.radius + 2);
    };

    if (!hitsWaterAlong(baseAng)) return baseAng;

    const curDist = dist(npc.pos, desiredPos);
    let bestBridge: Vec2 | null = null;
    let bestBridgeScore = Infinity;
    for (const br of world.bridges) {
      const bx = br.x + br.w * 0.5;
      const by = br.y + br.h * 0.5;
      const dNpcBr = dist(npc.pos, { x: bx, y: by });
      if (dNpcBr <= 24 || dNpcBr > 620) continue;
      const dBrTarget = dist({ x: bx, y: by }, desiredPos);
      if (dBrTarget >= curDist + 140) continue;
      const score = dNpcBr + dBrTarget * 0.7;
      if (score < bestBridgeScore) {
        bestBridgeScore = score;
        bestBridge = { x: bx, y: by };
      }
    }
    if (bestBridge) {
      const bAng = Math.atan2(bestBridge.y - npc.pos.y, bestBridge.x - npc.pos.x);
      if (!hitsWaterAlong(bAng, 28, 48)) return bAng;
    }

    for (const off of [0.55, -0.55, 1.05, -1.05, 1.55, -1.55, 2.05, -2.05]) {
      const candAng = baseAng + off;
      const px = npc.pos.x + Math.cos(candAng) * 36;
      const py = npc.pos.y + Math.sin(candAng) * 36;
      if (!isPointInWater(world, px, py, npc.radius + 2)) {
        return candAng;
      }
    }
    return baseAng;
  }

  private moveNpcSubstepped(
    npc: NPCSurvivor,
    dt: number,
    walls: Rect[],
    fences: Rect[],
    doors: Door[],
    worldW: number,
    worldH: number,
    world?: WorldData,
  ): void {
    const dx = npc.vel.x * dt;
    const dy = npc.vel.y * dt;
    const d = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.ceil(d / 5));
    const sx = dx / steps;
    const sy = dy / steps;
    for (let s = 0; s < steps; s++) {
      npc.pos.x += sx;
      npc.pos.y += sy;
      for (const w of walls) resolveCircleRect(npc.pos, npc.radius, w);
      for (const f of fences) resolveCircleRect(npc.pos, npc.radius, f);
      for (const door of doors) {
        if (!door.isOpen && !door.broken) resolveCircleRect(npc.pos, npc.radius, door.rect);
      }
      if (world) {
        resolveWaterAndRockCollisions(world, npc.pos, npc.radius);
      }
    }
    npc.pos.x = Math.max(npc.radius, Math.min(worldW - npc.radius, npc.pos.x));
    npc.pos.y = Math.max(npc.radius, Math.min(worldH - npc.radius, npc.pos.y));
  }

  public exportState(): { npcs: SavedNPCState[]; quests: SavedQuestState[] } {
    return {
      npcs: this.npcs.map((n) => ({
        id: n.id,
        name: n.name,
        role: n.role,
        faction: n.faction,
        originFaction: n.originFaction,
        campId: n.campId,
        pos: { x: Math.round(n.pos.x * 10) / 10, y: Math.round(n.pos.y * 10) / 10 },
        homePos: { x: Math.round(n.homePos.x), y: Math.round(n.homePos.y) },
        angle: Math.round(n.angle * 1000) / 1000,
        hp: Math.max(0, Math.round(n.hp)),
        maxHp: n.maxHp,
        speed: n.speed,
        damage: n.damage,
        fireRange: n.fireRange,
        isRanged: n.isRanged,
        weaponName: n.weaponName,
        traits: [...n.traits],
        stats: cloneStats(n.stats),
        armor: n.armor ? { ...n.armor } : null,
        recruited: n.recruited,
        followingPlayer: n.followingPlayer,
        alive: n.alive,
        stamina: Math.max(0, Math.round(n.stamina)),
        maxStamina: Math.round(n.maxStamina),
        fatigueCap: Math.round(n.fatigueCap),
        plagueInfection: Math.round(n.plagueInfection * 10) / 10,
        meleeWeapon: { ...n.meleeWeapon },
        primaryWeapon: n.primaryWeapon ? { ...n.primaryWeapon } : null,
        sidearmWeapon: { ...n.sidearmWeapon },
        activeFirearmSlot: n.activeFirearmSlot,
        ammoReserve: n.ammoReserve ?? 24,
        equippedThrowable: n.equippedThrowable ?? null,
        throwableCount: n.throwableCount ?? 0,
        consumables: n.consumables ? { ...n.consumables } : { bandage: 0, medkit: 0, snacks: 0, plague_cure: 0 },
        controlledByPlayer: Boolean(n.controlledByPlayer),
        friendlyFireHits: n.friendlyFireHits ?? 0,
        hostileToPlayer: Boolean(n.hostileToPlayer),
        isRoamer: Boolean(n.isRoamer),
        roamGroupId: n.roamGroupId,
        roamTarget: n.roamTarget ? { x: Math.round(n.roamTarget.x), y: Math.round(n.roamTarget.y) } : null,
        roamWaitTimer: n.roamWaitTimer,
      })),
      quests: this.quests.map((q) => ({
        id: q.id,
        progress: q.progress,
        state: q.state,
      })),
    };
  }

  public restoreState(savedNpcs?: SavedNPCState[], savedQuests?: SavedQuestState[]): void {
    if (Array.isArray(savedNpcs)) {
      const map = new Map(savedNpcs.map((s) => [s.id, s]));
      // Remove initial seeded roamers when restoring a saved roamer roster
      if (savedNpcs.some((s) => s.isRoamer)) {
        this.npcs = this.npcs.filter((n) => !n.isRoamer);
      }
      for (const npc of this.npcs) {
        const s = map.get(npc.id);
        if (!s) continue;
        npc.faction = s.faction;
        if (s.pos) {
          npc.pos.x = s.pos.x;
          npc.pos.y = s.pos.y;
        }
        if (s.homePos) {
          npc.homePos.x = s.homePos.x;
          npc.homePos.y = s.homePos.y;
        }
        if (typeof s.angle === 'number') npc.angle = s.angle;
        if (typeof s.maxStamina === 'number') npc.maxStamina = Math.max(60, s.maxStamina);
        if (typeof s.fatigueCap === 'number') npc.fatigueCap = Math.max(45, Math.min(npc.maxStamina, s.fatigueCap));
        if (typeof s.stamina === 'number') npc.stamina = Math.max(0, Math.min(npc.fatigueCap, s.stamina));
        if (typeof s.plagueInfection === 'number') npc.plagueInfection = Math.max(0, Math.min(99, s.plagueInfection));
        if (s.stats) npc.stats = cloneStats(s.stats);
        if (s.armor !== undefined) npc.armor = s.armor ? { ...s.armor } : null;
        if (s.meleeWeapon) npc.meleeWeapon = { ...s.meleeWeapon };
        if (s.primaryWeapon !== undefined) {
          npc.primaryWeapon = s.primaryWeapon ? { ...s.primaryWeapon } : null;
        }
        if (s.sidearmWeapon) {
          npc.sidearmWeapon = { ...s.sidearmWeapon };
        }
        if (s.activeFirearmSlot) {
          npc.activeFirearmSlot = s.activeFirearmSlot;
        }
        if (typeof s.ammoReserve === 'number') {
          npc.ammoReserve = Math.max(0, s.ammoReserve);
        }
        if (s.equippedThrowable !== undefined) {
          npc.equippedThrowable = s.equippedThrowable;
        }
        if (typeof s.throwableCount === 'number') {
          npc.throwableCount = Math.max(0, s.throwableCount);
        }
        if (s.consumables) {
          npc.consumables = {
            bandage: Number(s.consumables.bandage) || 0,
            medkit: Number(s.consumables.medkit) || 0,
            snacks: Number(s.consumables.snacks) || 0,
            plague_cure: Number(s.consumables.plague_cure) || 0,
          };
        }
        npc.controlledByPlayer = Boolean(s.controlledByPlayer);
        npc.friendlyFireHits = Math.max(0, Number(s.friendlyFireHits) || 0);
        npc.hostileToPlayer = Boolean(s.hostileToPlayer);
        npc.hp = Math.max(0, Math.min(npc.maxHp, Number(s.hp) || 0));
        npc.recruited = Boolean(s.recruited);
        npc.followingPlayer = Boolean(s.followingPlayer);
        npc.alive = Boolean(s.alive) && npc.hp > 0;
        if (npc.faction === 'community' && npc.recruited) {
          this.syncNpcWeaponStats(npc);
        } else {
          npc.weaponName = npc.isRanged ? getActiveFirearm(npc).name : npc.meleeWeapon.name;
        }
      }
      for (const s of savedNpcs) {
        if (!s.isRoamer || this.npcs.some((n) => n.id === s.id)) continue;
        const reconstructed = this.makeNpc({
          id: s.id,
          name: s.name ?? 'Hostile Drifter',
          role: s.role ?? 'Hostile Scavenger',
          faction: s.faction,
          originFaction: s.originFaction ?? 'militia',
          campId: s.campId ?? 'roaming',
          pos: s.pos ?? { x: 1800, y: 1800 },
          hp: s.maxHp ?? 100,
          speed: s.speed ?? 136,
          damage: s.damage ?? 14,
          fireRange: s.fireRange ?? 370,
          isRanged: s.isRanged ?? true,
          weaponName: s.weaponName ?? '9mm Sidearm',
          traits: s.traits ?? ['Hostile'],
          stats: s.stats,
          isRoamer: true,
          roamGroupId: s.roamGroupId,
          roamTarget: s.roamTarget,
        });
        reconstructed.angle = typeof s.angle === 'number' ? s.angle : 0;
        reconstructed.armor = s.armor ? { ...s.armor } : null;
        if (s.meleeWeapon) reconstructed.meleeWeapon = { ...s.meleeWeapon };
        if (s.primaryWeapon !== undefined) reconstructed.primaryWeapon = s.primaryWeapon ? { ...s.primaryWeapon } : null;
        if (s.sidearmWeapon) reconstructed.sidearmWeapon = { ...s.sidearmWeapon };
        if (s.activeFirearmSlot) reconstructed.activeFirearmSlot = s.activeFirearmSlot;
        reconstructed.hp = Math.max(0, Math.min(reconstructed.maxHp, Number(s.hp) || 0));
        reconstructed.alive = Boolean(s.alive) && reconstructed.hp > 0;
        reconstructed.roamWaitTimer = s.roamWaitTimer ?? 0;
        this.npcs.push(reconstructed);
      }
    }
    if (Array.isArray(savedQuests)) {
      const qMap = new Map(savedQuests.map((q) => [q.id, q]));
      for (const q of this.quests) {
        const sq = qMap.get(q.id);
        if (!sq) continue;
        q.progress = Number(sq.progress) || 0;
        q.state = sq.state;
      }
    }
  }
}
