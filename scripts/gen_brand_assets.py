#!/usr/bin/env python3
"""Regenerate EECE-Azhar brand assets (OG image + PWA icons) in the electric theme.

Palette (matches style.css):
  bg deep      #020b12
  cyan accent  #22d3ee   light cyan #a5f3fc / #67e8f9
  blue accent  #3b82f6 / #2563eb
  amber spark  #fbbf24 / #f59e0b
"""
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
import math

ROOT = "/media/Local-Disk2/My_Projects/EECE-Azhar"
FONT = f"{ROOT}/font/PoetsenOne-Regular.ttf"
ICONS = f"{ROOT}/icons"

# ─── Electric palette ───
BG = (2, 11, 18)
CYAN = (34, 211, 238)
CYAN_L = (165, 243, 252)
CYAN_M = (103, 232, 249)
BLUE = (59, 130, 246)
BLUE_D = (37, 99, 235)
AMBER = (251, 191, 36)
AMBER_D = (245, 158, 11)


def hgrad(size, stops):
    """Horizontal multi-stop gradient image."""
    w, h = size
    img = Image.new("RGB", (w, 1))
    px = img.load()
    n = len(stops) - 1
    for x in range(w):
        t = x / max(w - 1, 1) * n
        i = min(int(t), n - 1)
        f = t - i
        c0, c1 = stops[i], stops[i + 1]
        px[x, 0] = tuple(round(c0[k] + (c1[k] - c0[k]) * f) for k in range(3))
    return img.resize((w, h))


def dgrad(size, c0, c1):
    """Diagonal (TL→BR) gradient."""
    w, h = size
    base = Image.new("L", (w + h, 1))
    px = base.load()
    for x in range(w + h):
        px[x, 0] = round(255 * x / (w + h - 1))
    mask = Image.new("L", (w, h))
    for y in range(h):
        mask.paste(base.crop((y, 0, y + w, 1)), (0, y))
    a = Image.new("RGB", (w, h), c0)
    b = Image.new("RGB", (w, h), c1)
    return Image.composite(b, a, mask)


def glow(canvas, xy, r, color, alpha, blur):
    """Additive soft radial glow."""
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    x, y = xy
    d.ellipse([x - r, y - r, x + r, y + r], fill=color + (alpha,))
    layer = layer.filter(ImageFilter.GaussianBlur(blur))
    canvas.alpha_composite(layer)


def circuits(canvas, traces, pads, width=3, alpha=60, pad_alpha=90, amber_pads=()):
    """Draw circuit board traces and pads."""
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    for pts in traces:
        pts_int = [(int(x), int(y)) for x, y in pts]
        d.line(pts_int, fill=CYAN + (alpha,), width=width, joint="curve")
    for i, (x, y) in enumerate(pads):
        col = AMBER_D if i in amber_pads else CYAN
        a = pad_alpha + 20 if i in amber_pads else pad_alpha
        r = width * 2
        xi, yi = int(x), int(y)
        d.ellipse([xi - r, yi - r, xi + r, yi + r], fill=col + (a,))
        d.ellipse([xi - r + width, yi - r + width, xi + r - width, yi + r - width], fill=BG + (255,))
    canvas.alpha_composite(layer)


def grid_overlay(canvas, step, alpha):
    """Subtle grid lines."""
    layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    w, h = canvas.size
    for x in range(0, w, step):
        d.line([(x, 0), (x, h)], fill=CYAN + (alpha,), width=1)
    for y in range(0, h, step):
        d.line([(0, y), (w, y)], fill=CYAN + (alpha,), width=1)
    canvas.alpha_composite(layer)


