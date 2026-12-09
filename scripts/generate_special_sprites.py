#!/usr/bin/env python3
"""Generate 4x supersampled comic-inked top-down sprites for special zombies and Suppressed SMG."""

import math
import os
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageChops

REPO = Path("/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley")
SPRITES_DIR = REPO / "public/assets/sprites"
WEAPONS_DIR = SPRITES_DIR / "weapons"
SHEET_OUT = Path("/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567/scratch/special_zombies_sheet.png")

INK = (20, 23, 26, 255)


def new_canvas(w=560, h=560):
    return Image.new("RGBA", (w, h), (0, 0, 0, 0))


def add_ink_outline(img: Image.Image, radius: int = 7, ink_color=INK) -> Image.Image:
    """Create a crisp comic ink outline around all non-transparent pixels."""
    alpha = img.getchannel("A")
    # Dilate alpha via MaxFilter (odd kernel size)
    k = radius * 2 + 1
    dilated = alpha.filter(ImageFilter.MaxFilter(k))
    # Slight smooth threshold so outline edge is clean
    outline = Image.new("RGBA", img.size, ink_color)
    outline.putalpha(dilated)
    return Image.alpha_composite(outline, img)


def draw_poly(draw: ImageDraw.ImageDraw, pts, fill, outline=INK, width=5):
    draw.polygon(pts, fill=fill)
    if outline and width > 0:
        closed = list(pts) + [pts[0]]
        draw.line(closed, fill=outline, width=width, joint="curve")


def capsule_pts(p1, p2, r1, r2, steps=10):
    x1, y1 = p1
    x2, y2 = p2
    dx, dy = x2 - x1, y2 - y1
    ang = math.atan2(dy, dx)
    pts = []
    # Cap around p1 (ang + pi/2 .. ang + 3*pi/2)
    for i in range(steps + 1):
        a = ang + math.pi / 2 + (math.pi * i / steps)
        pts.append((x1 + math.cos(a) * r1, y1 + math.sin(a) * r1))
    # Cap around p2 (ang - pi/2 .. ang + pi/2)
    for i in range(steps + 1):
        a = ang - math.pi / 2 + (math.pi * i / steps)
        pts.append((x2 + math.cos(a) * r2, y2 + math.sin(a) * r2))
    return pts


def draw_capsule(draw, p1, p2, r1, r2, fill, outline=INK, width=5):
    pts = capsule_pts(p1, p2, r1, r2)
    draw_poly(draw, pts, fill=fill, outline=outline, width=width)


def crop_and_fit(img: Image.Image, max_w: int, max_h: int) -> Image.Image:
    bbox = img.getbbox()
    if bbox:
        img = img.crop(bbox)
    w, h = img.size
    scale = min(max_w / w, max_h / h)
    nw = max(1, int(round(w * scale)))
    nh = max(1, int(round(h * scale)))
    return img.resize((nw, nh), Image.Resampling.LANCZOS)


