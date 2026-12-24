# the trailer

49.6 seconds of this site, cut from its own acts. `cuts.ts` is the film: which
act, which seconds of it, how fast, where the camera stands, how one becomes
the next. The camera, the edit and the soundtrack all read it.

```sh
VERCEL=1 bun run build                    # the shipped build is the set
sh scripts/trailer/build.sh               # bundle what runs in the browser
bun scripts/trailer/moon.ts               # what gets dropped on the page
bun scripts/trailer/serve.mjs 4452        # leave this running; takes land in /tmp/jass-trailer
```

Then, in one browser tab (it may be hidden; it does not run in real time):

1. **Shoot.** Open `127.0.0.1:4452/__film/stage.html` and run
   `set.run(TAKES.wide)` or `set.run(TAKES.tall)` in its console. For some of
   them: `set.run(TAKES.only("wide", "blade", "sky"))`. It is done when
   `/tmp/jass-trailer/log.txt` ends in "that's a wrap".
2. **Cut.** Open `/__film/edit.html` with `?name=film-a&from=-4&to=34`, then
   `?name=film-b&from=34&to=76` and `?name=film-c&from=76&to=120`. For the
   upright one add `&tall`. For a look: `&w=960&h=540&step=2`. Each writes
   `<name>.done.txt` at the end.

A tab an agent has hidden only runs while a call into it is open. Keep one open
the whole time, twelve seconds or less each: fifteen loses the tab. Look at the
time on a take before you believe it.

```sh
bun scripts/trailer/score.ts              # the music, 4 seconds
bun scripts/trailer/hear.ts               # what it measures like, cut by cut
bun scripts/trailer/finish.ts out trailer film-a film-b film-c   # grade, h.264, aac
bun scripts/trailer/flash.ts out/trailer.mp4 1280x720 1920x1080  # two a second at most
```

Measure flashes on the finished file and nothing else: a look made with
`step=2` has half the frames and shows half the flicker. If it says "OVER",
take a little light off those beats in `GRADE` in `cuts.ts` and finish again.

A piece can be any run of beats, and every frame of one stands alone. So when a
few shots change, cut only those beats, copy the rest out of the old pieces
(`ffmpeg -ss … -c copy -frames:v …`, a few milliseconds past the frame you want
or it takes the one before) and give `finish.ts` all of them in order.

When an act has changed its look, shoot that one again and cut again. When it
has changed its timing, move its `from`, `speed` or `map` in `cuts.ts` first,
and look it over from end to end with a scout:
`set.run([{ shot: "blade", dpr: 1, as: "look", scout: { before: 0, length: 14, every: 42 } }])`.

What to check every time: nobody's name or face (`tower`, which this cut does
without, stops before the famous ones), at most two flashes a second, and that
the first and the last frame are the same page.

`shots.ts` still knows how to shoot `ink`, `mojify`, `tower` and `sky`, which
earlier cuts used. `lamp` is shot by day and without its sound, because what
that row plays is a clip of a record. Keep it that way.

The plucked voices in the music are the site's own, `public/sounds/curtain`,
cut from soundfonts whose licences ask for a credit: see `ATTRIBUTION.txt`
there. The slap is the site's own too, and CC0.
