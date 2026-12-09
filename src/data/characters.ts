import type {
  CharacterStats,
  ConsumableType,
  QuestObjectiveKind,
  ThrowableType,
  Vec2,
} from '../types/game';

export const DEFAULT_CHARACTER_STATS: CharacterStats = {
  stealthNoiseMult: 1,
  stealthDetectMult: 1,
  firearmDamageMult: 1,
  meleeDamageMult: 1,
  staminaCostMult: 1,
  bandageSpeedMult: 1,
  reloadSpeedMult: 1,
  moveSpeedMult: 1,
};

export function cloneStats(overrides?: Partial<CharacterStats>): CharacterStats {
  return {
    ...DEFAULT_CHARACTER_STATS,
    ...overrides,
  };
}

export interface CharacterQuestSpec {
  id: string;
  title: string;
  description: string;
  kind: QuestObjectiveKind;
  targetConsumable?: ConsumableType;
  targetVantageId?: string;
  targetCount: number;
  rewardText: string;
}

export interface CharacterDef {
  id: string;
  name: string;
  role: string;
  archetype: string;
  originFaction: 'civilian' | 'military';
  traits: string[];
  bonusSummary: string[];
  maxHp: number;
  maxStamina: number;
  stats: CharacterStats;
  meleeId: string;
  primaryId: string | null;
  sidearmId: string;
  throwable: ThrowableType | null;
  armorId: string | null;
  ammoReserve: number;
  consumables: Record<ConsumableType, number>;
  npcPos: Vec2;
  npcCampId: string;
  npcSpeed: number;
  npcDamage: number;
  npcFireRange: number;
  npcIsRanged: boolean;
  quest: CharacterQuestSpec;
}

