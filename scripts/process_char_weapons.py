import glob
import math
import os
from collections import deque
from PIL import Image, ImageDraw, ImageFont

RAW_DIR = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567"
OUT_SPRITES = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/sprites"
OUT_WEAPONS = os.path.join(OUT_SPRITES, "weapons")
CONTACT_SHEET = os.path.join(RAW_DIR, "scratch", "char_weapons_sheet.png")

os.makedirs(OUT_SPRITES, exist_ok=True)
os.makedirs(OUT_WEAPONS, exist_ok=True)
os.makedirs(os.path.dirname(CONTACT_SHEET), exist_ok=True)

# Optional per-sprite rotation (degrees CCW) after keying if inspection shows wrong facing
ROTATIONS: dict[str, float] = {}

INK = (20, 23, 26, 255)


def find_raw(prefix: str) -> str:
    matches = sorted(glob.glob(os.path.join(RAW_DIR, f"{prefix}_*.jpg")))
    if not matches:
        matches = sorted(glob.glob(os.path.join(RAW_DIR, f"{prefix}_*.png")))
    if not matches:
        raise FileNotFoundError(f"Missing raw asset matching {prefix}_*")
    return matches[-1]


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
        # Strong magenta dominance while keeping crimson red clothes intact
        if r > 135 and b > 135 and g < min(r, b) - 42:
            return True
        return False

    visited = [[False] * h for _ in range(w)]
    q: deque[tuple[int, int]] = deque()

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

    # Clear isolated interior magenta pockets (e.g. inside trigger guards or between arms)
    for y in range(h):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a > 0 and r > 155 and b > 155 and g < min(r, b) - 48:
                px[x, y] = (0, 0, 0, 0)

    # 2-pass edge defringe to remove pink halo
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
                if touches_trans and r > g + 22 and b > g + 22:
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


def auto_crop_and_resize(img: Image.Image, max_w: int, max_h: int, pad: int = 2) -> Image.Image:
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


def derive_tactical_45(pistol_9mm: Image.Image) -> Image.Image:
    """Create a distinct two-tone brushed-stainless .45 pistol from the 9mm sprite."""
    img = pistol_9mm.copy()
    w, h = img.size
    px = img.load()
    # Brighten/cool-tint upper slide (top ~42%) into brushed stainless steel
    for y in range(int(h * 0.44)):
        for x in range(w):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            lum = 0.299 * r + 0.587 * g + 0.114 * b
            if lum > 34:
                nr = min(225, int(lum * 1.48 + 42))
                ng = min(230, int(lum * 1.50 + 46))
                nb = min(238, int(lum * 1.55 + 54))
                px[x, y] = (nr, ng, nb, a)

    # Add a subtle front compensator/suppressor-lug extension on the right muzzle
    out = Image.new("RGBA", (w + 10, h), (0, 0, 0, 0))
    out.paste(img, (0, 0))
    draw = ImageDraw.Draw(out)
    draw.rectangle((w - 3, int(h * 0.14), w + 6, int(h * 0.38)), fill=(52, 58, 66, 255), outline=INK, width=2)
    draw.line((w - 1, int(h * 0.19), w + 4, int(h * 0.19)), fill=(165, 175, 188, 255), width=2)
    return auto_crop_and_resize(out, 128, 56, pad=2)


# --- 4x Supersampled Comic-Inked Procedural Weapons (512 x 224 canvas -> crop -> 128 x 56) ---

def finish_ss_weapon(canvas: Image.Image) -> Image.Image:
    return auto_crop_and_resize(canvas, 128, 56, pad=2)


