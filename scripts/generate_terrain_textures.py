#!/usr/bin/env python3
"""Generate 8 seamless 256x256 painterly terrain tile textures and 2 top-down prop sprites."""
import math
import os
import random
from PIL import Image, ImageChops, ImageDraw, ImageFilter

TILE_DIR = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/tiles"
SPRITE_DIR = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/sprites"
SHEET_PATH = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567/scratch/terrain_textures_sheet.png"

SIZE = 256


def periodic_octave(grid_n: int, out_size: int, seed: int) -> list[list[float]]:
    """Generate seamless periodic bilinear/bicubic noise by tiling a small grid 3x3 before upsampling."""
    rng = random.Random(seed)
    base = [[rng.random() for _ in range(grid_n)] for _ in range(grid_n)]
    # Build 3x3 tiled Image so bicubic filter wraps seamlessly at edges
    big = Image.new("L", (grid_n * 3, grid_n * 3))
    px = big.load()
    for ty in range(3):
        for tx in range(3):
            for y in range(grid_n):
                for x in range(grid_n):
                    px[tx * grid_n + x, ty * grid_n + y] = int(base[y][x] * 255)
    up = big.resize((out_size * 3, out_size * 3), Image.Resampling.BICUBIC)
    center = up.crop((out_size, out_size, out_size * 2, out_size * 2))
    cpx = center.load()
    return [[cpx[x, y] / 255.0 for x in range(out_size)] for y in range(out_size)]


def fbm_field(seed: int, size: int = SIZE, octaves=(6, 12, 24, 48, 96)) -> list[list[float]]:
    field = [[0.0] * size for _ in range(size)]
    amp = 1.0
    total_amp = 0.0
    for idx, g in enumerate(octaves):
        o = periodic_octave(g, size, seed + idx * 97)
        for y in range(size):
            row = field[y]
            orow = o[y]
            for x in range(size):
                row[x] += orow[x] * amp
        total_amp += amp
        amp *= 0.55
    for y in range(size):
        row = field[y]
        for x in range(size):
            row[x] = max(0.0, min(1.0, row[x] / total_amp))
    return field


def clamp_rgb(r: float, g: float, b: float) -> tuple[int, int, int]:
    return (
        max(0, min(255, int(round(r)))),
        max(0, min(255, int(round(g)))),
        max(0, min(255, int(round(b)))),
    )


def draw_wrapped(draw_fn):
    """Wrap any stroke/shape across all 9 toroidal offsets so tiles are 100% seamless."""
    for ox in (-SIZE, 0, SIZE):
        for oy in (-SIZE, 0, SIZE):
            draw_fn(ox, oy)


def make_forest_floor() -> Image.Image:
    n1 = fbm_field(101, SIZE, (4, 8, 18, 36, 72))
    n2 = fbm_field(202, SIZE, (8, 16, 32, 64))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    for y in range(SIZE):
        for x in range(SIZE):
            v = n1[y][x]
            m = n2[y][x]
            # Rich dark pine loam + mossy patches
            r = 34 + v * 28 + (1 - m) * 14
            g = 44 + v * 32 + m * 16
            b = 26 + v * 18
            px[x, y] = clamp_rgb(r, g, b)

    d = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(303)
    # Pine needle clusters & fallen cedar needles
    for _ in range(950):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        ang = rng.uniform(0, math.pi)
        ln = rng.uniform(4, 11)
        dx, dy = math.cos(ang) * ln, math.sin(ang) * ln
        col = rng.choice([
            (92, 68, 42, 165),
            (110, 82, 48, 155),
            (68, 52, 34, 175),
            (54, 72, 38, 160),
            (72, 92, 44, 150),
        ])
        draw_wrapped(lambda ox, oy: d.line([(cx + ox, cy + oy), (cx + dx + ox, cy + dy + oy)], fill=col, width=1))

    # Small twigs & pebbles
    for _ in range(55):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        ang = rng.uniform(0, math.pi * 2)
        ln = rng.uniform(9, 20)
        col = (62, 46, 32, 205) if rng.random() < 0.7 else (86, 88, 82, 180)
        w = 2 if rng.random() < 0.5 else 1
        draw_wrapped(
            lambda ox, oy: d.line(
                [(cx + ox, cy + oy), (cx + math.cos(ang) * ln + ox, cy + math.sin(ang) * ln + oy)],
                fill=col,
                width=w,
            )
        )
    return img


