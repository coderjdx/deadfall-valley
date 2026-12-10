/// <reference types="vite/client" />
export type TileKey =
  | 'grass'
  | 'asphalt'
  | 'wood_floor'
  | 'clinic_floor'
  | 'roof'
  | 'forest_floor'
  | 'farmland'
  | 'industrial_concrete'
  | 'marsh_mud'
  | 'dirt_road'
  | 'water'
  | 'bridge_wood'
  | 'gravel_ballast';

export type SpriteKey =
  | 'survivor_melee'
  | 'survivor_gun'
  | 'char_marcus'
  | 'char_elena'
  | 'char_ray'
  | 'char_nadia'
  | 'char_sam'
  | 'char_maya'
  | 'char_andre'
  | 'char_diego'
  | 'hostile_raider'
  | 'weapon_lead_pipe'
  | 'weapon_crowbar'
  | 'weapon_machete'
  | 'weapon_fire_axe'
  | 'weapon_tactical_knife'
  | 'weapon_baseball_bat'
  | 'weapon_katana'
  | 'weapon_sledgehammer'
  | 'weapon_spear'
  | 'weapon_hatchet'
  | 'weapon_cleaver'
  | 'weapon_riot_baton'
  | 'weapon_pistol_9mm'
  | 'weapon_sawed_off'
  | 'weapon_machine_pistol'
  | 'weapon_combat_shotgun'
  | 'weapon_lever_action'
  | 'weapon_burst_rifle'
  | 'weapon_crossbow'
  | 'weapon_anti_materiel'
  | 'weapon_suppressed_22'
  | 'weapon_tactical_45'
  | 'weapon_revolver_357'
  | 'weapon_pump_shotgun'
  | 'weapon_carbine_22'
  | 'weapon_smg_9mm'
  | 'weapon_suppressed_smg'
  | 'weapon_service_rifle'
  | 'weapon_hunting_rifle'
  | 'zombie_walker'
  | 'zombie_walker_2'
  | 'zombie_walker_3'
  | 'zombie_walker_4'
  | 'zombie_plague'
  | 'zombie_screamer'
  | 'zombie_bloater'
  | 'zombie_feral'
  | 'zombie_juggernaut'
  | 'zombie_spitter'
  | 'zombie_stalker'
  | 'zombie_cinder'
  | 'plague_heart'
  | 'vehicle_pickup'
  | 'vehicle_sedan'
  | 'vehicle_cruiser'
  | 'vehicle_van'
  | 'tree_canopy'
  | 'bush'
  | 'crate_loot'
  | 'supply_locker'
  | 'prop_boulder'
  | 'prop_silo';

const ASSET_BASE = import.meta.env.BASE_URL;

const TILE_FILES: Record<TileKey, string> = {
  grass: `${ASSET_BASE}assets/tiles/grass.png`,
  asphalt: `${ASSET_BASE}assets/tiles/asphalt.png`,
  wood_floor: `${ASSET_BASE}assets/tiles/wood_floor.png`,
  clinic_floor: `${ASSET_BASE}assets/tiles/clinic_floor.png`,
  roof: `${ASSET_BASE}assets/tiles/roof.png`,
  forest_floor: `${ASSET_BASE}assets/tiles/forest_floor.png`,
  farmland: `${ASSET_BASE}assets/tiles/farmland.png`,
  industrial_concrete: `${ASSET_BASE}assets/tiles/industrial_concrete.png`,
  marsh_mud: `${ASSET_BASE}assets/tiles/marsh_mud.png`,
  dirt_road: `${ASSET_BASE}assets/tiles/dirt_road.png`,
  water: `${ASSET_BASE}assets/tiles/water.png`,
  bridge_wood: `${ASSET_BASE}assets/tiles/bridge_wood.png`,
  gravel_ballast: `${ASSET_BASE}assets/tiles/gravel_ballast.png`,
};

