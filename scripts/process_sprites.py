import glob
import math
import os
import random
from collections import deque
from PIL import Image, ImageChops, ImageDraw, ImageEnhance, ImageFilter

RAW_DIR = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567"
OUT_TILES = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/tiles"
OUT_SPRITES = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/sprites"
CONTACT_SHEET = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567/scratch/sprite_contact_sheet.png"

os.makedirs(OUT_TILES, exist_ok=True)
os.makedirs(OUT_SPRITES, exist_ok=True)
os.makedirs(os.path.dirname(CONTACT_SHEET), exist_ok=True)

# Optional per-sprite rotations (degrees CCW) if inspection reveals misorientation
ROTATIONS = {
    "survivor_melee": 0,
    "survivor_gun": 0,
    "zombie_walker": 0,
    "zombie_plague": 0,
    "zombie_feral": 0,
    "vehicle_sedan": 0,
    "crate_loot": 0,
}


def find_raw(prefix: str) -> str:
    matches = sorted(glob.glob(os.path.join(RAW_DIR, f"{prefix}_*.jpg")))
    if not matches:
        matches = sorted(glob.glob(os.path.join(RAW_DIR, f"{prefix}_*.png")))
    if not matches:
        raise FileNotFoundError(f"Missing raw asset matching {prefix}_*")
    return matches[-1]


def make_seamless_tile(img: Image.Image, size: int = 256) -> Image.Image:
    w, h = img.size
    side = min(w, h)
    left = (w - side) // 2
    top = (h - side) // 2
    sq = img.crop((left, top, left + side, top + side)).convert("RGBA")
    sq = sq.resize((size, size), Image.Resampling.LANCZOS)

    # Subtle cross-fade wrap at edges so tiling has zero hard seams
    half = size // 2
    shifted = ImageChops.offset(sq, half, half)
    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    margin = 22
    mdraw.rectangle((margin, margin, size - margin, size - margin), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=14))
    blended = Image.composite(sq, shifted, mask)
    return blended.convert("RGB")


def remove_magenta_bg(img: Image.Image) -> Image.Image:
    rgba = img.convert("RGBA")
    w, h = rgba.size
    px = rgba.load()

    corners = [px[2, 2], px[w - 3, 2], px[2, h - 3], px[w - 3, h - 3]]
    bg_r = sum(c[0] for c in corners) / 4.0
    bg_g = sum(c[1] for c in corners) / 4.0
    bg_b = sum(c[2] for c in corners) / 4.0

    def is_bg(r: int, g: int, b: int) -> bool:
        dist = math.sqrt((r - bg_r) ** 2 + (g - bg_g) ** 2 + (b - bg_b) ** 2)
        if dist < 96:
            return True
        # Strong magenta dominance
        if r > 130 and b > 130 and g < min(r, b) - 34:
            return True
        return False

    visited = [[False] * h for _ in range(w)]
    q = deque()

    for x in range(w):
        for y in (0, h - 1):
            r, g, b, _ = px[x, y]
            if is_bg(r, g, b):
                visited[x][y] = True
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if not visited[x][y]:
                r, g, b, _ = px[x, y]
                if is_bg(r, g, b):
                    visited[x][y] = True
                    q.append((x, y))

    while q:
        cx, cy = q.popleft()
        px[cx, cy] = (0, 0, 0, 0)
        for nx, ny in ((cx - 1, cy), (cx + 1, cy), (cx, cy - 1), (cx, cy + 1)):
            if 0 <= nx < w and 0 <= ny < h and not visited[nx][ny]:
                r, g, b, _ = px[nx, ny]
                if is_bg(r, g, b):
                    visited[nx][ny] = True
                    q.append((nx, ny))

    # Also clear isolated bright magenta pockets (e.g. between arms/brackets)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r > 155 and b > 155 and g < min(r, b) - 48:
                px[x, y] = (0, 0, 0, 0)

    # 2-pass edge defringe to eliminate pink halo
    for _ in range(2):
        to_update = []
        for y in range(1, h - 1):
            for x in range(1, w - 1):
                r, g, b, a = px[x, y]
                if a == 0:
                    continue
                touches_trans = (
                    px[x - 1, y][3] == 0
                    or px[x + 1, y][3] == 0
                    or px[x, y - 1][3] == 0
                    or px[x, y + 1][3] == 0
                )
                if touches_trans and r > g + 20 and b > g + 20:
                    # Neutralize magenta spill toward dark/greenish edge tone
                    spill = min(r - g, b - g)
                    nr = max(0, int(r - spill * 0.85))
                    nb = max(0, int(b - spill * 0.85))
                    na = max(0, min(255, int(a * 0.65)))
                    if spill > 70:
                        na = 0
                    to_update.append((x, y, (nr, g, nb, na)))
        for x, y, col in to_update:
            px[x, y] = col

    return rgba


