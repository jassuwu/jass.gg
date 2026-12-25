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
It isn't in this directory: `src/scripts/demos/quilt/signs.woff2` goes with the
act that draws them. It's a cut of quilt's own file, from
`@fontsource-variable/bricolage-grotesque`, held at weight 700 and with only what
a sign can say, a Modified Version under OFL §2:

    fonttools varLib.instancer bricolage-grotesque-latin-wght-normal.woff2 wght=700 -o 700.ttf
    pyftsubset 700.ttf --text="abcdefghijklmnopqrstuvwxyz0123456789 .,+" --layout-features=kern --no-hinting --flavor=woff2 --output-file=signs.woff2

incomerank's big lines are in it too, and `src/scripts/demos/incomerank/type/display.woff2`
goes with that act the same way. It's cut from the same package, at weight 700,
with only what the evening can say, a Modified Version under OFL §2. The rupee is
in the package's other file, so it's cut on its own and the two are put together:

    fonttools varLib.instancer bricolage-grotesque-latin-wght-normal.woff2 wght=700 -o 700.ttf
    fonttools varLib.instancer bricolage-grotesque-latin-ext-wght-normal.woff2 wght=700 -o 700-ext.ttf
    pyftsubset 700.ttf --text="$SAYS" --layout-features=kern,tnum --output-file=a.ttf
    pyftsubset 700-ext.ttf --text="₹" --layout-features=kern,tnum --output-file=b.ttf
    pyftmerge a.ttf b.ttf    # merged.ttf, kept as display.woff2

`$SAYS` is A to Z, a to z, 0 to 9, a space, `.,-–'&?%$`.

## Inter

Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter).
incomerank writes its small lines in it. Two files, at weights 500 and 600, that
aren't in this directory either: `text-500.woff2` and `text-600.woff2` in
`src/scripts/demos/incomerank/type/` go with the act. They're cuts of
incomerank's own files, from `@fontsource/inter` 5.2.8, with the same letters and
the rupee put in the same way, and `calt` kept as well, Modified Versions under
OFL §2. All three of the act's files still say whose they are (name ID 0) and
where the licence is (name ID 14).
