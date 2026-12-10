#!/usr/bin/env python3
"""Process AI-generated terrain textures into seamless 256x256 tiles and key prop_silo."""
import glob
import math
import os
from collections import deque
from PIL import Image, ImageChops, ImageDraw, ImageEnhance

ARTIFACT_DIR = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567"
TILE_DIR = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/tiles"
SPRITE_DIR = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/sprites"
SHEET_PATH = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567/scratch/ai_terrain_sheet.png"

AI_TILES = [
    ("tile_forest_floor_02_1796868437004.jpg", "forest_floor.png", 0.90, 0.92),
    ("tile_farmland_ground_1796868416564.jpg", "farmland.png", 0.88, 0.88),
    ("tile_marsh_mud_1796868416037.jpg", "marsh_mud.png", 0.92, 0.94),
    ("tile_water_texture_1796868418519.jpg", "water.png", 0.92, 0.95),
    ("tile_dirt_road_1796868474867.jpg", "dirt_road.png", 0.90, 0.92),
]


def make_seamless_tile(src_path: str, brightness: float, contrast: float) -> Image.Image:
    im = Image.open(src_path).convert("RGB")
    side = min(im.width, im.height)
    left = (im.width - side) // 2
    top = (im.height - side) // 2
    sq = im.crop((left, top, left + side, top + side)).resize((512, 512), Image.Resampling.LANCZOS)

    # Toroidal half-shift crossfade: keeps original center crisp while wrapping edges 100% seamlessly
    half = 256
    shifted = ImageChops.offset(sq, half, half)

    # Smooth diamond/cosine weight mask: 255 at center -> 0 at edges
    mask = Image.new("L", (512, 512), 0)
    mpx = mask.load()
    for y in range(512):
        dy = abs(y - half) / half  # 0 at center, 1 at border
        wy = 0.5 * (1.0 + math.cos(math.pi * dy))
        for x in range(512):
            dx = abs(x - half) / half
            wx = 0.5 * (1.0 + math.cos(math.pi * dx))
            w = wx * wy
            mpx[x, y] = max(0, min(255, int(round(w * 255))))

    # Composite original centered over half-shifted wrap
    blended = Image.composite(sq, shifted, mask)
    blended = ImageEnhance.Brightness(blended).enhance(brightness)
    blended = ImageEnhance.Contrast(blended).enhance(contrast)
    return blended.resize((256, 256), Image.Resampling.LANCZOS)


def derive_auxiliary_tiles():
    # 1. industrial_concrete.png derived from genuine AI-painted asphalt.png
    asphalt = Image.open(os.path.join(TILE_DIR, "asphalt.png")).convert("RGB")
    concrete = ImageEnhance.Brightness(asphalt).enhance(1.22)
    concrete = ImageEnhance.Color(concrete).enhance(0.85)
    cd = ImageDraw.Draw(concrete, "RGBA")
    for g in (0, 128):
        cd.line([(g, 0), (g, 256)], fill=(20, 22, 26, 145), width=2)
        cd.line([(g + 2, 0), (g + 2, 256)], fill=(170, 174, 180, 42), width=1)
        cd.line([(0, g), (256, g)], fill=(20, 22, 26, 145), width=2)
        cd.line([(0, g + 2), (256, g + 2)], fill=(170, 174, 180, 42), width=1)
    concrete.save(os.path.join(TILE_DIR, "industrial_concrete.png"), "PNG")

    # 2. bridge_wood.png derived from genuine AI-painted wood_floor.png (rotated 90 deg for bridge span)
    wood = Image.open(os.path.join(TILE_DIR, "wood_floor.png")).convert("RGB").rotate(90, expand=False)
    wood = ImageEnhance.Brightness(wood).enhance(0.95)
    wood.save(os.path.join(TILE_DIR, "bridge_wood.png"), "PNG")

    # 3. gravel_ballast.png derived from AI-painted dirt_road.png + asphalt.png blend
    dirt = Image.open(os.path.join(TILE_DIR, "dirt_road.png")).convert("RGB")
    ballast = Image.blend(asphalt, ImageEnhance.Color(dirt).enhance(0.35), 0.55)
    ballast = ImageEnhance.Contrast(ImageEnhance.Brightness(ballast).enhance(0.88)).enhance(1.18)
    ballast.save(os.path.join(TILE_DIR, "gravel_ballast.png"), "PNG")


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    return r > 155 and b > 140 and g < 115 and (r - g) > 45 and (b - g) > 40


