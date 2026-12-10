import type { SpriteKey } from '../engine/AssetLoader';

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type FirearmSlot = 'primary' | 'sidearm';

export type ThrowableType =
  | 'firecracker'
  | 'molotov'
  | 'frag_grenade'
  | 'pipe_bomb'
  | 'flashbang'
  | 'smoke_bomb';

export interface MeleeWeaponDef {
  id: string;
  name: string;
  damage: number;
  range: number;
  arcRad: number;
  staminaCost: number;
  knockback: number;
  knockdownChance: number;
  swingSpeed: number;
  windupTime: number;
  durability: number;
  maxDurability: number;
  style: 'blunt' | 'blade';
  color: string;
  bleedDps?: number;
  armorBreak?: number;
  stunBonus?: number;
  pierce?: number;
}

export interface RangedWeaponDef {
  id: string;
  name: string;
  slot: FirearmSlot;
  damage: number;
  pellets: number;
  spreadRad: number;
  aimSpreadRad: number;
  fireRate: number;
  range: number;
  noiseRadius: number;
  suppressed?: boolean;
  magSize: number;
  ammoInMag: number;
  reloadTime: number;
  headshotMult: number;
  ammoType: string;
  pierce?: number;
  rangeFalloff?: number;
  knockback?: number;
  burstCount?: number;
  autoFire?: boolean;
  bleedDps?: number;
  armorBreak?: number;
}

export type HealItemType = 'bandage' | 'medkit';

export type ConsumableType = 'bandage' | 'medkit' | 'snacks' | 'plague_cure';

export interface ArmorDef {
  id: string;
  name: string;
  armor: number;
  maxArmor: number;
  damageReduction: number; // 0..1 fraction absorbed by armor
  color: string;
}

export interface CharacterStats {
  stealthNoiseMult: number;   // <1 quieter footsteps/search
  stealthDetectMult: number;  // <1 harder for zeds/hostiles to spot
  firearmDamageMult: number;  // >1 stronger gunfire
  meleeDamageMult: number;    // >1 stronger melee
  staminaCostMult: number;    // <1 lower sprint/dodge/melee stamina drain
  bandageSpeedMult: number;   // >1 faster bandaging/medkit channel
  reloadSpeedMult: number;    // >1 faster reload
  moveSpeedMult: number;      // >1 faster base movement
}

export interface PendingMeleeSwing {
  timer: number;
  maxTimer: number;
  angle: number;
  comboIndex: number;
  isHeavy: boolean;
  exhausted: boolean;
}

export interface Survivor {
  id: string;
  name: string;
  role: string;
  traits: string[];
  stats: CharacterStats;
  pos: Vec2;
  vel: Vec2;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  fatigueCap: number;
  plagueInfection: number; // 0..100
  isCrouching: boolean;
  isSprinting: boolean;
  isAiming: boolean;
  aimSteadyTimer: number;
  flashlightOn: boolean;
  dodgeTimer: number;
  dodgeCooldown: number;
  dodgeDir: Vec2;
  meleeWeapon: MeleeWeaponDef;
  primaryWeapon: RangedWeaponDef | null;
  sidearmWeapon: RangedWeaponDef;
  activeFirearmSlot: FirearmSlot;
  armor: ArmorDef | null;
  ammoReserve: number;
  consumables: Record<ConsumableType, number>;
  equippedThrowable: ThrowableType | null;
  throwableCount: number;
  throwableSelected?: boolean;
  equippedHeal: HealItemType | null;
  bandageTimer: number;
  bandageDuration: number;
  pendingHealAmount: number;
  pendingHealCuresPlague: number;
  attackCooldown: number;
  comboStep: number;
  comboResetTimer: number;
  swingAnimTimer: number;
  swingAnimDuration: number;
  reloadTimer: number;
  reloadDuration: number;
  actionLockTimer: number;
  stunTimer: number;
  hurtFlashTimer: number;
  stepTimer: number;
  walkCycle: number;
  moveAngle: number;
  dodgeDuration: number;
  lastSwingDir: number;
  recoilTimer: number;
  muzzleFlashTimer: number;
  finisherTimer: number;
  isSearching: boolean;
  isFastSearching: boolean;
  staminaRegenDelay: number;
  exhaustedTimer: number;
  pendingMelee: PendingMeleeSwing | null;
  parryTimer: number;
  parryDuration: number;
  parryCooldown: number;
  meleeBuffered: boolean;
  comboTargetId: string | null;
  alive: boolean;
}