def auto_crop_and_resize(img: Image.Image, max_w: int, max_h: int, pad: int = 4) -> Image.Image:
    bbox = img.getbbox()
    if bbox:
        l, t, r, b = bbox
        l = max(0, l - pad)
        t = max(0, t - pad)
        r = min(img.width, r + pad)
        b = min(img.height, b + pad)
        img = img.crop((l, t, r, b))
    scale = min(max_w / max(1, img.width), max_h / max(1, img.height))
    nw = max(1, int(round(img.width * scale)))
    nh = max(1, int(round(img.height * scale)))
    return img.resize((nw, nh), Image.Resampling.LANCZOS)


def recolor_rgba(img: Image.Image, r_mult: float, g_mult: float, b_mult: float, sat: float = 1.0) -> Image.Image:
    alpha = img.split()[3]
    rgb = img.convert("RGB")
    if sat != 1.0:
        rgb = ImageEnhance.Color(rgb).enhance(sat)
    px = rgb.load()
    for y in range(rgb.height):
        for x in range(rgb.width):
            r, g, b = px[x, y]
            px[x, y] = (
                min(255, max(0, int(r * r_mult))),
                min(255, max(0, int(g * g_mult))),
                min(255, max(0, int(b * b_mult))),
            )
    out = rgb.convert("RGBA")
    out.putalpha(alpha)
    return out


