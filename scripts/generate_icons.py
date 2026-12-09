from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "public" / "icons"
SPRITE_PATH = ROOT / "public" / "assets" / "sprites" / "survivor_melee.png"


def make_icon(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGBA", (size, size), (11, 15, 20, 255))
    draw = ImageDraw.Draw(img)

    # Radial atmospheric glow at center
    cx = size // 2
    cy = size // 2
    max_r = int(size * (0.34 if maskable else 0.44))

    for step in range(max_r, 0, -4):
        t = 1 - (step / max_r)
        r_col = int(11 + t * 24)
        g_col = int(18 + t * 34)
        b_col = int(26 + t * 24)
        draw.ellipse((cx - step, cy - step, cx + step, cy + step), fill=(r_col, g_col, b_col, 255))

    # Tactical amber radar rings
    outer_w = max(2, int(size * 0.025))
    draw.ellipse(
        (cx - max_r, cy - max_r, cx + max_r, cy + max_r),
        outline=(245, 158, 11, 230),
        width=outer_w,
    )
    inner_r = int(max_r * 0.72)
    draw.ellipse(
        (cx - inner_r, cy - inner_r, cx + inner_r, cy + inner_r),
        outline=(52, 211, 153, 120),
        width=max(1, outer_w // 2),
    )

    # Crosshair ticks
    tick_len = int(max_r * 0.22)
    tick_w = max(2, int(size * 0.018))
    draw.line((cx, cy - max_r - tick_len // 3, cx, cy - max_r + tick_len), fill=(250, 204, 21, 230), width=tick_w)
    draw.line((cx, cy + max_r - tick_len, cx, cy + max_r + tick_len // 3), fill=(250, 204, 21, 230), width=tick_w)
    draw.line((cx - max_r - tick_len // 3, cy, cx - max_r + tick_len, cy), fill=(250, 204, 21, 230), width=tick_w)
    draw.line((cx + max_r - tick_len, cy, cx + max_r + tick_len // 3, cy), fill=(250, 204, 21, 230), width=tick_w)

    # Composite survivor sprite if available, rotated slightly for dynamic top-down silhouette
    if SPRITE_PATH.exists():
        spr = Image.open(SPRITE_PATH).convert("RGBA")
        target = int(size * (0.44 if maskable else 0.56))
        spr_ratio = spr.width / max(1, spr.height)
        w = int(target * spr_ratio)
        h = target
        spr = spr.resize((w, h), Image.Resampling.LANCZOS)
        spr = spr.rotate(32, resample=Image.Resampling.BICUBIC, expand=True)
        img.alpha_composite(spr, (cx - spr.width // 2, cy - spr.height // 2))

    # Small crimson blood-plague accent pip on upper right
    pip_r = max(4, int(size * 0.048))
    px = cx + int(max_r * 0.62)
    py = cy - int(max_r * 0.62)
    draw.ellipse((px - pip_r, py - pip_r, px + pip_r, py + pip_r), fill=(225, 29, 72, 255), outline=(254, 205, 211, 220), width=max(1, pip_r // 4))

    return img


def main() -> None:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    make_icon(192, maskable=False).save(OUT_DIR / "icon-192.png", format="PNG")
    make_icon(512, maskable=False).save(OUT_DIR / "icon-512.png", format="PNG")
    make_icon(512, maskable=True).save(OUT_DIR / "icon-maskable-512.png", format="PNG")
    make_icon(180, maskable=False).save(OUT_DIR / "apple-touch-icon.png", format="PNG")
    print("Generated PWA icons in", OUT_DIR)


if __name__ == "__main__":
    main()