export interface CommunityState {
  survivorsKilled: number;
  zombiesKilled: number;
  plagueHeartsRemaining: number;
  vantagePointsSurveyed: number;
  vantagePointsTotal: number;
  dayTime: number; // 0..1 (0.72 = moody dusk)
  dayNumber: number;
}

export interface ExtractionZone {
  id: string;
  name: string;
  pos: Vec2;
  radius: number;
  interactRadius: number;
  state: 'idle' | 'holding' | 'ready' | 'extracted';
  signalProgress: number; // 0..1
  holdDuration: number; // 25s
  holdTimer: number;
  nextWaveTimer: number;
}

export type ZombieType =
  | 'walker'
  | 'plague'
  | 'screamer'
  | 'feral'
  | 'bloater'
  | 'juggernaut'
  | 'spitter'
  | 'stalker'
  | 'cinder';

export type ZombieState =
  | 'idle'
  | 'wander'
  | 'investigate'
  | 'chase'
  | 'windup'
  | 'attack'
  | 'staggered'
  | 'downed'
  | 'executed';

export interface Zombie {
  id: string;
  type: ZombieType;
  variant?: number;
  state: ZombieState;
  pos: Vec2;
  vel: Vec2;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  alertTarget: Vec2 | null;
  alertTimer: number;
  stateTimer: number;
  attackCooldown: number;
  wanderTarget: Vec2 | null;
  hurtFlashTimer: number;
  homePos: Vec2;
  isPlagueGuard: boolean;
  bleedTimer?: number;
  bleedDps?: number;
  slideTimer?: number;
  slideDir?: number;
  lastHeardTime: number;
  visibleAlpha: number;
  walkCycle: number;
  windupMaxTimer: number;
  attackAnimTimer: number;
  staggerDir: number;
  staggerMaxTimer: number;
  isCounterStaggered: boolean;
  parryStunned: boolean;
  chargeTimer?: number;
  chargeCooldown?: number;
  isChargingWindup?: boolean;
  feralBurstTimer?: number;
  feralBurstCooldown?: number;
  ghostTrailTimer?: number;
  attackAnimMaxTimer?: number;
  spitCooldown?: number;
  cinderExploded?: boolean;
  hordeId?: string;
}

export interface PlagueHeart {
  id: string;
  buildingId: string;
  pos: Vec2;
  radius: number;
  hp: number;
  maxHp: number;
  pulsePhase: number;
  nextWaveThreshold: number;
  destroyed: boolean;
  hurtFlashTimer: number;
}

export type ContainerLootKind =
  | 'food'
  | 'meds'
  | 'ammo'
  | 'materials'
  | 'fuel'
  | 'weapons'
  | 'mixed';

export interface ContainerLootItem {
  kind: 'consumable' | 'throwable' | 'ammo' | 'melee' | 'ranged' | 'armor';
  consumable?: ConsumableType;
  throwable?: ThrowableType;
  count?: number;
  weaponId?: string;
  armorId?: string;
  ammoInMag?: number;
  label: string;
}

export interface Container {
  id: string;
  buildingId: string;
  label: string;
  pos: Vec2;
  size: Vec2;
  lootKind: ContainerLootKind;
  searched: boolean;
  searchedAt?: number;
  searchProgress: number; // 0..1
  crashed: boolean;
  items: ContainerLootItem[];
  isBodyLoot?: boolean;
}

export interface Door {
  id: string;
  buildingId: string;
  rect: Rect;
  closedRect: Rect;
  isOpen: boolean;
  openProgress: number;
  hp: number;
  maxHp: number;
  broken: boolean;
  vertical: boolean;
}