def make_farmland() -> Image.Image:
    n1 = fbm_field(404, SIZE, (4, 8, 16, 40, 80))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    # 8 tilled furrow rows vertically (periodic across 256px -> every 32px)
    for y in range(SIZE):
        furrow = math.sin((y / SIZE) * math.pi * 2 * 8) * 0.5 + 0.5
        furrow = furrow ** 0.75
        for x in range(SIZE):
            v = n1[y][x]
            # Blend dark tilled earth shadow and dry ochre soil ridge
            r = 68 + furrow * 34 + v * 26
            g = 56 + furrow * 26 + v * 20
            b = 34 + furrow * 14 + v * 12
            px[x, y] = clamp_rgb(r, g, b)

    d = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(505)
    # Dirt clods & dry golden straw stubble along ridges
    for _ in range(480):
        cx = rng.uniform(0, SIZE)
        row_idx = rng.randint(0, 7)
        cy = (row_idx + 0.25) * (SIZE / 8.0) + rng.uniform(-5, 5)
        if rng.random() < 0.58:
            ang = rng.uniform(-0.8, 0.8) - math.pi * 0.5
            ln = rng.uniform(4, 10)
            col = rng.choice([(158, 134, 70, 175), (176, 148, 82, 165), (124, 106, 56, 170)])
            draw_wrapped(
                lambda ox, oy: d.line(
                    [(cx + ox, cy + oy), (cx + math.cos(ang) * ln + ox, cy + math.sin(ang) * ln + oy)],
                    fill=col,
                    width=1,
                )
            )
        else:
            rad = rng.uniform(1.5, 3.5)
            col = (52, 40, 26, 150) if rng.random() < 0.6 else (106, 86, 54, 145)
            draw_wrapped(lambda ox, oy: d.ellipse([cx - rad + ox, cy - rad + oy, cx + rad + ox, cy + rad + oy], fill=col))
    return img


def make_industrial_concrete() -> Image.Image:
    n1 = fbm_field(606, SIZE, (4, 10, 24, 56, 96))
    n2 = fbm_field(707, SIZE, (6, 16, 48))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    for y in range(SIZE):
        for x in range(SIZE):
            v = n1[y][x]
            stain = n2[y][x]
            base = 64 + v * 28 - (0.35 - stain if stain < 0.35 else 0) * 32
            # Subtle warm rust tint in stained regions
            rust = max(0.0, stain - 0.66) * 28
            px[x, y] = clamp_rgb(base + rust, base + rust * 0.45, base - 2)

    d = ImageDraw.Draw(img, "RGBA")
    # Slab expansion joints (128px grid, periodic)
    for g in (0, 128):
        d.line([(g, 0), (g, SIZE)], fill=(28, 30, 34, 195), width=2)
        d.line([(g + 2, 0), (g + 2, SIZE)], fill=(125, 130, 136, 65), width=1)
        d.line([(0, g), (SIZE, g)], fill=(28, 30, 34, 195), width=2)
        d.line([(0, g + 2), (SIZE, g + 2)], fill=(125, 130, 136, 65), width=1)

    rng = random.Random(808)
    # Hairline concrete cracks & oil/aggregate pits
    for _ in range(18):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        ang = rng.uniform(0, math.pi * 2)
        pts = [(cx, cy)]
        for _ in range(5):
            ang += rng.uniform(-0.7, 0.7)
            cx += math.cos(ang) * rng.uniform(6, 14)
            cy += math.sin(ang) * rng.uniform(6, 14)
            pts.append((cx, cy))
        draw_wrapped(lambda ox, oy: d.line([(px0 + ox, py0 + oy) for px0, py0 in pts], fill=(24, 26, 30, 145), width=1))

    for _ in range(260):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        col = (44, 46, 50, 120) if rng.random() < 0.6 else (120, 124, 130, 95)
        draw_wrapped(lambda ox, oy: d.point((cx + ox, cy + oy), fill=col))
    return img