const SPRITE_FILES: Record<SpriteKey, string> = {
  survivor_melee: `${ASSET_BASE}assets/sprites/survivor_melee.png`,
  survivor_gun: `${ASSET_BASE}assets/sprites/survivor_gun.png`,
  char_marcus: `${ASSET_BASE}assets/sprites/char_marcus.png`,
  char_elena: `${ASSET_BASE}assets/sprites/char_elena.png`,
  char_ray: `${ASSET_BASE}assets/sprites/char_ray.png`,
  char_nadia: `${ASSET_BASE}assets/sprites/char_nadia.png`,
  char_sam: `${ASSET_BASE}assets/sprites/char_sam.png`,
  char_maya: `${ASSET_BASE}assets/sprites/char_maya.png`,
  char_andre: `${ASSET_BASE}assets/sprites/char_andre.png`,
  char_diego: `${ASSET_BASE}assets/sprites/char_diego.png`,
  hostile_raider: `${ASSET_BASE}assets/sprites/hostile_raider.png`,
  weapon_lead_pipe: `${ASSET_BASE}assets/sprites/weapons/weapon_lead_pipe.png`,
  weapon_crowbar: `${ASSET_BASE}assets/sprites/weapons/weapon_crowbar.png`,
  weapon_machete: `${ASSET_BASE}assets/sprites/weapons/weapon_machete.png`,
  weapon_fire_axe: `${ASSET_BASE}assets/sprites/weapons/weapon_fire_axe.png`,
  weapon_tactical_knife: `${ASSET_BASE}assets/sprites/weapons/weapon_tactical_knife.png`,
  weapon_baseball_bat: `${ASSET_BASE}assets/sprites/weapons/weapon_baseball_bat.png`,
  weapon_katana: `${ASSET_BASE}assets/sprites/weapons/weapon_katana.png`,
  weapon_sledgehammer: `${ASSET_BASE}assets/sprites/weapons/weapon_sledgehammer.png`,
  weapon_spear: `${ASSET_BASE}assets/sprites/weapons/weapon_spear.png`,
  weapon_hatchet: `${ASSET_BASE}assets/sprites/weapons/weapon_hatchet.png`,
  weapon_cleaver: `${ASSET_BASE}assets/sprites/weapons/weapon_cleaver.png`,
  weapon_riot_baton: `${ASSET_BASE}assets/sprites/weapons/weapon_riot_baton.png`,
  weapon_pistol_9mm: `${ASSET_BASE}assets/sprites/weapons/weapon_pistol_9mm.png`,
  weapon_sawed_off: `${ASSET_BASE}assets/sprites/weapons/weapon_sawed_off.png`,
  weapon_machine_pistol: `${ASSET_BASE}assets/sprites/weapons/weapon_machine_pistol.png`,
  weapon_combat_shotgun: `${ASSET_BASE}assets/sprites/weapons/weapon_combat_shotgun.png`,
  weapon_lever_action: `${ASSET_BASE}assets/sprites/weapons/weapon_lever_action.png`,
  weapon_burst_rifle: `${ASSET_BASE}assets/sprites/weapons/weapon_burst_rifle.png`,
  weapon_crossbow: `${ASSET_BASE}assets/sprites/weapons/weapon_crossbow.png`,
  weapon_anti_materiel: `${ASSET_BASE}assets/sprites/weapons/weapon_anti_materiel.png`,
  weapon_suppressed_22: `${ASSET_BASE}assets/sprites/weapons/weapon_suppressed_22.png`,
  weapon_tactical_45: `${ASSET_BASE}assets/sprites/weapons/weapon_tactical_45.png`,
  weapon_revolver_357: `${ASSET_BASE}assets/sprites/weapons/weapon_revolver_357.png`,
  weapon_pump_shotgun: `${ASSET_BASE}assets/sprites/weapons/weapon_pump_shotgun.png`,
  weapon_carbine_22: `${ASSET_BASE}assets/sprites/weapons/weapon_carbine_22.png`,
  weapon_smg_9mm: `${ASSET_BASE}assets/sprites/weapons/weapon_smg_9mm.png`,
  weapon_suppressed_smg: `${ASSET_BASE}assets/sprites/weapons/weapon_suppressed_smg.png`,
  weapon_service_rifle: `${ASSET_BASE}assets/sprites/weapons/weapon_service_rifle.png`,
  weapon_hunting_rifle: `${ASSET_BASE}assets/sprites/weapons/weapon_hunting_rifle.png`,
  zombie_walker: `${ASSET_BASE}assets/sprites/zombie_walker.png`,
  zombie_walker_2: `${ASSET_BASE}assets/sprites/zombie_walker_2.png`,
  zombie_walker_3: `${ASSET_BASE}assets/sprites/zombie_walker_3.png`,
  zombie_walker_4: `${ASSET_BASE}assets/sprites/zombie_walker_4.png`,
  zombie_plague: `${ASSET_BASE}assets/sprites/zombie_plague.png`,
  zombie_screamer: `${ASSET_BASE}assets/sprites/zombie_screamer.png`,
  zombie_bloater: `${ASSET_BASE}assets/sprites/zombie_bloater.png`,
  zombie_feral: `${ASSET_BASE}assets/sprites/zombie_feral.png`,
  zombie_juggernaut: `${ASSET_BASE}assets/sprites/zombie_juggernaut.png`,
  zombie_spitter: `${ASSET_BASE}assets/sprites/zombie_spitter.png`,
  zombie_stalker: `${ASSET_BASE}assets/sprites/zombie_stalker.png`,
  zombie_cinder: `${ASSET_BASE}assets/sprites/zombie_cinder.png`,
  plague_heart: `${ASSET_BASE}assets/sprites/plague_heart.png`,
  vehicle_pickup: `${ASSET_BASE}assets/sprites/vehicle_pickup.png`,
  vehicle_sedan: `${ASSET_BASE}assets/sprites/vehicle_sedan.png`,
  vehicle_cruiser: `${ASSET_BASE}assets/sprites/vehicle_cruiser.png`,
  vehicle_van: `${ASSET_BASE}assets/sprites/vehicle_van.png`,
  tree_canopy: `${ASSET_BASE}assets/sprites/tree_canopy.png`,
  bush: `${ASSET_BASE}assets/sprites/bush.png`,
  crate_loot: `${ASSET_BASE}assets/sprites/crate_loot.png`,
  supply_locker: `${ASSET_BASE}assets/sprites/supply_locker.png`,
  prop_boulder: `${ASSET_BASE}assets/sprites/prop_boulder.png`,
  prop_silo: `${ASSET_BASE}assets/sprites/prop_silo.png`,
};