def synthesize_vehicles(sedan: Image.Image) -> None:
    w, h = sedan.size

    # 1. Police Cruiser: dark navy body + white cabin roof/doors + red/blue lightbar
    cruiser = recolor_rgba(sedan, 0.58, 0.72, 1.15, sat=0.55)
    cpx = cruiser.load()
    for y in range(h):
        for x in range(w):
            r, g, b, a = cpx[x, y]
            if a == 0:
                continue
            # White doors & roof center strip
            if 0.28 * w <= x <= 0.64 * w and 0.14 * h <= y <= 0.86 * h:
                lum = int(0.3 * r + 0.59 * g + 0.11 * b)
                if lum > 45:
                    wh = min(230, lum + 105)
                    cpx[x, y] = (wh - 8, wh - 6, wh, a)
    draw = ImageDraw.Draw(cruiser)
    bar_x1, bar_x2 = int(w * 0.45), int(w * 0.52)
    bar_y1, bar_y2 = int(h * 0.22), int(h * 0.78)
    mid_y = (bar_y1 + bar_y2) // 2
    draw.rectangle((bar_x1 - 1, bar_y1 - 1, bar_x2 + 1, bar_y2 + 1), fill=(18, 22, 28, 255))
    draw.rectangle((bar_x1, bar_y1, bar_x2, mid_y - 2), fill=(210, 42, 42, 255))
    draw.rectangle((bar_x1, mid_y - 2, bar_x2, mid_y + 2), fill=(225, 232, 240, 255))
    draw.rectangle((bar_x1, mid_y + 2, bar_x2, bar_y2), fill=(48, 108, 220, 255))
    cruiser.save(os.path.join(OUT_SPRITES, "vehicle_cruiser.png"))

    # 2. Pickup Truck: steel blue-grey paint + open rusted truck bed on left (rear 42%)
    pickup = recolor_rgba(sedan, 0.76, 0.96, 1.24, sat=0.45)
    pdraw = ImageDraw.Draw(pickup)
    bed_x1, bed_x2 = int(w * 0.08), int(w * 0.46)
    bed_y1, bed_y2 = int(h * 0.16), int(h * 0.84)
    # Dark open bed interior with subtle steel ribs
    pdraw.rectangle((bed_x1, bed_y1, bed_x2, bed_y2), fill=(36, 40, 44, 255), outline=(88, 98, 108, 255), width=2)
    for ry in range(bed_y1 + 5, bed_y2 - 4, 6):
        pdraw.line((bed_x1 + 3, ry, bed_x2 - 3, ry), fill=(54, 58, 62, 255), width=2)
    # Subtle rust patches in bed
    pdraw.ellipse((bed_x1 + 8, bed_y1 + 7, bed_x1 + 22, bed_y1 + 19), fill=(92, 52, 36, 200))
    pickup.save(os.path.join(OUT_SPRITES, "vehicle_pickup.png"))

    # 3. Cargo Van: olive-grey body + long flat ribbed cargo roof over rear 68%
    van = recolor_rgba(sedan, 0.86, 0.96, 0.82, sat=0.35)
    vdraw = ImageDraw.Draw(van)
    rx1, rx2 = int(w * 0.07), int(w * 0.68)
    ry1, ry2 = int(h * 0.13), int(h * 0.87)
    vdraw.rounded_rectangle((rx1, ry1, rx2, ry2), radius=5, fill=(96, 104, 92, 255), outline=(28, 32, 28, 255), width=2)
    for rx in range(rx1 + 8, rx2 - 6, 10):
        vdraw.line((rx, ry1 + 4, rx, ry2 - 4), fill=(76, 84, 74, 255), width=2)
    vdraw.rectangle((rx1 + 16, ry1 + 10, rx1 + 38, ry2 - 10), outline=(66, 72, 64, 255), width=1)
    van.save(os.path.join(OUT_SPRITES, "vehicle_van.png"))


