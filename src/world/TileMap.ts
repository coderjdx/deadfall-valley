import type { AssetLoader } from '../engine/AssetLoader';
import { distanceToSegmentSq } from '../engine/Physics';
import type {
  BiomePatch,
  Building,
  BushProp,
  Container,
  Door,
  ExtractionZone,
  PlagueHeart,
  Rect,
  RoadPath,
  RockProp,
  StreetLamp,
  TreeProp,
  VantagePoint,
  Vec2,
  VehicleProp,
  WaterBody,
} from '../types/game';

export const WORLD_WIDTH = 9600;
export const WORLD_HEIGHT = 7200;
export const TILE_SIZE = 40;

export interface WorldData {
  width: number;
  height: number;
  roads: Rect[];
  sidewalks: Rect[];
  parkingLots: Rect[];
  biomePatches: BiomePatch[];
  roadPaths: RoadPath[];
  waterBodies: WaterBody[];
  bridges: Rect[];
  rocks: RockProp[];
  buildings: Building[];
  walls: Rect[];
  fences: Rect[];
  doors: Door[];
  containers: Container[];
  vehicles: VehicleProp[];
  bushes: BushProp[];
  trees: TreeProp[];
  streetLamps: StreetLamp[];
  vantagePoints: VantagePoint[];
  plagueHearts: PlagueHeart[];
  startSpawn: { x: number; y: number };
  extractionZone: ExtractionZone;
}

export function isPointInWater(world: WorldData, x: number, y: number, pad = 0): boolean {
  for (const br of world.bridges) {
    if (x >= br.x - 4 && x <= br.x + br.w + 4 && y >= br.y - 4 && y <= br.y + br.h + 4) {
      return false;
    }
  }
  for (const wb of world.waterBodies) {
    if (wb.kind === 'pond' && wb.points.length >= 1) {
      const center = wb.points[0];
      const rx = wb.width ?? 120;
      const ry = wb.points[1] ? wb.points[1].y : rx * 0.75;
      const nx = (x - center.x) / Math.max(1, rx + pad);
      const ny = (y - center.y) / Math.max(1, ry + pad);
      if (nx * nx + ny * ny <= 1) return true;
    } else if (wb.points.length >= 2) {
      const halfW = (wb.width ?? 150) * 0.5 + pad;
      const hw2 = halfW * halfW;
      for (let i = 0; i < wb.points.length - 1; i++) {
        const a = wb.points[i];
        const b = wb.points[i + 1];
        if (distanceToSegmentSq(x, y, a.x, a.y, b.x, b.y).distSq <= hw2) {
          return true;
        }
      }
    }
  }
  return false;
}

export function resolveWaterAndRockCollisions(
  world: WorldData,
  pos: Vec2,
  radius: number,
): void {
  // Rocks circle collision
  for (const rock of world.rocks) {
    const dx = pos.x - rock.pos.x;
    const dy = pos.y - rock.pos.y;
    const minD = radius + rock.radius;
    const d2 = dx * dx + dy * dy;
    if (d2 < minD * minD) {
      const d = Math.sqrt(d2) || 0.001;
      const overlap = minD - d;
      pos.x += (dx / d) * overlap;
      pos.y += (dy / d) * overlap;
    }
  }

  // Deep river/pond pushback (skipped if standing on any bridge deck)
  for (const br of world.bridges) {
    if (pos.x >= br.x - 4 && pos.x <= br.x + br.w + 4 && pos.y >= br.y - 4 && pos.y <= br.y + br.h + 4) {
      return;
    }
  }

  for (const wb of world.waterBodies) {
    if (wb.kind === 'pond' && wb.points.length >= 1) {
      const c = wb.points[0];
      const rx = (wb.width ?? 120) + radius;
      const ry = (wb.points[1] ? wb.points[1].y : (wb.width ?? 120) * 0.75) + radius;
      const dx = pos.x - c.x;
      const dy = pos.y - c.y;
      const nx = dx / Math.max(1, rx);
      const ny = dy / Math.max(1, ry);
      const m2 = nx * nx + ny * ny;
      if (m2 < 1) {
        const m = Math.sqrt(m2) || 0.01;
        pos.x = c.x + (nx / m) * rx;
        pos.y = c.y + (ny / m) * ry;
      }
    } else if (wb.points.length >= 2) {
      const halfW = (wb.width ?? 150) * 0.5 + radius;
      const hw2 = halfW * halfW;
      let bestDistSq = Infinity;
      let bestCx = 0;
      let bestCy = 0;
      for (let i = 0; i < wb.points.length - 1; i++) {
        const a = wb.points[i];
        const b = wb.points[i + 1];
        const res = distanceToSegmentSq(pos.x, pos.y, a.x, a.y, b.x, b.y);
        if (res.distSq < bestDistSq) {
          bestDistSq = res.distSq;
          bestCx = res.cx;
          bestCy = res.cy;
        }
      }
      if (bestDistSq < hw2) {
        const d = Math.sqrt(bestDistSq) || 0.001;
        const push = halfW - d;
        pos.x += ((pos.x - bestCx) / d) * push;
        pos.y += ((pos.y - bestCy) / d) * push;
      }
    }
  }
}