def process_silo():
    raw_matches = sorted(glob.glob(os.path.join(ARTIFACT_DIR, "prop_silo_*.jpg")))
    if not raw_matches:
        raise FileNotFoundError("Missing prop_silo raw image")
    rgba = Image.open(raw_matches[-1]).convert("RGBA")
    w, h = rgba.size
    px = rgba.load()
    bg = [[False] * w for _ in range(h)]
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_magenta_bg(r, g, b):
                bg[y][x] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not bg[y][x]:
                r, g, b, _ = px[x, y]
                if is_magenta_bg(r, g, b):
                    bg[y][x] = True
                    q.append((x, y))
    while q:
        cx, cy = q.popleft()
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not bg[ny][nx]:
                r, g, b, _ = px[nx, ny]
                if is_magenta_bg(r, g, b) or (r > 130 and b > 120 and g < 95 and abs(r - b) < 60):
                    bg[ny][nx] = True
                    q.append((nx, ny))
    for y in range(h):
        for x in range(w):
            r, g, b, _ = px[x, y]
            if bg[y][x] or (r > 175 and b > 165 and g < 95 and (r - g) > 75 and (b - g) > 65):
                px[x, y] = (0, 0, 0, 0)
    for _ in range(2):
        for y in range(h):
            for x in range(w):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                adj_trans = any(
                    0 <= nx < w and 0 <= ny < h and px[nx, ny][3] == 0
                    for nx, ny in ((x - 1, y), (x + 1, y), (x, y - 1), (x, y + 1))
                )
                if adj_trans and r > 115 and b > 105 and g < min(r, b) - 20:
                    px[x, y] = (0, 0, 0, 0)
                elif r > 120 and b > 110 and g < min(r, b) - 25:
                    avg = int((r * 0.3 + g * 0.5 + b * 0.2) * 0.7)
                    px[x, y] = (avg, avg, avg, a)

    bbox = rgba.getbbox()
    cropped = rgba.crop(bbox) if bbox else rgba
    final = cropped.resize((128, 128), Image.Resampling.LANCZOS)
    out = os.path.join(SPRITE_DIR, "prop_silo.png")
    final.save(out, "PNG")
    print(f"Saved {out} ({final.size})")


def main():
    os.makedirs(TILE_DIR, exist_ok=True)
    os.makedirs(SPRITE_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(SHEET_PATH), exist_ok=True)

    # Remove old boulder prop
    old_boulder = os.path.join(SPRITE_DIR, "prop_boulder.png")
    if os.path.exists(old_boulder):
        os.remove(old_boulder)
        print("Removed old prop_boulder.png")

    for src_name, dst_name, br, ct in AI_TILES:
        src_path = os.path.join(ARTIFACT_DIR, src_name)
        out_tile = make_seamless_tile(src_path, br, ct)
        dst_path = os.path.join(TILE_DIR, dst_name)
        out_tile.save(dst_path, "PNG")
        print(f"Saved seamless tile {dst_path} ({out_tile.size})")

    derive_auxiliary_tiles()
    process_silo()

    # Build 2x2 tiled inspection sheet across ALL 11 tiles + prop_silo
    tile_names = [
        "grass.png",
        "asphalt.png",
        "wood_floor.png",
        "clinic_floor.png",
        "forest_floor.png",
        "farmland.png",
        "marsh_mud.png",
        "water.png",
        "dirt_road.png",
        "industrial_concrete.png",
        "bridge_wood.png",
        "gravel_ballast.png",
    ]
    cw, ch = 220, 240
    cols = 4
    rows = math.ceil((len(tile_names) + 1) / cols)
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (20, 24, 28, 255))
    sd = ImageDraw.Draw(sheet)
    for idx, tname in enumerate(tile_names):
        im = Image.open(os.path.join(TILE_DIR, tname)).convert("RGB")
        tiled = Image.new("RGB", (512, 512))
        tiled.paste(im, (0, 0))
        tiled.paste(im, (256, 0))
        tiled.paste(im, (0, 256))
        tiled.paste(im, (256, 256))
        prev = tiled.resize((200, 200), Image.Resampling.LANCZOS)
        cx = (idx % cols) * cw
        cy = (idx // cols) * ch
        sheet.paste(prev, (cx + 10, cy + 10))
        sd.text((cx + 12, cy + 216), f"2x2 {tname}", fill=(235, 240, 245, 255))

    silo = Image.open(os.path.join(SPRITE_DIR, "prop_silo.png")).convert("RGBA")
    idx = len(tile_names)
    cx = (idx % cols) * cw
    cy = (idx // cols) * ch
    sd.rectangle([cx + 10, cy + 10, cx + 210, cy + 210], fill=(44, 52, 40, 255))
    prev_silo = silo.resize((164, 164), Image.Resampling.LANCZOS)
    sheet.paste(prev_silo, (cx + 28, cy + 28), prev_silo)
    sd.text((cx + 12, cy + 216), "prop_silo.png", fill=(235, 240, 245, 255))

    sheet.save(SHEET_PATH, "PNG")
    print(f"Saved AI terrain contact sheet: {SHEET_PATH}")


if __name__ == "__main__":
    main()