export type BuildingKind =
  | 'start'
  | 'grocery'
  | 'clinic'
  | 'hardware'
  | 'gas'
  | 'police'
  | 'house'
  | 'warehouse'
  | 'farm'
  | 'military'
  | 'mill'
  | 'cabin'
  | 'docks';

export interface Building {
  id: string;
  name: string;
  kind: BuildingKind;
  bounds: Rect;
  walls: Rect[];
  floorColor: string;
  roofColor: string;
  roofAlpha: number;
  roofLabel: string;
  containers: string[];
  cleared: boolean;
  safeRadius?: number;
}

export interface VehicleProp {
  id: string;
  pos: Vec2;
  size: Vec2;
  angle: number;
  color: string;
  kind: 'sedan' | 'pickup' | 'van' | 'cruiser';
  trunkSearched?: boolean;
  // Hooks for Milestone 3 drivable vehicles
  fuel: number;
  durability: number;
  drivable: boolean;
}

export interface BushProp {
  pos: Vec2;
  radius: number;
}

export interface TreeProp {
  pos: Vec2;
  trunkRadius: number;
  canopyRadius: number;
}

export interface RockProp {
  pos: Vec2;
  radius: number;
  color: string;
  kind?: 'boulder' | 'silo';
  angle?: number;
}

export interface BiomePatch {
  name: string;
  kind: 'forest' | 'suburb' | 'farmland' | 'industrial' | 'marsh' | 'quarantine' | 'harbor';
  x: number;
  y: number;
  rx: number;
  ry: number;
  rot: number;
  color: string;
  accentColor: string;
  seed?: number;
}

export interface RoadPath {
  points: Vec2[];
  width: number;
  kind: 'highway' | 'street' | 'dirt' | 'rail' | 'boardwalk';
}

export interface WaterBody {
  id: string;
  kind: 'river' | 'pond' | 'harbor';
  points: Vec2[];
  width?: number;
}

export interface SmokeCloud {
  id: number;
  pos: Vec2;
  radius: number;
  timer: number;
  maxTimer: number;
}

export interface PipeBombLure {
  id: number;
  pos: Vec2;
  timer: number;
  beepTimer: number;
}

export interface StreetLamp {
  pos: Vec2;
  radius: number;
  color: string;
  flickerOffset: number;
}

export type VantageKind =
  | 'water_tower'
  | 'cell_tower'
  | 'billboard'
  | 'fire_lookout'
  | 'radio_mast';

export interface VantagePoint {
  id: string;
  name: string;
  sectorName: string;
  kind: VantageKind;
  pos: Vec2;
  radius: number;
  interactRadius: number;
  revealRadius: number;
  surveyed: boolean;
  surveyProgress: number; // 0..1
  sweepAnimTimer: number;
}

export interface NoiseRipple {
  id: number;
  pos: Vec2;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
  source: 'player' | 'gunfire' | 'zombie' | 'decoy' | 'explosion';
}

export interface Projectile {
  id: number;
  pos: Vec2;
  prevPos: Vec2;
  vel: Vec2;
  damage: number;
  headshotChance: number;
  headshotMult: number;
  rangeRemaining: number;
  alive: boolean;
  isAcidSpit?: boolean;
  isThrowable?: boolean;
  throwType?: ThrowableType;
  targetPos?: Vec2;
  flightTime?: number;
  maxFlightTime?: number;
}

export interface ActiveDecoy {
  pos: Vec2;
  timer: number;
  pulseTimer: number;
}

export interface HazardZone {
  id: number;
  kind: 'fire' | 'toxic' | 'acid';
  pos: Vec2;
  radius: number;
  timer: number;
  maxTimer: number;
  damagePerSec: number;
}

export interface Decal {
  pos: Vec2;
  radius: number;
  kind: 'blood' | 'plague' | 'scorch';
  angle: number;
  alpha: number;
}

