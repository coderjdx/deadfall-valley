import type { ConsumableType, MeleeWeaponDef, RangedWeaponDef, ResourceType, Rucksack } from '../types/game';

export const MELEE_WEAPONS: Record<string, MeleeWeaponDef> = {
  lead_pipe: {
    id: 'lead_pipe',
    name: 'Lead Pipe',
    damage: 24,
    range: 54,
    arcRad: 1.45,
    staminaCost: 14,
    knockback: 115,
    knockdownChance: 0.28,
    swingSpeed: 0.44,
    windupTime: 0.11,
    durability: 60,
    maxDurability: 60,
    style: 'blunt',
    color: '#9fb0bf',
  },
  crowbar: {
    id: 'crowbar',
    name: 'Heavy Crowbar',
    damage: 28,
    range: 58,
    arcRad: 1.5,
    staminaCost: 16,
    knockback: 130,
    knockdownChance: 0.36,
    swingSpeed: 0.48,
    windupTime: 0.13,
    durability: 80,
    maxDurability: 80,
    style: 'blunt',
    color: '#d97757',
  },
  machete: {
    id: 'machete',
    name: 'Sawback Machete',
    damage: 32,
    range: 60,
    arcRad: 1.65,
    staminaCost: 13,
    knockback: 95,
    knockdownChance: 0.2,
    swingSpeed: 0.38,
    windupTime: 0.09,
    durability: 75,
    maxDurability: 75,
    style: 'blade',
    color: '#dbe6f0',
  },
  fire_axe: {
    id: 'fire_axe',
    name: 'Firefighter Axe',
    damage: 38,
    range: 64,
    arcRad: 1.55,
    staminaCost: 21,
    knockback: 150,
    knockdownChance: 0.48,
    swingSpeed: 0.56,
    windupTime: 0.16,
    durability: 90,
    maxDurability: 90,
    style: 'blade',
    color: '#e0564b',
  },
};

export const RANGED_WEAPONS: Record<string, RangedWeaponDef> = {
  pistol_9mm: {
    id: 'pistol_9mm',
    name: '9mm Sidearm',
    damage: 36,
    pellets: 1,
    spreadRad: 0.12,
    aimSpreadRad: 0.02,
    fireRate: 0.26,
    range: 560,
    noiseRadius: 780,
    magSize: 12,
    ammoInMag: 12,
    reloadTime: 1.35,
    headshotMult: 2.2,
    ammoType: '9mm',
  },
  pump_shotgun: {
    id: 'pump_shotgun',
    name: '12G Pump Shotgun',
    damage: 24,
    pellets: 6,
    spreadRad: 0.26,
    aimSpreadRad: 0.14,
    fireRate: 0.78,
    range: 340,
    noiseRadius: 1080,
    magSize: 6,
    ammoInMag: 6,
    reloadTime: 2.0,
    headshotMult: 1.6,
    ammoType: '12G',
  },
  carbine_22: {
    id: 'carbine_22',
    name: '.22 Prepper Carbine',
    damage: 30,
    pellets: 1,
    spreadRad: 0.09,
    aimSpreadRad: 0.012,
    fireRate: 0.19,
    range: 640,
    noiseRadius: 520,
    magSize: 15,
    ammoInMag: 15,
    reloadTime: 1.45,
    headshotMult: 2.5,
    ammoType: '.22',
  },
  revolver_357: {
    id: 'revolver_357',
    name: '.357 Magnum Revolver',
    damage: 44,
    pellets: 1,
    spreadRad: 0.08,
    aimSpreadRad: 0.014,
    fireRate: 0.38,
    range: 610,
    noiseRadius: 880,
    magSize: 6,
    ammoInMag: 6,
    reloadTime: 1.9,
    headshotMult: 2.4,
    ammoType: '.357',
  },
  smg_9mm: {
    id: 'smg_9mm',
    name: '9mm Tactical SMG',
    damage: 29,
    pellets: 1,
    spreadRad: 0.14,
    aimSpreadRad: 0.03,
    fireRate: 0.12,
    range: 520,
    noiseRadius: 680,
    magSize: 24,
    ammoInMag: 24,
    reloadTime: 1.55,
    headshotMult: 2.0,
    ammoType: '9mm',
  },
  service_rifle: {
    id: 'service_rifle',
    name: '5.56 Service Carbine',
    damage: 46,
    pellets: 1,
    spreadRad: 0.10,
    aimSpreadRad: 0.015,
    fireRate: 0.17,
    range: 700,
    noiseRadius: 960,
    magSize: 20,
    ammoInMag: 20,
    reloadTime: 1.75,
    headshotMult: 2.5,
    ammoType: '5.56',
  },
};

export function cloneMelee(id: string): MeleeWeaponDef {
  const def = MELEE_WEAPONS[id] ?? MELEE_WEAPONS.lead_pipe;
  return { ...def };
}

export function cloneRanged(id: string): RangedWeaponDef {
  const def = RANGED_WEAPONS[id] ?? RANGED_WEAPONS.pistol_9mm;
  return { ...def };
}

export const RESOURCE_META: Record<
  ResourceType,
  { label: string; short: string; color: string; rucksackLabel: string }
> = {
  food: { label: 'Food', short: 'FOOD', color: '#8ac926', rucksackLabel: 'Food Rucksack' },
  meds: { label: 'Meds', short: 'MEDS', color: '#4cc9f0', rucksackLabel: 'Meds Rucksack' },
  ammo: { label: 'Ammo', short: 'AMMO', color: '#f9c74f', rucksackLabel: 'Ammo Rucksack' },
  materials: { label: 'Materials', short: 'MATS', color: '#f3722c', rucksackLabel: 'Materials Rucksack' },
  fuel: { label: 'Fuel', short: 'FUEL', color: '#f94144', rucksackLabel: 'Fuel Rucksack' },
};

export function createRucksack(resource: ResourceType, amount = 1): Rucksack {
  return {
    resource,
    amount,
    label: RESOURCE_META[resource].rucksackLabel,
  };
}

export const CONSUMABLE_META: Record<
  ConsumableType,
  { name: string; short: string; keyHint: string; color: string; description: string }
> = {
  bandage: {
    name: 'Bandage & Painkillers',
    short: 'Bandage',
    keyHint: '1',
    color: '#4cc9f0',
    description: 'Restores +45 HP over a brief moment.',
  },
  snacks: {
    name: 'Trail Snacks',
    short: 'Snacks',
    keyHint: '2',
    color: '#90be6d',
    description: 'Restores +55 Stamina immediately.',
  },
  firecracker: {
    name: 'Firecrackers',
    short: 'Crackers',
    keyHint: '3',
    color: '#f9c74f',
    description: 'Throw [Q] to lure zombies with loud pops.',
  },
  molotov: {
    name: 'Molotov Cocktail',
    short: 'Molotov',
    keyHint: '4',
    color: '#f3722c',
    description: 'Throw [Q] to ignite zombies & Plague Hearts.',
  },
  plague_cure: {
    name: 'Blood Plague Cure',
    short: 'Cure',
    keyHint: 'Tab',
    color: '#e63946',
    description: 'Completely purges Blood Plague infection.',
  },
};