export const CHARACTER_ROSTER: CharacterDef[] = [
  {
    id: 'char_marcus',
    name: 'Marcus Vance',
    role: 'Lead Scavenger',
    archetype: 'Stealth & Recon',
    originFaction: 'civilian',
    traits: ['Quiet Step', 'Night Watch'],
    bonusSummary: ['-32% Noise', '-26% Visibility', '+6% Speed', '115 Stamina'],
    maxHp: 100,
    maxStamina: 115,
    stats: cloneStats({
      stealthNoiseMult: 0.68,
      stealthDetectMult: 0.74,
      moveSpeedMult: 1.06,
    }),
    meleeId: 'machete',
    primaryId: null,
    sidearmId: 'pistol_9mm',
    throwable: 'firecracker',
    armorId: null,
    ammoReserve: 10,
    consumables: { bandage: 1, medkit: 0, snacks: 1, plague_cure: 0 },
    npcPos: { x: 480, y: 1830 },
    npcCampId: 'civ_ranger',
    npcSpeed: 138,
    npcDamage: 22,
    npcFireRange: 325,
    npcIsRanged: true,
    quest: {
      id: 'q_marcus_tower',
      title: 'High Ground Recon',
      description: 'Scout Marcus wants you to climb & survey the Oakwood Water Tower.',
      kind: 'survey_vantage',
      targetVantageId: 'vp_oakwood_water',
      targetCount: 1,
      rewardText: '+10 Ammo, Light Kevlar Vest & Marcus joins squad',
    },
  },
  {
    id: 'char_elena',
    name: 'Elena Morales',
    role: 'Field Nurse',
    archetype: 'Combat Medic',
    originFaction: 'civilian',
    traits: ['Triage', 'Calm Under Fire'],
    bonusSummary: ['+45% Heal Speed', '-12% Stamina Drain', '-15% Noise', 'Starts w/ Cure & Medkit'],
    maxHp: 105,
    maxStamina: 105,
    stats: cloneStats({
      bandageSpeedMult: 1.45,
      staminaCostMult: 0.88,
      stealthNoiseMult: 0.85,
    }),
    meleeId: 'lead_pipe',
    primaryId: null,
    sidearmId: 'pistol_9mm',
    throwable: 'firecracker',
    armorId: 'light_vest',
    ammoReserve: 8,
    consumables: { bandage: 3, medkit: 1, snacks: 1, plague_cure: 1 },
    npcPos: { x: 1190, y: 1205 },
    npcCampId: 'civ_maple',
    npcSpeed: 130,
    npcDamage: 19,
    npcFireRange: 305,
    npcIsRanged: true,
    quest: {
      id: 'q_elena_meds',
      title: 'Triage Supplies',
      description: 'Elena needs 2 Field Bandages for wounded neighbors near Maple Residence.',
      kind: 'deliver_consumable',
      targetConsumable: 'bandage',
      targetCount: 2,
      rewardText: '+1 Plague Cure, +1 Medkit & Elena joins squad',
    },
  },
  {
    id: 'char_ray',
    name: 'Sgt. Ray Kowalczyk',
    role: 'National Guard',
    archetype: 'Marksman',
    originFaction: 'military',
    traits: ['Deadeye', 'Disciplined Drill'],
    bonusSummary: ['+28% Gun Damage', '+25% Reload Speed', '.22 Carbine + Plate Vest'],
    maxHp: 115,
    maxStamina: 100,
    stats: cloneStats({
      firearmDamageMult: 1.28,
      reloadSpeedMult: 1.25,
    }),
    meleeId: 'crowbar',
    primaryId: 'carbine_22',
    sidearmId: 'pistol_9mm',
    throwable: null,
    armorId: 'tactical_vest',
    ammoReserve: 14,
    consumables: { bandage: 1, medkit: 0, snacks: 1, plague_cure: 0 },
    npcPos: { x: 2560, y: 1225 },
    npcCampId: 'mil_sheriff',
    npcSpeed: 136,
    npcDamage: 28,
    npcFireRange: 380,
    npcIsRanged: true,
    quest: {
      id: 'q_ray_militia',
      title: 'Clear Hostile Raiders',
      description: 'Sgt. Ray asks you to neutralize 2 hostile Ironjaw Militia raiders.',
      kind: 'kill_militia',
      targetCount: 2,
      rewardText: '+16 Ammo, +1 Medkit & Sgt. Ray joins squad',
    },
  },
  {
    id: 'char_nadia',
    name: 'Nadia Patel',
    role: 'Line Cook',
    archetype: 'Melee Bruiser',
    originFaction: 'civilian',
    traits: ['Heavy Hitter', 'Scrapper'],
    bonusSummary: ['+32% Melee Damage', '-20% Stamina Drain', '120 HP', 'Fire Axe + Molotov'],
    maxHp: 120,
    maxStamina: 115,
    stats: cloneStats({
      meleeDamageMult: 1.32,
      staminaCostMult: 0.80,
    }),
    meleeId: 'fire_axe',
    primaryId: null,
    sidearmId: 'pistol_9mm',
    throwable: 'molotov',
    armorId: null,
    ammoReserve: 6,
    consumables: { bandage: 1, medkit: 0, snacks: 2, plague_cure: 0 },
    npcPos: { x: 3120, y: 2605 },
    npcCampId: 'civ_diner',
    npcSpeed: 134,
    npcDamage: 26,
    npcFireRange: 90,
    npcIsRanged: false,
    quest: {
      id: 'q_nadia_food',
      title: 'Hungry Mouths',
      description: 'Bring 2 Trail Snacks to Nadia outside Southside Diner.',
      kind: 'deliver_consumable',
      targetConsumable: 'snacks',
      targetCount: 2,
      rewardText: '+2 Bandages, Molotov & Nadia joins squad',
    },
  },
  {
    id: 'char_sam',
    name: 'Sam Kowalski',
    role: 'Night Runner',
    archetype: 'Stealth Ghost',
    originFaction: 'civilian',
    traits: ['Shadowstep', 'Marathoner'],
    bonusSummary: ['-38% Noise', '-30% Visibility', '-25% Stamina Drain', '+12% Speed', 'Suppressed .22'],
    maxHp: 95,
    maxStamina: 130,
    stats: cloneStats({
      stealthNoiseMult: 0.62,
      stealthDetectMult: 0.70,
      staminaCostMult: 0.75,
      moveSpeedMult: 1.12,
    }),
    meleeId: 'tactical_knife',
    primaryId: null,
    sidearmId: 'suppressed_22',
    throwable: 'firecracker',
    armorId: null,
    ammoReserve: 10,
    consumables: { bandage: 1, medkit: 0, snacks: 2, plague_cure: 0 },
    npcPos: { x: 1040, y: 740 },
    npcCampId: 'civ_clinic',
    npcSpeed: 142,
    npcDamage: 21,
    npcFireRange: 325,
    npcIsRanged: true,
    quest: {
      id: 'q_sam_tower',
      title: 'Watchtower Sweep',
      description: 'Night Runner Sam needs the Northridge Cell Tower surveyed.',
      kind: 'survey_vantage',
      targetVantageId: 'vp_northridge_cell',
      targetCount: 1,
      rewardText: '+12 Ammo, +2 Snacks & Sam joins squad',
    },
  },
  {
    id: 'char_maya',
    name: 'Cpl. Maya Lin',
    role: 'Combat Medic',
    archetype: 'CQB Breacher',
    originFaction: 'military',
    traits: ['Point Blank', 'Combat Trauma'],
    bonusSummary: ['+16% Gun & Melee DMG', '+25% Heal Speed', 'Shotgun + Plate Vest'],
    maxHp: 115,
    maxStamina: 105,
    stats: cloneStats({
      firearmDamageMult: 1.16,
      meleeDamageMult: 1.16,
      bandageSpeedMult: 1.25,
    }),
    meleeId: 'baseball_bat',
    primaryId: 'pump_shotgun',
    sidearmId: 'pistol_9mm',
    throwable: null,
    armorId: 'tactical_vest',
    ammoReserve: 10,
    consumables: { bandage: 2, medkit: 0, snacks: 1, plague_cure: 0 },
    npcPos: { x: 3770, y: 1480 },
    npcCampId: 'mil_riverside',
    npcSpeed: 134,
    npcDamage: 26,
    npcFireRange: 330,
    npcIsRanged: true,
    quest: {
      id: 'q_maya_raiders',
      title: 'Raider Sweep',
      description: 'Cpl. Maya wants 3 hostile Militia raiders eliminated across the valley.',
      kind: 'kill_militia',
      targetCount: 3,
      rewardText: '+1 Medkit, +14 Ammo & Cpl. Maya joins squad',
    },
  },
  {
    id: 'char_andre',
    name: 'Lt. Andre Vance',
    role: 'Army Engineer',
    archetype: 'Heavy Juggernaut',
    originFaction: 'military',
    traits: ['Shock Trooper', 'Riot Plate'],
    bonusSummary: ['135 HP + SWAT Armor', '+22% Melee DMG', '+18% Gun DMG', '-5% Speed'],
    maxHp: 135,
    maxStamina: 95,
    stats: cloneStats({
      meleeDamageMult: 1.22,
      firearmDamageMult: 1.18,
      moveSpeedMult: 0.95,
    }),
    meleeId: 'fire_axe',
    primaryId: null,
    sidearmId: 'revolver_357',
    throwable: 'molotov',
    armorId: 'riot_armor',
    ammoReserve: 12,
    consumables: { bandage: 1, medkit: 0, snacks: 1, plague_cure: 0 },
    npcPos: { x: 1360, y: 2605 },
    npcCampId: 'mil_stjude',
    npcSpeed: 130,
    npcDamage: 30,
    npcFireRange: 360,
    npcIsRanged: true,
    quest: {
      id: 'q_andre_heart',
      title: 'Operation Blackout',
      description: 'Lt. Andre needs 1 Plague Heart purged before moving out.',
      kind: 'destroy_heart',
      targetCount: 1,
      rewardText: '+20 Ammo, +1 Medkit & Lt. Andre joins squad',
    },
  },
  {
    id: 'char_diego',
    name: 'Diego Reyes',
    role: 'Gunslinger',
    archetype: 'Precision Shooter',
    originFaction: 'civilian',
    traits: ['Quickdraw', 'Sleight of Hand'],
    bonusSummary: ['+30% Gun DMG', '+38% Reload Speed', '-12% Visibility', '.45 Tactical + Light Vest'],
    maxHp: 100,
    maxStamina: 110,
    stats: cloneStats({
      firearmDamageMult: 1.30,
      reloadSpeedMult: 1.38,
      stealthDetectMult: 0.88,
    }),
    meleeId: 'machete',
    primaryId: null,
    sidearmId: 'tactical_45',
    throwable: 'firecracker',
    armorId: 'light_vest',
    ammoReserve: 14,
    consumables: { bandage: 1, medkit: 0, snacks: 1, plague_cure: 0 },
    npcPos: { x: 3710, y: 690 },
    npcCampId: 'civ_cedar',
    npcSpeed: 136,
    npcDamage: 25,
    npcFireRange: 345,
    npcIsRanged: true,
    quest: {
      id: 'q_diego_lookout',
      title: 'Ridge Lookout',
      description: 'Gunslinger Diego wants the Timberline Fire Lookout surveyed.',
      kind: 'survey_vantage',
      targetVantageId: 'vp_timberline_lookout',
      targetCount: 1,
      rewardText: '+16 Ammo, Tactical Plate Vest & Diego joins squad',
    },
  },
];

export function getCharacterById(id?: string): CharacterDef {
  return CHARACTER_ROSTER.find((c) => c.id === id) ?? CHARACTER_ROSTER[0];
}
