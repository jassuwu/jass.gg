# Font licences

All fonts in this directory are licensed under the SIL Open Font License,
Version 1.1. The full licence text is in `OFL.txt`.

The files here are masters and none of them ship. `scripts/fonts.py` cuts them
into `cut/`, which is what the site serves. Those cuts are Modified Versions
under OFL §2 and keep the copyright and licence records of the files they came
from.

OFL requires that the licence and copyright notice travel with the font. As
shipped upstream, none of these woff2 binaries carried a licence record — name
IDs 13 and 14 were empty, and Excalifont's copyright string reads "All rights
reserved", which is pre-OFL boilerplate from the source Glyphs file rather than
the actual grant. The OFL grant has been written into name IDs 13/14 of every
binary in this directory so it now travels with the file itself; this file and
`OFL.txt` are the accompanying notice.

## Baskervville

Copyright the Baskervville Project Authors (https://github.com/ANRT-TypeDesign/Baskervville).
Version 1.100, the Latin subset as Google Fonts serves it. Committed so that a
build needs no network. `BaskervvilleAmpersand` is the italic face reduced to
U+0026; the script sets that glyph in the roman's `&` slot.

It ships ONE weight. Google's CSS API will happily answer a request for 700, but
it hands back the 400 file: the two are byte-identical by md5. Declaring a 700
face is worse than not declaring one, because `font-bold` renders as regular and
the browser stops synthesising bold. So the paper role has no bold (ticket 03).

## IoskeleyMono

Copyright 2015-2026, Renzhi Li (aka. Belleve Invis, belleve@typeof.net) — the
Iosevka typeface itself, per the font's own copyright record.
Configuration copyright (c) 2025, Ahmed Hatem (https://github.com/ahatem/IoskeleyMono).
An Iosevka build. Subset to Latin from the upstream Web release
(~480 KB/weight to ~34 KB) with fontTools; subsetting is a Modified Version
under OFL §2, and the name is unchanged because the design is unchanged.

## Excalifont

Copyright (c) 2024 Excalidraw. Excalifont is a trademark of Excalidraw.
Designed by Your Own Font Foundry (Virgil) and Ján Filípek / DizajnDesign
(Excalifont, modifications), https://dizajndesign.sk.
The OFL grant is recorded in the font's own metadata:
"This Font Software is licensed under the SIL Open Font License, Version 1.1."
Taken from the Latin subset shipped in excalidraw/excalidraw.

## Bricolage Grotesque

Copyright 2022 The Bricolage Grotesque Project Authors
(https://github.com/ateliertriay/bricolage). quilt letters its signs in it.
The one font that isn't in this directory: `src/scripts/demos/quilt/signs.woff2`
goes with the act that draws them. It's a cut of quilt's own file, from
`@fontsource-variable/bricolage-grotesque`, held at weight 700 and with only what
a sign can say, a Modified Version under OFL §2:

    fonttools varLib.instancer bricolage-grotesque-latin-wght-normal.woff2 wght=700 -o 700.ttf
    pyftsubset 700.ttf --text="abcdefghijklmnopqrstuvwxyz0123456789 .,+" --layout-features=kern --no-hinting --flavor=woff2 --output-file=signs.woff2
