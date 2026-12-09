import type { BaseFacilityId, BaseUpgrades, ResourceType } from '../types/game';

export type ResourceCost = Partial<Record<ResourceType, number>>;

export interface FacilityLevelDef {
  level: number;
  cost: ResourceCost;
  effect: string;
}

export interface FacilityDef {
  id: BaseFacilityId;
  name: string;
  description: string;
  accent: string;
  levels: FacilityLevelDef[];
}

export interface CraftRecipeDef {
  id: 'plague_cure' | 'ammo_pack' | 'molotov_pack' | 'bandages';
  name: string;
  requiresFacility: BaseFacilityId;
  requiresLevel: number;
  cost: ResourceCost;
  grantText: string;
}

export function createInitialBaseUpgrades(): BaseUpgrades {
  return {
    watchtower: 0,
    infirmary: 0,
    workshop: 0,
    garden: 0,
    quarters: 1,
  };
}

export const BASE_FACILITIES: FacilityDef[] = [
  {
    id: 'watchtower',
    name: 'Perimeter Watchtower',
    description: 'Extends Oakwood safe-zone radius and mans an automated roof sentry.',
    accent: '#f59e0b',
    levels: [
      { level: 1, cost: { materials: 2, ammo: 1 }, effect: 'Safe Zone 365px + Roof Sentry (38 DMG)' },
      { level: 2, cost: { materials: 3, ammo: 2 }, effect: 'Safe Zone 440px + Fast Sentry (52 DMG)' },
      { level: 3, cost: { materials: 4, ammo: 2, fuel: 1 }, effect: 'Safe Zone 520px + Heavy Sentry (70 DMG)' },
    ],
  },
  {
    id: 'infirmary',
    name: 'Field Infirmary',
    description: 'Boosts Max HP, cures Blood Plague on rest, and heals passively at Home Base.',
    accent: '#fb7185',
    levels: [
      { level: 1, cost: { meds: 2, materials: 2 }, effect: '+15 Max HP, Rest cures 50% Plague, Craft Cure' },
      { level: 2, cost: { meds: 3, materials: 2 }, effect: '+30 Max HP, Rest cures 75%, Base passive heal' },
      { level: 3, cost: { meds: 4, materials: 3, fuel: 1 }, effect: '+50 Max HP, Rest cures 100% Blood Plague' },
    ],
  },
  {
    id: 'workshop',
    name: 'Workshop & Armory',
    description: 'Increases weapon damage, repairs melee durability on rest, and unlocks ammo/molotovs.',
    accent: '#38bdf8',
    levels: [
      { level: 1, cost: { materials: 3, fuel: 1 }, effect: '+12% Weapon DMG, Rest repairs weapon, Craft Ammo/Molotov' },
      { level: 2, cost: { materials: 4, ammo: 2 }, effect: '+24% Weapon DMG' },
      { level: 3, cost: { materials: 5, ammo: 2, fuel: 2 }, effect: '+38% Weapon DMG' },
    ],
  },
  {
    id: 'garden',
    name: 'Hydroponic Garden',
    description: 'Boosts Max Stamina and yields daily Food & Meds every dawn.',
    accent: '#34d399',
    levels: [
      { level: 1, cost: { food: 2, materials: 2 }, effect: '+15 Max Stamina, +1 Food each new day' },
      { level: 2, cost: { food: 2, materials: 3, meds: 1 }, effect: '+30 Max Stamina, +2 Food & +1 Meds/day' },
      { level: 3, cost: { food: 3, materials: 4, fuel: 1 }, effect: '+45 Max Stamina, +3 Food & +1 Meds/day' },
    ],
  },
  {
    id: 'quarters',
    name: 'Living Quarters',
    description: 'Expands survivor beds so more recruited allies can join Oakwood Community.',
    accent: '#a78bfa',
    levels: [
      { level: 1, cost: {}, effect: 'Capacity: 3 Community Survivors' },
      { level: 2, cost: { materials: 3, food: 1 }, effect: 'Capacity: 5 Community Survivors' },
      { level: 3, cost: { materials: 4, food: 2, fuel: 1 }, effect: 'Capacity: 8 Community Survivors' },
    ],
  },
];

export const BASE_CRAFT_RECIPES: CraftRecipeDef[] = [
  {
    id: 'bandages',
    name: 'Field Bandages',
    requiresFacility: 'infirmary',
    requiresLevel: 1,
    cost: { meds: 1 },
    grantText: '+3 Bandages',
  },
  {
    id: 'plague_cure',
    name: 'Blood Plague Cure',
    requiresFacility: 'infirmary',
    requiresLevel: 1,
    cost: { meds: 2 },
    grantText: '+1 Plague Cure',
  },
  {
    id: 'ammo_pack',
    name: 'Press Sidearm Rounds',
    requiresFacility: 'workshop',
    requiresLevel: 1,
    cost: { ammo: 1, materials: 1 },
    grantText: '+18 Reserve Ammo',
  },
  {
    id: 'molotov_pack',
    name: 'Incendiary Molotovs',
    requiresFacility: 'workshop',
    requiresLevel: 1,
    cost: { fuel: 1, materials: 1 },
    grantText: '+2 Molotovs',
  },
];

export function getBaseSafeRadius(u: BaseUpgrades): number {
  const lvl = u.watchtower || 0;
  if (lvl >= 3) return 520;
  if (lvl === 2) return 440;
  if (lvl === 1) return 365;
  return 290;
}

export function getBaseMaxHp(u: BaseUpgrades): number {
  const lvl = u.infirmary || 0;
  if (lvl >= 3) return 150;
  if (lvl === 2) return 130;
  if (lvl === 1) return 115;
  return 100;
}

export function getBaseMaxStamina(u: BaseUpgrades): number {
  const lvl = u.garden || 0;
  if (lvl >= 3) return 145;
  if (lvl === 2) return 130;
  if (lvl === 1) return 115;
  return 100;
}

export function getBaseDamageMult(u: BaseUpgrades): number {
  const lvl = u.workshop || 0;
  if (lvl >= 3) return 1.38;
  if (lvl === 2) return 1.24;
  if (lvl === 1) return 1.12;
  return 1.0;
}

export function getBaseSurvivorCap(u: BaseUpgrades): number {
  const lvl = u.quarters || 1;
  if (lvl >= 3) return 8;
  if (lvl === 2) return 5;
  return 3;
}

export function getBaseRestPlagueCure(u: BaseUpgrades): number {
  const lvl = u.infirmary || 0;
  if (lvl >= 3) return 100;
  if (lvl === 2) return 75;
  if (lvl === 1) return 50;
  return 25;
}

export function getBaseDailyIncome(u: BaseUpgrades): ResourceCost {
  const lvl = u.garden || 0;
  if (lvl >= 3) return { food: 3, meds: 1 };
  if (lvl === 2) return { food: 2, meds: 1 };
  if (lvl === 1) return { food: 1 };
  return {};
}

export function canAfford(resources: Record<ResourceType, number>, cost: ResourceCost): boolean {
  for (const [k, amt] of Object.entries(cost) as Array<[ResourceType, number]>) {
    if ((resources[k] ?? 0) < amt) return false;
  }
  return true;
}

export function spendResources(resources: Record<ResourceType, number>, cost: ResourceCost): boolean {
  if (!canAfford(resources, cost)) return false;
  for (const [k, amt] of Object.entries(cost) as Array<[ResourceType, number]>) {
    resources[k] -= amt;
  }
  return true;
}
