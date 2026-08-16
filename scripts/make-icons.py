#!/usr/bin/env python3
"""Generate the site's icon set — favicon, PWA icons, apple-touch icon.

One geometry, one palette, every size derived from it. The old set was two
unrelated marks (a navy "AZHAR" wordmark tile for the PWA, a flat letter "A"
for the browser tab) and neither matched the site's own art direction, so the
tab, the install prompt and the OG card looked like three different products.

The mark: a mortarboard whose tassel ends in a circuit node, in the site's
electric cyan on the deep-navy tile (--accent #22d3ee on --bg-deep #020b12,
public/style.css) — the same two colours as icons/og-image.png.

Three variants, because the same drawing cannot serve every slot:

  tile     rounded square, decorative traces  -> icon-192/512, apple-touch
  flat     square, mark inside the 80% safe   -> maskable-512 (Android crops
           circle, no decoration                 it to a circle/squircle)
  favicon  mark scaled up, decoration dropped -> favicon.svg/.ico, 64px png
           flat fills, thicker tassel            (at 16px only silhouette
                                                  and contrast survive)

Usage: python3 scripts/make-icons.py     (needs inkscape + ImageMagick)
Writes public/icons/*.png|svg and public/favicon.ico. Re-run after editing
any geometry or colour below; nothing else in the repo generates these.
"""

from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "public" / "icons"

# --- palette (public/style.css) ------------------------------------------
ACCENT = "#22d3ee"  # --accent
DEEP = "#020b12"  # --bg-deep, also manifest theme_color
MID = "#06192c"  # the tile gradient's midpoint, used where it must be flat

# --- geometry, in the 512 grid the mark was drawn on ---------------------
# Bounding box of the whole mark, used to place it optically centred: the
# tassel hangs off the right, so centring the BOX puts the cap visibly left.
MARK_BOX = (94, 138, 468, 306)  # x0, y0, x1, y1
MARK_CX = (MARK_BOX[0] + MARK_BOX[2]) / 2
MARK_CY = (MARK_BOX[1] + MARK_BOX[3]) / 2

BOARD = "M256 138 L418 198 L256 258 L94 198 Z"
BODY = "M163 204 H349 L345 256 Q341 286 311 286 H201 Q171 286 167 256 Z"
CORD = "M418 198 q30 8 32 42 v30"


def place(scale: float) -> str:
    """Transform putting the mark, scaled, at the centre of the 512 tile."""
    return (
        f"translate({256 - MARK_CX * scale:.2f} {256 - MARK_CY * scale:.2f}) "
        f"scale({scale:g})"
    )


def mark(scale: float, *, flat: bool) -> str:
    """The mortarboard. `flat` swaps gradients for solid fills and fattens the
    tassel — a 13px cord is a third of a pixel at favicon size, i.e. a smudge."""
    body_fill = "#9adcf0" if flat else "url(#body)"
    board_fill = "#ffffff" if flat else "url(#board)"
    cord_w, bead_r = (20, 22) if flat else (13, 18)
    shade = (
        ""
        if flat
        else f'<g clip-path="url(#bodyClip)"><rect x="150" y="204" width="212" '
        f'height="46" fill="url(#shade)"/></g>'
    )
    return f"""  <g transform="{place(scale)}">
    <path d="{BODY}" fill="{body_fill}"/>
{('    ' + shade) if shade else ''}
    <path d="{BOARD}" fill="{board_fill}"/>
    <path d="{CORD}" stroke="{ACCENT}" stroke-width="{cord_w}" fill="none" stroke-linecap="round"/>
    <circle cx="450" cy="288" r="{bead_r}" fill="{ACCENT}"/>
  </g>"""


GRADIENTS = f"""  <defs>
    <linearGradient id="tile" x1="0.05" y1="0" x2="0.95" y2="1">
      <stop offset="0" stop-color="#0d3350"/>
      <stop offset="0.5" stop-color="#06192c"/>
      <stop offset="1" stop-color="{DEEP}"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.28" r="0.7">
      <stop offset="0" stop-color="{ACCENT}" stop-opacity="0.30"/>
      <stop offset="1" stop-color="{ACCENT}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="board" x1="0.1" y1="0" x2="0.9" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#bfeaf7"/>
    </linearGradient>
    <linearGradient id="body" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#dff4fb"/>
      <stop offset="1" stop-color="#7ecfe8"/>
    </linearGradient>
    <linearGradient id="shade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#031422" stop-opacity="0.42"/>
      <stop offset="1" stop-color="#031422" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="bodyClip"><path d="{BODY}"/></clipPath>
  </defs>"""