def draw_carbine_22() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Matte buttstock (left)
    d.polygon([(22, 92), (146, 84), (154, 114), (112, 134), (44, 154), (20, 148)], fill=(44, 48, 54, 255), outline=INK, width=7)
    # Buttpad
    d.rectangle((18, 92, 32, 150), fill=(26, 28, 32, 255), outline=INK, width=6)
    # Pistol grip
    d.polygon([(142, 114), (176, 114), (158, 172), (126, 168)], fill=(38, 42, 48, 255), outline=INK, width=7)
    # Slim magazine
    d.polygon([(216, 118), (242, 118), (250, 176), (222, 178)], fill=(54, 58, 64, 255), outline=INK, width=7)
    # Trigger guard + trigger
    d.arc((166, 114, 206, 148), 0, 180, fill=INK, width=6)
    d.line((184, 118, 188, 134), fill=(110, 118, 126, 255), width=5)
    # Receiver + handguard
    d.rounded_rectangle((140, 74, 336, 120), radius=10, fill=(56, 62, 68, 255), outline=INK, width=7)
    d.line((150, 82, 328, 82), fill=(118, 128, 138, 255), width=5)
    # Slim .22 barrel & front sight post
    d.rectangle((334, 82, 488, 98), fill=(48, 54, 60, 255), outline=INK, width=6)
    d.line((340, 86, 484, 86), fill=(138, 148, 160, 255), width=3)
    d.polygon([(456, 64), (470, 64), (474, 82), (452, 82)], fill=(42, 46, 52, 255), outline=INK, width=5)
    d.polygon([(156, 62), (174, 62), (178, 74), (152, 74)], fill=(42, 46, 52, 255), outline=INK, width=5)
    return finish_ss_weapon(im)


def draw_smg_9mm() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Folding skeleton stock
    d.polygon([(26, 76), (144, 76), (144, 92), (38, 92)], fill=(48, 52, 58, 255), outline=INK, width=7)
    d.polygon([(26, 76), (48, 76), (44, 140), (24, 136)], fill=(42, 46, 52, 255), outline=INK, width=7)
    d.line((44, 124, 142, 102), fill=(44, 48, 54, 255), width=12)
    d.line((44, 124, 142, 102), fill=INK, width=3)
    # Extended vertical stick magazine
    d.polygon([(274, 114), (308, 114), (324, 204), (290, 208)], fill=(40, 44, 50, 255), outline=INK, width=7)
    d.line((284, 126, 298, 196), fill=(92, 100, 110, 255), width=4)
    # Pistol grip
    d.polygon([(164, 114), (206, 114), (190, 178), (150, 174)], fill=(36, 40, 44, 255), outline=INK, width=7)
    # Trigger guard
    d.arc((202, 114, 244, 148), 0, 180, fill=INK, width=6)
    # Compact receiver
    d.rounded_rectangle((140, 64, 344, 118), radius=10, fill=(58, 64, 72, 255), outline=INK, width=7)
    d.line((150, 74, 336, 74), fill=(124, 134, 146, 255), width=5)
    # Forend guard + vents
    d.polygon([(340, 72), (420, 78), (416, 114), (340, 116)], fill=(42, 46, 52, 255), outline=INK, width=7)
    for vx in range(352, 404, 14):
        d.line((vx, 84, vx, 104), fill=INK, width=5)
    # Short tactical muzzle barrel
    d.rectangle((418, 78, 476, 98), fill=(46, 52, 58, 255), outline=INK, width=6)
    d.rectangle((454, 74, 478, 102), fill=(32, 36, 40, 255), outline=INK, width=6)
    # Rear & front sights
    d.rectangle((164, 50, 186, 64), fill=(38, 42, 46, 255), outline=INK, width=5)
    d.polygon([(386, 56), (404, 56), (408, 76), (382, 76)], fill=(38, 42, 46, 255), outline=INK, width=5)
    return finish_ss_weapon(im)