def synthesize_freaks(walker: Image.Image) -> None:
    w, h = walker.size

    # 1. Screamer: eerie pale ash-grey + armless with natural rounded shoulder contour
    screamer = recolor_rgba(walker, 1.05, 1.08, 1.12, sat=0.16)
    spx = screamer.load()
    cx_head, cy_head = w * 0.54, h * 0.50
    for y in range(h):
        for x in range(w):
            # Keep head/torso core, smoothly trim outstretched arms past shoulder curve
            if x > int(w * 0.54):
                dx = (x - cx_head) / (w * 0.14)
                dy = (y - cy_head) / (h * 0.16)
                if dx * dx + dy * dy > 1.0:
                    spx[x, y] = (0, 0, 0, 0)
    # Dark screaming mouth cavity near front of head
    sdraw = ImageDraw.Draw(screamer)
    sdraw.ellipse((int(w * 0.56), int(h * 0.45), int(w * 0.65), int(h * 0.55)), fill=(28, 12, 16, 255))
    screamer = auto_crop_and_resize(screamer, 92, 92)
    screamer.save(os.path.join(OUT_SPRITES, "zombie_screamer.png"))

    # 2. Bloater: swollen distended torso + sickly olive tones + glowing yellow-green toxic pustules
    bloater_base = walker.resize((int(w * 1.06), int(h * 1.28)), Image.Resampling.LANCZOS)
    bloater = recolor_rgba(bloater_base, 0.92, 1.16, 0.56, sat=0.85)
    bw, bh = bloater.size
    bdraw = ImageDraw.Draw(bloater)
    pustules = [
        (0.38, 0.42, 7),
        (0.46, 0.58, 8),
        (0.33, 0.57, 6),
        (0.51, 0.38, 5),
        (0.42, 0.49, 6),
    ]
    for px_f, py_f, rad in pustules:
        cx, cy = int(bw * px_f), int(bh * py_f)
        bdraw.ellipse((cx - rad - 1, cy - rad - 1, cx + rad + 1, cy + rad + 1), fill=(42, 58, 22, 235))
        bdraw.ellipse((cx - rad, cy - rad, cx + rad, cy + rad), fill=(156, 224, 54, 245))
        bdraw.ellipse((cx - rad // 2, cy - rad // 2, cx + rad // 3, cy + rad // 3), fill=(218, 250, 125, 255))
    bloater = auto_crop_and_resize(bloater, 96, 96)
    bloater.save(os.path.join(OUT_SPRITES, "zombie_bloater.png"))


def synthesize_supply_locker(crate: Image.Image) -> None:
    # Olive-drab heavy steel supply locker derived from crate texture
    locker = recolor_rgba(crate, 0.66, 0.84, 0.62, sat=0.55)
    w, h = locker.size
    draw = ImageDraw.Draw(locker)
    # Recessed steel hatch & brass latches
    draw.rectangle((4, 4, w - 5, h - 5), outline=(28, 40, 30, 255), width=2)
    draw.line((w // 2, 5, w // 2, h - 6), fill=(32, 44, 34, 220), width=2)
    for lx in (int(w * 0.25), int(w * 0.75)):
        draw.rectangle((lx - 4, h - 8, lx + 4, h - 3), fill=(196, 162, 72, 255), outline=(45, 36, 16, 255))
    # Subtle pale sage medical/supply stencil mark
    cx, cy = w // 2, h // 2
    draw.rectangle((cx - 8, cy - 2, cx + 8, cy + 2), fill=(140, 212, 165, 210))
    draw.rectangle((cx - 2, cy - 8, cx + 2, cy + 8), fill=(140, 212, 165, 210))
    locker.save(os.path.join(OUT_SPRITES, "supply_locker.png"))


def synthesize_foliage(grass_tile: Image.Image, size: int, lobes: int, seed: int, dark_mult: float) -> Image.Image:
    rng = random.Random(seed)
    tex = grass_tile.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    tex = recolor_rgba(tex, 0.75 * dark_mult, 1.05 * dark_mult, 0.72 * dark_mult, sat=1.15)

    # Create jagged multi-lobed leaf cluster alpha mask
    mask = Image.new("L", (size, size), 0)
    mdraw = ImageDraw.Draw(mask)
    cx, cy = size * 0.5, size * 0.5
    base_r = size * 0.30

    for i in range(lobes):
        ang = (i / lobes) * math.PI * 2 if hasattr(math, "PI") else (i / lobes) * math.pi * 2
        dist_r = base_r * rng.uniform(0.45, 0.78)
        lx = cx + math.cos(ang) * dist_r
        ly = cy + math.sin(ang) * dist_r
        lr = base_r * rng.uniform(0.55, 0.82)
        mdraw.ellipse((lx - lr, ly - lr, lx + lr, ly + lr), fill=255)
    mdraw.ellipse((cx - base_r * 0.85, cy - base_r * 0.85, cx + base_r * 0.85, cy + base_r * 0.85), fill=255)

    # Roughen perimeter with small leaf tufts
    for _ in range(lobes * 9):
        ang = rng.uniform(0, math.pi * 2)
        rr = rng.uniform(base_r * 0.65, base_r * 1.25)
        lx = cx + math.cos(ang) * rr
        ly = cy + math.sin(ang) * rr
        lr = rng.uniform(4, 9)
        mdraw.ellipse((lx - lr, ly - lr, lx + lr, ly + lr), fill=255)

    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(tex, (0, 0), mask)

    # Paint crisp dark outline & subtle upper crown highlight clusters
    edge = mask.filter(ImageFilter.FIND_EDGES)
    epx = edge.load()
    opx = out.load()
    for y in range(size):
        for x in range(size):
            if epx[x, y] > 40 and opx[x, y][3] > 0:
                r, g, b, a = opx[x, y]
                opx[x, y] = (max(0, int(r * 0.42)), max(0, int(g * 0.45)), max(0, int(b * 0.42)), a)

    # Add upper-left sunlit leaf clusters inside crown
    hi = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    hdraw = ImageDraw.Draw(hi)
    for _ in range(lobes * 3):
        ang = rng.uniform(0, math.pi * 2)
        rr = rng.uniform(0, base_r * 0.75)
        lx = cx - 4 + math.cos(ang) * rr
        ly = cy - 4 + math.sin(ang) * rr
        lr = rng.uniform(6, 13)
        hdraw.ellipse((lx - lr, ly - lr, lx + lr, ly + lr), fill=(72, 114, 62, 65))
    hi = hi.filter(ImageFilter.GaussianBlur(radius=1.5))
    out = Image.alpha_composite(out, hi)
    # Clip cleanly back to mask
    final = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    final.paste(out, (0, 0), mask)
    return auto_crop_and_resize(final, size, size, pad=2)


def synthesize_plague_heart(size: int = 144) -> Image.Image:
    rng = random.Random(42)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = size // 2, size // 2

    # Gnarled creeping visceral tendrils radiating outward
    for i in range(12):
        ang = (i / 12.0) * math.pi * 2 + rng.uniform(-0.18, 0.18)
        pts = [(cx, cy)]
        cur_x, cur_y = float(cx), float(cy)
        for seg in range(1, 5):
            ang += rng.uniform(-0.35, 0.35)
            step = rng.uniform(9, 14)
            cur_x += math.cos(ang) * step
            cur_y += math.sin(ang) * step
            pts.append((int(cur_x), int(cur_y)))
        for k in range(len(pts) - 1):
            thick = max(2, 9 - k * 2)
            draw.line((pts[k], pts[k + 1]), fill=(68, 12, 22, 235), width=thick + 2)
            draw.line((pts[k], pts[k + 1]), fill=(138, 22, 40, 240), width=thick)

    # Main multi-lobed organic flesh mass
    for i in range(7):
        ang = (i / 7.0) * math.pi * 2
        lx = cx + math.cos(ang) * 18
        ly = cy + math.sin(ang) * 18
        lr = rng.uniform(18, 24)
        draw.ellipse((lx - lr - 2, ly - lr - 2, lx + lr + 2, ly + lr + 2), fill=(52, 8, 16, 255))
        draw.ellipse((lx - lr, ly - lr, lx + lr, ly + lr), fill=(122, 18, 36, 255))

    # Inner pulsing crimson chambers & painterly mottled flesh texture
    draw.ellipse((cx - 26, cy - 26, cx + 26, cy + 26), fill=(138, 22, 42, 255), outline=(54, 8, 16, 255), width=2)
    for _ in range(36):
        vx = cx + rng.randint(-28, 28)
        vy = cy + rng.randint(-28, 28)
        vr = rng.randint(2, 7)
        col = (rng.randint(85, 195), rng.randint(12, 34), rng.randint(24, 58), 165)
        draw.ellipse((vx - vr, vy - vr, vx + vr, vy + vr), fill=col)

    # Dark fleshy vein cracks
    for i in range(6):
        ang = (i / 6.0) * math.pi * 2 + rng.uniform(-0.3, 0.3)
        draw.line(
            (cx, cy, int(cx + math.cos(ang) * 32), int(cy + math.sin(ang) * 32)),
            fill=(56, 8, 18, 180),
            width=2,
        )

    glow = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow)
    gdraw.ellipse((cx - 14, cy - 14, cx + 14, cy + 14), fill=(255, 78, 104, 200))
    gdraw.ellipse((cx - 6, cy - 6, cx + 6, cy + 6), fill=(255, 195, 205, 235))
    glow = glow.filter(ImageFilter.GaussianBlur(radius=3.5))
    img = Image.alpha_composite(img, glow)
    img = img.filter(ImageFilter.GaussianBlur(radius=0.4))
    return auto_crop_and_resize(img, 128, 128, pad=4)


def build_contact_sheet(tile_paths: dict, sprite_paths: dict) -> None:
    cols = 6
    cell_w, cell_h = 156, 166
    items = [(f"tile:{k}", v) for k, v in tile_paths.items()] + [(k, v) for k, v in sprite_paths.items()]
    rows = math.ceil(len(items) / cols)
    sheet = Image.new("RGB", (cols * cell_w, rows * cell_h), (27, 38, 28))
    draw = ImageDraw.Draw(sheet)

    for idx, (label, path) in enumerate(items):
        r = idx // cols
        c = idx % cols
        x0 = c * cell_w
        y0 = r * cell_h
        draw.rectangle((x0 + 4, y0 + 4, x0 + cell_w - 4, y0 + cell_h - 4), outline=(71, 85, 105), width=1)
        im = Image.open(path).convert("RGBA")
        thumb = im.copy()
        thumb.thumbnail((124, 124), Image.Resampling.LANCZOS)
        px = x0 + (cell_w - thumb.width) // 2
        py = y0 + 10 + (124 - thumb.height) // 2
        sheet.paste(thumb, (px, py), thumb if thumb.mode == "RGBA" else None)
        draw.text((x0 + 10, y0 + cell_h - 22), label, fill=(226, 232, 240))

    sheet.save(CONTACT_SHEET)


def main() -> None:
    tile_names = {
        "grass": "tile_grass",
        "asphalt": "tile_asphalt",
        "wood_floor": "tile_wood_floor",
        "clinic_floor": "tile_clinic_floor",
        "roof": "tile_roof",
    }
    saved_tiles = {}
    grass_src = None
    for key, prefix in tile_names.items():
        src = Image.open(find_raw(prefix))
        if key == "grass":
            grass_src = src
        tile = make_seamless_tile(src, 256)
        out_path = os.path.join(OUT_TILES, f"{key}.png")
        tile.save(out_path)
        saved_tiles[key] = out_path

    cutout_specs = {
        "survivor_melee": (96, 96),
        "survivor_gun": (96, 96),
        "zombie_walker": (96, 96),
        "zombie_plague": (96, 96),
        "zombie_feral": (96, 96),
        "vehicle_sedan": (140, 80),
        "crate_loot": (96, 96),
    }

    loaded_cutouts = {}
    for key, (mw, mh) in cutout_specs.items():
        raw = Image.open(find_raw(key))
        deg = ROTATIONS.get(key, 0)
        if deg:
            raw = raw.rotate(deg, expand=True)
        cut = remove_magenta_bg(raw)
        cut = auto_crop_and_resize(cut, mw, mh, pad=4)
        out_path = os.path.join(OUT_SPRITES, f"{key}.png")
        cut.save(out_path)
        loaded_cutouts[key] = cut

    # Synthesize remaining 9 cohesive assets
    synthesize_vehicles(loaded_cutouts["vehicle_sedan"])
    synthesize_freaks(loaded_cutouts["zombie_walker"])
    synthesize_supply_locker(loaded_cutouts["crate_loot"])
    tree = synthesize_foliage(grass_src, 144, lobes=9, seed=11, dark_mult=0.92)
    tree.save(os.path.join(OUT_SPRITES, "tree_canopy.png"))
    bush = synthesize_foliage(grass_src, 96, lobes=6, seed=29, dark_mult=1.08)
    bush.save(os.path.join(OUT_SPRITES, "bush.png"))
    heart = synthesize_plague_heart(144)
    heart.save(os.path.join(OUT_SPRITES, "plague_heart.png"))

    sprite_keys = [
        "survivor_melee",
        "survivor_gun",
        "zombie_walker",
        "zombie_plague",
        "zombie_screamer",
        "zombie_bloater",
        "zombie_feral",
        "plague_heart",
        "vehicle_sedan",
        "vehicle_pickup",
        "vehicle_cruiser",
        "vehicle_van",
        "tree_canopy",
        "bush",
        "crate_loot",
        "supply_locker",
    ]
    saved_sprites = {k: os.path.join(OUT_SPRITES, f"{k}.png") for k in sprite_keys}
    build_contact_sheet(saved_tiles, saved_sprites)
    print(f"Processed {len(saved_tiles)} tiles and {len(saved_sprites)} sprites.")
    print(f"Contact sheet: {CONTACT_SHEET}")


if __name__ == "__main__":
    main()
