#!/usr/bin/env python3
"""Validate Deadfall Valley map geometry: 0 road-building overlaps, 0 water overlaps, 0 trapped NPCs."""
import math
import re
import sys

NG_PATH = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/src/world/NeighborhoodGenerator.ts"
CHAR_PATH = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/src/data/characters.ts"

with open(NG_PATH) as f:
    src = f.read()

with open(CHAR_PATH) as f:
    csrc = f.read()

# Parse buildings
buildings = []
b_block = src[src.index("const specs: BuildingSpec[]"):src.index("const buildings: Building[]")]
for m in re.finditer(r"id:\s*'([^']+)'[\s\S]*?x:\s*(\d+),\s*y:\s*(\d+),\s*w:\s*(\d+),\s*h:\s*(\d+)", b_block):
    buildings.append((m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4)), int(m.group(5))))

# Parse roadPaths
rp_block = src[src.index("const roadPaths"):src.index("const parkingLots: Rect[]")]
paths = []
for m in re.finditer(r"kind:\s*'([^']+)',\s*width:\s*(\d+),\s*points:\s*\[([^\]]+)\]", rp_block):
    kind, w = m.group(1), int(m.group(2))
    pts = [(int(x), int(y)) for x, y in re.findall(r"x:\s*(-?\d+),\s*y:\s*(-?\d+)", m.group(3))]
    paths.append((kind, w, pts))

# Parse waterBodies
wb_block = src[src.index("const waterBodies"):src.index("const bridges: Rect[]")]
river_pts = []
ponds = []
for m in re.finditer(r"id:\s*'([^']+)',\s*kind:\s*'([^']+)',([\s\S]*?)width:\s*(\d+)", wb_block):
    wid, wkind, body_txt, ww = m.group(1), m.group(2), m.group(3), int(m.group(4))
    if wkind == "pond":
        pts = [(int(x), int(y)) for x, y in re.findall(r"x:\s*(-?\d+),\s*y:\s*(-?\d+)", body_txt)]
        ponds.append((wid, pts[0][0], pts[0][1], ww, pts[1][1] if len(pts) > 1 else ww * 0.75))
    else:
        # get points after width
        after = wb_block[m.end():]
        pm = re.search(r"points:\s*\[([^\]]+)\]", after)
        river_pts = (ww, [(int(x), int(y)) for x, y in re.findall(r"x:\s*(-?\d+),\s*y:\s*(-?\d+)", pm.group(1))])

# Check bridges
br_block = src[src.index("const bridges: Rect[]"):src.index("const roadPaths")]
bridges = [(int(x), int(y), int(w), int(h)) for x, y, w, h in re.findall(r"x:\s*(\d+),\s*y:\s*(\d+),\s*w:\s*(\d+),\s*h:\s*(\d+)", br_block)]

def in_bridge(x, y):
    return any(bx - 4 <= x <= bx + bw + 4 and by - 4 <= y <= by + bh + 4 for bx, by, bw, bh in bridges)

def seg_dist(px, py, x1, y1, x2, y2):
    vx, vy = x2 - x1, y2 - y1
    l2 = vx * vx + vy * vy
    t = 0 if l2 < 1 else max(0, min(1, ((px - x1) * vx + (py - y1) * vy) / l2))
    return math.hypot(px - (x1 + vx * t), py - (y1 + vy * t))

def in_water(x, y, pad=0):
    if in_bridge(x, y):
        return False
    for _, cx, cy, rx, ry in ponds:
        if ((x - cx) / (rx + pad)) ** 2 + ((y - cy) / (ry + pad)) ** 2 <= 1:
            return True
    if river_pts:
        rw, pts = river_pts
        for i in range(len(pts) - 1):
            if seg_dist(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]) <= rw * 0.5 + pad:
                return True
    return False

issues = []

# 1. Road paths vs Buildings
for pi, (kind, w, pts) in enumerate(paths):
    margin = w * 0.5 + 12
    for i in range(len(pts) - 1):
        x1, y1 = pts[i]
        x2, y2 = pts[i + 1]
        for bid, bx, by, bw, bh in buildings:
            for k in range(31):
                sx = x1 + (x2 - x1) * k / 30
                sy = y1 + (y2 - y1) * k / 30
                if bx - margin <= sx <= bx + bw + margin and by - margin <= sy <= by + bh + margin:
                    issues.append(f"Road #{pi} ({kind}, w={w}) {pts[i]}->{pts[i+1]} overlaps building {bid} ({bx},{by},{bw}x{bh})")
                    break

