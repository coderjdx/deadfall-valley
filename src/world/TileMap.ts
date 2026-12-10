import type { AssetLoader, TileKey } from '../engine/AssetLoader';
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
  // Silo / solid circular structures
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

function buildOrganicContour(
  ctx: CanvasRenderingContext2D,
  rx: number,
  ry: number,
  seed: number,
  scale = 1,
  verts = 28,
): void {
  const pts: Vec2[] = [];
  for (let i = 0; i < verts; i++) {
    const a = (i / verts) * Math.PI * 2;
    const mod =
      1 +
      0.13 * Math.sin(a * 3 + seed * 1.1) +
      0.08 * Math.cos(a * 5 - seed * 0.7) +
      0.05 * Math.sin(a * 7 + seed * 2.3);
    pts.push({
      x: Math.cos(a) * rx * mod * scale,
      y: Math.sin(a) * ry * mod * scale,
    });
  }
  ctx.beginPath();
  const firstMidX = (pts[verts - 1].x + pts[0].x) * 0.5;
  const firstMidY = (pts[verts - 1].y + pts[0].y) * 0.5;
  ctx.moveTo(firstMidX, firstMidY);
  for (let i = 0; i < verts; i++) {
    const cur = pts[i];
    const nxt = pts[(i + 1) % verts];
    ctx.quadraticCurveTo(cur.x, cur.y, (cur.x + nxt.x) * 0.5, (cur.y + nxt.y) * 0.5);
  }
  ctx.closePath();
}

function tracePolyline(ctx: CanvasRenderingContext2D, points: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) {
    ctx.lineTo(points[i].x, points[i].y);
  }
}

function traceSmoothRiver(ctx: CanvasRenderingContext2D, points: Vec2[]): void {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length - 1; i++) {
    const mx = (points[i].x + points[i + 1].x) * 0.5;
    const my = (points[i].y + points[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(points[i].x, points[i].y, mx, my);
  }
  const last = points[points.length - 1];
  ctx.lineTo(last.x, last.y);
}

function pathInViewport(rp: RoadPath, vl: number, vt: number, vr: number, vb: number): boolean {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const pt of rp.points) {
    if (pt.x < minX) minX = pt.x;
    if (pt.x > maxX) maxX = pt.x;
    if (pt.y < minY) minY = pt.y;
    if (pt.y > maxY) maxY = pt.y;
  }
  return !(maxX + rp.width < vl || minX - rp.width > vr || maxY + rp.width < vt || minY - rp.width > vb);
}