def draw_service_rifle() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Collapsible M4 buttstock
    d.polygon([(20, 82), (144, 82), (144, 106), (92, 132), (20, 148)], fill=(48, 54, 46, 255), outline=INK, width=7)
    d.rectangle((18, 82, 34, 148), fill=(30, 34, 32, 255), outline=INK, width=6)
    # Curved 30-rd STANAG mag
    d.polygon([(238, 114), (274, 114), (288, 162), (274, 198), (242, 194), (250, 156)], fill=(70, 76, 82, 255), outline=INK, width=7)
    # Pistol grip
    d.polygon([(158, 114), (194, 114), (176, 174), (142, 170)], fill=(36, 40, 42, 255), outline=INK, width=7)
    d.arc((192, 114, 234, 146), 0, 180, fill=INK, width=6)
    # Upper + lower receiver
    d.rounded_rectangle((142, 72, 294, 118), radius=8, fill=(62, 68, 74, 255), outline=INK, width=7)
    d.line((150, 80, 288, 80), fill=(128, 138, 148, 255), width=4)
    # Railed quad handguard
    d.rectangle((292, 74, 412, 112), fill=(46, 52, 56, 255), outline=INK, width=7)
    for rx in range(304, 404, 14):
        d.line((rx, 80, rx, 106), fill=INK, width=5)
    # Barrel + flash hider
    d.rectangle((412, 82, 488, 98), fill=(52, 58, 64, 255), outline=INK, width=6)
    d.rectangle((468, 78, 492, 102), fill=(34, 38, 42, 255), outline=INK, width=6)
    # Small red-dot optic on top rail
    d.rounded_rectangle((196, 44, 258, 72), radius=6, fill=(40, 44, 50, 255), outline=INK, width=6)
    d.ellipse((202, 50, 218, 66), fill=(195, 42, 48, 255))
    return finish_ss_weapon(im)


def draw_hunting_rifle() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Classic wooden stock & forend
    d.polygon(
        [(16, 102), (138, 96), (176, 108), (344, 102), (344, 124), (176, 128), (132, 148), (16, 166)],
        fill=(146, 92, 52, 255),
        outline=INK,
        width=7,
    )
    # Wood grain highlights
    d.line((32, 122, 126, 112), fill=(176, 118, 72, 255), width=5)
    d.line((192, 114, 332, 110), fill=(176, 118, 72, 255), width=4)
    # Recoil pad
    d.rectangle((14, 102, 28, 166), fill=(30, 32, 36, 255), outline=INK, width=6)
    # Trigger guard
    d.arc((166, 122, 210, 152), 0, 180, fill=INK, width=6)
    # Steel receiver + bolt handle
    d.rectangle((164, 84, 290, 108), fill=(72, 78, 86, 255), outline=INK, width=7)
    d.line((212, 96, 224, 118), fill=INK, width=7)
    d.ellipse((214, 110, 232, 126), fill=(96, 104, 112, 255), outline=INK, width=5)
    # Long tapered steel barrel
    d.polygon([(288, 86), (496, 90), (496, 102), (288, 104)], fill=(64, 70, 78, 255), outline=INK, width=6)
    d.line((296, 91, 490, 93), fill=(146, 156, 168, 255), width=3)
    # Scope mounts + sniper scope
    d.rectangle((186, 68, 200, 86), fill=(34, 38, 42, 255), outline=INK, width=4)
    d.rectangle((256, 68, 270, 86), fill=(34, 38, 42, 255), outline=INK, width=4)
    d.polygon([(148, 44), (178, 42), (190, 50), (266, 50), (284, 42), (318, 44), (318, 72), (284, 74), (266, 66), (190, 66), (178, 74), (148, 72)], fill=(42, 46, 52, 255), outline=INK, width=6)
    d.line((158, 52, 310, 52), fill=(108, 118, 128, 255), width=4)
    return finish_ss_weapon(im)