export function renderTerrainLayer(
  ctx: CanvasRenderingContext2D,
  world: WorldData,
  assets: AssetLoader | undefined,
  viewX: number,
  viewY: number,
  viewW: number,
  viewH: number,
): void {
  const viewLeft = viewX;
  const viewTop = viewY;
  const viewRight = viewX + viewW;
  const viewBottom = viewY + viewH;
  const pad = 160;
  const vl = viewLeft - pad;
  const vt = viewTop - pad;
  const vr = viewRight + pad;
  const vb = viewBottom + pad;

  const grassPat = assets ? assets.getPattern(ctx, 'grass') : null;
  if (grassPat) {
    ctx.fillStyle = grassPat;
  } else {
    ctx.fillStyle = '#334029';
  }
  ctx.fillRect(viewLeft, viewTop, viewW, viewH);

  // 1. Organic Biome Patches (viewport culled)
  for (const bp of world.biomePatches) {
    const bound = Math.max(bp.rx, bp.ry);
    if (bp.x + bound < vl || bp.x - bound > vr || bp.y + bound < vt || bp.y - bound > vb) continue;
    ctx.save();
    ctx.translate(bp.x, bp.y);
    ctx.rotate(bp.rot);
    ctx.fillStyle = bp.color;
    ctx.beginPath();
    ctx.ellipse(0, 0, bp.rx, bp.ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bp.accentColor;
    ctx.globalAlpha = 0.34;
    ctx.beginPath();
    ctx.ellipse(bp.rx * 0.14, -bp.ry * 0.1, bp.rx * 0.62, bp.ry * 0.56, 0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 2. Curved Dirt Trails & Rural Roads before paved geometry
  for (const rp of world.roadPaths) {
    if (rp.points.length < 2) continue;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const pt of rp.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.y > maxY) maxY = pt.y;
    }
    if (maxX + rp.width < vl || minX - rp.width > vr || maxY + rp.width < vt || minY - rp.width > vb) {
      continue;
    }

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(rp.points[0].x, rp.points[0].y);
    for (let i = 1; i < rp.points.length - 1; i++) {
      const mx = (rp.points[i].x + rp.points[i + 1].x) * 0.5;
      const my = (rp.points[i].y + rp.points[i + 1].y) * 0.5;
      ctx.quadraticCurveTo(rp.points[i].x, rp.points[i].y, mx, my);
    }
    const last = rp.points[rp.points.length - 1];
    ctx.lineTo(last.x, last.y);

    if (rp.kind === 'rail') {
      ctx.strokeStyle = '#3b322b';
      ctx.lineWidth = rp.width;
      ctx.stroke();
      ctx.setLineDash([12, 14]);
      ctx.strokeStyle = '#5c4938';
      ctx.lineWidth = rp.width * 0.72;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.strokeStyle = '#6e7681';
      ctx.lineWidth = 4;
      ctx.stroke();
    } else if (rp.kind === 'boardwalk') {
      ctx.strokeStyle = '#473626';
      ctx.lineWidth = rp.width + 6;
      ctx.stroke();
      ctx.strokeStyle = '#73573d';
      ctx.lineWidth = rp.width;
      ctx.stroke();
    } else if (rp.kind === 'dirt') {
      ctx.strokeStyle = '#594a36';
      ctx.lineWidth = rp.width + 8;
      ctx.stroke();
      ctx.strokeStyle = '#6f5c43';
      ctx.lineWidth = rp.width;
      ctx.stroke();
    } else {
      // Curved asphalt highway / street
      ctx.strokeStyle = '#4f555e';
      ctx.lineWidth = rp.width + 14;
      ctx.stroke();
      ctx.strokeStyle = rp.kind === 'highway' ? '#24292f' : '#2b3036';
      ctx.lineWidth = rp.width;
      ctx.stroke();
      if (rp.kind === 'highway') {
        ctx.setLineDash([24, 22]);
        ctx.strokeStyle = 'rgba(234, 179, 8, 0.55)';
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }
    ctx.restore();
  }

  // 3. Water Bodies (Deadfall River & Marsh Ponds)
  for (const wb of world.waterBodies) {
    if (wb.kind === 'pond' && wb.points.length >= 1) {
      const c = wb.points[0];
      const rx = wb.width ?? 120;
      const ry = wb.points[1] ? wb.points[1].y : rx * 0.75;
      if (c.x + rx < vl || c.x - rx > vr || c.y + ry < vt || c.y - ry > vb) continue;
      ctx.save();
      ctx.fillStyle = '#3f4932';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, rx + 14, ry + 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#1f4149';
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(110, 175, 185, 0.16)';
      ctx.beginPath();
      ctx.ellipse(c.x - rx * 0.12, c.y - ry * 0.15, rx * 0.65, ry * 0.55, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (wb.points.length >= 2) {
      const w = wb.width ?? 150;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.beginPath();
      ctx.moveTo(wb.points[0].x, wb.points[0].y);
      for (let i = 1; i < wb.points.length; i++) {
        ctx.lineTo(wb.points[i].x, wb.points[i].y);
      }
      ctx.strokeStyle = '#5c5342';
      ctx.lineWidth = w + 26;
      ctx.stroke();
      ctx.strokeStyle = '#1b4152';
      ctx.lineWidth = w;
      ctx.stroke();
      ctx.strokeStyle = '#24586e';
      ctx.lineWidth = w * 0.64;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(147, 213, 232, 0.18)';
      ctx.setLineDash([36, 48]);
      ctx.lineWidth = w * 0.18;
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }
  }

  // 4. Bridges spanning water
  for (const br of world.bridges) {
    if (br.x + br.w < vl || br.x > vr || br.y + br.h < vt || br.y > vb) continue;
    ctx.save();
    ctx.fillStyle = '#11161c';
    ctx.fillRect(br.x - 4, br.y - 4, br.w + 8, br.h + 8);
    ctx.fillStyle = '#5c4b37';
    ctx.fillRect(br.x, br.y, br.w, br.h);
    ctx.strokeStyle = '#2d241b';
    ctx.lineWidth = 2;
    for (let px = br.x + 14; px < br.x + br.w; px += 18) {
      ctx.beginPath();
      ctx.moveTo(px, br.y + 3);
      ctx.lineTo(px, br.y + br.h - 3);
      ctx.stroke();
    }
    // Bridge railings
    ctx.fillStyle = '#3f3427';
    ctx.fillRect(br.x, br.y, br.w, 8);
    ctx.fillRect(br.x, br.y + br.h - 8, br.w, 8);
    ctx.restore();
  }

  // 5. Parking lots & plazas (viewport culled)
  const asphaltPat = assets ? assets.getPattern(ctx, 'asphalt') : null;
  ctx.fillStyle = asphaltPat ?? '#2d3138';
  for (const lot of world.parkingLots) {
    if (lot.x + lot.w < vl || lot.x > vr || lot.y + lot.h < vt || lot.y > vb) continue;
    ctx.fillRect(lot.x, lot.y, lot.w, lot.h);
    ctx.strokeStyle = 'rgba(203, 213, 225, 0.25)';
    ctx.lineWidth = 2;
    ctx.strokeRect(lot.x + 2, lot.y + 2, lot.w - 4, lot.h - 4);
  }

  // 6. Concrete sidewalks (viewport culled)
  ctx.fillStyle = '#4b525c';
  for (const sw of world.sidewalks) {
    if (sw.x + sw.w < vl || sw.x > vr || sw.y + sw.h < vt || sw.y > vb) continue;
    ctx.fillRect(sw.x, sw.y, sw.w, sw.h);
  }

  // 7. Rect Roads
  ctx.fillStyle = asphaltPat ?? '#262a30';
  for (const rd of world.roads) {
    if (rd.x + rd.w < vl || rd.x > vr || rd.y + rd.h < vt || rd.y > vb) continue;
    ctx.fillRect(rd.x, rd.y, rd.w, rd.h);
    ctx.save();
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.55)';
    ctx.lineWidth = 3;
    ctx.setLineDash([22, 20]);
    ctx.beginPath();
    if (rd.w > rd.h) {
      ctx.moveTo(rd.x + 10, rd.y + rd.h * 0.5);
      ctx.lineTo(rd.x + rd.w - 10, rd.y + rd.h * 0.5);
    } else {
      ctx.moveTo(rd.x + rd.w * 0.5, rd.y + 10);
      ctx.lineTo(rd.x + rd.w * 0.5, rd.y + rd.h - 10);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Subtle world boundary perimeter hazard tape
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 6;
  ctx.strokeRect(8, 8, world.width - 16, world.height - 16);
}