# 2. Buildings vs Buildings & Water
for i, (b1, x1, y1, w1, h1) in enumerate(buildings):
    for j in range(i + 1, len(buildings)):
        b2, x2, y2, w2, h2 = buildings[j]
        if x1 < x2 + w2 + 20 and x1 + w1 + 20 > x2 and y1 < y2 + h2 + 20 and y1 + h1 + 20 > y2:
            issues.append(f"Buildings overlap: {b1} and {b2}")
    for cx, cy in ((x1, y1), (x1 + w1, y1), (x1, y1 + h1), (x1 + w1, y1 + h1), (x1 + w1 / 2, y1 + h1 / 2)):
        if in_water(cx, cy, 16):
            issues.append(f"Building {b1} touches water at ({cx},{cy})")

# 3. Vantage Points & Vehicles vs Buildings & Water
vp_block = src[src.index("const vantagePoints"):src.index("const fences")]
for m in re.finditer(r"id:\s*'([^']+)'[\s\S]*?pos:\s*\{\s*x:\s*(\d+),\s*y:\s*(\d+)\s*\}", vp_block):
    vid, vx, vy = m.group(1), int(m.group(2)), int(m.group(3))
    if in_water(vx, vy, 24):
        issues.append(f"VantagePoint {vid} in water ({vx},{vy})")
    for bid, bx, by, bw, bh in buildings:
        if bx - 24 <= vx <= bx + bw + 24 and by - 24 <= vy <= by + bh + 24:
            issues.append(f"VantagePoint {vid} overlaps {bid}")

# 4. Secondary path mid-crossings over paved roads
def ccw(ax, ay, bx, by, cx, cy):
    return (cy - ay) * (bx - ax) > (by - ay) * (cx - ax)

def seg_intersect(ax, ay, bx, by, cx, cy, dx, dy):
    return ccw(ax, ay, cx, cy, dx, dy) != ccw(bx, by, cx, cy, dx, dy) and ccw(ax, ay, bx, by, cx, cy) != ccw(ax, ay, bx, by, dx, dy)

paved = [(pi, pts) for pi, (kind, _, pts) in enumerate(paths) if kind in ("highway", "street")]
secondary = [(pi, kind, pts) for pi, (kind, _, pts) in enumerate(paths) if kind in ("dirt", "boardwalk", "rail")]
for si, skind, spts in secondary:
    for i in range(len(spts) - 1):
        ax, ay = spts[i]
        bx, by = spts[i + 1]
        for hi, hpts in paved:
            for j in range(len(hpts) - 1):
                cx, cy = hpts[j]
                dx, dy = hpts[j + 1]
                # Allow clean endpoint junctions at road vertices
                if seg_intersect(ax, ay, bx, by, cx, cy, dx, dy):
                    if min(seg_dist(ax, ay, cx, cy, dx, dy), seg_dist(bx, by, cx, cy, dx, dy)) > 14:
                        issues.append(f"Secondary {skind} #{si} crosses paved road #{hi} away from endpoint")

# 5. Character NPC spawns vs Buildings & Water
for m in re.finditer(r"id:\s*'(char_[^']+)'[\s\S]*?npcPos:\s*\{\s*x:\s*(\d+),\s*y:\s*(\d+)\s*\}", csrc):
    cid, nx, ny = m.group(1), int(m.group(2)), int(m.group(3))
    if in_water(nx, ny, 24):
        issues.append(f"Character {cid} npcPos in water ({nx},{ny})")
    for bid, bx, by, bw, bh in buildings:
        if bx - 16 <= nx <= bx + bw + 16 and by - 16 <= ny <= by + bh + 16:
            issues.append(f"Character {cid} npcPos inside building {bid} ({nx},{ny})")

print(f"Checked {len(buildings)} buildings, {len(paths)} paths, {len(ponds)} ponds + river.")
if issues:
    print(f"FOUND {len(issues)} VIOLATIONS:")
    for iss in issues:
        print("  -", iss)
    sys.exit(1)
else:
    print("ALL LAYOUT CHECKS PASSED WITH 0 VIOLATIONS!")