def make_juggernaut() -> Image.Image:
    """Massive hulking top-down zombie facing right (+x): broad hunched shoulders, torn kevlar/denim, bone spurs, heavy fists."""
    img = new_canvas(600, 600)
    d = ImageDraw.Draw(img, "RGBA")
    cx, cy = 290, 300

    # Trailing heavy boots/legs
    draw_capsule(d, (cx - 105, cy - 68), (cx - 165, cy - 92), 34, 28, (54, 58, 66, 255), width=6)
    draw_capsule(d, (cx - 105, cy + 72), (cx - 168, cy + 95), 36, 30, (48, 52, 60, 255), width=6)
    draw_capsule(d, (cx - 162, cy - 90), (cx - 192, cy - 86), 24, 22, (38, 34, 32, 255), width=6)
    draw_capsule(d, (cx - 164, cy + 93), (cx - 196, cy + 90), 25, 22, (38, 34, 32, 255), width=6)

    # Massive barrel torso & torn dark denim/tactical coat
    torso_pts = [
        (cx - 135, cy - 82),
        (cx - 60, cy - 136),
        (cx + 38, cy - 142),
        (cx + 95, cy - 96),
        (cx + 106, cy),
        (cx + 92, cy + 98),
        (cx + 32, cy + 144),
        (cx - 65, cy + 136),
        (cx - 135, cy + 84),
    ]
    draw_poly(d, torso_pts, (72, 79, 88, 255), width=7)

    # Muscular rotting flesh showing through ripped coat center/back
    flesh_pts = [
        (cx - 88, cy - 52),
        (cx - 20, cy - 78),
        (cx + 58, cy - 68),
        (cx + 76, cy),
        (cx + 56, cy + 70),
        (cx - 25, cy + 78),
        (cx - 90, cy + 50),
    ]
    draw_poly(d, flesh_pts, (124, 98, 92, 255), width=5)

    # Torn tactical vest / strapped shoulder plates
    draw_poly(d, [(cx - 38, cy - 128), (cx + 46, cy - 136), (cx + 68, cy - 72), (cx - 22, cy - 64)], (45, 52, 48, 255), width=6)
    draw_poly(d, [(cx - 38, cy + 128), (cx + 46, cy + 136), (cx + 68, cy + 72), (cx - 22, cy + 64)], (45, 52, 48, 255), width=6)
    # Spine / blood crust along back
    for i, ox in enumerate([-62, -24, 12]):
        d.ellipse([cx + ox - 16, cy - 16 + (i % 2) * 4, cx + ox + 16, cy + 16 + (i % 2) * 4], fill=(96, 36, 36, 220), outline=INK, width=4)

    # Thick upper arms + forearms + massive fists outstretched forward (+x)
    # Left (top) arm
    draw_capsule(d, (cx + 35, cy - 116), (cx + 118, cy - 156), 44, 38, (118, 95, 88, 255), width=6)
    draw_capsule(d, (cx + 118, cy - 156), (cx + 205, cy - 118), 38, 34, (132, 108, 100, 255), width=6)
    # Left heavy fist & knuckles
    draw_poly(d, [
        (cx + 188, cy - 144), (cx + 244, cy - 132), (cx + 258, cy - 92),
        (cx + 230, cy - 68), (cx + 186, cy - 88)
    ], (116, 88, 82, 255), width=6)

    # Right (bottom) arm
    draw_capsule(d, (cx + 35, cy + 116), (cx + 120, cy + 156), 44, 38, (108, 86, 80, 255), width=6)
    draw_capsule(d, (cx + 120, cy + 156), (cx + 208, cy + 118), 38, 34, (124, 100, 92, 255), width=6)
    # Right heavy fist
    draw_poly(d, [
        (cx + 188, cy + 144), (cx + 246, cy + 132), (cx + 260, cy + 92),
        (cx + 230, cy + 68), (cx + 186, cy + 88)
    ], (108, 82, 76, 255), width=6)

    # Jagged bone/metal rebar shoulder spikes
    draw_poly(d, [(cx + 20, cy - 134), (cx + 52, cy - 178), (cx + 62, cy - 122)], (188, 178, 162, 255), width=5)
    draw_poly(d, [(cx + 14, cy + 132), (cx + 44, cy + 176), (cx + 56, cy + 120)], (188, 178, 162, 255), width=5)

    # Massive bald scarred head sunken between shoulders, tilted slightly right
    head_pts = [
        (cx + 18, cy - 62), (cx + 92, cy - 58), (cx + 132, cy - 26),
        (cx + 136, cy), (cx + 132, cy + 28), (cx + 90, cy + 58), (cx + 18, cy + 62), (cx - 8, cy)
    ]
    draw_poly(d, head_pts, (138, 114, 106, 255), width=7)
    # Highlight brow + dark crimson blood streaks on head & arms
    d.arc([cx + 40, cy - 42, cx + 118, cy + 42], 290, 70, fill=(176, 150, 140, 200), width=8)
    d.polygon([(cx + 68, cy - 38), (cx + 112, cy - 14), (cx + 94, cy + 12), (cx + 52, cy - 8)], fill=(122, 24, 28, 220))
    d.ellipse([cx + 110, cy - 24, cx + 126, cy - 10], fill=(215, 65, 50, 255), outline=INK, width=3)
    d.ellipse([cx + 110, cy + 10, cx + 126, cy + 24], fill=(215, 65, 50, 255), outline=INK, width=3)

    img = add_ink_outline(img, radius=8)
    return crop_and_fit(img, 136, 136)


