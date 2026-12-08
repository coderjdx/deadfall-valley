import type { AssetLoader } from '../engine/AssetLoader';
import type {
  Building,
  BushProp,
  Container,
  Door,
  PlagueHeart,
  Rect,
  StreetLamp,
  TreeProp,
  VantagePoint,
  VehicleProp,
} from '../types/game';

export const WORLD_WIDTH = 4800;
export const WORLD_HEIGHT = 3600;
export const TILE_SIZE = 40;

export interface WorldData {
  width: number;
  height: number;
  roads: Rect[];
  sidewalks: Rect[];
  fences: Rect[];
  buildings: Building[];
  walls: Rect[];
  doors: Door[];
  containers: Container[];
  vehicles: VehicleProp[];
  bushes: BushProp[];
  trees: TreeProp[];
  streetLamps: StreetLamp[];
  plagueHearts: PlagueHeart[];
  vantagePoints: VantagePoint[];
  homeSpawn: { x: number; y: number };
}

export function renderTerrainLayer(
  ctx: CanvasRenderingContext2D,
  world: WorldData,
  assets: AssetLoader,
  camX: number,
  camY: number,
  viewW: number,
  viewH: number,
): void {
  // Base grass texture
  const grassPat = assets.getPattern(ctx, 'grass');
  if (grassPat) {
    ctx.fillStyle = grassPat;
    ctx.fillRect(camX, camY, viewW, viewH);
    // Subtle dark atmospheric tint so foreground sprites pop
    ctx.fillStyle = 'rgba(10, 16, 12, 0.28)';
    ctx.fillRect(camX, camY, viewW, viewH);
  } else {
    ctx.fillStyle = '#1b261c';
    ctx.fillRect(camX, camY, viewW, viewH);
  }

  // Sidewalks with subtle concrete bevel & expansion joints
  for (const sw of world.sidewalks) {
    ctx.fillStyle = '#474c52';
    ctx.fillRect(sw.x, sw.y, sw.w, sw.h);
    ctx.strokeStyle = 'rgba(18, 22, 26, 0.5)';
    ctx.lineWidth = 2;
    ctx.strokeRect(sw.x, sw.y, sw.w, sw.h);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    if (sw.w > sw.h) {
      for (let x = sw.x + 48; x < sw.x + sw.w; x += 48) {
        ctx.moveTo(x, sw.y);
        ctx.lineTo(x, sw.y + sw.h);
      }
    } else {
      for (let y = sw.y + 48; y < sw.y + sw.h; y += 48) {
        ctx.moveTo(sw.x, y);
        ctx.lineTo(sw.x + sw.w, y);
      }
    }
    ctx.stroke();
  }

  // Asphalt roads
  const asphaltPat = assets.getPattern(ctx, 'asphalt');
  for (const road of world.roads) {
    ctx.fillStyle = asphaltPat ?? '#25292e';
    ctx.fillRect(road.x, road.y, road.w, road.h);
    if (asphaltPat) {
      ctx.fillStyle = 'rgba(14, 17, 22, 0.25)';
      ctx.fillRect(road.x, road.y, road.w, road.h);
    }
    // Dark curb edge shadows
    ctx.strokeStyle = 'rgba(8, 10, 14, 0.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(road.x, road.y, road.w, road.h);
  }

  // Weathered road lane markings
  ctx.save();
  ctx.strokeStyle = 'rgba(214, 168, 56, 0.45)';
  ctx.lineWidth = 3;
  ctx.setLineDash([28, 22]);
  for (const road of world.roads) {
    ctx.beginPath();
    if (road.w > road.h) {
      const cy = road.y + road.h * 0.5;
      ctx.moveTo(road.x, cy);
      ctx.lineTo(road.x + road.w, cy);
    } else {
      const cx = road.x + road.w * 0.5;
      ctx.moveTo(cx, road.y);
      ctx.lineTo(cx, road.y + road.h);
    }
    ctx.stroke();
  }
  ctx.restore();

  // Building floors & safe zone perimeter
  const woodPat = assets.getPattern(ctx, 'wood_floor');
  const clinicPat = assets.getPattern(ctx, 'clinic_floor');

  for (const b of world.buildings) {
    if (b.safeRadius && b.kind === 'home') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(
        b.bounds.x + b.bounds.w * 0.5,
        b.bounds.y + b.bounds.h * 0.5,
        b.safeRadius,
        0,
        Math.PI * 2,
      );
      ctx.fillStyle = 'rgba(72, 169, 107, 0.06)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(98, 209, 134, 0.36)';
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.stroke();
      ctx.restore();
    }

    const useClinic =
      b.kind === 'clinic' || b.kind === 'grocery' || b.kind === 'police' || b.kind === 'gas';
    const floorPat = useClinic ? clinicPat : woodPat;

    ctx.fillStyle = floorPat ?? b.floorColor;
    ctx.fillRect(b.bounds.x, b.bounds.y, b.bounds.w, b.bounds.h);

    // Subtle interior tint + wall-edge ambient occlusion
    ctx.fillStyle = b.kind === 'warehouse' ? 'rgba(42, 14, 18, 0.28)' : 'rgba(8, 12, 16, 0.18)';
    ctx.fillRect(b.bounds.x, b.bounds.y, b.bounds.w, b.bounds.h);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.lineWidth = 10;
    ctx.strokeRect(b.bounds.x + 5, b.bounds.y + 5, b.bounds.w - 10, b.bounds.h - 10);
  }

  // Wooden/chainlink fences with post accents
  for (const f of world.fences) {
    ctx.fillStyle = '#524031';
    ctx.fillRect(f.x, f.y, f.w, f.h);
    ctx.strokeStyle = '#241b13';
    ctx.lineWidth = 2;
    ctx.strokeRect(f.x, f.y, f.w, f.h);
  }
}
