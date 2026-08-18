#!/usr/bin/env python3
"""Keep public/icons/og-image.png — the link-share card — current.

The card is a flat PNG with its text baked in, and the script that drew it
(gen_brand_assets.py) has drifted away from what shipped: stale asset paths, a
department line the card hasn't carried for a long time. Re-running that would
replace the live card with an older design, so the two things that actually
went out of date are patched onto the card in place instead.

  crest     the left slot is the university seal, the right one was the
            *Electrical Engineering department* crest. The site covers every
            department now, so it carries the faculty's own crest — the one
            scripts/make-faculty-logo.py builds. Run that first.

  tagline   "of Al-Azhar Engineering" -> "of Al-Azhar University" (owner's
            wording). Redrawn rather than re-laid-out: the band is rebuilt
            from the card's own background, then the line is re-centred.

Both patches are idempotent — the crest is drawn over itself, and the tagline
band is rebuilt from background before the text goes back on.

Usage: python3 scripts/patch-og-card.py       (needs Pillow + numpy)
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OG = ROOT / "public" / "icons" / "og-image.png"
CREST = ROOT / "public" / "icons" / "logo-faculty.webp"

# Where the crest sits on the card (left, top, size), found by matching the old
# crest against it. Its twin, the university seal, is at x=507.
CREST_BOX = (609, 46, 84)

TAGLINE = "The people and projects of Al-Azhar University"
# Recovered from the card itself: Inter SemiBold 27 reproduces the old line's
# ink box to the pixel (631 x 26). The card's own font stack, not a guess.
FONT_PATH = "/usr/share/fonts/rsms-inter-fonts/Inter-SemiBold.ttf"
FONT_SIZE = 27
INK_TOP = 296  # cap-height row of the line, kept so the card's rhythm holds
CARD_MID_X = 600
TEXT_FILL = (240, 240, 255)

# The band to rebuild before redrawing. Wider than the old ink so a shorter or
# longer replacement can't leave a stub of the previous wording behind.
BAND = (200, 288, 1000, 330)  # left, top, right, bottom
# A row inside the band's background but clear of any text, copied across it.
CLEAN_ROW = 334
# The background's horizontal grid lines, which that clean row doesn't carry.
# Measured as a delta from a text-free column range so the vertical grid
# lines — the only way the background varies with x — are preserved.
GRID_ROWS = (320,)
CLEAR_COLS = slice(60, 270)


def rebuild_band(card: Image.Image) -> None:
    """Repaint the tagline band with the card's own background."""
    a = np.asarray(card).astype(int)
    left, top, right, bottom = BAND
    base = a[CLEAN_ROW].copy()
    for y in range(top, bottom):
        row = base.copy()
        if y in GRID_ROWS:
            delta = a[y, CLEAR_COLS].mean(axis=0) - base[CLEAR_COLS].mean(axis=0)
            row = np.clip(row + delta, 0, 255)
        a[y, left:right] = row[left:right]
    card.paste(Image.fromarray(a.astype(np.uint8)), (0, 0))


def ink_box(font: ImageFont.FreeTypeFont, text: str) -> tuple[int, int, int, int]:
    """Bounding box of the drawn pixels, which is not the layout box."""
    probe = Image.new("L", (1400, 120), 0)
    ImageDraw.Draw(probe).text((40, 40), text, font=font, fill=255)
    ys, xs = np.where(np.asarray(probe) > 120)
    return xs.min() - 40, ys.min() - 40, xs.max() - 40, ys.max() - 40


def main() -> None:
    if not OG.exists():
        sys.exit(f"missing card: {OG}")
    if not Path(FONT_PATH).exists():
        sys.exit(f"missing font: {FONT_PATH} (dnf install rsms-inter-fonts)")

    card = Image.open(OG).convert("RGB")

    if CREST.exists():
        x, y, size = CREST_BOX
        crest = Image.open(CREST).convert("RGBA").resize((size, size), Image.LANCZOS)
        card = card.convert("RGBA")
        card.alpha_composite(crest, (x, y))
        card = card.convert("RGB")
        print(f"crest  <- {CREST.name} at {CREST_BOX}")
    else:
        print(f"crest  skipped — run make-faculty-logo.py first ({CREST.name} missing)")

    rebuild_band(card)
    font = ImageFont.truetype(FONT_PATH, FONT_SIZE)
    dx0, dy0, dx1, _ = ink_box(font, TAGLINE)
    # Place by ink, not by advance width: centring on the advance leaves a line
    # that ends in a narrow glyph looking a pixel or two off centre.
    ImageDraw.Draw(card).text(
        (CARD_MID_X - (dx0 + dx1) / 2, INK_TOP - dy0), TAGLINE, font=font, fill=TEXT_FILL
    )
    print(f"tagline <- {TAGLINE!r}")

    card.save(OG, "PNG", optimize=True)
    print(f"wrote {OG.relative_to(ROOT)}  {OG.stat().st_size:,} bytes")


if __name__ == "__main__":
    main()