def make_spitter() -> Image.Image:
    """Hunched lean zombie with ruptured glowing neon-lime acid sacs on neck/shoulders and dripping jaw."""
    img = new_canvas(520, 520)
    d = ImageDraw.Draw(img, "RGBA")
    cx, cy = 240, 260

    # Stride feet/legs
    draw_capsule(d, (cx - 72, cy - 44), (cx - 128, cy - 62), 20, 16, (58, 66, 52, 255), width=5)
    draw_capsule(d, (cx - 70, cy + 44), (cx - 120, cy + 68), 20, 16, (52, 60, 48, 255), width=5)

    # Hunched tattered olive jacket torso
    torso_pts = [
        (cx - 98, cy - 52), (cx - 30, cy - 88), (cx + 42, cy - 78),
        (cx + 66, cy), (cx + 42, cy + 78), (cx - 30, cy + 88), (cx - 98, cy + 52)
    ]
    draw_poly(d, torso_pts, (78, 92, 64, 255), width=6)

    # Acidic bloated pustules across back and shoulders
    for px, py, r, col in [
        (cx - 28, cy - 34, 28, (148, 214, 48, 255)),
        (cx - 12, cy + 32, 32, (164, 232, 54, 255)),
        (cx + 22, cy - 64, 26, (182, 245, 64, 255)),
        (cx + 24, cy + 62, 24, (144, 212, 46, 255)),
        (cx - 56, cy + 2, 24, (132, 198, 42, 255)),
    ]:
        d.ellipse([px - r, py - r, px + r, py + r], fill=col, outline=INK, width=5)
        d.ellipse([px - r * 0.45, py - r * 0.45, px + r * 0.15, py + r * 0.15], fill=(230, 255, 165, 220))

    # Clawed lanky arms reaching right
    draw_capsule(d, (cx + 20, cy - 72), (cx + 88, cy - 96), 22, 17, (112, 128, 92, 255), width=5)
    draw_capsule(d, (cx + 88, cy - 96), (cx + 152, cy - 68), 17, 14, (124, 142, 98, 255), width=5)
    draw_capsule(d, (cx + 20, cy + 72), (cx + 86, cy + 98), 22, 17, (104, 120, 86, 255), width=5)
    draw_capsule(d, (cx + 86, cy + 98), (cx + 150, cy + 70), 17, 14, (116, 134, 92, 255), width=5)
    # Dripping acid claws
    for ay, sign in [(-68, -1), (70, 1)]:
        for fy in (-12, 0, 12):
            draw_capsule(d, (cx + 148, cy + ay + fy * 0.6), (cx + 178, cy + ay + fy + sign * 2), 6, 3, (168, 238, 62, 255), width=4)

    # Distended glowing acid jaw/head stretched forward
    draw_poly(d, [
        (cx + 14, cy - 44), (cx + 76, cy - 42), (cx + 124, cy - 18),
        (cx + 132, cy), (cx + 124, cy + 18), (cx + 76, cy + 42), (cx + 14, cy + 44)
    ], (120, 138, 96, 255), width=6)
    # Glowing throat/mouth acid drip
    d.ellipse([cx + 86, cy - 20, cx + 138, cy + 20], fill=(176, 248, 48, 255), outline=INK, width=5)
    d.ellipse([cx + 104, cy - 10, cx + 132, cy + 10], fill=(238, 255, 140, 255))
    # Eyes
    d.ellipse([cx + 76, cy - 28, cx + 92, cy - 14], fill=(225, 255, 90, 255), outline=INK, width=3)
    d.ellipse([cx + 76, cy + 14, cx + 92, cy + 28], fill=(225, 255, 90, 255), outline=INK, width=3)

    img = add_ink_outline(img, radius=7)
    return crop_and_fit(img, 96, 96)