def make_marsh_mud() -> Image.Image:
    n1 = fbm_field(909, SIZE, (4, 8, 20, 44, 88))
    n2 = fbm_field(1010, SIZE, (6, 14, 32))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    for y in range(SIZE):
        for x in range(SIZE):
            v = n1[y][x]
            puddle = n2[y][x]
            if puddle < 0.37:
                # Shallow dark reflective marsh puddle
                r = 26 + v * 16
                g = 46 + v * 22
                b = 42 + v * 20
            else:
                # Wet bog soil + moss
                moss = max(0.0, v - 0.5) * 40
                r = 46 + v * 26 - moss * 0.35
                g = 50 + v * 26 + moss * 0.45
                b = 34 + v * 16
            px[x, y] = clamp_rgb(r, g, b)

    d = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(1111)
    # Damp reed tufts & sedge blades
    for _ in range(280):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        ang = rng.uniform(-math.pi * 0.85, -math.pi * 0.15)
        ln = rng.uniform(5, 13)
        col = rng.choice([(68, 92, 46, 175), (82, 102, 52, 165), (52, 74, 38, 175)])
        draw_wrapped(
            lambda ox, oy: d.line(
                [(cx + ox, cy + oy), (cx + math.cos(ang) * ln + ox, cy + math.sin(ang) * ln + oy)],
                fill=col,
                width=1,
            )
        )
    return img


def make_dirt_road() -> Image.Image:
    n1 = fbm_field(1212, SIZE, (4, 10, 24, 52, 96))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    for y in range(SIZE):
        for x in range(SIZE):
            v = n1[y][x]
            r = 96 + v * 36
            g = 78 + v * 30
            b = 54 + v * 22
            px[x, y] = clamp_rgb(r, g, b)

    d = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(1313)
    for _ in range(520):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        rad = rng.uniform(1.0, 3.0)
        col = rng.choice([
            (70, 56, 38, 145),
            (138, 118, 88, 145),
            (118, 114, 104, 150),
            (84, 72, 56, 140),
        ])
        draw_wrapped(lambda ox, oy: d.ellipse([cx - rad + ox, cy - rad + oy, cx + rad + ox, cy + rad + oy], fill=col))
    return img


def make_water() -> Image.Image:
    n1 = fbm_field(1414, SIZE, (4, 8, 16, 32, 64))
    n2 = fbm_field(1515, SIZE, (6, 14, 28, 56))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    for y in range(SIZE):
        wave = math.sin((y / SIZE) * math.pi * 2 * 6) * 0.08
        for x in range(SIZE):
            v = n1[y][x]
            w = n2[y][x] + wave
            r = 22 + v * 14 + max(0.0, w - 0.65) * 38
            g = 56 + v * 24 + max(0.0, w - 0.65) * 45
            b = 70 + v * 26 + max(0.0, w - 0.65) * 42
            px[x, y] = clamp_rgb(r, g, b)

    d = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(1616)
    # Soft water shimmer ripples
    for _ in range(95):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        ln = rng.uniform(10, 26)
        ang = rng.uniform(-0.22, 0.22)
        col = (145, 206, 222, rng.randint(42, 85))
        draw_wrapped(
            lambda ox, oy: d.line(
                [(cx + ox, cy + oy), (cx + math.cos(ang) * ln + ox, cy + math.sin(ang) * ln + oy)],
                fill=col,
                width=rng.randint(1, 2),
            )
        )
    return img


def make_bridge_wood() -> Image.Image:
    n1 = fbm_field(1717, SIZE, (4, 12, 32, 64))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    rng = random.Random(1818)
    # 8 horizontal timber planks (each 32px tall) or vertical for bridges
    plank_offsets = [rng.uniform(-10, 10) for _ in range(8)]
    for y in range(SIZE):
        plank_idx = y // 32
        local_y = y % 32
        p_tone = plank_offsets[plank_idx]
        for x in range(SIZE):
            grain = math.sin((y * 0.45) + n1[y][x] * 7.5) * 8 + (n1[y][x] - 0.5) * 18
            seam = -34 if local_y <= 1 or local_y >= 30 else (10 if local_y == 3 else 0)
            r = 104 + p_tone + grain + seam
            g = 78 + p_tone * 0.8 + grain * 0.8 + seam
            b = 52 + p_tone * 0.5 + grain * 0.6 + seam * 0.8
            px[x, y] = clamp_rgb(r, g, b)

    d = ImageDraw.Draw(img, "RGBA")
    # Plank vertical butt joints + iron nail heads
    for p_idx in range(8):
        py = p_idx * 32
        jx = (p_idx * 97 + 40) % SIZE
        d.line([(jx, py), (jx, py + 31)], fill=(38, 28, 18, 200), width=2)
        for nx in ((jx + 8) % SIZE, (jx + 128) % SIZE):
            for ny in (py + 7, py + 24):
                d.ellipse([nx - 2, ny - 2, nx + 2, ny + 2], fill=(42, 44, 48, 210))
    return img


