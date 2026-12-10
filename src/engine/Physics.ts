import type { Door, Rect, Segment, Vec2 } from '../types/game';

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export function distSq(a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  return dx * dx + dy * dy;
}

export function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

export function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDiff(a: number, b: number): number {
  return normalizeAngle(b - a);
}

export function pointInRect(p: Vec2, r: Rect): boolean {
  return p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
}

export function resolveCircleRect(pos: Vec2, radius: number, rect: Rect): boolean {
  const closestX = clamp(pos.x, rect.x, rect.x + rect.w);
  const closestY = clamp(pos.y, rect.y, rect.y + rect.h);
  const dx = pos.x - closestX;
  const dy = pos.y - closestY;
  const d2 = dx * dx + dy * dy;

  if (d2 >= radius * radius) return false;

  if (d2 > 1e-6) {
    const d = Math.sqrt(d2);
    const push = radius - d;
    pos.x += (dx / d) * push;
    pos.y += (dy / d) * push;
    return true;
  }

  // Center is inside rect: push out along nearest edge
  const left = pos.x - rect.x;
  const right = rect.x + rect.w - pos.x;
  const top = pos.y - rect.y;
  const bottom = rect.y + rect.h - pos.y;
  const minEdge = Math.min(left, right, top, bottom);

  if (minEdge === left) pos.x = rect.x - radius;
  else if (minEdge === right) pos.x = rect.x + rect.w + radius;
  else if (minEdge === top) pos.y = rect.y - radius;
  else pos.y = rect.y + rect.h + radius;
  return true;
}

export function resolveCircleCircle(a: Vec2, ra: number, b: Vec2, rb: number, bStatic = false): boolean {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const minDist = ra + rb;
  const d2 = dx * dx + dy * dy;
  if (d2 >= minDist * minDist) return false;

  const d = Math.sqrt(d2) || 0.001;
  const overlap = minDist - d;
  const nx = dx / d;
  const ny = dy / d;

  if (bStatic) {
    a.x += nx * overlap;
    a.y += ny * overlap;
  } else {
    a.x += nx * overlap * 0.5;
    a.y += ny * overlap * 0.5;
    b.x -= nx * overlap * 0.5;
    b.y -= ny * overlap * 0.5;
  }
  return true;
}

export function rectToSegments(r: Rect): Segment[] {
  const x1 = r.x;
  const y1 = r.y;
  const x2 = r.x + r.w;
  const y2 = r.y + r.h;
  return [
    { x1, y1, x2, y2: y1 },
    { x1: x2, y1, x2, y2 },
    { x1: x2, y1: y2, x2: x1, y2 },
    { x1, y1: y2, x2: x1, y2: y1 },
  ];
}

export function buildWallSegments(walls: Rect[], doors: Door[], fences: Rect[] = []): Segment[] {
  const segments: Segment[] = [];
  for (const w of walls) {
    segments.push(...rectToSegments(w));
  }
  for (const d of doors) {
    if (!d.isOpen && !d.broken) {
      segments.push(...rectToSegments(d.rect));
    }
  }
  for (const f of fences) {
    segments.push(...rectToSegments(f));
  }
  return segments;
}

/**
 * Ray from origin in direction (dx, dy) against segment (x1, y1)-(x2, y2).
 * Returns distance t along ray if hit (0 <= u <= 1 and t >= 0), else null.
 */
export function raySegmentIntersect(
  ox: number,
  oy: number,
  dx: number,
  dy: number,
  seg: Segment,
): number | null {
  const sx = seg.x2 - seg.x1;
  const sy = seg.y2 - seg.y1;
  const denom = dx * sy - dy * sx;
  if (Math.abs(denom) < 1e-8) return null;

  const qpx = seg.x1 - ox;
  const qpy = seg.y1 - oy;
  const t = (qpx * sy - qpy * sx) / denom;
  const u = (qpx * dy - qpy * dx) / denom;
  if (t >= 0 && u >= 0 && u <= 1) {
    return t;
  }
  return null;
}

export function segmentIntersectsRect(a: Vec2, b: Vec2, r: Rect): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return null;
  const nx = dx / len;
  const ny = dy / len;
  let best: number | null = null;
  for (const seg of rectToSegments(r)) {
    const t = raySegmentIntersect(a.x, a.y, nx, ny, seg);
    if (t !== null && t <= len) {
      if (best === null || t < best) best = t;
    }
  }
  return best;
}

export function hasLineOfSight(a: Vec2, b: Vec2, segments: Segment[]): boolean {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) return true;
  const nx = dx / len;
  const ny = dy / len;

  const minX = Math.min(a.x, b.x) - 1;
  const maxX = Math.max(a.x, b.x) + 1;
  const minY = Math.min(a.y, b.y) - 1;
  const maxY = Math.max(a.y, b.y) + 1;

  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (
      (s.x1 < minX && s.x2 < minX) ||
      (s.x1 > maxX && s.x2 > maxX) ||
      (s.y1 < minY && s.y2 < minY) ||
      (s.y1 > maxY && s.y2 > maxY)
    ) {
      continue;
    }
    const t = raySegmentIntersect(a.x, a.y, nx, ny, s);
    if (t !== null && t < len - 0.5) {
      return false;
    }
  }
  return true;
}

export function raycastDistance(
  origin: Vec2,
  angle: number,
  maxDist: number,
  segments: Segment[],
): number {
  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const ex = origin.x + dx * maxDist;
  const ey = origin.y + dy * maxDist;
  const minX = Math.min(origin.x, ex) - 2;
  const maxX = Math.max(origin.x, ex) + 2;
  const minY = Math.min(origin.y, ey) - 2;
  const maxY = Math.max(origin.y, ey) + 2;
  let best = maxDist;
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    if (
      (s.x1 < minX && s.x2 < minX) ||
      (s.x1 > maxX && s.x2 > maxX) ||
      (s.y1 < minY && s.y2 < minY) ||
      (s.y1 > maxY && s.y2 > maxY)
    ) {
      continue;
    }
    const t = raySegmentIntersect(origin.x, origin.y, dx, dy, s);
    if (t !== null && t < best) {
      best = t;
    }
  }
  return best;
}

export function distanceToSegmentSq(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): { distSq: number; cx: number; cy: number } {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len2 = vx * vx + vy * vy;
  let t = 0;
  if (len2 > 1e-6) {
    t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / len2));
  }
  const cx = x1 + vx * t;
  const cy = y1 + vy * t;
  const dx = px - cx;
  const dy = py - cy;
  return { distSq: dx * dx + dy * dy, cx, cy };
}

export function lineCircleIntersect(
  a: Vec2,
  b: Vec2,
  center: Vec2,
  radius: number,
): number | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fx = a.x - center.x;
  const fy = a.y - center.y;
  const aa = dx * dx + dy * dy;
  if (aa < 1e-8) return null;
  const bb = 2 * (fx * dx + fy * dy);
  const cc = fx * fx + fy * fy - radius * radius;
  let disc = bb * bb - 4 * aa * cc;
  if (disc < 0) return null;
  disc = Math.sqrt(disc);
  const t1 = (-bb - disc) / (2 * aa);
  const t2 = (-bb + disc) / (2 * aa);
  if (t1 >= 0 && t1 <= 1) return t1;
  if (t2 >= 0 && t2 <= 1) return t2;
  return null;
}