def make_stalker() -> Image.Image:
    """Sleek crouching spectral predator: dark slate-teal, elongated blade-claw arms, spine ridges, pale cyan eyes."""
    img = new_canvas(520, 520)
    d = ImageDraw.Draw(img, "RGBA")
    cx, cy = 240, 260

    # Deep crouch legs
    draw_capsule(d, (cx - 65, cy - 44), (cx - 132, cy - 72), 18, 14, (44, 54, 62, 255), width=5)
    draw_capsule(d, (cx - 65, cy + 44), (cx - 132, cy + 72), 18, 14, (40, 50, 58, 255), width=5)

    # Lean predatory torso tapered sharply
    torso_pts = [
        (cx - 108, cy - 36), (cx - 32, cy - 72), (cx + 46, cy - 66),
        (cx + 68, cy), (cx + 46, cy + 66), (cx - 32, cy + 72), (cx - 108, cy + 36)
    ]
    draw_poly(d, torso_pts, (56, 74, 84, 255), width=6)
    # Tattered shroud/ribcage markings
    for sx in (-68, -38, -8, 20):
        draw_poly(d, [(cx + sx - 10, cy - 44), (cx + sx + 12, cy - 10), (cx + sx + 4, cy), (cx + sx - 14, cy - 28)], (82, 108, 120, 255), width=3)
        draw_poly(d, [(cx + sx - 10, cy + 44), (cx + sx + 12, cy + 10), (cx + sx + 4, cy), (cx + sx - 14, cy + 28)], (82, 108, 120, 255), width=3)

    # Jagged dorsal spine crest
    for sx in (-74, -44, -14, 14):
        draw_poly(d, [(cx + sx - 10, cy - 6), (cx + sx + 8, cy), (cx + sx - 10, cy + 6)], (132, 184, 202, 255), width=3)

    # Long scythe-like arms swept forward
    draw_capsule(d, (cx + 22, cy - 60), (cx + 96, cy - 106), 19, 14, (64, 84, 96, 255), width=5)
    draw_capsule(d, (cx + 96, cy - 106), (cx + 168, cy - 58), 15, 11, (76, 98, 110, 255), width=5)
    draw_capsule(d, (cx + 22, cy + 60), (cx + 96, cy + 106), 19, 14, (58, 78, 90, 255), width=5)
    draw_capsule(d, (cx + 96, cy + 106), (cx + 168, cy + 58), 15, 11, (70, 92, 104, 255), width=5)
    # Long bone claws
    for ay in (-58, 58):
        for fy in (-10, 0, 10):
            draw_capsule(d, (cx + 166, cy + ay + fy * 0.5), (cx + 214, cy + ay + fy * 1.1), 5, 2, (168, 212, 224, 255), width=4)

    # Narrow skull head with ghostly cyan eyes
    draw_poly(d, [
        (cx + 16, cy - 38), (cx + 80, cy - 32), (cx + 118, cy - 12),
        (cx + 122, cy), (cx + 118, cy + 12), (cx + 80, cy + 32), (cx + 16, cy + 38)
    ], (78, 100, 112, 255), width=6)
    d.ellipse([cx + 76, cy - 22, cx + 98, cy - 8], fill=(120, 245, 255, 255), outline=INK, width=3)
    d.ellipse([cx + 76, cy + 8, cx + 98, cy + 22], fill=(120, 245, 255, 255), outline=INK, width=3)

    img = add_ink_outline(img, radius=7)
    return crop_and_fit(img, 96, 96)