const CHAR_SPRITE_SET = new Set<SpriteKey>([
  'char_marcus',
  'char_elena',
  'char_ray',
  'char_nadia',
  'char_sam',
  'char_maya',
  'char_andre',
  'char_diego',
]);

export function getCharacterSpriteKey(id: string, isHostile = false): SpriteKey {
  if (isHostile) return 'hostile_raider';
  if (CHAR_SPRITE_SET.has(id as SpriteKey)) return id as SpriteKey;
  return 'char_marcus';
}

export function getWeaponSpriteKey(weaponId: string): SpriteKey | null {
  const key = `weapon_${weaponId}` as SpriteKey;
  return key in SPRITE_FILES ? key : null;
}

const WALKER_SPRITE_VARIANTS: SpriteKey[] = [
  'zombie_walker',
  'zombie_walker_2',
  'zombie_walker_3',
  'zombie_walker_4',
];

export function getZombieSpriteKey(zombieType: string, variant?: number): SpriteKey {
  if (zombieType === 'walker' && typeof variant === 'number' && variant >= 0) {
    return WALKER_SPRITE_VARIANTS[variant % WALKER_SPRITE_VARIANTS.length];
  }
  const key = `zombie_${zombieType}` as SpriteKey;
  return key in SPRITE_FILES ? key : 'zombie_walker';
}

export function getSpriteUrl(key: SpriteKey): string {
  return SPRITE_FILES[key];
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export class AssetLoader {
  public ready = false;
  private tileImages: Partial<Record<TileKey, HTMLImageElement>> = {};
  private tilePatterns: Partial<Record<TileKey, CanvasPattern>> = {};
  public sprites: Partial<Record<SpriteKey, HTMLImageElement>> = {};

  public async loadAll(): Promise<void> {
    const tileEntries = Object.entries(TILE_FILES) as Array<[TileKey, string]>;
    const spriteEntries = Object.entries(SPRITE_FILES) as Array<[SpriteKey, string]>;

    await Promise.allSettled([
      ...tileEntries.map(async ([key, url]) => {
        const img = await loadImage(url);
        if (img) this.tileImages[key] = img;
      }),
      ...spriteEntries.map(async ([key, url]) => {
        const img = await loadImage(url);
        if (img) this.sprites[key] = img;
      }),
    ]);

    this.ready = true;
  }

  public getPattern(ctx: CanvasRenderingContext2D, key: TileKey): CanvasPattern | null {
    const existing = this.tilePatterns[key];
    if (existing) return existing;
    const img = this.tileImages[key];
    if (!img) return null;
    const pattern = ctx.createPattern(img, 'repeat');
    if (pattern) {
      this.tilePatterns[key] = pattern;
    }
    return pattern;
  }

  public getSprite(key: SpriteKey): HTMLImageElement | null {
    return this.sprites[key] ?? null;
  }
}