def draw_lead_pipe() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Heavy grey steel pipe
    d.rounded_rectangle((28, 92, 446, 134), radius=8, fill=(132, 144, 156, 255), outline=INK, width=8)
    d.line((36, 102, 438, 102), fill=(186, 198, 210, 255), width=6)
    d.line((36, 124, 438, 124), fill=(86, 96, 106, 255), width=5)
    # Flange joint / heavy coupler head on right
    d.rounded_rectangle((416, 78, 476, 148), radius=10, fill=(106, 118, 130, 255), outline=INK, width=8)
    d.line((434, 84, 434, 142), fill=INK, width=5)
    # Cloth grip tape wrapped on left handle
    d.rounded_rectangle((46, 88, 174, 138), radius=6, fill=(154, 128, 92, 255), outline=INK, width=7)
    for gx in range(62, 166, 18):
        d.line((gx, 90, gx - 10, 136), fill=(92, 74, 52, 255), width=5)
    return finish_ss_weapon(im)


def draw_crowbar() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Flat wedge pry tip on left
    d.polygon([(22, 116), (76, 98), (94, 124), (32, 132)], fill=(154, 164, 174, 255), outline=INK, width=7)
    # Red painted steel shaft
    d.rounded_rectangle((74, 96, 408, 128), radius=6, fill=(196, 56, 48, 255), outline=INK, width=8)
    d.line((86, 104, 396, 104), fill=(232, 98, 86, 255), width=5)
    # Hooked curved steel claw on right (pointing right & curling slightly)
    d.polygon(
        [(396, 96), (438, 88), (478, 102), (492, 142), (464, 160), (452, 126), (424, 118), (396, 128)],
        fill=(148, 158, 168, 255),
        outline=INK,
        width=8,
    )
    d.line((458, 126, 476, 150), fill=INK, width=6)
    return finish_ss_weapon(im)


def draw_machete() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Handle + finger guard (left)
    d.rounded_rectangle((22, 94, 148, 134), radius=10, fill=(48, 42, 38, 255), outline=INK, width=8)
    for hx in range(42, 134, 18):
        d.line((hx, 96, hx - 8, 132), fill=(88, 78, 68, 255), width=4)
    d.ellipse((128, 82, 154, 146), fill=(64, 68, 74, 255), outline=INK, width=7)
    # Heavy wide survival blade pointing right with slight flare + sawback teeth on top
    d.polygon(
        [(148, 90), (434, 66), (492, 92), (470, 128), (148, 128)],
        fill=(144, 156, 168, 255),
        outline=INK,
        width=8,
    )
    # Honed lighter lower edge
    d.polygon([(156, 116), (468, 116), (484, 96), (468, 124), (156, 124)], fill=(204, 214, 224, 255))
    # Sawback teeth along top spine
    for sx in range(180, 396, 20):
        y_top = int(88 - (sx - 150) * 0.075)
        d.polygon([(sx, y_top), (sx + 10, y_top - 10), (sx + 18, y_top)], fill=(128, 140, 152, 255), outline=INK, width=4)
    return finish_ss_weapon(im)


def draw_fire_axe() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Long warm-wood axe handle (left -> right)
    d.polygon(
        [(20, 104), (82, 98), (446, 94), (446, 126), (82, 124), (20, 132)],
        fill=(166, 112, 62, 255),
        outline=INK,
        width=8,
    )
    d.line((44, 110, 390, 104), fill=(202, 146, 90, 255), width=5)
    # Red firefighter axe head on right: rear spike up, broad sharp blade down/right
    d.polygon(
        [(378, 74), (434, 70), (452, 34), (462, 74), (478, 144), (448, 184), (378, 168), (394, 118)],
        fill=(206, 52, 46, 255),
        outline=INK,
        width=8,
    )
    # Gleaming silver cutting bevel along lower/right blade edge
    d.polygon(
        [(392, 152), (464, 138), (476, 150), (446, 180), (384, 166)],
        fill=(212, 222, 232, 255),
        outline=INK,
        width=5,
    )
    # Eye socket collar
    d.rounded_rectangle((394, 88, 436, 130), radius=6, fill=(44, 48, 54, 255), outline=INK, width=6)
    return finish_ss_weapon(im)