def make_cinder() -> Image.Image:
    """Charred obsidian-crust zombie cracked with glowing molten orange-amber magma veins."""
    img = new_canvas(540, 540)
    d = ImageDraw.Draw(img, "RGBA")
    cx, cy = 250, 270

    # Charred legs
    draw_capsule(d, (cx - 72, cy - 48), (cx - 134, cy - 70), 23, 18, (42, 34, 34, 255), width=5)
    draw_capsule(d, (cx - 72, cy + 48), (cx - 134, cy + 70), 23, 18, (38, 30, 30, 255), width=5)

    # Heavy cracked charcoal torso
    torso_pts = [
        (cx - 104, cy - 58), (cx - 32, cy - 98), (cx + 44, cy - 92),
        (cx + 74, cy), (cx + 44, cy + 92), (cx - 32, cy + 98), (cx - 104, cy + 58)
    ]
    draw_poly(d, torso_pts, (46, 38, 38, 255), width=6)

    # Molten glowing cracks & ember core plates
    d.ellipse([cx - 46, cy - 46, cx + 44, cy + 46], fill=(235, 92, 24, 255), outline=INK, width=4)
    d.ellipse([cx - 28, cy - 28, cx + 26, cy + 26], fill=(255, 198, 56, 255))
    # Charred armor plates floating over magma core so cracks shine between
    for plate in [
        [(cx - 64, cy - 68), (cx - 6, cy - 78), (cx - 16, cy - 18), (cx - 72, cy - 22)],
        [(cx - 64, cy + 68), (cx - 6, cy + 78), (cx - 16, cy + 18), (cx - 72, cy + 22)],
        [(cx + 6, cy - 76), (cx + 58, cy - 60), (cx + 44, cy - 12), (cx - 2, cy - 16)],
        [(cx + 6, cy + 76), (cx + 58, cy + 60), (cx + 44, cy + 12), (cx - 2, cy + 16)],
    ]:
        draw_poly(d, plate, (54, 46, 46, 255), width=5)

    # Burning arms & glowing ember claws
    draw_capsule(d, (cx + 22, cy - 78), (cx + 96, cy - 106), 25, 19, (54, 42, 40, 255), width=5)
    draw_capsule(d, (cx + 96, cy - 106), (cx + 158, cy - 72), 19, 15, (214, 82, 24, 255), width=5)
    draw_capsule(d, (cx + 22, cy + 78), (cx + 96, cy + 106), 25, 19, (50, 38, 36, 255), width=5)
    draw_capsule(d, (cx + 96, cy + 106), (cx + 158, cy + 72), 19, 15, (214, 82, 24, 255), width=5)
    for ay in (-72, 72):
        for fy in (-10, 0, 10):
            draw_capsule(d, (cx + 156, cy + ay + fy * 0.5), (cx + 186, cy + ay + fy), 6, 3, (255, 178, 46, 255), width=4)

    # Cracked scorched skull with bright ember eyes & jaw seam
    draw_poly(d, [
        (cx + 18, cy - 46), (cx + 84, cy - 42), (cx + 120, cy - 16),
        (cx + 124, cy), (cx + 120, cy + 16), (cx + 84, cy + 42), (cx + 18, cy + 46)
    ], (52, 42, 42, 255), width=6)
    d.line([(cx + 34, cy - 16), (cx + 86, cy - 4), (cx + 58, cy + 20)], fill=(255, 146, 36, 255), width=6)
    d.ellipse([cx + 84, cy - 26, cx + 104, cy - 10], fill=(255, 224, 82, 255), outline=INK, width=3)
    d.ellipse([cx + 84, cy + 10, cx + 104, cy + 26], fill=(255, 224, 82, 255), outline=INK, width=3)

    img = add_ink_outline(img, radius=7)
    return crop_and_fit(img, 104, 104)


