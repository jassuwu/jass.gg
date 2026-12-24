"""Regenerate the identity assets: the favicons, and the name in a terminal.

    python3 .scratch/site-rewrite/tools/identity.py

Run it from the repo root. Needs fontTools with brotli (`pip install
"fonttools[woff]"`) and the `sharp` that Astro already installs, and nothing
else. It writes:

    public/favicon.svg           the tab mark, what every current browser uses
    public/favicon.png           96x96, for search results and older browsers
    public/apple-touch-icon.png  180x180, for a home screen
    src/wordmark.json            the wordmark in half blocks, for `curl`

The link-preview cards are photographs, not drawings, so they have their own
darkroom: `.scratch/overnight/cards/`.

WHY IT WORKS THIS WAY. This is one word and one letter, drawn maybe once a
year, so the usual answer — satori, a headless browser, a build-time
integration — would add a dependency and a build step to produce files that
never change. Instead fontTools reads the site's own woff2 files and hands back
each glyph as an outline, which gets written into the SVG as a `<path>`. The
rasteriser is then drawing shapes rather than setting type: no font installed
anywhere, output identical on any machine, and the assets cannot drift from the
faces the page uses because they are cut from the same files.

The colours are the site's unthemed pair, `on-accent` on `accent-mark`, because
a favicon can't follow a theme.
"""

import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[3]
FONTS = ROOT / "src" / "fonts"
PUBLIC = ROOT / "public"

HAND = FONTS / "Excalifont-Regular.woff2"

LIME = "#d4fd80"  # --color-accent-mark
ON_ACCENT = "#0a0a0a"  # --color-on-accent


def glyphs(font_path, text):
    """Outlines for `text` in font units, with the ink box and total advance."""
    font = TTFont(font_path)
    upm = font["head"].unitsPerEm
    cmap = font.getBestCmap()
    gs = font.getGlyphSet()
    hmtx = font["hmtx"]

    paths, pen_x, box = [], 0.0, None
    for ch in text:
        name = cmap[ord(ch)]
        pen = SVGPathPen(gs)
        gs[name].draw(pen)
        if d := pen.getCommands():
            paths.append(f'<path d="{d}" transform="translate({pen_x:.2f} 0)"/>')
        bounds = BoundsPen(gs)
        gs[name].draw(bounds)
        if bounds.bounds:
            x0, y0, x1, y1 = bounds.bounds
            b = (pen_x + x0, y0, pen_x + x1, y1)
            box = b if box is None else (
                min(box[0], b[0]), min(box[1], b[1]),
                max(box[2], b[2]), max(box[3], b[3]),
            )
        pen_x += hmtx[name][0]
    return "".join(paths), box, upm


# ------------------------------------------------------------- the favicon

TILE = 64  # viewBox units; the SVG scales, this is just working precision

# 11% each side. A favicon is judged at 16px and nowhere else, and at 16px the
# `j` is about a pixel and a half of stroke — every point of padding is taken
# straight out of the only thing anyone can see. The tile does the recognising
# anyway: lime at this size is a signal long before the letter resolves.
TILE_PAD = 0.11


def favicon():
    """A lime tile with a dark `j` — `on-accent` on `accent-mark`.

    That token pair exists for exactly this and nothing else on the site had
    ever used it. It is also the only mark here that reads at 16px: the accent
    is the one colour that is allowed to be a fill, and a fill is the only thing
    that survives being sixteen pixels wide.

    The letter is the wordmark's own `j`, so the tab and the page are cut from
    one signature rather than two.
    """
    paths, (x0, y0, x1, y1), _ = glyphs(HAND, "j")

    inner = TILE * (1 - 2 * TILE_PAD)
    scale = inner / (y1 - y0)  # fit by HEIGHT: `j` is 2.6x taller than it is wide
    tx = (TILE - (x1 - x0) * scale) / 2 - x0 * scale
    ty = (TILE - inner) / 2 + y1 * scale

    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {TILE} {TILE}">'
        f'<rect width="{TILE}" height="{TILE}" fill="{LIME}"/>'
        f'<g transform="translate({tx:.3f} {ty:.3f}) scale({scale:.6f} {-scale:.6f})"'
        f' fill="{ON_ACCENT}">{paths}</g></svg>\n'
    )


# ---------------------------------------------------------- the terminal name

COLS = 58  # leaves an 80-column window a margin on both sides
FINE = 12  # samples per half block, each way

# The wordmark as wet ink, in the 256 colours every terminal has. `#d7ff87` is
# as close as that palette gets to the lime. A terminal's background is
# somebody else's choice and lime is 1.16:1 on white, so the bead does the work
# colour alone can't: a dark rim that holds the letter on a white window, a lime
# body that holds it on a black one, and one window of light along the top.
RAMP = [64, 106, 148, 191, 192, 192, 192, 193, 230, 231]


