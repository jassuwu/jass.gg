"""Cut the site's typefaces down to what the site can set.

    python3 scripts/fonts.py

Run it from anywhere. Needs fontTools with brotli (`brew install fonttools`, or
`pip install fonttools brotli`). It reads the masters in src/fonts/ and writes:

    src/fonts/cut/*.woff2     the files that ship
    src/styles/fonts.css      every @font-face, with the fallback metrics

Both are generated and committed, so a build needs neither Python nor Google.
Run it again after changing a master, COPY or CAPS below.

HOW IT IS SPLIT. Each role is two files with no glyph in common. The first holds
what jass's copy is written in, which is lowercase, figures and punctuation.
The second holds everything else the master can draw, behind a unicode-range,
so the browser asks for it only on a page that needs it. That is the safety
margin: new copy can use any glyph the full font has, and the worst case is one
small extra request, never a missing letter. `checks/budget.mjs` says so when
a page starts reaching into the second file.

THE PAPER IS INLINED. At 5.9 KB the first paper file fits in the first round
trip beside the HTML, so the intro is set in Baskervville the first time it is
painted and there is no swap to hide. It also carries the ampersand: the italic
one, the `et` drawn by hand, copied over the roman in the same slot. That used
to be a second font family and a second request for two characters.

WHAT IS DROPPED. Hinting (only Windows reads it, and Baskervville never had
any), glyph names, and every feature the site does not switch on. Kerning and
`liga` stay. Baskervville's old-style figures are its default glyphs, so they
stay by doing nothing. IoskeleyMono loses `calt`, the coding ligatures: they
double the file and nothing in the machine role has ever triggered one.
"""

from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parents[1]
MASTERS = ROOT / "src" / "fonts"
OUT = MASTERS / "cut"
CSS = ROOT / "src" / "styles" / "fonts.css"

COPY = (
    " !\"$%&'()+,-./0123456789:;=?@abcdefghijklmnopqrstuvwxyz"
    "\u00a0\u00e9\u2013\u2014\u2018\u2019\u201c\u201d\u2026"
)
# The machine role also labels things (acts print names and units), so capitals
# and the code punctuation ride in its first file. They cost 1 KB there.
CAPS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ#*<>[\\]^_`{|}~\u00a9\u00b7\u00d7\u2022"

SYSTEM = Path("/System/Library/Fonts")


def cut(master, name, chars=None, features=("kern", "liga"), graft=None):
    """Write one subset. `chars=None` keeps every character. Returns the cmap."""
    font = TTFont(MASTERS / master)
    if graft:
        graft(font)
    have = set(font.getBestCmap())
    want = have if chars is None else have & set(chars)

    o = subset.Options()
    o.flavor = "woff2"
    o.hinting = False
    o.layout_features = list(features)
    o.name_IDs = [0, 13, 14]  # OFL: the notice travels inside the file
    o.glyph_names = False
    o.notdef_outline = True
    o.drop_tables += ["STAT", "vhea", "vmtx", "gasp"]
    s = subset.Subsetter(o)
    s.populate(unicodes=want)
    s.subset(font)
    # A fixed timestamp, or the bytes change on every run.
    font.recalcTimestamp = False
    OUT.mkdir(exist_ok=True)
    path = OUT / f"{name}.woff2"
    subset.save_font(font, path, o)
    print(f"  {name:<16} {len(want):>4} chars  {path.stat().st_size:>6,} B")
    return want


def italic_ampersand(font):
    """Put the italic `&` in the roman's slot. Same family, same 1000 grid."""
    amp = TTFont(MASTERS / "BaskervvilleAmpersand.woff2")
    source, target = amp.getBestCmap()[0x26], font.getBestCmap()[0x26]
    font["glyf"][target] = amp["glyf"][source]
    font["hmtx"][target] = amp["hmtx"][source]


def ranges(chars, first=()):
    """`U+61-7A,U+E9`, the way CSS wants it.

    These lists sit in the critical HTML, so the second file of a pair (the one
    that is told what is in the `first`) says as little as it can. It runs
    straight over the first file's characters, because the first is declared
    after it and the last face declared wins. Below U+0180 it runs over letters
    the font can't draw too: those fall through to the next family as they would
    anyway. Above that, anything neither file has is left out exactly, because
    `(\u203f\u02e0\u203f)` must never fetch a file that lacks it.
    """
    out, run = [], []
    for c in [*sorted(chars), None]:
        if run and c != run[-1] + 1:
            gap = range(run[-1] + 1, c) if first and c else ()
            if gap and (c < 0x180 or all(g in first for g in gap)):
                run += [*gap, c]
                continue
            out.append(f"U+{run[0]:X}" + (f"-{run[-1]:X}" if len(run) > 1 else ""))
            run = []
        run.append(c)
    return ",".join(out)


def width(font, text):
    cmap, hmtx = font.getBestCmap(), font["hmtx"]
    return sum(hmtx[cmap[ord(c)]][0] for c in text) / font["head"].unitsPerEm


def fallback(family, master, locals_, ratio):
    """A local font bent to the web font's box, so a swap moves nothing.

    `ratio` is web advance over local advance. The vertical overrides are
    divided by it because size-adjust scales them too.
    """
    f = TTFont(MASTERS / master)
    upm, h = f["head"].unitsPerEm, f["hhea"]
    src = ", ".join(f'local("{n}")' for n in locals_)
    pct = lambda v: f"{v * 100:.3f}".rstrip("0").rstrip(".") + "%"
    return (
        f'@font-face {{\n  font-family: "{family}";\n  src: {src};\n'
        f"  size-adjust: {pct(ratio)};\n"
        f"  ascent-override: {pct(h.ascent / upm / ratio)};\n"
        f"  descent-override: {pct(-h.descent / upm / ratio)};\n"
        f"  line-gap-override: {pct(h.lineGap / upm / ratio)};\n}}\n"
    )