def grad_text(canvas, center, text, font, stops):
    """Text filled with a horizontal gradient + soft glow behind."""
    mask = Image.new("L", canvas.size, 0)
    ImageDraw.Draw(mask).text(center, text, font=font, fill=255, anchor="mm")
    # glow behind
    gl = mask.filter(ImageFilter.GaussianBlur(14))
    tint = Image.new("RGBA", canvas.size, CYAN + (255,))
    glow_mask = gl.point(lambda v: v // 3)
    glow_layer = Image.composite(tint, Image.new("RGBA", canvas.size, (0, 0, 0, 0)), glow_mask)
    canvas.alpha_composite(glow_layer)
    # gradient-filled text
    g = hgrad(canvas.size, stops).convert("RGBA")
    canvas.paste(g, (0, 0), mask)


def spaced_text(canvas, center, text, font, fill, spacing):
    """Letter-spaced centered text."""
    d = ImageDraw.Draw(canvas)
    widths = []
    for ch in text:
        bb = d.textbbox((0, 0), ch, font=font)
        widths.append(bb[2] - bb[0] if ch != " " else font.size * 0.45)
    total = sum(widths) + spacing * (len(text) - 1)
    x = center[0] - total / 2
    for ch, w in zip(text, widths):
        d.text((x + w / 2, center[1]), ch, font=font, fill=fill, anchor="mm")
        x += w + spacing
    return total


def draw_cap(canvas, cx, cy, s, color=(255, 255, 255, 255)):
    """Mortarboard: diamond board + rounded base + tassel."""
    d = ImageDraw.Draw(canvas)
    bw, bh = 1.05 * s, 0.52 * s
    d.polygon([(cx, cy - bh), (cx + bw, cy), (cx, cy + bh), (cx - bw, cy)], fill=color)
    hw, top, bot = 0.52 * s, cy + 0.12 * s, cy + 0.62 * s
    d.rounded_rectangle([cx - hw, top, cx + hw, bot], radius=0.16 * s, fill=color)
    d.polygon([(cx, cy - bh), (cx + bw, cy), (cx, cy + bh), (cx - bw, cy)], fill=color)
    tx = cx + bw * 0.92
    d.line([(tx, cy + 0.04 * s), (tx, cy + 0.72 * s)], fill=color, width=max(2, round(0.07 * s)))
    r = 0.10 * s
    d.ellipse([tx - r, cy + 0.72 * s - r, tx + r, cy + 0.72 * s + r], fill=color)


def circle_logo(path, size, ring=(255, 255, 255)):
    """Load a logo, crop it into a circle with a ring border."""
    logo = Image.open(path).convert("RGBA")
    logo = ImageOps.fit(logo, (size, size), Image.LANCZOS)
    out = Image.new("RGBA", (size + 16, size + 16), (0, 0, 0, 0))
    d = ImageDraw.Draw(out)
    d.ellipse([0, 0, size + 15, size + 15], fill=ring + (255,))
    m = Image.new("L", (size, size), 0)
    ImageDraw.Draw(m).ellipse([0, 0, size - 1, size - 1], fill=255)
    out.paste(logo, (8, 8), m)
    return out


def rounded_rect(img, radius):
    """Apply rounded corners to an image."""
    m = Image.new("L", img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, img.size[0] - 1, img.size[1] - 1], radius=radius, fill=255)
    out = Image.new("RGBA", img.size, (0, 0, 0, 0))
    out.paste(img, (0, 0), m)
    return out


# ════════════════════════════════════════════════════════════════════
#  OG IMAGE  1200 × 630
# ════════════════════════════════════════════════════════════════════
print("Generating og-image.png …")
W, H = 1200, 630
og = Image.new("RGBA", (W, H), BG + (255,))

# Ambient glows
glow(og, (140, 90), 300, CYAN, 70, 130)
glow(og, (1080, 300), 280, BLUE, 70, 130)
glow(og, (600, 640), 260, AMBER_D, 45, 130)