def draw_tactical_knife() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Pommel & grooved handle (left)
    d.rounded_rectangle((36, 90, 206, 136), radius=10, fill=(44, 48, 54, 255), outline=INK, width=8)
    for gx in range(62, 188, 22):
        d.line((gx, 94, gx, 132), fill=INK, width=6)
    # Double crossguard
    d.rounded_rectangle((196, 68, 222, 156), radius=6, fill=(58, 64, 70, 255), outline=INK, width=8)
    # Clip-point combat steel blade pointing right
    d.polygon(
        [(222, 86), (404, 86), (478, 108), (406, 134), (222, 132)],
        fill=(146, 158, 170, 255),
        outline=INK,
        width=8,
    )
    # Bevel edge + fuller groove
    d.line((236, 100, 384, 100), fill=(84, 92, 102, 255), width=7)
    d.polygon([(228, 122), (406, 122), (462, 108), (406, 130), (228, 128)], fill=(208, 218, 228, 255))
    return finish_ss_weapon(im)


def draw_baseball_bat() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Knob at left end
    d.ellipse((16, 92, 46, 136), fill=(154, 106, 62, 255), outline=INK, width=8)
    # Tapered wooden barrel
    d.polygon(
        [(36, 102), (240, 90), (464, 76), (484, 92), (484, 136), (464, 152), (240, 136), (36, 124)],
        fill=(184, 132, 80, 255),
        outline=INK,
        width=8,
    )
    d.line((54, 108, 456, 90), fill=(218, 168, 114, 255), width=6)
    # Black grip tape on left
    d.polygon([(40, 102), (176, 94), (176, 132), (40, 124)], fill=(38, 42, 46, 255), outline=INK, width=7)
    # Spikes / nails sticking out around the heavy right head
    for sx, sy, dx, dy in [
        (332, 84, -8, -32),
        (376, 80, 4, -36),
        (422, 78, 12, -34),
        (356, 144, -6, 32),
        (408, 148, 8, 34),
        (448, 148, 16, 28),
    ]:
        d.polygon([(sx - 5, sy), (sx + dx, sy + dy), (sx + 6, sy)], fill=(200, 210, 220, 255), outline=INK, width=5)
    # Dark wire/band wraps
    for wx in (344, 392, 442):
        d.line((wx, 82, wx - 10, 148), fill=INK, width=7)
    return finish_ss_weapon(im)