export interface Particle {
  pos: Vec2;
  vel: Vec2;
  size: number;
  color: string;
  alpha: number;
  life: number;
  maxLife: number;
  drag: number;
}

export interface FloatingText {
  pos: Vec2;
  vel: Vec2;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

export interface MeleeArcEffect {
  pos: Vec2;
  angle: number;
  arcRad: number;
  range: number;
  color: string;
  swingDir: number;
  isHeavy: boolean;
  life: number;
  maxLife: number;
}

export interface GhostAfterimage {
  pos: Vec2;
  angle: number;
  spriteKey: SpriteKey;
  scaleX: number;
  scaleY: number;
  life: number;
  maxLife: number;
}

export interface DyingCorpse {
  pos: Vec2;
  vel: Vec2;
  angle: number;
  spin: number;
  type: ZombieType;
  variant?: number;
  life: number;
  maxLife: number;
}

export interface ActiveFinisher {
  kind: 'stealth' | 'ground' | 'stagger' | 'combo';
  target: Zombie;
  timer: number;
  duration: number;
  startPos: Vec2;
  anchorPos: Vec2;
  angle: number;
  impactTriggered: boolean;
  wasCrouching: boolean;
}

export interface ImpactRing {
  pos: Vec2;
  radius: number;
  maxRadius: number;
  color: string;
  lineWidth: number;
  life: number;
  maxLife: number;
}

export type SurvivorFaction = 'civilian' | 'military' | 'militia' | 'community';

export type QuestObjectiveKind =
  | 'deliver_consumable'
  | 'kill_militia'
  | 'survey_vantage'
  | 'destroy_heart';

export interface SurvivorQuest {
  id: string;
  title: string;
  description: string;
  giverId: string;
  giverName: string;
  giverFaction: 'civilian' | 'military';
  kind: QuestObjectiveKind;
  targetConsumable?: ConsumableType;
  targetVantageId?: string;
  targetCampId?: string;
  targetCount: number;
  progress: number;
  state: 'available' | 'active' | 'ready' | 'completed';
  rewardText: string;
}

export interface NPCSurvivor {
  id: string;
  name: string;
  role: string;
  faction: SurvivorFaction;
  originFaction: 'civilian' | 'military' | 'militia';
  campId: string;
  pos: Vec2;
  vel: Vec2;
  homePos: Vec2;
  angle: number;
  radius: number;
  hp: number;
  maxHp: number;
  speed: number;
  damage: number;
  fireRange: number;
  fireCooldown: number;
  isRanged: boolean;
  weaponName: string;
  traits: string[];
  stats: CharacterStats;
  armor: ArmorDef | null;
  stamina: number;
  maxStamina: number;
  fatigueCap: number;
  plagueInfection: number;
  meleeWeapon: MeleeWeaponDef;
  primaryWeapon: RangedWeaponDef | null;
  sidearmWeapon: RangedWeaponDef;
  activeFirearmSlot: FirearmSlot;
  controlledByPlayer?: boolean;
  questId?: string;
  recruited: boolean;
  followingPlayer: boolean;
  friendlyFireHits: number;
  hostileToPlayer: boolean;
  isRoamer?: boolean;
  roamGroupId?: string;
  roamTarget?: Vec2 | null;
  roamWaitTimer?: number;
  alive: boolean;
  visibleAlpha: number;
  hurtFlashTimer: number;
  walkCycle: number;
  muzzleFlashTimer: number;
  aimTargetPos: Vec2 | null;
  telegraphTimer: number;
  staggerTimer: number;
  calloutText?: string;
  calloutTimer: number;
  usingFirearm?: boolean;
  weaponsFreeTimer?: number;
  ammoReserve?: number;
  reloadTimer?: number;
  equippedThrowable?: ThrowableType | null;
  throwableCount?: number;
  throwCooldown?: number;
  lootCooldown?: number;
  consumables?: Record<ConsumableType, number>;
  bandageTimer?: number;
  bandageDuration?: number;
  pendingHealAmount?: number;
  pendingHealCuresPlague?: number;
}