# Grid + circuit traces
grid_overlay(og, 44, 10)
circuits(
    og,
    traces=[
        [(40, 120), (150, 120), (200, 170), (200, 300)],
        [(1160, 90), (1040, 90), (990, 140), (990, 250)],
        [(70, 520), (170, 520), (220, 470)],
        [(1130, 500), (1030, 500), (980, 550)],
        [(320, 40), (320, 110), (370, 160)],
        [(880, 590), (880, 520), (830, 470)],
    ],
    pads=[(40, 120), (200, 300), (1160, 90), (990, 250), (70, 520), (220, 470),
          (1130, 500), (980, 550), (320, 40), (370, 160), (880, 590), (830, 470)],
    width=3, alpha=55, pad_alpha=85, amber_pads=(3, 5, 10),
)

# University + faculty logos
try:
    lu = circle_logo(f"{ICONS}/logo-university.webp", 88)
    lf = circle_logo(f"{ICONS}/logo-faculty.webp", 88)
    og.alpha_composite(lu, (W // 2 - 110, 52))
    og.alpha_composite(lf, (W // 2 + 6, 52))
except Exception as e:
    print("  logo skip:", e)

# Mortarboard cap
draw_cap(og, W // 2, 208, 34, color=AMBER + (255,))

# Fonts
f_dept = ImageFont.truetype(FONT, 42)
f_big = ImageFont.truetype(FONT, 104)
f_pill = ImageFont.truetype(FONT, 34)
f_foot = ImageFont.truetype(FONT, 30)

# Department name
d = ImageDraw.Draw(og)
d.text((W // 2, 285), "Electronics & Communication Engineering",
       font=f_dept, fill=(255, 255, 255, 255), anchor="mm")

# "Class of 2026" gradient text
grad_text(og, (W // 2, 375), "Class of 2026", f_big,
          [(255, 255, 255), CYAN_L, (96, 165, 250)])

# Pill: YEARBOOK · PROJECTS  (NO countdown)
# Measure actual text width first, then build pill to fit
pill_text = "YEARBOOK · PROJECTS"
pill_spacing = 6
_tmp = Image.new("RGBA", (1, 1))
_d = ImageDraw.Draw(_tmp)
_widths = []
for _ch in pill_text:
    _bb = _d.textbbox((0, 0), _ch, font=f_pill)
    _widths.append(_bb[2] - _bb[0] if _ch != " " else f_pill.size * 0.45)
text_w = sum(_widths) + pill_spacing * (len(pill_text) - 1)
pill_pad_x = 50          # horizontal padding each side
pill_w = int(text_w + pill_pad_x * 2)
pill_h = 66
py = 470
pill_r = pill_h // 2     # perfect capsule radius

pill_glow = Image.new("RGBA", og.size, (0, 0, 0, 0))
ImageDraw.Draw(pill_glow).rounded_rectangle(
    [W // 2 - pill_w // 2, py, W // 2 + pill_w // 2, py + pill_h],
    radius=pill_r, fill=CYAN + (110,))
og.alpha_composite(pill_glow.filter(ImageFilter.GaussianBlur(18)))

pill = hgrad((pill_w, pill_h), [CYAN, BLUE_D]).convert("RGBA")
pm = Image.new("L", (pill_w, pill_h), 0)
ImageDraw.Draw(pm).rounded_rectangle([0, 0, pill_w - 1, pill_h - 1], radius=pill_r, fill=255)
og.paste(pill, (W // 2 - pill_w // 2, py), pm)
spaced_text(og, (W // 2, py + pill_h // 2 - 2),
            pill_text, f_pill, (255, 255, 255, 255), pill_spacing)

# Footer
d = ImageDraw.Draw(og)
d.text((W // 2, 588), "Faculty of Engineering · Al-Azhar University",
       font=f_foot, fill=(159, 190, 210, 255), anchor="mm")

og.convert("RGB").save(f"{ICONS}/og-image.png", optimize=True)
print("  ✓ og-image.png  1200×630")


# ════════════════════════════════════════════════════════════════════
#  APP ICON ART  512 × 512
# ════════════════════════════════════════════════════════════════════
def icon_art(size=512):
    """Icon artwork at a given size."""
    art = dgrad((size, size), (7, 40, 60), (16, 55, 118)).convert("RGBA")
    s = size / 512

    glow(art, (int(110 * s), int(96 * s)), int(190 * s), CYAN, 80, int(90 * s))
    glow(art, (int(420 * s), int(430 * s)), int(180 * s), BLUE, 80, int(90 * s))

    circuits(
        art,
        traces=[
            [(30 * s, 120 * s), (110 * s, 120 * s), (150 * s, 160 * s)],
            [(480 * s, 400 * s), (410 * s, 400 * s), (370 * s, 440 * s)],
            [(440 * s, 60 * s), (440 * s, 130 * s), (400 * s, 170 * s)],
            [(70 * s, 460 * s), (70 * s, 396 * s), (110 * s, 356 * s)],
        ],
        pads=[(30 * s, 120 * s), (150 * s, 160 * s),
              (480 * s, 400 * s), (370 * s, 440 * s),
              (440 * s, 60 * s), (70 * s, 460 * s)],
        width=max(2, round(4 * s)), alpha=80, pad_alpha=120, amber_pads=(1, 3),
    )

    # Mortarboard
    draw_cap(art, size / 2, 172 * s, 78 * s)

    # "EECE"
    de = ImageDraw.Draw(art)
    de.text((size / 2, 330 * s), "EECE",
            font=ImageFont.truetype(FONT, round(118 * s)),
            fill=(255, 255, 255, 255), anchor="mm")

    # "2026"
    spaced_text(art, (size / 2, 424 * s), "2026",
                ImageFont.truetype(FONT, round(56 * s)),
                (125, 220, 245, 255), 14 * s)
    return art


print("Generating icon-512.png …")
art512 = icon_art(512)
rounded_rect(art512, 115).save(f"{ICONS}/icon-512.png", optimize=True)
print("  ✓ icon-512.png  512×512")

print("Generating icon-192.png …")
rounded_rect(art512, 115).resize((192, 192), Image.LANCZOS).save(
    f"{ICONS}/icon-192.png", optimize=True)
print("  ✓ icon-192.png  192×192")

print("Generating maskable-512.png …")
# Maskable: full-bleed, no border — the OS applies its own mask shape
icon_art(512).convert("RGB").save(f"{ICONS}/maskable-512.png", optimize=True)
print("  ✓ maskable-512.png  512×512")

print("Generating apple-touch-icon.png …")
apple = icon_art(512)
rounded_rect(apple, 115).resize((180, 180), Image.LANCZOS).save(
    f"{ICONS}/apple-touch-icon.png", optimize=True)
print("  ✓ apple-touch-icon.png  180×180")

# ════════════════════════════════════════════════════════════════════
#  WEBSITEICON  64 × 64  (mini badge)
# ════════════════════════════════════════════════════════════════════
print("Generating websiteicon.png …")
mini = dgrad((256, 256), (7, 40, 60), (16, 55, 118)).convert("RGBA")
glow(mini, (52, 48), 95, CYAN, 90, 45)
glow(mini, (210, 215), 90, BLUE, 90, 45)
draw_cap(mini, 128, 118, 62)
spaced_text(mini, (128, 205), "2026",
            ImageFont.truetype(FONT, 46), (125, 220, 245, 255), 6)
rounded_rect(mini, 56).resize((64, 64), Image.LANCZOS).save(
    f"{ICONS}/websiteicon.png", optimize=True)
print("  ✓ websiteicon.png  64×64")

# ════════════════════════════════════════════════════════════════════
#  FAVICON.ICO  16/32/48
# ════════════════════════════════════════════════════════════════════
print("Generating favicon.ico …")
fav = rounded_rect(mini, 56)
fav.resize((48, 48), Image.LANCZOS).save(
    f"{ICONS}/favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])
print("  ✓ favicon.ico  16/32/48")

print("\n✅ All brand assets regenerated in electric theme!")
