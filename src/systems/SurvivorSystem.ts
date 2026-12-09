import type { SoundEngine } from '../audio/SoundEngine';
import { cloneMelee, cloneRanged, getActiveFirearm } from '../data/catalog';
import type { Camera } from '../engine/Camera';
import {
  dist,
  hasLineOfSight,
  lineCircleIntersect,
  raycastDistance,
  resolveCircleRect,
} from '../engine/Physics';
import type {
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
import { interruptPlayerBandage } from './CombatSystem';
import type { NoiseSystem } from './NoiseSystem';
import type { ParticleSystem } from './ParticleSystem';

export interface NPCTracer {
  from: Vec2;
  to: Vec2;
  life: number;
  maxLife: number;
  color: string;
}

export interface SavedNPCState {
  id: string;
  faction: SurvivorFaction;
  pos: Vec2;
  homePos: Vec2;
  angle: number;
  hp: number;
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

  public spawnInitialPopulation(startSpawn: Vec2 = { x: 295, y: 245 }): void {
    this.tracers = [];
    this.quests = [
      {
        id: 'q_elena_meds',
        title: 'Triage Supplies',
        description: 'Elena needs 2 Field Bandages for wounded neighbors near Maple Residence.',
        giverId: 'npc_elena',
        giverName: 'Elena Morales',
        giverFaction: 'civilian',
        kind: 'deliver_consumable',
        targetConsumable: 'bandage',
        targetCount: 2,
        progress: 0,
        state: 'available',
        rewardText: '+1 Plague Cure, +2 Snacks & Elena joins squad',
      },
      {
        id: 'q_sam_tower',
        title: 'High Ground Recon',
        description: 'Scout Sam wants you to climb & survey the Oakwood Water Tower.',
        giverId: 'npc_sam',
        giverName: 'Sam Kowalski',
        giverFaction: 'civilian',
        kind: 'survey_vantage',
        targetVantageId: 'vp_oakwood_water',
        targetCount: 1,
        progress: 0,
        state: 'available',
        rewardText: '+10 Ammo, +2 Firecrackers & Sam joins squad',
      },
      {
        id: 'q_nadia_food',
        title: 'Hungry Mouths',
        description: 'Bring 3 Trail Snacks to Nadia outside Southside Diner.',
        giverId: 'npc_nadia',
        giverName: 'Nadia Patel',
        giverFaction: 'civilian',
        kind: 'deliver_consumable',
        targetConsumable: 'snacks',
        targetCount: 3,
        progress: 0,
        state: 'available',
        rewardText: '+2 Molotovs, +2 Bandages & Nadia joins squad',
      },
      {
        id: 'q_ray_militia',
        title: 'Clear Red Star Raiders',
        description: 'Sgt. Ray asks you to wipe out the 2 Ironjaw Militia raiders at Red Star Fuel.',
        giverId: 'npc_ray',
        giverName: 'Sgt. Ray Kowalczyk',
        giverFaction: 'military',
        kind: 'kill_militia',
        targetCampId: 'camp_red_star',
        targetCount: 2,
        progress: 0,
        state: 'available',
        rewardText: '+18 Ammo, +2 Bandages & Sgt. Ray joins squad',
      },
      {
        id: 'q_andre_heart',
        title: 'Operation Blackout',
        description: 'Lt. Andre needs 1 Plague Heart purged before moving out.',
        giverId: 'npc_andre',
        giverName: 'Lt. Andre Vance',
        giverFaction: 'military',
        kind: 'destroy_heart',
        targetCount: 1,
        progress: 0,
        state: 'available',
        rewardText: '+24 Ammo, +2 Molotovs & Lt. Andre joins squad',
      },
    ];

    this.npcs = [
      // Starting survivor (tracked in Escape Squad roster)
      this.makeNpc({
        id: 'surv_marcus',
        name: 'Marcus Vance',
        role: 'Lead Scavenger',
        faction: 'community',
        originFaction: 'civilian',
        campId: 'escape_squad',
        pos: { x: startSpawn.x, y: startSpawn.y },
        hp: 110,
        speed: 136,
        damage: 22,
        fireRange: 320,
        isRanged: true,
        weaponName: '9mm Sidearm',
        traits: ['Resourceful', 'Night Watch'],
        meleeId: 'lead_pipe',
        rangedId: 'pistol_9mm',
        recruited: true,
        controlledByPlayer: true,
      }),
      // 1. Civilian Survivors (regular survivors in valley neighborhoods)
      this.makeNpc({
        id: 'npc_elena',
        name: 'Elena Morales',
        role: 'Field Nurse',
        faction: 'civilian',
        originFaction: 'civilian',
        campId: 'civ_maple',
        pos: { x: 1190, y: 1205 },
        hp: 110,
        speed: 128,
        damage: 18,
        fireRange: 300,
        isRanged: true,
        weaponName: '9mm Pistol',
        traits: ['Medicine', 'Calm Under Fire'],
        meleeId: 'machete',
        rangedId: 'pistol_9mm',
        questId: 'q_elena_meds',
      }),
      this.makeNpc({
        id: 'npc_sam',
        name: 'Sam Kowalski',
        role: 'Valley Scout',
        faction: 'civilian',
        originFaction: 'civilian',
        campId: 'civ_ranger',
        pos: { x: 480, y: 1830 },
        hp: 115,
        speed: 140,
        damage: 20,
        fireRange: 320,
        isRanged: true,
        weaponName: 'Revolver',
        traits: ['Marathoner', 'Eagle Eye'],
        meleeId: 'machete',
        rangedId: 'revolver_357',
        questId: 'q_sam_tower',
      }),
      this.makeNpc({
        id: 'npc_nadia',
        name: 'Nadia Patel',
        role: 'Line Cook',
        faction: 'civilian',
        originFaction: 'civilian',
        campId: 'civ_diner',
        pos: { x: 3120, y: 2605 },
        hp: 115,
        speed: 132,
        damage: 24,
        fireRange: 85,
        isRanged: false,
        weaponName: 'Aluminum Bat',
        traits: ['Nutrition', 'Scrappy'],
        meleeId: 'crowbar',
        rangedId: 'pistol_9mm',
        questId: 'q_nadia_food',
      }),

      // 2. Government Military (FOB checkpoints saving civilians)
      this.makeNpc({
        id: 'npc_ray',
        name: 'Sgt. Ray Kowalczyk',
        role: 'National Guard',
        faction: 'military',
        originFaction: 'military',
        campId: 'mil_sheriff',
        pos: { x: 2560, y: 1225 },
        hp: 155,
        speed: 136,
        damage: 28,
        fireRange: 380,
        isRanged: true,
        weaponName: 'Service Carbine',
        traits: ['Marksman', 'Tactical Lead'],
        meleeId: 'fire_axe',
        rangedId: 'service_rifle',
        questId: 'q_ray_militia',
      }),
      this.makeNpc({
        id: 'npc_maya',
        name: 'Cpl. Maya Lin',
        role: 'Combat Medic',
        faction: 'military',
        originFaction: 'military',
        campId: 'mil_sheriff',
        pos: { x: 2635, y: 1225 },
        hp: 140,
        speed: 134,
        damage: 26,
        fireRange: 330,
        isRanged: true,
        weaponName: 'Tactical Shotgun',
        traits: ['Combat Trauma', 'Resilient'],
        meleeId: 'crowbar',
        rangedId: 'pump_shotgun',
      }),
      this.makeNpc({
        id: 'npc_andre',
        name: 'Lt. Andre Vance',
        role: 'Army Engineer',
        faction: 'military',
        originFaction: 'military',
        campId: 'mil_stjude',
        pos: { x: 1360, y: 2605 },
        hp: 160,
        speed: 134,
        damage: 30,
        fireRange: 360,
        isRanged: true,
        weaponName: 'Breacher Rifle',
        traits: ['Fortifications', 'Heavy Arms'],
        meleeId: 'fire_axe',
        rangedId: 'service_rifle',
        questId: 'q_andre_heart',
      }),

      // 3. Ironjaw Militia (ALWAYS HOSTILE opportunistic raiders)
      this.makeNpc({
        id: 'militia_redstar_1',
        name: 'Ironjaw Raider',
        role: 'Militia Lookout',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_red_star',
        pos: { x: 1660, y: 1290 },
        hp: 95,
        speed: 136,
        damage: 13,
        fireRange: 375,
        isRanged: true,
        weaponName: '9mm Pistol',
        traits: ['Hostile'],
        rangedId: 'pistol_9mm',
      }),
      this.makeNpc({
        id: 'militia_redstar_2',
        name: 'Ironjaw Enforcer',
        role: 'Militia Gunman',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_red_star',
        pos: { x: 1895, y: 1410 },
        hp: 105,
        speed: 140,
        damage: 15,
        fireRange: 385,
        isRanged: true,
        weaponName: '.22 Prepper Carbine',
        traits: ['Hostile'],
        rangedId: 'carbine_22',
      }),
      this.makeNpc({
        id: 'militia_gunpawn_1',
        name: 'Ironjaw Marauder',
        role: 'Militia Rifleman',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_gun_pawn',
        pos: { x: 2580, y: 2585 },
        hp: 110,
        speed: 138,
        damage: 15,
        fireRange: 390,
        isRanged: true,
        weaponName: '.22 Prepper Carbine',
        traits: ['Hostile'],
        rangedId: 'carbine_22',
      }),
      this.makeNpc({
        id: 'militia_gunpawn_2',
        name: 'Ironjaw Scrapper',
        role: 'Militia Gunman',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_gun_pawn',
        pos: { x: 2405, y: 2770 },
        hp: 100,
        speed: 136,
        damage: 14,
        fireRange: 370,
        isRanged: true,
        weaponName: '9mm Pistol',
        traits: ['Hostile'],
        rangedId: 'pistol_9mm',
      }),
      this.makeNpc({
        id: 'militia_gunpawn_3',
        name: 'Ironjaw Captain',
        role: 'Militia Commander',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_gun_pawn',
        pos: { x: 2825, y: 2710 },
        hp: 128,
        speed: 142,
        damage: 17,
        fireRange: 400,
        isRanged: true,
        weaponName: '5.56 Service Carbine',
        traits: ['Hostile'],
        rangedId: 'service_rifle',
      }),
      this.makeNpc({
        id: 'militia_cedar_1',
        name: 'Ironjaw Hijacker',
        role: 'Militia Gunman',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_cedar_auto',
        pos: { x: 3960, y: 760 },
        hp: 105,
        speed: 136,
        damage: 14,
        fireRange: 375,
        isRanged: true,
        weaponName: '9mm Tactical SMG',
        traits: ['Hostile'],
        rangedId: 'smg_9mm',
      }),
      this.makeNpc({
        id: 'militia_cedar_2',
        name: 'Ironjaw Bruiser',
        role: 'Militia Enforcer',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_cedar_auto',
        pos: { x: 3775, y: 520 },
        hp: 120,
        speed: 142,
        damage: 16,
        fireRange: 380,
        isRanged: true,
        weaponName: '12g Pump Shotgun',
        traits: ['Hostile'],
        rangedId: 'pump_shotgun',
      }),
      this.makeNpc({
        id: 'militia_cedar_3',
        name: 'Ironjaw Sniper',
        role: 'Militia Overwatch',
        faction: 'militia',
        originFaction: 'militia',
        campId: 'camp_cedar_auto',
        pos: { x: 4120, y: 760 },
        hp: 100,
        speed: 132,
        damage: 18,
        fireRange: 420,
        isRanged: true,
        weaponName: '5.56 Service Carbine',
        traits: ['Hostile'],
        rangedId: 'service_rifle',
      }),
    ];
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
    speed: number;
    damage: number;
    fireRange: number;
    isRanged: boolean;
    weaponName: string;
    traits: string[];
    meleeId?: string;
    rangedId?: string;
    recruited?: boolean;
    controlledByPlayer?: boolean;
    questId?: string;
  }): NPCSurvivor {
    const maxStamina = 100;
    const maxHp = cfg.hp;
    const gun = cloneRanged(cfg.rangedId ?? 'pistol_9mm');
    const primaryWeapon = gun.slot === 'primary' ? gun : null;
    const sidearmWeapon = gun.slot === 'sidearm' ? gun : cloneRanged('pistol_9mm');
    const activeFirearmSlot: FirearmSlot = gun.slot === 'primary' ? 'primary' : 'sidearm';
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
      alive: true,
      visibleAlpha: 0,
      hurtFlashTimer: 0,
      walkCycle: Math.random() * Math.PI * 2,
      muzzleFlashTimer: 0,
      aimTargetPos: null,
      telegraphTimer: 0,
      staggerTimer: 0,
      calloutTimer: 0,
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
        q.progress = Math.min(q.targetCount, player.consumables[q.targetConsumable] ?? 0);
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
        if ((player.consumables[q.targetConsumable] ?? 0) < q.targetCount) {
          return { message: 'Need supplies!', color: '#fca5a5', changed: false };
        }
        player.consumables[q.targetConsumable] -= q.targetCount;
      }

      // Grant field supply rewards
      if (q.id === 'q_elena_meds') {
        player.consumables.plague_cure += 1;
        player.consumables.snacks += 2;
      } else if (q.id === 'q_sam_tower') {
        player.ammoReserve += 10;
        if (!player.equippedThrowable) player.equippedThrowable = 'firecracker';
        else player.consumables.bandage += 2;
      } else if (q.id === 'q_nadia_food') {
        player.consumables.bandage += 2;
        if (!player.equippedThrowable) player.equippedThrowable = 'molotov';
        else player.consumables.snacks += 2;
      } else if (q.id === 'q_ray_militia') {
        player.ammoReserve += 18;
        player.consumables.bandage += 2;
      } else if (q.id === 'q_andre_heart') {
        player.ammoReserve += 24;
        if (!player.equippedThrowable) player.equippedThrowable = 'molotov';
        else player.consumables.bandage += 2;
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
        this.moveNpcSubstepped(npc, dt, walls, fences, doors, worldW, worldH);
        continue;
      }

      // Find nearest valid threat target
      const isHostile = isNpcHostile(npc);
      let targetKind: 'player' | 'zombie' | 'npc' | null = null;
      let targetPos: Vec2 | null = null;
      let targetZombie: Zombie | null = null;
      let targetNpc: NPCSurvivor | null = null;
      let bestDist = npc.fireRange;

      // 1. Hostile humans consider player within sight
      if (isHostile && player.alive) {
        const dp = dist(npc.pos, player.pos);
        const detectR = player.isCrouching ? 275 : 390;
        if (dp <= detectR && dp < bestDist && hasLineOfSight(npc.pos, player.pos, segments)) {
          bestDist = dp;
          targetKind = 'player';
          targetPos = player.pos;
        }
      }

      // 2. Hostile humans target non-hostile NPCs; Friendly NPCs target Hostile humans
      for (const other of this.npcs) {
        if (!other.alive || other.id === npc.id) continue;
        const shouldFight = isHostile ? !isNpcHostile(other) : isNpcHostile(other);
        if (!shouldFight) continue;
        const dn = dist(npc.pos, other.pos);
        if (dn < bestDist && hasLineOfSight(npc.pos, other.pos, segments)) {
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
        const zRange = isHostile ? 260 : npc.fireRange;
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
        this.moveNpcSubstepped(npc, dt, walls, fences, doors, worldW, worldH);
        continue;
      }

      // Combat engagement vs patrol/follow movement
      if (targetKind && targetPos) {
        const ang = Math.atan2(targetPos.y - npc.pos.y, targetPos.x - npc.pos.x);
        npc.angle = ang;

        if (npc.isRanged) {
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
          // Melee survivor (e.g., Nadia with bat)
          if (bestDist > 42) {
            npc.vel.x = Math.cos(ang) * npc.speed;
            npc.vel.y = Math.sin(ang) * npc.speed;
          } else {
            npc.vel.x *= Math.exp(-9 * dt);
            npc.vel.y *= Math.exp(-9 * dt);
            if (npc.fireCooldown <= 0) {
              npc.fireCooldown = 0.72;
              sound.playMeleeHit(false);
              if (targetZombie && targetZombie.hp > 0) {
                targetZombie.hp -= npc.damage;
                targetZombie.hurtFlashTimer = 0.14;
                targetZombie.vel.x += Math.cos(ang) * 140;
                targetZombie.vel.y += Math.sin(ang) * 140;
                particles.spawnBlood(targetZombie.pos, ang, 6, targetZombie.type === 'plague');
                if (targetZombie.hp <= 0) {
                  particles.addDyingCorpse(targetZombie, ang);
                  callbacks.onZombieKilled(targetZombie);
                }
              } else if (targetKind === 'player' && player.alive && player.dodgeTimer <= 0) {
                player.hp = Math.max(0, player.hp - npc.damage);
                player.hurtFlashTimer = 0.25;
                camera.addShake(0.24);
                particles.spawnBlood(player.pos, ang, 6, false);
                particles.addFloatingText(player.pos, `-${npc.damage}`, '#ef4444');
                interruptPlayerBandage(player, particles);
                callbacks.onPlayerDamaged();
              } else if (targetNpc && targetNpc.alive) {
                targetNpc.hp -= npc.damage;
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
      this.moveNpcSubstepped(npc, dt, walls, fences, doors, worldW, worldH);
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

    if (npc.visibleAlpha > 0.1 || dist(npc.pos, player.pos) < 550) {
      sound.playGunshot(false);
    }
    particles.spawnSparks(muzzle, shotAngle, 4, '#fde047');
    const gunNoise = Math.round(getActiveFirearm(npc).noiseRadius * 0.85);
    noise.emit(npc.pos, gunNoise, 'gunfire', zombies, segments, nowSeconds);

    if (hitType === 'player') {
      player.hp = Math.max(0, player.hp - npc.damage);
      player.hurtFlashTimer = 0.25;
      camera.addShake(0.26);
      particles.spawnBlood(player.pos, shotAngle, 6, false);
      particles.addFloatingText(player.pos, `-${npc.damage}`, '#ef4444');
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
    }
    npc.pos.x = Math.max(npc.radius, Math.min(worldW - npc.radius, npc.pos.x));
    npc.pos.y = Math.max(npc.radius, Math.min(worldH - npc.radius, npc.pos.y));
  }

  public exportState(): { npcs: SavedNPCState[]; quests: SavedQuestState[] } {
    return {
      npcs: this.npcs.map((n) => ({
        id: n.id,
        faction: n.faction,
        pos: { x: Math.round(n.pos.x * 10) / 10, y: Math.round(n.pos.y * 10) / 10 },
        homePos: { x: Math.round(n.homePos.x), y: Math.round(n.homePos.y) },
        angle: Math.round(n.angle * 1000) / 1000,
        hp: Math.max(0, Math.round(n.hp)),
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
