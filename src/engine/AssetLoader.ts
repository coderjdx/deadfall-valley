/// <reference types="vite/client" />
export type TileKey = 'grass' | 'asphalt' | 'wood_floor' | 'clinic_floor' | 'roof';

export type SpriteKey =
  | 'survivor_melee'
  | 'survivor_gun'
  | 'zombie_walker'
  | 'zombie_plague'
  | 'zombie_screamer'
  | 'zombie_bloater'
  | 'zombie_feral'
  | 'plague_heart'
  | 'vehicle_pickup'
  | 'vehicle_sedan'
  | 'vehicle_cruiser'
  | 'vehicle_van'
  | 'tree_canopy'
  | 'bush'
  | 'crate_loot'
  | 'supply_locker';

const ASSET_BASE = import.meta.env.BASE_URL;

const TILE_FILES: Record<TileKey, string> = {
  grass: `${ASSET_BASE}assets/tiles/grass.png`,
  asphalt: `${ASSET_BASE}assets/tiles/asphalt.png`,
  wood_floor: `${ASSET_BASE}assets/tiles/wood_floor.png`,
  clinic_floor: `${ASSET_BASE}assets/tiles/clinic_floor.png`,
  roof: `${ASSET_BASE}assets/tiles/roof.png`,
};

const SPRITE_FILES: Record<SpriteKey, string> = {
  survivor_melee: `${ASSET_BASE}assets/sprites/survivor_melee.png`,
  survivor_gun: `${ASSET_BASE}assets/sprites/survivor_gun.png`,
  zombie_walker: `${ASSET_BASE}assets/sprites/zombie_walker.png`,
  zombie_plague: `${ASSET_BASE}assets/sprites/zombie_plague.png`,
  zombie_screamer: `${ASSET_BASE}assets/sprites/zombie_screamer.png`,
  zombie_bloater: `${ASSET_BASE}assets/sprites/zombie_bloater.png`,
  zombie_feral: `${ASSET_BASE}assets/sprites/zombie_feral.png`,
  plague_heart: `${ASSET_BASE}assets/sprites/plague_heart.png`,
  vehicle_pickup: `${ASSET_BASE}assets/sprites/vehicle_pickup.png`,
  vehicle_sedan: `${ASSET_BASE}assets/sprites/vehicle_sedan.png`,
  vehicle_cruiser: `${ASSET_BASE}assets/sprites/vehicle_cruiser.png`,
  vehicle_van: `${ASSET_BASE}assets/sprites/vehicle_van.png`,
  tree_canopy: `${ASSET_BASE}assets/sprites/tree_canopy.png`,
  bush: `${ASSET_BASE}assets/sprites/bush.png`,
  crate_loot: `${ASSET_BASE}assets/sprites/crate_loot.png`,
  supply_locker: `${ASSET_BASE}assets/sprites/supply_locker.png`,
};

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