def draw_katana() -> Image.Image:
    im = Image.new("RGBA", (512, 224), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    # Tsuka hilt with black diamond cord wrap (left)
    d.polygon([(18, 106), (144, 100), (144, 124), (18, 128)], fill=(36, 38, 44, 255), outline=INK, width=7)
    for dx in range(32, 134, 18):
        d.polygon([(dx, 106), (dx + 8, 114), (dx, 122), (dx - 8, 114)], fill=(120, 126, 138, 255))
    # Round iron tsuba guard
    d.rounded_rectangle((140, 82, 156, 146), radius=5, fill=(58, 62, 68, 255), outline=INK, width=7)
    # Long slightly curved steel katana blade pointing right
    d.polygon(
        [(156, 100), (340, 92), (464, 76), (496, 86), (462, 102), (340, 114), (156, 120)],
        fill=(186, 198, 212, 255),
        outline=INK,
        width=7,
    )
    # Bright keen edge
    d.line((164, 114, 460, 96), fill=(236, 242, 248, 255), width=4)
    return finish_ss_weapon(im)


def build_contact_sheet(entries: list[tuple[str, Image.Image]]) -> None:
    cols = 5
    cell_w, cell_h = 180, 150
    rows = (len(entries) + cols - 1) // cols
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (24, 28, 34, 255))
    draw = ImageDraw.Draw(sheet)
    font = ImageFont.load_default()

    for idx, (label, spr) in enumerate(entries):
        c = idx % cols
        r = idx // cols
        x0, y0 = c * cell_w, r * cell_h
        # Dark checkerboard inside box
        box_x1, box_y1 = x0 + 10, y0 + 26
        box_x2, box_y2 = x0 + cell_w - 10, y0 + cell_h - 10
        draw.rectangle((box_x1, box_y1, box_x2, box_y2), fill=(36, 42, 50, 255), outline=(72, 82, 96, 255))
        for cy in range(box_y1, box_y2, 14):
            for cx in range(box_x1, box_x2, 14):
                if ((cx // 14) + (cy // 14)) % 2 == 0:
                    draw.rectangle((cx, cy, min(box_x2, cx + 13), min(box_y2, cy + 13)), fill=(46, 54, 64, 255))

        # Center sprite
        sw, sh = spr.size
        px = box_x1 + ((box_x2 - box_x1) - sw) // 2
        py = box_y1 + ((box_y2 - box_y1) - sh) // 2
        sheet.paste(spr, (px, py), spr)
        draw.text((x0 + 10, y0 + 6), f"{label} ({sw}x{sh})", fill=(240, 244, 248, 255), font=font)

    sheet.save(CONTACT_SHEET)
    print(f"Saved contact sheet: {CONTACT_SHEET}")


def main() -> None:
    sheet_entries: list[tuple[str, Image.Image]] = []

    char_keys = [
        "char_marcus",
        "char_elena",
        "char_ray",
        "char_nadia",
        "char_sam",
        "char_maya",
        "char_andre",
        "char_diego",
        "hostile_raider",
    ]
    for key in char_keys:
        raw_path = find_raw(key)
        clean = remove_magenta_bg(Image.open(raw_path))
        rot = ROTATIONS.get(key, 0.0)
        if rot:
            clean = clean.rotate(rot, expand=True, resample=Image.Resampling.BICUBIC)
        final = auto_crop_and_resize(clean, 104, 104, pad=2)
        out_path = os.path.join(OUT_SPRITES, f"{key}.png")
        final.save(out_path)
        sheet_entries.append((key, final))
        print(f"Processed char {key} -> {out_path} {final.size}")

    ai_firearm_keys = [
        "weapon_pistol_9mm",
        "weapon_suppressed_22",
        "weapon_revolver_357",
        "weapon_pump_shotgun",
    ]
    ai_firearms: dict[str, Image.Image] = {}
    for key in ai_firearm_keys:
        raw_path = find_raw(key)
        clean = remove_magenta_bg(Image.open(raw_path))
        rot = ROTATIONS.get(key, 0.0)
        if rot:
            clean = clean.rotate(rot, expand=True, resample=Image.Resampling.BICUBIC)
        final = auto_crop_and_resize(clean, 128, 56, pad=2)
        out_path = os.path.join(OUT_WEAPONS, f"{key}.png")
        final.save(out_path)
        ai_firearms[key] = final
        sheet_entries.append((key, final))
        print(f"Processed firearm {key} -> {out_path} {final.size}")

    procedural_weapons: dict[str, Image.Image] = {
        "weapon_tactical_45": derive_tactical_45(ai_firearms["weapon_pistol_9mm"]),
        "weapon_carbine_22": draw_carbine_22(),
        "weapon_smg_9mm": draw_smg_9mm(),
        "weapon_service_rifle": draw_service_rifle(),
        "weapon_hunting_rifle": draw_hunting_rifle(),
        "weapon_lead_pipe": draw_lead_pipe(),
        "weapon_crowbar": draw_crowbar(),
        "weapon_machete": draw_machete(),
        "weapon_fire_axe": draw_fire_axe(),
        "weapon_tactical_knife": draw_tactical_knife(),
        "weapon_baseball_bat": draw_baseball_bat(),
        "weapon_katana": draw_katana(),
    }
    for key, img in procedural_weapons.items():
        out_path = os.path.join(OUT_WEAPONS, f"{key}.png")
        img.save(out_path)
        sheet_entries.append((key, img))
        print(f"Rendered weapon {key} -> {out_path} {img.size}")

    build_contact_sheet(sheet_entries)


if __name__ == "__main__":
    main()
