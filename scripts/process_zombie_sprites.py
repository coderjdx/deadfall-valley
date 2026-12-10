#!/usr/bin/env python3
"""Process generated top-down zombie sprites: key #ff00ff magenta, defringe, rotate if needed, crop & resize."""
import glob
import os
from collections import deque
from PIL import Image, ImageDraw

ARTIFACT_DIR = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567"
SPRITE_OUT_DIR = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/sprites"
CONTACT_SHEET = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567/scratch/zombie_sprites_sheet.png"

SPECS = [
    ("zombie_juggernaut_", "zombie_juggernaut.png", 144),
    ("zombie_spitter_", "zombie_spitter.png", 104),
    ("zombie_stalker_", "zombie_stalker.png", 104),
    ("zombie_cinder_", "zombie_cinder.png", 112),
    ("zombie_walker_2_", "zombie_walker_2.png", 96),
    ("zombie_walker_3_", "zombie_walker_3.png", 96),
    ("zombie_walker_4_", "zombie_walker_4.png", 96),
]

SCALE_COMPARE = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567/scratch/zombie_scale_compare.png"

# Degrees CCW to adjust if an image isn't facing RIGHT (+x). Updated after visually inspecting sheet.
ROTATIONS = {
    "zombie_juggernaut.png": 0,
    "zombie_spitter.png": 0,
    "zombie_stalker.png": 0,
    "zombie_cinder.png": 0,
    "zombie_walker_2.png": 0,
    "zombie_walker_3.png": 0,
    "zombie_walker_4.png": 0,
}


def find_latest_raw(prefix: str):
    matches = sorted(glob.glob(os.path.join(ARTIFACT_DIR, f"{prefix}*.jpg")) +
                     glob.glob(os.path.join(ARTIFACT_DIR, f"{prefix}*.png")))
    return matches[-1] if matches else None


def is_magenta_bg(r: int, g: int, b: int) -> bool:
    return r > 155 and b > 140 and g < 115 and (r - g) > 45 and (b - g) > 40


def remove_magenta_bg(img: Image.Image) -> Image.Image:
    rgba = img.convert("RGBA")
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

    # Also catch interior trapped magenta holes (between outstretched arms/fingers)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if bg[y][x] or (r > 175 and b > 165 and g < 95 and (r - g) > 75 and (b - g) > 65):
                px[x, y] = (0, 0, 0, 0)

    # 2-pass magenta defringe along edges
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
                    # Clamp magenta tint into dark outline/desaturated grey
                    avg = int((r * 0.3 + g * 0.5 + b * 0.2) * 0.7)
                    px[x, y] = (avg, avg, avg, a)
    return rgba


def fit_tight(rgba: Image.Image, target_w: int) -> Image.Image:
    """Tightly crop to opaque bounding box (fillH=1.00, fillW=1.00) and scale proportionally by width."""
    bbox = rgba.getbbox()
    if not bbox:
        return Image.new("RGBA", (target_w, target_w), (0, 0, 0, 0))
    cropped = rgba.crop(bbox)
    scale = target_w / max(1, cropped.width)
    nh = max(1, int(round(cropped.height * scale)))
    return cropped.resize((target_w, nh), Image.Resampling.LANCZOS)


def main():
    os.makedirs(SPRITE_OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(CONTACT_SHEET), exist_ok=True)
    results = []
    for prefix, out_name, target_w in SPECS:
        raw_path = find_latest_raw(prefix)
        if not raw_path:
            print(f"MISSING raw image for {prefix}")
            continue
        raw = Image.open(raw_path)
        rot = ROTATIONS.get(out_name, 0)
        if rot:
            raw = raw.rotate(rot, expand=True)
        clean = remove_magenta_bg(raw)
        final = fit_tight(clean, target_w)
        out_path = os.path.join(SPRITE_OUT_DIR, out_name)
        final.save(out_path, "PNG")
        results.append((out_name, final))
        bbox = final.getbbox()
        fill_h = ((bbox[3] - bbox[1]) / final.height) if bbox else 0
        print(f"Saved {out_path} ({final.size}) fillH={fill_h:.2f} from {os.path.basename(raw_path)}")

    # Render checker contact sheet for visual inspection
    cell = 170
    cols = 4
    rows = max(1, (len(results) + cols - 1) // cols)
    sheet = Image.new("RGBA", (cols * cell, rows * cell), (36, 40, 48, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (name, spr) in enumerate(results):
        cx = (idx % cols) * cell
        cy = (idx // cols) * cell
        for yy in range(cy + 10, cy + cell - 24, 16):
            for xx in range(cx + 10, cx + cell - 10, 16):
                col = (58, 64, 74, 255) if ((xx + yy) // 16) % 2 == 0 else (46, 50, 58, 255)
                draw.rectangle([xx, yy, min(xx + 15, cx + cell - 10), min(yy + 15, cy + cell - 24)], fill=col)
        ox = cx + (cell - spr.width) // 2
        oy = cy + (cell - 20 - spr.height) // 2
        sheet.paste(spr, (ox, oy), spr)
        draw.text((cx + 10, cy + cell - 20), f"{name} ->", fill=(235, 240, 245, 255))
    sheet.save(CONTACT_SHEET, "PNG")
    print(f"Saved contact sheet: {CONTACT_SHEET}")

    # Render in-game targetH scale comparison sheet across all 12 zombie sprites
    compare_specs = [
        ("walker", "zombie_walker.png", 44),
        ("walker_2", "zombie_walker_2.png", 44),
        ("walker_3", "zombie_walker_3.png", 44),
        ("walker_4", "zombie_walker_4.png", 44),
        ("plague", "zombie_plague.png", 44),
        ("screamer", "zombie_screamer.png", 44),
        ("stalker", "zombie_stalker.png", 44),
        ("spitter", "zombie_spitter.png", 46),
        ("feral", "zombie_feral.png", 46),
        ("cinder", "zombie_cinder.png", 50),
        ("bloater", "zombie_bloater.png", 54),
        ("juggernaut", "zombie_juggernaut.png", 78),
    ]
    cw, ch = 128, 120
    ccols = 6
    crows = (len(compare_specs) + ccols - 1) // ccols
    cmp_img = Image.new("RGBA", (ccols * cw, crows * ch), (34, 42, 34, 255))
    cdraw = ImageDraw.Draw(cmp_img)
    for idx, (label, fname, th) in enumerate(compare_specs):
        p = os.path.join(SPRITE_OUT_DIR, fname)
        if not os.path.exists(p):
            continue
        sp = Image.open(p).convert("RGBA")
        dw = max(1, int(round(th * (sp.width / max(1, sp.height)))))
        scaled = sp.resize((dw, th), Image.Resampling.LANCZOS)
        cx = (idx % ccols) * cw
        cy = (idx // ccols) * ch
        cdraw.rectangle([cx + 4, cy + 4, cx + cw - 4, cy + ch - 20], fill=(48, 58, 46, 255), outline=(72, 84, 68, 255))
        cmp_img.paste(scaled, (cx + (cw - dw) // 2, cy + (ch - 20 - th) // 2), scaled)
        cdraw.text((cx + 8, cy + ch - 18), f"{label} ({dw}x{th})", fill=(235, 240, 245, 255))
    cmp_img.save(SCALE_COMPARE, "PNG")
    print(f"Saved scale compare: {SCALE_COMPARE}")


if __name__ == "__main__":
    main()