def terminal():
    """`jass` in half blocks, two pixels to a character, plain and in colour."""
    paths, (x0, y0, x1, y1), _ = glyphs(HAND, "jass")
    w = COLS
    scale = w / (x1 - x0)
    h = math.ceil((y1 - y0) * scale / 2) * 2
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{w * FINE}" height="{h * FINE}"'
        f' viewBox="0 0 {w} {h}"><rect width="{w}" height="{h}" fill="#000"/>'
        f'<g fill="#fff" transform="translate({-x0 * scale:.4f} {y1 * scale:.4f})'
        f' scale({scale:.6f} {-scale:.6f})">{paths}</g></svg>'
    )
    W, H = w * FINE, h * FINE
    raw = pixels(svg)
    ink = [[raw[y * W + x] > 127 for x in range(W)] for y in range(H)]
    depth = distance(ink, W, H)

    # A bead: round across the stroke, flat-topped where the stroke is wide.
    reach = 2.1 * FINE
    height = [
        [math.sqrt(1 - (1 - min(d / reach, 1)) ** 2) * reach if d else 0 for d in row]
        for row in depth
    ]
    light = norm((-0.45, -0.75, 0.62))
    half = norm((light[0], light[1], light[2] + 1))

    def shade(x, y):
        at = lambda i, j: height[min(max(j, 0), H - 1)][min(max(i, 0), W - 1)]
        n = norm((at(x - 2, y) - at(x + 2, y), at(x, y - 2) - at(x, y + 2), 4))
        lit = max(sum(a * b for a, b in zip(n, light)), 0)
        shine = max(sum(a * b for a, b in zip(n, half)), 0) ** 60
        # What went in at the top comes out at the bottom: the far edge glows.
        through = max(-(n[0] * light[0] + n[1] * light[1]), 0) * 0.42
        return 0.02 + 0.8 * lit * (0.3 + 0.7 * n[2]) + through * n[2] + 0.55 * shine

    grid = []
    for cy in range(h):
        line = []
        for cx in range(w):
            cell = [
                shade(x, y)
                for y in range(cy * FINE, (cy + 1) * FINE)
                for x in range(cx * FINE, (cx + 1) * FINE)
                if ink[y][x]
            ]
            if len(cell) < FINE * FINE * 0.45:
                line.append(None)
            else:
                v = min(sum(cell) / len(cell), 0.999)
                line.append(RAMP[int(v * len(RAMP))])
        grid.append(line)

    plain, colour = [], []
    for y in range(0, h, 2):
        p, c, now = "", "", ""
        for top, low in zip(grid[y], grid[y + 1]):
            if top is None and low is None:
                ch, sgr = " ", ""
            elif low is None:
                ch, sgr = "\u2580", f"38;5;{top}"
            elif top is None:
                ch, sgr = "\u2584", f"38;5;{low}"
            else:
                ch, sgr = "\u2580", f"38;5;{top};48;5;{low}"
            if sgr != now:
                c += "\x1b[0m" if not sgr else f"\x1b[0;{sgr}m"
                now = sgr
            c += ch
            p += "\u2588" if top and low else ch
        plain.append(p.rstrip())
        colour.append(c + "\x1b[0m" if now else c.rstrip())
    return {"plain": plain, "colour": colour}


def norm(v):
    size = math.sqrt(sum(a * a for a in v)) or 1
    return tuple(a / size for a in v)


def distance(ink, W, H):
    """How deep inside the ink each sample is. Two sweeps, near enough to round."""
    far = 1e9
    d = [[far if on else 0.0 for on in row] for row in ink]
    near = [(-1, 0, 1), (0, -1, 1), (-1, -1, math.sqrt(2)), (1, -1, math.sqrt(2))]
    for flip in (1, -1):
        for y in range(H) if flip > 0 else range(H - 1, -1, -1):
            for x in range(W) if flip > 0 else range(W - 1, -1, -1):
                if not d[y][x]:
                    continue
                for dx, dy, cost in near:
                    i, j = x + dx * flip, y + dy * flip
                    from_there = d[j][i] if 0 <= i < W and 0 <= j < H else 0.0
                    d[y][x] = min(d[y][x], from_there + cost)
    return d


def pixels(svg):
    """One byte per pixel, straight out of sharp."""
    code = """
    const sharp = require("sharp");
    const chunks = [];
    process.stdin.on("data", (c) => chunks.push(c)).on("end", async () => {
      process.stdout.write(await sharp(Buffer.concat(chunks)).greyscale().raw().toBuffer());
    });
    """
    return subprocess.run(
        ["node", "-e", code], input=svg.encode(), cwd=ROOT, check=True, capture_output=True
    ).stdout


# ------------------------------------------------------------------ output

# Rasterise well above the target and scale down: librsvg's own antialiasing
# leaves hand-drawn curves visibly stepped at 1x. `palette` matters more than it
# sounds — both images are two or three flat colours, so an indexed PNG is an
# order of magnitude smaller than truecolour with nothing lost.
RASTER = """
const sharp = require("sharp");
const [src, out, w, h, bg, density] = process.argv.slice(1);
sharp(src, { density: Number(density) })
  .resize(Number(w), Number(h))
  .flatten({ background: bg })
  .png({ compressionLevel: 9, palette: true })
  .toFile(out);
"""


def rasterise(svg, out, w, h, bg, density):
    with tempfile.NamedTemporaryFile("w", suffix=".svg") as f:
        f.write(svg)
        f.flush()
        subprocess.run(
            ["node", "-e", RASTER, f.name, str(out), str(w), str(h), bg, str(density)],
            cwd=ROOT,
            check=True,
        )


def main():
    mark = favicon()
    (PUBLIC / "favicon.svg").write_text(mark)
    # Browsers that predate SVG favicons use this one, and so does Google, whose
    # list of formats has no SVG in it and which asks for more than 48px.
    rasterise(mark, PUBLIC / "favicon.png", 96, 96, LIME, 1200)
    # iOS Add-to-Home-Screen asks for this one; without it the tile is a page
    # screenshot. Full-bleed square — iOS rounds the corners itself.
    rasterise(mark, PUBLIC / "apple-touch-icon.png", 180, 180, LIME, 1200)

    word = ROOT / "src" / "wordmark.json"
    word.write_text(json.dumps(terminal(), indent=2) + "\n")

    for p in (*(PUBLIC / n for n in ("favicon.svg", "favicon.png", "apple-touch-icon.png")), word):
        print(f"  {p.name:22} {p.stat().st_size:>7,} bytes", file=sys.stderr)


main()