def face(family, file, display, chars=None, core=(), q="", extra=""):
    """One @font-face. 400 and normal are the defaults, so they go unsaid."""
    r = f"  unicode-range: {ranges(chars, core)};\n" if chars else ""
    return (
        f'@font-face {{\n  font-family: "{family}";\n'
        f'  src: url("../fonts/cut/{file}.woff2{q}") format("woff2");\n'
        f"{extra}  font-display: {display};\n{r}}}\n"
    )


def intro():
    """jass's own paragraph, which is the text the paper fallback has to match."""
    src = (ROOT / "src" / "intro.ts").read_text()
    return src.split("export const INTRO =")[1].split('"')[1]


def aside():
    src = (ROOT / "src" / "intro.ts").read_text()
    return src.split("export const CLOSER_ASIDE =")[1].split('"')[1]


def main():
    print("cut")
    regular = "Baskervville-Regular.woff2"
    mono, bold = "IoskeleyMono-Regular.woff2", "IoskeleyMono-Bold.woff2"
    hand = "Excalifont-Regular.woff2"
    copy = {ord(c) for c in COPY}
    code = copy | {ord(c) for c in CAPS}
    everything = lambda m: set(TTFont(MASTERS / m).getBestCmap())

    paper = cut(regular, "paper", copy, graft=italic_ampersand)
    paper_rest = cut(
        regular, "paper-rest", everything(regular) - copy, ("kern", "liga", "ccmp", "mark")
    )
    cut("Baskervville-Italic.woff2", "paper-italic", None)
    machine = cut(mono, "machine", code, ())
    machine_rest = cut(mono, "machine-rest", everything(mono) - code, ())
    cut(bold, "machine-bold", None, ())
    hand_ = cut(hand, "hand", copy)
    hand_rest = cut(hand, "hand-rest", everything(hand) - copy)

    # Fallback metrics. The paper and the hand are matched on the exact strings
    # they set, measured from the fonts on this Mac; Liberation and Tinos are
    # built to Times' widths, so they share its numbers. A monospaced face only
    # has one advance, so those are arithmetic and hold for any string at all.
    tnr = TTFont(SYSTEM / "Supplemental" / "Times New Roman.ttf")
    comic = TTFont(SYSTEM / "Supplemental" / "Comic Sans MS.ttf")
    chalk = TTFont(SYSTEM / "Supplemental" / "ChalkboardSE.ttc", fontNumber=0)
    web = lambda m, t: width(TTFont(MASTERS / m), t)
    advance = web(mono, "0")

    css = [
        "/* Generated by scripts/fonts.py, which explains every decision here.\n"
        "   Edit that, not this. */\n",
        face("Baskervville", "paper-rest", "swap", paper_rest, paper),
        face("Baskervville", "paper", "swap", paper, q="?inline"),
        face("Baskervville", "paper-italic", "swap", extra="  font-style: italic;\n"),
        fallback(
            "paper-fallback",
            regular,
            ["Times New Roman", "TimesNewRomanPSMT", "Liberation Serif", "Tinos"],
            web(regular, intro()) / width(tnr, intro()),
        ),
        face("IoskeleyMono", "machine-rest", "swap", machine_rest, machine),
        face("IoskeleyMono", "machine", "swap", machine),
        face("IoskeleyMono", "machine-bold", "swap", extra="  font-weight: 700;\n"),
        fallback(
            "machine-fallback",
            mono,
            ["Menlo", "Menlo-Regular", "DejaVu Sans Mono", "DejaVuSansMono"],
            advance / (1233 / 2048),
        ),
        fallback("machine-fallback-win", mono, ["Consolas"], advance / (1126 / 2048)),
        fallback(
            "machine-fallback-droid",
            mono,
            ["Droid Sans Mono", "DroidSansMono", "Roboto Mono", "Liberation Mono", "Courier New"],
            advance / (1229 / 2048),
        ),
        # `block`, not `swap`: the hand sets one small aside, and a beat of
        # nothing beats a flash of Comic Sans. The space is held either way.
        face("Excalifont", "hand-rest", "block", hand_rest, hand_),
        face("Excalifont", "hand", "block", hand_),
        fallback(
            "hand-fallback", hand, ["Comic Sans MS", "ComicSansMS"], web(hand, aside()) / width(comic, aside())
        ),
        fallback(
            "hand-fallback-ios",
            hand,
            ["ChalkboardSE-Light", "Chalkboard SE Light"],
            web(hand, aside()) / width(chalk, aside()),
        ),
        ":root {\n"
        '  --font-baskervville:\n    "Baskervville", "paper-fallback", Georgia, "Times New Roman", serif;\n'
        '  --font-ioskeley:\n    "IoskeleyMono", "machine-fallback", "machine-fallback-win",\n'
        '    "machine-fallback-droid", ui-monospace, monospace;\n'
        '  --font-excalifont:\n    "Excalifont", "hand-fallback", "hand-fallback-ios", cursive;\n}\n',
    ]
    CSS.write_text("\n".join(css))
    print(f"  {CSS.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
