#!/usr/bin/env python3
"""Restore the Faculty of Engineering crest into public/icons/logo-faculty.webp.

The slot next to the university seal used to carry the *Electrical Engineering
department* crest. The site covers every department now, so the crest that
belongs there is the faculty's own — "كلية الهندسة _ جامعة الأزهر / FACULTY OF
ENGINEERING _ AL-AZHAR UNIVERSITY, 1961".

The only copy of that crest in circulation is a JPEG scan (the faculty's own
site, eng-azhar.net, has been unreachable), and it needs three repairs before
it can sit beside a clean 300px seal at 34px in a navbar:

  round      the scan is squashed — the crest is an ellipse 405x370, not a
             circle. Beside the perfectly round university seal that reads as
             a rendering bug, so the vertical axis is stretched back out.
  cut out    the scan is on white. The navbar is near-black, so a white square
             would frame it. Everything outside the crest becomes transparent,
             feathered so the rim keeps its anti-aliasing.
  sharpen    supersample -> unsharp -> downsample, which recovers the ring
             lettering that JPEG had mushed at this size, plus a measured lift
             of saturation and contrast. The scan is a washed-out cream that
             disappeared against the navbar next to the university seal's
             strong gold; the lift is sized to make the pair read as one set
             without turning the crest a colour it isn't.

The share card carries the same crest; scripts/patch-og-card.py puts it there.

Usage: python3 scripts/make-faculty-logo.py      (needs Pillow + numpy)
Writes public/icons/logo-faculty.webp. Bump CACHE_VERSION in public/sw.js after
running it — the crest is precached — and re-run patch-og-card.py.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageEnhance, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "scripts" / "assets" / "faculty-seal-source.jpg"
OUT = ROOT / "public" / "icons" / "logo-faculty.webp"

# Matches logo-university.webp, so the pair is one set at any display size.
SIZE = 300
# Supersample factor. The repair is a resample either way; doing it at 6x and
# reducing once at the end is what keeps the ring lettering legible.
SS = 6
# Ink threshold for finding the crest's rim in the scan. High enough to ignore
# the scanner's grey halo, low enough to catch the whole black outer stroke.
INK = 60
# Colour lift. Past ~1.8 saturation the gold goes neon and stops looking like
# the crest; below ~1.4 the ring vanishes into the dark navbar at 34px.
SATURATION = 1.6
CONTRAST = 1.14


def fit_ellipse(mask: np.ndarray) -> tuple[float, float, float, float]:
    """Least-squares conic through the crest's outer boundary.

    Returns (cx, cy, semi_x, semi_y). The scan's crest is axis-aligned to
    within a tenth of a degree, so rotation is fitted, checked, and dropped.
    """
    h, w = mask.shape
    pts = []
    for y in range(h):
        xs = np.where(mask[y])[0]
        if len(xs) > 5:
            pts += [(xs.min(), y), (xs.max(), y)]
    for x in range(w):
        ys = np.where(mask[:, x])[0]
        if len(ys) > 5:
            pts += [(x, ys.min()), (x, ys.max())]
    pts = np.array(pts, float)
    x, y = pts[:, 0], pts[:, 1]

    # a x^2 + b xy + c y^2 + d x + e y - 1 = 0
    a, b, c, d, e = np.linalg.lstsq(
        np.c_[x * x, x * y, y * y, x, y], np.ones(len(x)), rcond=None
    )[0]
    den = b * b - 4 * a * c
    cx = (2 * c * d - b * e) / den
    cy = (2 * a * e - b * d) / den
    num = 2 * (a * e * e + c * d * d - b * b - b * d * e + 4 * a * c)
    t = np.hypot(a - c, b)
    ax1 = -np.sqrt(num * ((a + c) + t)) / den
    ax2 = -np.sqrt(num * ((a + c) - t)) / den
    theta = np.degrees(0.5 * np.arctan2(b, a - c))
    if abs(theta) > 2:
        sys.exit(f"crest is rotated {theta:.1f}deg — this script assumes upright")
    # theta ~ 0 means axis 1 is the x axis.
    return cx, cy, max(ax1, ax2), min(ax1, ax2)


def main() -> None:
    if not SRC.exists():
        sys.exit(f"missing source scan: {SRC}")

    src = Image.open(SRC).convert("RGB")
    a = np.asarray(src).astype(int)
    mask = np.abs(a - 255).sum(axis=2) > INK
    # The scan carries a one-pixel dark rule along its bottom edge; it is not
    # part of the crest and would drag the fit down.
    mask[-1, :] = False

    cx, cy, sx, sy = fit_ellipse(mask)
    print(f"crest: centre ({cx:.1f}, {cy:.1f})  semi-axes {sx:.1f} x {sy:.1f}")

    # Rounding it out: scale each axis so both land on the same radius. The
    # inner margin keeps the rim off the very edge of the canvas, where the
    # browser's own downscale would clip it.
    radius = SIZE * SS * 0.5 - SS
    big = SIZE * SS
    scaled = src.resize(
        (round(src.width * radius / sx), round(src.height * radius / sy)),
        Image.LANCZOS,
    )
    # Where the crest's centre landed after that resize.
    ox = cx * radius / sx - big / 2
    oy = cy * radius / sy - big / 2
    crest = scaled.crop((round(ox), round(oy), round(ox) + big, round(oy) + big))
    crest = crest.filter(ImageFilter.UnsharpMask(radius=2 * SS, percent=60, threshold=3))
    crest = ImageEnhance.Color(crest).enhance(SATURATION)
    crest = ImageEnhance.Contrast(crest).enhance(CONTRAST)

    # Cut out: opaque inside the rim, transparent outside, one output pixel of
    # feather across the boundary so the rim does not come back jagged.
    yy, xx = np.mgrid[0:big, 0:big]
    dist = np.hypot(xx - big / 2, yy - big / 2)
    alpha = np.clip((radius + SS / 2 - dist) / SS, 0, 1) * 255

    out = Image.merge("RGBA", (*crest.split(), Image.fromarray(alpha.astype(np.uint8))))
    out = out.resize((SIZE, SIZE), Image.LANCZOS)
    out.save(OUT, "WEBP", quality=92, method=6)
    print(f"wrote {OUT.relative_to(ROOT)}  {OUT.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
