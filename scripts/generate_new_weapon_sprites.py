#!/usr/bin/env python3
"""Render 4x supersampled comic-inked side-profile weapon sprites pointing RIGHT (+x)."""
import os
import math
from PIL import Image, ImageDraw

OUT_DIR = "/Users/michdeleon/.gemini/antigravity/scratch/deadfall-valley/public/assets/sprites/weapons"
CONTACT_SHEET = "/Users/michdeleon/.gemini/antigravity/brain/675c1ed9-fb59-4c15-8b10-4bb1ae216567/scratch/new_weapons_sheet.png"

INK = (20, 23, 26, 255)
INK_W = 8  # at 4x -> ~2px ink line at final 128x56
SS = 4
W = 128 * SS
H = 56 * SS


def poly(d: ImageDraw.ImageDraw, pts, fill, outline=INK, width=INK_W):
    d.polygon(pts, fill=fill)
    # Closed crisp outline
    loop = list(pts) + [pts[0]]
    d.line(loop, fill=outline, width=width, joint="curve")


def rrect(d: ImageDraw.ImageDraw, xy, rad, fill, outline=INK, width=INK_W):
    d.rounded_rectangle(xy, radius=rad, fill=fill, outline=outline, width=width)


def finish(img: Image.Image) -> Image.Image:
    # Crop tight around artwork, preserve 4px margin, fit into 128x56 max
    down = img.resize((W // 2, H // 2), Image.Resampling.LANCZOS)
    bbox = down.getbbox()
    if not bbox:
        return Image.new("RGBA", (128, 56), (0, 0, 0, 0))
    crop = down.crop(bbox)
    scale = min(120 / crop.width, 48 / crop.height)
    nw = max(1, int(round(crop.width * scale)))
    nh = max(1, int(round(crop.height * scale)))
    final_crop = crop.resize((nw, nh), Image.Resampling.LANCZOS)
    out = Image.new("RGBA", (128, 56), (0, 0, 0, 0))
    out.paste(final_crop, ((128 - nw) // 2, (56 - nh) // 2), final_crop)
    return out


def new_canvas():
    return Image.new("RGBA", (W, H), (0, 0, 0, 0))


def draw_sawed_off():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    wood_dark = (104, 62, 36, 255)
    wood_hi = (142, 88, 52, 255)
    steel_dark = (68, 76, 86, 255)
    steel_mid = (108, 118, 130, 255)
    steel_hi = (165, 176, 188, 255)
    # Curved pistol-cut stock
    poly(d, [(72, 132), (176, 108), (190, 144), (112, 182), (62, 168)], wood_dark)
    d.line([(88, 144), (172, 122)], fill=wood_hi, width=6)
    # Receiver block + break latch
    rrect(d, [170, 96, 258, 142], 8, steel_mid)
    d.rectangle([182, 102, 246, 114], fill=steel_hi)
    # Trigger guard & triggers
    d.arc([168, 132, 224, 168], 0, 180, fill=INK, width=8)
    # Short over-under twin barrels
    rrect(d, [252, 92, 428, 114], 4, steel_mid)
    rrect(d, [252, 112, 422, 132], 4, steel_dark)
    d.line([260, 98, 418, 98], fill=steel_hi, width=5)
    # Wooden forend grip under barrel
    poly(d, [(254, 126), (344, 126), (336, 152), (254, 148)], wood_dark)
    # Muzzle bore highlight
    d.rectangle([418, 94, 430, 130], fill=INK)
    return finish(img)


def draw_machine_pistol():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    frame = (58, 63, 70, 255)
    slide = (92, 99, 110, 255)
    slide_hi = (150, 160, 172, 255)
    grip = (38, 42, 46, 255)
    # Folding wire stock folded along rear/under or stub
    rrect(d, [112, 92, 168, 122], 6, frame)
    # Extended 20-rd stick mag angled down-left
    poly(d, [(196, 128), (232, 128), (212, 212), (176, 212)], (48, 52, 58, 255))
    d.line([(206, 142), (192, 200)], fill=(120, 128, 138, 255), width=4)
    # Pistol grip + trigger guard
    poly(d, [(136, 118), (186, 118), (168, 184), (124, 176)], grip)
    d.rectangle([180, 118, 226, 148], fill=None, outline=INK, width=7)
    # Chunky upper receiver / shroud + vented barrel
    rrect(d, [128, 72, 344, 122], 8, slide)
    d.rectangle([140, 80, 336, 92], fill=slide_hi)
    # Cooling slots on barrel shroud
    for sx in (260, 282, 304, 326):
        rrect(d, [sx, 86, sx + 12, 110], 3, INK)
    # Forward comp barrel & foregrip strap
    rrect(d, [340, 84, 412, 110], 4, frame)
    rrect(d, [286, 118, 322, 158], 6, grip)
    # Iron sights
    d.rectangle([140, 62, 156, 74], fill=INK)
    d.rectangle([322, 62, 336, 74], fill=INK)
    return finish(img)


def draw_combat_shotgun():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    body = (52, 58, 66, 255)
    metal = (96, 106, 116, 255)
    hi = (158, 168, 180, 255)
    poly_tan = (98, 92, 74, 255)
    # Tactical polymer stock + recoil pad
    poly(d, [(50, 96), (174, 92), (178, 134), (50, 160)], poly_tan)
    d.rectangle([42, 94, 58, 162], fill=(32, 35, 38, 255), outline=INK, width=6)
    # Pistol grip + trigger guard
    poly(d, [(164, 124), (204, 124), (190, 176), (154, 170)], (40, 44, 48, 255))
    d.rectangle([200, 122, 240, 148], fill=None, outline=INK, width=7)
    # Receiver + top picatinny rail & reflex optic
    rrect(d, [168, 84, 304, 126], 6, metal)
    d.rectangle([182, 76, 294, 86], fill=body, outline=INK, width=5)
    rrect(d, [212, 56, 258, 78], 5, body)
    d.ellipse([236, 60, 250, 74], fill=(220, 64, 54, 255))
    # Heavy barrel + full-length mag tube + ribbed handguard
    rrect(d, [300, 86, 466, 106], 4, metal)
    d.line([308, 91, 460, 91], fill=hi, width=4)
    rrect(d, [300, 106, 446, 124], 4, body)
    rrect(d, [304, 102, 396, 134], 7, poly_tan)
    for rx in range(318, 388, 14):
        d.line([(rx, 106), (rx, 130)], fill=INK, width=4)
    return finish(img)


def draw_lever_action():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    walnut = (118, 66, 36, 255)
    walnut_hi = (156, 94, 52, 255)
    brass = (182, 144, 68, 255)
    steel = (82, 92, 104, 255)
    steel_hi = (156, 168, 182, 255)
    # Rifle buttstock
    poly(d, [(36, 104), (176, 98), (180, 132), (36, 164)], walnut)
    d.line([(56, 122), (168, 108)], fill=walnut_hi, width=6)
    # Brass / blued receiver
    rrect(d, [172, 92, 254, 134], 6, brass)
    d.rectangle([186, 98, 240, 110], fill=(220, 184, 104, 255))
    # Iconic big finger-loop lever under wrist
    d.rounded_rectangle([144, 128, 224, 166], radius=16, fill=None, outline=INK, width=10)
    d.rounded_rectangle([144, 128, 224, 166], radius=16, fill=None, outline=steel, width=4)
    # Octagonal barrel + under-barrel tube magazine
    rrect(d, [252, 92, 476, 110], 3, steel)
    d.line([258, 96, 470, 96], fill=steel_hi, width=4)
    rrect(d, [252, 110, 456, 124], 3, (56, 62, 70, 255))
    # Walnut forend + barrel bands
    rrect(d, [254, 104, 378, 130], 5, walnut)
    d.rectangle([296, 90, 308, 130], fill=brass, outline=INK, width=4)
    d.rectangle([370, 90, 382, 130], fill=brass, outline=INK, width=4)
    # Hammer + front sight
    poly(d, [(172, 92), (158, 76), (178, 76)], steel)
    d.rectangle([458, 82, 468, 94], fill=INK)
    return finish(img)


def draw_burst_rifle():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    od = (74, 86, 68, 255)
    od_hi = (108, 122, 98, 255)
    gunmetal = (62, 68, 76, 255)
    hi = (140, 150, 162, 255)
    # Carbine collapsible stock
    poly(d, [(44, 92), (164, 94), (164, 128), (64, 154), (44, 154)], od)
    d.rectangle([92, 100, 146, 120], fill=gunmetal, outline=INK, width=5)
    # Pistol grip + curved 30-rd STANAG mag
    poly(d, [(164, 122), (200, 122), (186, 174), (154, 168)], (44, 48, 52, 255))
    poly(d, [(232, 124), (268, 124), (278, 188), (242, 194)], (84, 92, 102, 255))
    # Upper/lower receiver + tactical ACOG-style optic on carry rail
    rrect(d, [160, 86, 286, 126], 6, gunmetal)
    rrect(d, [186, 56, 256, 84], 8, (48, 54, 60, 255))
    d.line([194, 64, 248, 64], fill=hi, width=4)
    # Quad-rail handguard + gas block front sight + flash hider
    rrect(d, [284, 86, 392, 124], 6, od)
    d.line([292, 94, 384, 94], fill=od_hi, width=5)
    rrect(d, [390, 96, 468, 112], 3, gunmetal)
    poly(d, [(396, 96), (408, 66), (420, 66), (420, 96)], gunmetal)
    d.rectangle([456, 92, 474, 116], fill=(42, 46, 50, 255), outline=INK, width=5)
    return finish(img)


def draw_crossbow():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    wood = (88, 64, 46, 255)
    limb = (54, 60, 68, 255)
    cam = (176, 138, 64, 255)
    bolt_col = (210, 74, 62, 255)
    # Bowstring pulled back to latch
    d.line([(368, 30), (220, 108), (368, 192)], fill=(215, 222, 230, 255), width=6)
    # Swept bow limbs & cams viewed side-perspective (3/4 flat top-side iconic silhouette)
    poly(d, [(348, 96), (392, 30), (412, 34), (376, 102)], limb)
    poly(d, [(348, 120), (392, 192), (412, 188), (376, 114)], limb)
    d.ellipse([364, 22, 392, 50], fill=cam, outline=INK, width=6)
    d.ellipse([364, 174, 392, 202], fill=cam, outline=INK, width=6)
    # Stock & pistol grip + flight track
    poly(d, [(48, 102), (176, 96), (176, 126), (48, 152)], wood)
    poly(d, [(172, 118), (208, 118), (196, 168), (164, 162)], (42, 46, 50, 255))
    rrect(d, [168, 92, 392, 120], 6, (72, 80, 90, 255))
    # Scope on top
    rrect(d, [202, 64, 286, 88], 6, (44, 48, 54, 255))
    # Loaded broadhead bolt protruding past riser
    d.line([(228, 100), (456, 100)], fill=(210, 218, 226, 255), width=7)
    poly(d, [(444, 88), (478, 100), (444, 112)], (196, 206, 216, 255))
    poly(d, [(224, 90), (252, 90), (242, 100)], bolt_col)
    # Foot stirrup at front
    d.arc([388, 92, 434, 134], -70, 70, fill=INK, width=7)
    return finish(img)


def draw_anti_materiel():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    steel = (70, 78, 88, 255)
    steel_hi = (150, 162, 176, 255)
    dark = (42, 46, 52, 255)
    # Heavy monopod + padded sniper stock
    rrect(d, [28, 90, 152, 146], 6, dark)
    d.rectangle([22, 88, 38, 152], fill=(28, 30, 34, 255), outline=INK, width=6)
    # Grip + chunky box mag
    poly(d, [(148, 126), (186, 126), (174, 178), (140, 172)], dark)
    poly(d, [(204, 126), (264, 126), (256, 184), (198, 180)], steel)
    # Massive upper receiver + huge long-range scope
    rrect(d, [144, 84, 308, 128], 6, steel)
    d.rectangle([156, 90, 298, 102], fill=steel_hi)
    rrect(d, [174, 52, 296, 78], 8, dark)
    d.rectangle([166, 48, 192, 82], fill=steel, outline=INK, width=6)
    d.rectangle([282, 46, 310, 82], fill=steel, outline=INK, width=6)
    # Heavy fluted barrel + folded bipod + massive 2-chamber tank muzzle brake
    rrect(d, [306, 92, 444, 114], 4, steel)
    d.line([312, 97, 438, 97], fill=steel_hi, width=4)
    # Bipod leg angled forward/down
    poly(d, [(320, 114), (344, 114), (374, 166), (356, 170)], dark)
    # Muzzle brake
    poly(d, [(438, 78), (490, 78), (490, 128), (438, 128)], (88, 96, 108, 255))
    d.rectangle([450, 88, 462, 118], fill=INK)
    d.rectangle([470, 88, 482, 118], fill=INK)
    return finish(img)


def draw_sledgehammer():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    hickory = (146, 94, 48, 255)
    hickory_hi = (182, 124, 68, 255)
    iron = (78, 86, 96, 255)
    iron_hi = (158, 170, 184, 255)
    # Long thick fiberglass/hickory shaft pointing right (+x)
    rrect(d, [34, 98, 408, 126], 8, hickory)
    d.line([(48, 106), (370, 106)], fill=hickory_hi, width=5)
    # Rubber grip tape at pommel end
    rrect(d, [34, 96, 148, 128], 8, (46, 50, 56, 255))
    # Heavy chamfered octagonal hammerhead at right end
    poly(
        d,
        [(366, 36), (434, 36), (446, 52), (446, 172), (434, 188), (366, 188), (354, 172), (354, 52)],
        iron,
    )
    poly(d, [(366, 44), (424, 44), (434, 56), (434, 96), (366, 96)], iron_hi, outline=iron_hi, width=2)
    poly(d, [(366, 36), (434, 36), (446, 52), (446, 172), (434, 188), (366, 188), (354, 172), (354, 52)], (0, 0, 0, 0), outline=INK, width=INK_W)
    return finish(img)


def draw_spear():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    ash = (132, 92, 54, 255)
    ash_hi = (168, 120, 74, 255)
    steel = (144, 156, 170, 255)
    edge = (216, 226, 236, 255)
    # Long shaft
    rrect(d, [22, 102, 376, 122], 7, ash)
    d.line([(36, 108), (360, 108)], fill=ash_hi, width=4)
    # Leather wrap grip
    rrect(d, [160, 99, 230, 125], 4, (84, 48, 34, 255))
    # Steel collar + flared leaf spearhead pointing right
    rrect(d, [356, 96, 396, 128], 4, (74, 82, 92, 255))
    poly(d, [(392, 104), (414, 80), (492, 112), (414, 144), (392, 120)], steel)
    poly(d, [(414, 86), (484, 112), (414, 112)], edge, outline=edge, width=1)
    poly(d, [(392, 104), (414, 80), (492, 112), (414, 144), (392, 120)], (0, 0, 0, 0), outline=INK, width=INK_W)
    d.line([(402, 112), (482, 112)], fill=INK, width=5)
    return finish(img)


def draw_hatchet():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    wood = (142, 88, 46, 255)
    wood_hi = (178, 118, 66, 255)
    steel = (96, 106, 118, 255)
    edge = (206, 216, 228, 255)
    # Curved camp hatchet handle
    poly(d, [(46, 102), (96, 94), (376, 92), (396, 118), (94, 124), (44, 134)], wood)
    d.line([(82, 104), (356, 102)], fill=wood_hi, width=5)
    # Axe head (poll up-left, sweeping curved sharp edge downward-right)
    poly(d, [(344, 62), (398, 62), (418, 128), (398, 178), (328, 168), (344, 118)], steel)
    poly(d, [(396, 118), (414, 128), (396, 174), (368, 170)], edge, outline=edge, width=1)
    poly(d, [(344, 62), (398, 62), (418, 128), (398, 178), (328, 168), (344, 118)], (0, 0, 0, 0), outline=INK, width=INK_W)
    return finish(img)


def draw_cleaver():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    wood = (110, 62, 34, 255)
    steel = (142, 154, 166, 255)
    edge = (218, 226, 236, 255)
    # Riveted butcher handle
    rrect(d, [54, 86, 198, 122], 8, wood)
    for rx in (86, 126, 166):
        d.ellipse([rx - 7, 97, rx + 7, 111], fill=(196, 184, 140, 255), outline=INK, width=4)
    # Tall rectangular heavy cleaver blade pointing right
    poly(d, [(194, 72), (448, 64), (456, 168), (194, 164)], steel)
    # Honed cutting edge along bottom + hang hole near tip
    poly(d, [(200, 146), (452, 148), (454, 166), (200, 162)], edge, outline=edge, width=1)
    poly(d, [(194, 72), (448, 64), (456, 168), (194, 164)], (0, 0, 0, 0), outline=INK, width=INK_W)
    d.ellipse([404, 80, 428, 104], fill=(0, 0, 0, 0), outline=INK, width=6)
    # Subtle dark blood smear on edge
    poly(d, [(310, 142), (410, 146), (424, 164), (326, 162)], (144, 28, 32, 190), outline=(144, 28, 32, 190), width=1)
    return finish(img)


def draw_riot_baton():
    img = new_canvas()
    d = ImageDraw.Draw(img)
    body = (44, 49, 56, 255)
    hi = (98, 108, 122, 255)
    grip = (30, 34, 38, 255)
    # Knurled rubber grip + wrist pommel + steel guard collar
    rrect(d, [40, 92, 168, 132], 10, grip)
    for gx in range(60, 158, 14):
        d.line([(gx, 96), (gx, 128)], fill=INK, width=4)
    # Side tonfa handle / guard
    rrect(d, [166, 86, 194, 138], 5, (118, 128, 140, 255))
    rrect(d, [188, 124, 218, 178], 8, grip)
    # Long polycarbonate/alloy impact shaft + rounded steel tip
    rrect(d, [192, 92, 464, 132], 12, body)
    d.line([(206, 102), (446, 102)], fill=hi, width=6)
    d.rounded_rectangle([430, 92, 464, 132], radius=12, fill=(136, 146, 158, 255), outline=INK, width=6)
    return finish(img)


GENERATORS = [
    ("sawed_off", draw_sawed_off),
    ("machine_pistol", draw_machine_pistol),
    ("combat_shotgun", draw_combat_shotgun),
    ("lever_action", draw_lever_action),
    ("burst_rifle", draw_burst_rifle),
    ("crossbow", draw_crossbow),
    ("anti_materiel", draw_anti_materiel),
    ("sledgehammer", draw_sledgehammer),
    ("spear", draw_spear),
    ("hatchet", draw_hatchet),
    ("cleaver", draw_cleaver),
    ("riot_baton", draw_riot_baton),
]


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(CONTACT_SHEET), exist_ok=True)
    rendered = []
    for wid, fn in GENERATORS:
        spr = fn()
        out_path = os.path.join(OUT_DIR, f"weapon_{wid}.png")
        spr.save(out_path, "PNG")
        rendered.append((wid, spr))
        print(f"Saved {out_path} ({spr.size})")

    cw, ch = 160, 88
    cols = 4
    rows = math.ceil(len(rendered) / cols)
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (34, 38, 46, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, (wid, spr) in enumerate(rendered):
        cx = (idx % cols) * cw
        cy = (idx // cols) * ch
        draw.rectangle([cx + 6, cy + 6, cx + cw - 6, cy + ch - 24], fill=(54, 60, 70, 255), outline=(80, 88, 100, 255))
        sheet.paste(spr, (cx + (cw - spr.width) // 2, cy + 8), spr)
        draw.text((cx + 10, cy + ch - 20), wid, fill=(235, 240, 245, 255))
    sheet.save(CONTACT_SHEET, "PNG")
    print(f"Saved contact sheet: {CONTACT_SHEET}")


if __name__ == "__main__":
    main()