def make_suppressed_smg() -> Image.Image:
    """Clean side-profile tactical Suppressed SMG icon pointing right (+x), matching weapon_smg_9mm style."""
    img = new_canvas(640, 300)
    d = ImageDraw.Draw(img, "RGBA")
    y0 = 112

    # Collapsible stock (left)
    draw_poly(d, [(50, y0 + 2), (76, y0 + 2), (76, y0 + 78), (52, y0 + 82)], (44, 49, 56, 255), width=6)
    draw_poly(d, [(72, y0 + 6), (176, y0 + 6), (176, y0 + 24), (72, y0 + 24)], (54, 60, 68, 255), width=6)
    draw_poly(d, [(72, y0 + 58), (174, y0 + 26), (174, y0 + 42), (72, y0 + 74)], (42, 47, 54, 255), width=6)

    # Pistol grip + trigger guard
    draw_poly(d, [(188, y0 + 54), (242, y0 + 54), (222, y0 + 132), (168, y0 + 126)], (48, 53, 60, 255), width=6)
    d.arc([234, y0 + 42, 294, y0 + 96], 0, 180, fill=INK, width=7)

    # Curved 30rd magazine
    draw_poly(d, [(322, y0 + 56), (366, y0 + 56), (392, y0 + 156), (346, y0 + 162)], (42, 48, 56, 255), width=6)
    d.line([(338, y0 + 66), (360, y0 + 150)], fill=(86, 94, 106, 255), width=5)

    # Main receiver body + top optic/iron sight
    draw_poly(d, [(170, y0), (398, y0), (408, y0 + 56), (170, y0 + 56)], (64, 71, 80, 255), width=6)
    d.line([(182, y0 + 12), (392, y0 + 12)], fill=(104, 114, 126, 255), width=6)
    # Compact holo sight / rail mount
    draw_poly(d, [(228, y0 - 24), (294, y0 - 24), (300, y0 + 2), (222, y0 + 2)], (48, 54, 62, 255), width=5)
    d.rectangle([244, y0 - 16, 278, y0 - 4], fill=(56, 189, 248, 210), outline=INK, width=4)

    # Ribbed shroud / handguard
    draw_poly(d, [(396, y0 + 6), (464, y0 + 6), (464, y0 + 52), (396, y0 + 52)], (48, 54, 62, 255), width=6)
    for rx in (412, 428, 444):
        d.line([(rx, y0 + 14), (rx, y0 + 44)], fill=INK, width=5)

    # Heavy integrated dark matte suppressor cylinder + muzzle cap
    draw_poly(d, [(464, y0 + 8), (602, y0 + 8), (602, y0 + 46), (464, y0 + 46)], (52, 58, 66, 255), width=6)
    d.line([(472, y0 + 16), (594, y0 + 16)], fill=(96, 106, 118, 255), width=5)
    # Suppressor sleeve rings / heat vents
    for sx in (494, 524, 554, 584):
        d.line([(sx, y0 + 10), (sx, y0 + 44)], fill=INK, width=4)

    img = add_ink_outline(img, radius=5)
    return crop_and_fit(img, 128, 56)


def main():
    os.makedirs(SPRITES_DIR, exist_ok=True)
    os.makedirs(WEAPONS_DIR, exist_ok=True)
    os.makedirs(SHEET_OUT.parent, exist_ok=True)

    outputs = [
        ("zombie_juggernaut", SPRITES_DIR / "zombie_juggernaut.png", make_juggernaut()),
        ("zombie_spitter", SPRITES_DIR / "zombie_spitter.png", make_spitter()),
        ("zombie_stalker", SPRITES_DIR / "zombie_stalker.png", make_stalker()),
        ("zombie_cinder", SPRITES_DIR / "zombie_cinder.png", make_cinder()),
        ("weapon_suppressed_smg", WEAPONS_DIR / "weapon_suppressed_smg.png", make_suppressed_smg()),
    ]

    for name, path, im in outputs:
        im.save(path, "PNG")
        print(f"Saved {name}: {path} ({im.size[0]}x{im.size[1]})")

    # Contact sheet preview
    cell_w, cell_h = 180, 180
    sheet = Image.new("RGBA", (cell_w * len(outputs), cell_h), (32, 36, 42, 255))
    sd = ImageDraw.Draw(sheet)
    for idx, (name, _, im) in enumerate(outputs):
        x0 = idx * cell_w
        sd.rectangle([x0 + 4, 4, x0 + cell_w - 4, cell_h - 4], outline=(70, 78, 90, 255), width=2)
        ox = x0 + (cell_w - im.size[0]) // 2
        oy = (cell_h - 24 - im.size[1]) // 2
        sheet.alpha_composite(im, (ox, oy))
        sd.text((x0 + 12, cell_h - 22), name, fill=(225, 232, 240, 255))
    sheet.save(SHEET_OUT, "PNG")
    print(f"Saved sheet: {SHEET_OUT}")


if __name__ == "__main__":
    main()
