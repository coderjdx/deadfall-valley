import type { SoundEngine } from '../audio/SoundEngine';
import { cloneArmor, cloneMelee, cloneRanged, getActiveFirearm } from '../data/catalog';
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
  VantagePoint,
  Vec2,
  Zombie,
} from '../types/game';
import { isPointInWater, resolveWaterAndRockCollisions, type WorldData } from '../world/TileMap';
import { applyPlayerDamage, interruptPlayerBandage } from './CombatSystem';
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
      if (npc.calloutTimer > 0) {
        npc.calloutTimer = Math.max(0, npc.calloutTimer - dt);
        if (npc.calloutTimer <= 0) npc.calloutText = undefined;
      }

      // Non-hostiles & squadmates catch their breath between skirmishes
      if (npc.faction === 'community' && npc.hurtFlashTimer <= 0) {
        npc.hp = Math.min(npc.maxHp, npc.hp + 2.0 * dt);
        npc.fatigueCap = Math.min(npc.maxStamina, npc.fatigueCap + 3.5 * dt);
        npc.stamina = Math.min(npc.fatigueCap, npc.stamina + 12.0 * dt);
      } else if (!isNpcHostile(npc) && npc.hp < npc.maxHp && npc.hurtFlashTimer <= 0) {
        npc.hp = Math.min(npc.maxHp, npc.hp + 4.5 * dt);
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
          playerUsedGunFirst ||
          overwhelmed ||
          targetedByJuggernaut ||
          (npc.weaponsFreeTimer ?? 0) > 0;
      }
      npc.usingFirearm = allowFirearm;
      const useFirearm = isCompanion ? allowFirearm : npc.isRanged;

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

      // Combat engagement vs patrol/follow movement
      if (targetKind && targetPos) {
        const ang = Math.atan2(targetPos.y - npc.pos.y, targetPos.x - npc.pos.x);
        npc.angle = ang;

        if (useFirearm) {
          if (bestDist < 125) {
            // Backpedal slightly for spacing
            npc.vel.x = -Math.cos(ang) * npc.speed * 0.6;
            npc.vel.y = -Math.sin(ang) * npc.speed * 0.6;
          } else if (bestDist > 260) {
            npc.vel.x = Math.cos(ang) * npc.speed * 0.8;
            npc.vel.y = Math.sin(ang) * npc.speed * 0.8;
          } else {
            npc.vel.x *= Math.exp(-9 * dt);
            npc.vel.y *= Math.exp(-9 * dt);
          }

          if (npc.fireCooldown <= 0) {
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
              } else {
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
            npc.vel.x = Math.cos(ang) * npc.speed;
            npc.vel.y = Math.sin(ang) * npc.speed;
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
                targetNpc.hp -= meleeDmg;
                targetNpc.hurtFlashTimer = 0.14;
                particles.spawnBlood(targetNpc.pos, ang, 6, false);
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
          const slotPos = {
            x: Math.max(40, Math.min(worldW - 40, player.pos.x + Math.cos(slotAngle) * 68)),
            y: Math.max(40, Math.min(worldH - 40, player.pos.y + Math.sin(slotAngle) * 68)),
          };
          const followDist = dist(npc.pos, player.pos);
          const slotDist = dist(npc.pos, slotPos);
          if (followDist > 620) {
            npc.pos.x = slotPos.x;
            npc.pos.y = slotPos.y;
            npc.vel.x = 0;
            npc.vel.y = 0;
          } else if (slotDist > 26) {
            const ang = Math.atan2(slotPos.y - npc.pos.y, slotPos.x - npc.pos.x);
            npc.angle = ang;
            const spd = followDist > 180 ? npc.speed * 1.45 : npc.speed;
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
                const a = Math.random() * Math.PI * 2;
                const d = 420 + Math.random() * 580;
                let tx = Math.max(180, Math.min(worldW - 180, npc.pos.x + Math.cos(a) * d));
                let ty = Math.max(180, Math.min(worldH - 180, npc.pos.y + Math.sin(a) * d));
                if (dist({ x: tx, y: ty }, { x: 295, y: 245 }) < 580) {
                  tx = Math.min(worldW - 220, tx + 640);
                  ty = Math.min(worldH - 220, ty + 640);
                }
                npc.roamTarget = { x: tx, y: ty };
              }
            } else {
              const dTgt = dist(npc.pos, npc.roamTarget);
              if (dTgt < 48) {
                npc.roamTarget = null;
                npc.roamWaitTimer = 2.0 + Math.random() * 2.4;
              } else {
                const ang = Math.atan2(npc.roamTarget.y - npc.pos.y, npc.roamTarget.x - npc.pos.x);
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
              const ang = Math.atan2(slotPos.y - npc.pos.y, slotPos.x - npc.pos.x);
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
            const ang = Math.atan2(anchor.y - npc.pos.y, anchor.x - npc.pos.x);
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
      hitNpc.hp -= npc.damage;
      hitNpc.hurtFlashTimer = 0.16;
      hitNpc.staggerTimer = 0.22;
      hitNpc.vel.x += Math.cos(shotAngle) * 90;
      hitNpc.vel.y += Math.sin(shotAngle) * 90;
      particles.spawnBlood(hitNpc.pos, shotAngle, 6, false);
      if (hitNpc.hp <= 0) {
        this.handleNpcKilled(hitNpc, player, particles, sound, callbacks);
      }
    }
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
        npc.weaponName = getActiveFirearm(npc).name;
        npc.controlledByPlayer = Boolean(s.controlledByPlayer);
        npc.friendlyFireHits = Math.max(0, Number(s.friendlyFireHits) || 0);
        npc.hostileToPlayer = Boolean(s.hostileToPlayer);
        npc.hp = Math.max(0, Math.min(npc.maxHp, Number(s.hp) || 0));
        npc.recruited = Boolean(s.recruited);
        npc.followingPlayer = Boolean(s.followingPlayer);
        npc.alive = Boolean(s.alive) && npc.hp > 0;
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
