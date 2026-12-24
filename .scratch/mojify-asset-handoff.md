# mojify asset handoff

The mojify row's takeover is wired. astro.config.mjs checks for
`public/demos/mojify.film` at build (a Vite define the act reads), and
without it nothing registers — the row is bare, no request, no 404. With it,
the row arms. Rebuild (or restart `bun run dev`) after the file changes; that
is the whole probe. Only you can make it exist, because the asset is the
product's own output: real colored-text frames from `mojify export`, not a
re-creation. This doc is the whole recipe.

## 1. export the frames

mojify's text export is single-frame by design (`--duration` is rejected
for `.ansi` — docs/qa/export.md), so a text *video* is a loop over `--at`.
Any local video works; a yt-dlp URL does too, but it gets resolved again for
every frame, so pull it once and export from the file:

```bash
CLIP=/path/to/source.mp4   # a REAL file
START=1.5         # seconds into the source
SECS=8
FPS=30
WIDTH=240         # character columns
OUT=/tmp/mojify-frames
mkdir -p "$OUT"
for i in $(seq 0 $((FPS * SECS - 1))); do
  t=$(awk -v s="$START" -v i="$i" -v f="$FPS" 'BEGIN { printf "%.3f", s + i / f }')
  mojify export --overwrite --width "$WIDTH" --at "${t}s" "$CLIP" \
    "$OUT/$(printf '%04d' "$i").ansi"
done
```

`--width` is character columns for text output. 240 columns at 30fps is the
current shape: the act draws glyphs on the GPU now, so the grid can fill the
page and the old reason to stay coarse is gone. Default recipe, on purpose:
it's the truecolor one, and truecolor is the point. The converter only knows
the default recipe's fourteen glyphs and says so if it meets another.

Use an empty folder each time. The converter takes every `.ansi` it finds.

## 2. convert to the player's format

```bash
bun .scratch/mojify-asset/convert.ts /tmp/mojify-frames "$FPS" public/demos/mojify.film
```

The fps argument must match the export loop's `FPS`. Glyphs go through
exactly. Color is stepped in OKLab, so a step is about as visible in the
blacks as in the pinks. Three optional numbers after the output path, in
OKLab units, where about 0.02 is the smallest difference a careful eye finds:

- `light` (0.006): the step in lightness
- `chroma` (0.008): the step in color
- `stay` (0.012): how far the source may wander before a cell gets a new
  color. No cell is ever further from the source than this.

What each choice costs, for this clip:

| light | chroma | stay  | bytes   | off by, mean |
|-------|--------|-------|---------|--------------|
| 0.006 | 0.008  | 0.012 | 219,762 | 0.0063       |
| 0.008 | 0.010  | 0.012 | 206,729 | 0.0065       |
| 0.006 | 0.008  | 0.015 | 205,480 | 0.0078       |
| 0.008 | 0.010  | 0.015 | 192,429 | 0.0079       |

`stay` buys the most, and it buys calm too: a color is held for as long as it
can stand, so in any frame one lit cell in five changes color where in the
source it is one in two, and the picture doesn't crawl.

The budget is 400 KB, and that is what crosses the wire: vercel doesn't
compress a type it doesn't know, so the format does its own. Over budget, the
converter writes nothing and says which knobs to turn.

## 3. how to check it worked

- the converter printed `all … cells identical` and exited 0. That line is
  the film decoded again by the page's own reader, every cell of every frame
  compared with what went in. One wrong cell and nothing is written.
- `bun run dev`, hover the mojify row for half a second (or tap its
  description): the film plays, then the page is back
- with the file deleted again and dev restarted, the row's description has no
  pointer cursor and dwelling does nothing — that's the dormant state, and it
  must survive

The format is written down at the top of
`src/scripts/demos/mojify/film-codec.ts`. The writer and the reader are the
same code there, so changing how anything is coded means converting again.

## what's in there now (dec 23)

The eye — jass's source: https://www.youtube.com/watch?v=B6ZrAaGpsNI
(11.3s, 1280×720, 60fps; pulled once with yt-dlp at ≤720p). Seconds 1.5–9.5,
240 columns (240×135 cells), 30fps, 240 frames: 219,762 bytes. The first
frame is 4.3 KB of that, so the film starts before it has arrived.

Before it was 160×90 at 15fps, color in steps of 16: 2.8 MB of JSON, 200 KB
gzipped. The same film in this format is 56,534 bytes, and that is not an
estimate:

```bash
bun .scratch/mojify-asset/convert.ts mojify.frames.json /tmp/old.film
```

reads the old file, loses nothing, and checks that it lost nothing.