function drawRailSleeperTies(ctx: CanvasRenderingContext2D, points: Vec2[], width: number): void {
  const tieStep = 26;
  const halfTie = width * 0.44;
  ctx.save();
  ctx.strokeStyle = '#3b2c20';
  ctx.lineWidth = 6;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const segLen = Math.hypot(dx, dy);
    if (segLen < 1) continue;
    const nx = -dy / segLen;
    const ny = dx / segLen;
    const count = Math.floor(segLen / tieStep);
    for (let k = 0; k <= count; k++) {
      const t = k / Math.max(1, count);
      const px = a.x + dx * t;
      const py = a.y + dy * t;
      ctx.moveTo(px - nx * halfTie, py - ny * halfTie);
      ctx.lineTo(px + nx * halfTie, py + ny * halfTie);
    }
  }
  ctx.stroke();

  const gauge = width * 0.23;
  for (const offset of [-gauge, gauge]) {
    ctx.beginPath();
    for (let i = 0; i < points.length; i++) {
      const p0 = points[Math.max(0, i - 1)];
      const p1 = points[Math.min(points.length - 1, i + 1)];
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const l = Math.hypot(dx, dy) || 1;
      const ox = (-dy / l) * offset;
      const oy = (dx / l) * offset;
      if (i === 0) ctx.moveTo(points[i].x + ox, points[i].y + oy);
      else ctx.lineTo(points[i].x + ox, points[i].y + oy);
    }
    ctx.strokeStyle = '#1f2328';
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#9aa4b2';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }
  ctx.restore();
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
  const pad = 220;
  const vl = viewLeft - pad;
  const vt = viewTop - pad;
  const vr = viewRight + pad;
  const vb = viewBottom + pad;

  const pat = (key: TileKey, fallback: string): CanvasPattern | string =>
    (assets ? assets.getPattern(ctx, key) : null) ?? fallback;

  const grassStyle = pat('grass', '#1b261c');
  const forestStyle = pat('forest_floor', '#253420');
  const farmStyle = pat('farmland', '#4b4428');
  const concreteStyle = pat('industrial_concrete', '#45484c');
  const marshStyle = pat('marsh_mud', '#2c3c2f');
  const dirtStyle = pat('dirt_road', '#5a4a36');
  const asphaltStyle = pat('asphalt', '#25292e');
  const waterStyle = pat('water', '#1d4554');
  const bridgeWoodStyle = pat('bridge_wood', '#5c4630');
  const ballastStyle = pat('gravel_ballast', '#3f3d3b');
  const woodPat = assets ? assets.getPattern(ctx, 'wood_floor') : null;
  const clinicPat = assets ? assets.getPattern(ctx, 'clinic_floor') : null;

  // 1. Base grass texture + original 6ac68de atmospheric darkening so foreground sprites pop
  ctx.fillStyle = grassStyle;
  ctx.fillRect(viewLeft, viewTop, viewW, viewH);

  // 2. Organic multi-lobe textured biome patches (blended softly onto grass)
  const biomeTileMap: Record<BiomePatch['kind'], CanvasPattern | string> = {
    forest: forestStyle,
    suburb: grassStyle,
    farmland: farmStyle,
    industrial: concreteStyle,
    marsh: marshStyle,
    quarantine: concreteStyle,
    harbor: concreteStyle,
  };

  for (let idx = 0; idx < world.biomePatches.length; idx++) {
    const bp = world.biomePatches[idx];
    if (bp.kind === 'suburb') continue;
    const bound = Math.max(bp.rx, bp.ry) * 1.25;
    if (bp.x + bound < vl || bp.x - bound > vr || bp.y + bound < vt || bp.y - bound > vb) continue;

    const fill = biomeTileMap[bp.kind];
    const seed = bp.seed ?? idx * 1.73 + 0.5;
    ctx.save();
    ctx.translate(bp.x, bp.y);
    ctx.rotate(bp.rot);
    for (const [scale, alpha] of [
      [1.08, 0.34],
      [1.01, 0.72],
      [0.94, 0.96],
    ] as const) {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fill;
      buildOrganicContour(ctx, bp.rx, bp.ry, seed, scale, 30);
      ctx.fill();
    }
    ctx.restore();
  }

  // Subtle dark atmospheric tint matching 6ac68de mood over outdoor ground
  ctx.fillStyle = 'rgba(10, 16, 12, 0.24)';
  ctx.fillRect(viewLeft, viewTop, viewW, viewH);

  // 3. Water Bodies (Deadfall River & organic marsh ponds)
  for (let wIdx = 0; wIdx < world.waterBodies.length; wIdx++) {
    const wb = world.waterBodies[wIdx];
    if (wb.kind === 'pond' && wb.points.length >= 1) {
      const c = wb.points[0];
      const rx = wb.width ?? 120;
      const ry = wb.points[1] ? wb.points[1].y : rx * 0.75;
      if (c.x + rx + 40 < vl || c.x - rx - 40 > vr || c.y + ry + 40 < vt || c.y - ry - 40 > vb) continue;

      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.fillStyle = marshStyle;
      ctx.globalAlpha = 0.9;
      buildOrganicContour(ctx, rx + 18, ry + 18, wIdx * 2.1 + 1.3, 1, 22);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.fillStyle = waterStyle;
      buildOrganicContour(ctx, rx, ry, wIdx * 2.1 + 1.3, 1, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(12, 26, 34, 0.78)';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    } else if (wb.points.length >= 2) {
      const w = wb.width ?? 150;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      traceSmoothRiver(ctx, wb.points);
      ctx.strokeStyle = dirtStyle;
      ctx.lineWidth = w + 32;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(14, 24, 22, 0.65)';
      ctx.lineWidth = w + 10;
      ctx.stroke();
      ctx.strokeStyle = waterStyle;
      ctx.lineWidth = w;
      ctx.stroke();
      ctx.restore();
    }
  }

  // 4. Dirt Trails & Railway Corridors (rendered BEFORE paved roads)
  for (const rp of world.roadPaths) {
    if (rp.points.length < 2) continue;
    if (rp.kind !== 'dirt' && rp.kind !== 'rail') continue;
    if (!pathInViewport(rp, vl, vt, vr, vb)) continue;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    tracePolyline(ctx, rp.points);
    if (rp.kind === 'rail') {
      ctx.strokeStyle = 'rgba(20, 18, 16, 0.55)';
      ctx.lineWidth = rp.width + 12;
      ctx.stroke();
      ctx.strokeStyle = ballastStyle;
      ctx.lineWidth = rp.width;
      ctx.stroke();
      drawRailSleeperTies(ctx, rp.points, rp.width);
    } else {
      ctx.globalAlpha = 0.44;
      ctx.strokeStyle = dirtStyle;
      ctx.lineWidth = rp.width + 14;
      ctx.stroke();
      ctx.globalAlpha = 0.96;
      ctx.strokeStyle = dirtStyle;
      ctx.lineWidth = rp.width;
      ctx.stroke();
    }
    ctx.restore();
  }

  // 5. Paved Concrete Parking Aprons & Sidewalks (drawn before asphalt surface joins neatly)
  for (const lot of world.parkingLots) {
    if (lot.x + lot.w < vl || lot.x > vr || lot.y + lot.h < vt || lot.y > vb) continue;
    ctx.fillStyle = concreteStyle;
    ctx.fillRect(lot.x, lot.y, lot.w, lot.h);
    ctx.fillStyle = 'rgba(12, 16, 20, 0.16)';
    ctx.fillRect(lot.x, lot.y, lot.w, lot.h);
    ctx.strokeStyle = 'rgba(12, 16, 20, 0.65)';
    ctx.lineWidth = 3;
    ctx.strokeRect(lot.x, lot.y, lot.w, lot.h);
  }
  for (const sw of world.sidewalks) {
    if (sw.x + sw.w < vl || sw.x > vr || sw.y + sw.h < vt || sw.y > vb) continue;
    ctx.fillStyle = concreteStyle;
    ctx.fillRect(sw.x, sw.y, sw.w, sw.h);
  }

  // 6. Clean Multi-Pass Paved Roads (fuses intersections seamlessly with ZERO overlapping curbs)
  const visiblePavedRoads = world.roadPaths.filter(
    (rp) => rp.points.length >= 2 && (rp.kind === 'highway' || rp.kind === 'street') && pathInViewport(rp, vl, vt, vr, vb),
  );

  // Pass 6a: Curbs & concrete shoulders
  if (visiblePavedRoads.length > 0) {
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const rp of visiblePavedRoads) {
      tracePolyline(ctx, rp.points);
      ctx.strokeStyle = concreteStyle;
      ctx.lineWidth = rp.width + 16;
      ctx.stroke();
    }
    for (const rp of visiblePavedRoads) {
      tracePolyline(ctx, rp.points);
      ctx.strokeStyle = 'rgba(10, 12, 16, 0.72)';
      ctx.lineWidth = rp.width + 5;
      ctx.stroke();
    }
    // Pass 6b: Unified textured asphalt fill across all paved roads
    for (const rp of visiblePavedRoads) {
      tracePolyline(ctx, rp.points);
      ctx.strokeStyle = asphaltStyle;
      ctx.lineWidth = rp.width;
      ctx.stroke();
    }
    // Atmospheric asphalt darkening matching 6ac68de
    for (const rp of visiblePavedRoads) {
      tracePolyline(ctx, rp.points);
      ctx.strokeStyle = 'rgba(14, 17, 22, 0.24)';
      ctx.lineWidth = rp.width;
      ctx.stroke();
    }
    // Pass 6c: Weathered highway centerlines (dashed yellow only on major E-W highways)
    ctx.setLineDash([28, 22]);
    ctx.strokeStyle = 'rgba(214, 168, 56, 0.42)';
    ctx.lineWidth = 3;
    for (const rp of visiblePavedRoads) {
      if (rp.kind !== 'highway') continue;
      tracePolyline(ctx, rp.points);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  for (const rd of world.roads) {
    if (rd.x + rd.w < vl || rd.x > vr || rd.y + rd.h < vt || rd.y > vb) continue;
    ctx.fillStyle = asphaltStyle;
    ctx.fillRect(rd.x, rd.y, rd.w, rd.h);
  }

  // 7. Timber Bridges & Marsh Boardwalks (drawn cleanly OVER water & road approaches)
  for (const rp of world.roadPaths) {
    if (rp.kind !== 'boardwalk' || rp.points.length < 2) continue;
    if (!pathInViewport(rp, vl, vt, vr, vb)) continue;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    tracePolyline(ctx, rp.points);
    ctx.strokeStyle = '#18130f';
    ctx.lineWidth = rp.width + 8;
    ctx.stroke();
    ctx.strokeStyle = bridgeWoodStyle;
    ctx.lineWidth = rp.width;
    ctx.stroke();
    ctx.restore();
  }

  for (const br of world.bridges) {
    if (br.x + br.w < vl || br.x > vr || br.y + br.h < vt || br.y > vb) continue;
    ctx.save();
    ctx.fillStyle = '#14171a';
    ctx.fillRect(br.x - 4, br.y - 4, br.w + 8, br.h + 8);
    ctx.fillStyle = bridgeWoodStyle;
    ctx.fillRect(br.x, br.y, br.w, br.h);
    ctx.strokeStyle = 'rgba(18, 14, 10, 0.5)';
    ctx.lineWidth = 2;
    for (let px = br.x + 24; px < br.x + br.w; px += 28) {
      ctx.beginPath();
      ctx.moveTo(px, br.y + 8);
      ctx.lineTo(px, br.y + br.h - 8);
      ctx.stroke();
    }
    ctx.fillStyle = '#3b2e22';
    ctx.strokeStyle = '#14171a';
    ctx.lineWidth = 2;
    ctx.fillRect(br.x, br.y, br.w, 9);
    ctx.strokeRect(br.x, br.y, br.w, 9);
    ctx.fillRect(br.x, br.y + br.h - 9, br.w, 9);
    ctx.strokeRect(br.x, br.y + br.h - 9, br.w, 9);
    ctx.restore();
  }

  // 8. Indoor Building Floors & Wall-Edge Ambient Occlusion (restored from 6ac68de)
  for (const b of world.buildings) {
    if (b.bounds.x + b.bounds.w < vl || b.bounds.x > vr || b.bounds.y + b.bounds.h < vt || b.bounds.y > vb) {
      continue;
    }
    const useClinic =
      b.kind === 'clinic' || b.kind === 'grocery' || b.kind === 'police' || b.kind === 'gas';
    const useConcrete =
      b.kind === 'warehouse' || b.kind === 'military' || b.kind === 'docks';
    const floorStyle = useClinic
      ? (clinicPat ?? b.floorColor)
      : useConcrete
        ? concreteStyle
        : (woodPat ?? b.floorColor);

    ctx.fillStyle = floorStyle;
    ctx.fillRect(b.bounds.x, b.bounds.y, b.bounds.w, b.bounds.h);

    ctx.fillStyle = b.kind === 'warehouse' ? 'rgba(42, 14, 18, 0.28)' : 'rgba(8, 12, 16, 0.18)';
    ctx.fillRect(b.bounds.x, b.bounds.y, b.bounds.w, b.bounds.h);

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.lineWidth = 10;
    ctx.strokeRect(b.bounds.x + 5, b.bounds.y + 5, b.bounds.w - 10, b.bounds.h - 10);
  }

  // 9. Wooden / Chainlink Fences (restored from 6ac68de, viewport culled)
  for (const f of world.fences) {
    if (f.x + f.w < vl || f.x > vr || f.y + f.h < vt || f.y > vb) continue;
    ctx.fillStyle = '#524031';
    ctx.fillRect(f.x, f.y, f.w, f.h);
    ctx.strokeStyle = '#241b13';
    ctx.lineWidth = 2;
    ctx.strokeRect(f.x, f.y, f.w, f.h);
  }

  // World boundary perimeter warning line
  ctx.strokeStyle = 'rgba(220, 38, 38, 0.72)';
  ctx.lineWidth = 5;
  ctx.strokeRect(8, 8, world.width - 16, world.height - 16);
}