def make_gravel_ballast() -> Image.Image:
    n1 = fbm_field(1919, SIZE, (6, 16, 40, 88))
    img = Image.new("RGB", (SIZE, SIZE))
    px = img.load()
    for y in range(SIZE):
        for x in range(SIZE):
            v = n1[y][x]
            g = 62 + v * 38
            px[x, y] = clamp_rgb(g + 3, g, g - 3)

    d = ImageDraw.Draw(img, "RGBA")
    rng = random.Random(2020)
    for _ in range(850):
        cx = rng.uniform(0, SIZE)
        cy = rng.uniform(0, SIZE)
        r = rng.uniform(1.5, 4.2)
        ang = rng.uniform(0, math.pi * 2)
        pts = [
            (cx + math.cos(ang + k * 1.25) * r * rng.uniform(0.7, 1.1),
             cy + math.sin(ang + k * 1.25) * r * rng.uniform(0.7, 1.1))
            for k in range(5)
        ]
        shade = rng.randint(52, 128)
        col = (shade + 3, shade, shade - 3, 210)
        draw_wrapped(lambda ox, oy: d.polygon([(px0 + ox, py0 + oy) for px0, py0 in pts], fill=col))
    return img


def make_boulder_sprite() -> Image.Image:
    ss = 4
    w = 96 * ss
    img = Image.new("RGBA", (w, w), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    ink = (20, 23, 26, 255)
    # Jagged multi-faceted boulder silhouette
    outer = [
        (74, 150), (122, 68), (218, 50), (308, 92), (344, 182),
        (322, 276), (236, 336), (132, 326), (62, 252),
    ]
    d.polygon(outer, fill=(92, 98, 106, 255))
    # Sunlit upper-left bevel planes
    d.polygon([(122, 68), (218, 50), (236, 158), (156, 176), (74, 150)], fill=(134, 140, 148, 255))
    d.polygon([(74, 150), (156, 176), (132, 266), (62, 252)], fill=(112, 118, 126, 255))
    # Dark shaded lower-right facet
    d.polygon([(236, 158), (308, 92), (344, 182), (322, 276), (236, 336), (168, 248)], fill=(66, 72, 80, 255))
    # Mossy patch in upper crevice
    d.polygon([(112, 108), (162, 94), (174, 134), (126, 144)], fill=(74, 96, 56, 220))
    # Internal comic ink ridge cracks
    d.line([(122, 68), (156, 176), (236, 158), (308, 92)], fill=ink, width=8)
    d.line([(156, 176), (132, 326)], fill=ink, width=8)
    d.line([(236, 158), (236, 336)], fill=ink, width=7)
    # Crisp closed outline
    d.line(outer + [outer[0]], fill=ink, width=12, joint="curve")

    down = img.resize((96 * 2, 96 * 2), Image.Resampling.LANCZOS)
    bbox = down.getbbox()
    cropped = down.crop(bbox)
    return cropped.resize((96, 96), Image.Resampling.LANCZOS)


def make_silo_sprite() -> Image.Image:
    ss = 4
    w = 128 * ss
    img = Image.new("RGBA", (w, w), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    ink = (20, 23, 26, 255)
    cx, cy, r = w // 2, w // 2, 228
    # Conical galvanized steel grain silo roof seen top-down
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=(142, 150, 158, 255), outline=ink, width=14)
    # Directional top-left sunlight wedge & lower-right shade
    d.pieslice([cx - r + 7, cy - r + 7, cx + r - 7, cy + r - 7], 150, 315, fill=(176, 184, 192, 255))
    d.pieslice([cx - r + 7, cy - r + 7, cx + r - 7, cy + r - 7], 340, 125, fill=(104, 112, 122, 255))
    # Weather/rust streaks
    d.pieslice([cx - r + 14, cy - r + 14, cx + r - 14, cy + r - 14], 45, 78, fill=(122, 96, 72, 145))
    # Radial roof seam ribs (12 segments)
    for k in range(12):
        a = (k / 12) * math.pi * 2
        x2 = cx + math.cos(a) * (r - 6)
        y2 = cy + math.sin(a) * (r - 6)
        d.line([(cx, cy), (x2, y2)], fill=(56, 62, 68, 220), width=5)
    # Inner concentric structural ring
    ir = int(r * 0.56)
    d.ellipse([cx - ir, cy - ir, cx + ir, cy + ir], outline=(48, 54, 60, 190), width=6)
    # Inspection hatch
    d.rounded_rectangle([cx + 68, cy - 38, cx + 128, cy + 22], radius=8, fill=(92, 98, 108, 255), outline=ink, width=7)
    # Central ventilator cap
    vr = 48
    d.ellipse([cx - vr, cy - vr, cx + vr, cy + vr], fill=(192, 198, 206, 255), outline=ink, width=10)
    d.ellipse([cx - 20, cy - 20, cx + 20, cy + 20], fill=(84, 90, 98, 255), outline=ink, width=6)

    down = img.resize((128 * 2, 128 * 2), Image.Resampling.LANCZOS)
    bbox = down.getbbox()
    cropped = down.crop(bbox)
    return cropped.resize((128, 128), Image.Resampling.LANCZOS)


def main():
    os.makedirs(TILE_DIR, exist_ok=True)
    os.makedirs(SPRITE_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(SHEET_PATH), exist_ok=True)

    tiles = [
        ("forest_floor.png", make_forest_floor()),
        ("farmland.png", make_farmland()),
        ("industrial_concrete.png", make_industrial_concrete()),
        ("marsh_mud.png", make_marsh_mud()),
        ("dirt_road.png", make_dirt_road()),
        ("water.png", make_water()),
        ("bridge_wood.png", make_bridge_wood()),
        ("gravel_ballast.png", make_gravel_ballast()),
    ]
    for name, img in tiles:
        p = os.path.join(TILE_DIR, name)
        img.save(p, "PNG")
        print(f"Saved tile {p} ({img.size})")

    boulder = make_boulder_sprite()
    boulder.save(os.path.join(SPRITE_DIR, "prop_boulder.png"), "PNG")
    silo = make_silo_sprite()
    silo.save(os.path.join(SPRITE_DIR, "prop_silo.png"), "PNG")
    print("Saved prop_boulder.png & prop_silo.png")

    # Contact sheet: 2x2 tiled preview of every texture to inspect seamlessness + props
    cw, ch = 220, 240
    cols = 5
    items = tiles + [("prop_boulder.png", boulder), ("prop_silo.png", silo)]
    rows = math.ceil(len(items) / cols)
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (24, 28, 34, 255))
    sd = ImageDraw.Draw(sheet)
    for idx, (name, im) in enumerate(items):
        cx = (idx % cols) * cw
        cy = (idx // cols) * ch
        if name.startswith("prop_"):
            sd.rectangle([cx + 10, cy + 10, cx + 210, cy + 210], fill=(48, 56, 44, 255))
            prev = im.resize((160, 160), Image.Resampling.LANCZOS)
            sheet.paste(prev, (cx + 30, cy + 30), prev)
        else:
            # 2x2 tiled seamless check shrunk to 200x200
            tiled = Image.new("RGB", (SIZE * 2, SIZE * 2))
            tiled.paste(im, (0, 0))
            tiled.paste(im, (SIZE, 0))
            tiled.paste(im, (0, SIZE))
            tiled.paste(im, (SIZE, SIZE))
            prev = tiled.resize((200, 200), Image.Resampling.LANCZOS)
            sheet.paste(prev, (cx + 10, cy + 10))
        sd.text((cx + 12, cy + 216), name, fill=(235, 240, 245, 255))
    sheet.save(SHEET_PATH, "PNG")
    print(f"Saved terrain contact sheet: {SHEET_PATH}")


if __name__ == "__main__":
    main()