TRACES = f"""  <g stroke="{ACCENT}" stroke-opacity="0.45" stroke-width="6" fill="none" stroke-linecap="round">
    <path d="M52 128 H108 L146 90"/>
    <path d="M460 384 H404 L366 422"/>
  </g>
  <g fill="{ACCENT}" fill-opacity="0.7">
    <circle cx="152" cy="84" r="10"/>
    <circle cx="360" cy="428" r="10"/>
  </g>"""


def tile(*, radius: int, traces: bool, scale: float, rim: bool, solid: bool = False) -> str:
    body = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">',
        GRADIENTS,
    ]
    if solid:
        # A flat background is what Android's own guidance asks of a maskable
        # icon, and it happens to be the cheap one: a diagonal gradient across
        # 512px of full-bleed PNG is ~225 KB, this is a couple.
        body.append(f'  <rect width="512" height="512" rx="{radius}" fill="{MID}"/>')
    else:
        body.append(f'  <rect width="512" height="512" rx="{radius}" fill="url(#tile)"/>')
        body.append(f'  <rect width="512" height="512" rx="{radius}" fill="url(#glow)"/>')
    if traces:
        body.append(TRACES)
    body.append(mark(scale, flat=False))
    if rim:
        body.append(
            f'  <rect x="2" y="2" width="508" height="508" rx="{radius - 2}" fill="none" '
            f'stroke="{ACCENT}" stroke-opacity="0.22" stroke-width="4"/>'
        )
    body.append("</svg>")
    return "\n".join(body) + "\n"


def favicon_svg() -> str:
    """Tab-sized: brighter tile (it sits on the browser's own dark chrome),
    no decoration, mark at 84% of the width. Solid fills only."""
    return f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <defs>
    <linearGradient id="tile" x1="0.05" y1="0" x2="0.95" y2="1">
      <stop offset="0" stop-color="#123f60"/>
      <stop offset="1" stop-color="#041420"/>
    </linearGradient>
  </defs>
  <rect width="512" height="512" rx="96" fill="url(#tile)"/>
{mark(1.15, flat=True)}
</svg>
"""


def run(*cmd: str) -> None:
    subprocess.run(cmd, check=True, capture_output=True)


def render(svg: Path, out: Path, size: int) -> None:
    run("inkscape", str(svg), "-o", str(out), "-w", str(size), "-h", str(size))
    run("magick", str(out), "-strip", str(out))


def main() -> int:
    for tool in ("inkscape", "magick"):
        if not shutil.which(tool):
            print(f"missing {tool}", file=sys.stderr)
            return 1

    tmp = ICONS / "_tmp"
    tmp.mkdir(exist_ok=True)
    try:
        # Sources kept in the repo: the SVG is what a browser prefers for the
        # tab, and it is the thing to edit if the mark ever changes.
        (ICONS / "icon.svg").write_text(tile(radius=114, traces=True, scale=1.0, rim=True))
        (ICONS / "favicon.svg").write_text(favicon_svg())
        # Maskable: Android crops to a circle inscribed in the 80% safe zone,
        # so the mark shrinks and the corner traces go — they'd be cropped.
        (tmp / "flat.svg").write_text(
            tile(radius=0, traces=False, scale=0.88, rim=False, solid=True)
        )
        # iOS applies its own rounding to a full-bleed square.
        (tmp / "apple.svg").write_text(tile(radius=0, traces=True, scale=1.0, rim=False))

        render(ICONS / "icon.svg", ICONS / "icon-512.png", 512)
        render(ICONS / "icon.svg", ICONS / "icon-192.png", 192)
        render(tmp / "flat.svg", ICONS / "maskable-512.png", 512)
        render(tmp / "apple.svg", ICONS / "apple-touch-icon.png", 180)
        render(ICONS / "favicon.svg", ICONS / "websiteicon.png", 64)

        # .ico carries its own 16/32/48 bitmaps: letting the browser downscale
        # a single 64px frame is what makes a favicon look soft.
        for s in (16, 32, 48):
            render(ICONS / "favicon.svg", tmp / f"f{s}.png", s)
        run(
            "magick",
            *[str(tmp / f"f{s}.png") for s in (16, 32, 48)],
            str(ICONS / "favicon.ico"),
        )
        # /favicon.ico is requested by browsers (and crawlers) with no <link>
        # at all; proxy.ts passes anything with an extension straight to the
        # static files, so a copy at the root answers it.
        shutil.copyfile(ICONS / "favicon.ico", ROOT / "public" / "favicon.ico")
    finally:
        for f in tmp.glob("*"):
            f.unlink()
        tmp.rmdir()

    for p in sorted(ICONS.glob("*")):
        if p.suffix in {".png", ".ico", ".svg"} and p.stem in {
            "icon", "favicon", "icon-192", "icon-512", "maskable-512",
            "apple-touch-icon", "websiteicon",
        }:
            print(f"{p.relative_to(ROOT)}  {p.stat().st_size / 1024:.1f} KB")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
