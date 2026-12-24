# sound: the bus, music-to-my-ai, andrew-dictate

**I can't hear any of this. jass's ears have the final say.** Everything below was measured offline. The numbers to turn are listed at the end.

**Overturned: after a press, leaving the row no longer ends either act.** You need the pointer elsewhere, to play the page or to aim the caret. A click, Escape, Tab or leaving the window still ends it at once. A dwell is unchanged.

**See it: music-to-my-ai.** Every line of the page is a string.
- Rest on the row: the page empties and comes back a chunk per note, in about 3.7 s. Each note bends its line and lights it in its instrument's colour. If the top is scrolled off, it starts at the first line you can see.
- Click the description: same piece, then the page tunes itself from the foot up and is yours. Cross lines to strum, run along one to play its words, type letters to pluck words. On a phone, swipe sideways; a tap ends it. Five seconds of nobody playing ends it.

**See it: andrew-dictate.** The app's own lamp, waves and chimes, driven by the song file. No microphone.
- Rest on the row: the description becomes the lamp, and turns into text as it is sung.
- Click the description: the lamp lights across the foot of the window, sung words stand up out of it, and a caret follows your mouse. When the song ends, the text is typed in at the caret and the page makes room. Then it all goes back.

**The bus.** `play()` works as before. Added: a small shared room, a limiter, softer handovers between acts, and `ear()` / `loudness()` for pictures. A recording now comes from where the pointer is. An act that builds its own sound stays centred, so nobody is placed twice; pass `at` to place it.

**Words for jass:** none new. The transcript is what the app's speech model heard in the clip, mistakes included ("Tournez dans la vie de vie de...").

| | before | now |
|---|---|---|
| dictate, whole mix | -41.4 LUFS | -41.1 LUFS |
| music-to-my-ai, the piece | -46.4 LUFS, peak -32.4 dBFS | -46.4 LUFS, peak -30.8 dBFS |
| vergil's recording | -14.3 LUFS, peak 0.0 dBFS | -14.0 LUFS, peak -1.6 dBFS |
| bus fed 12 dB too hot | clips | peaks at -1.3 dBFS |
| mtma sounds | 356 KB, 17 files, on the first press anywhere | 117 KB, 4 files, only at the row |
| script, gzipped | bus 0.7 KB; mtma 3.1 KB up front | bus 2.0 KB; acts 11.2 and 10.5 KB, plus 2.1 KB shared, all lazy |
| a frame, 1169x731@2x, lock held, others on the GPU | | dictate 7.0 ms, mtma 6.2 ms (medians) |

**Flashes:** at most 2.5 a second in either act (limit 3). Frantic scrubbing of the strings reached 3.0; I dimmed hand plucks after that and did not re-measure.

**Checked.** `verify` passes with `overnight` merged. Production build at 1169 dark: both doors of both acts, no errors, no policy violations. In dev, with simulated input: every exit from both doors, page HTML identical afterwards, a lost GPU context, and at 390 light touch the strum and the tap out of music-to-my-ai. Earlier tonight, not repeated since the last fixes: dictate at 390 and in light, a real mouse and keys, reduced motion (dictate shows its words, mtma does nothing), no WebGL2. A fresh reviewer agent found ten faults, two serious: Safari silent on a first press, and a resting hand holding the page for ever. All ten are fixed.

**Not checked:** how it sounds, Safari (so that fix is untested there), Firefox, a real phone, a real hidden tab, a screen reader.

**Weak.** Both acts whisper at both doors, because jass set those levels by ear, so a press is no louder than a hover. The phone strum is the least proven part.

**Knobs.** `sound.ts`: `GAIN.whisper` .08 (every whisper), `SPACE.room` .16 (0 = old dry sound), `SPACE.width` .6 (0 = mono), `FADE.duck` .045.
`demos/mtma/act.ts`: `LOUD.level` 1, `LOUD.hand` .8, `BEND` 9/13, `SLIP` 9, `IDLE_MS` 5000. `demos/mtma/score.ts`: `RATE_MS` 115 (tempo), and `trim`, `reverb`, `release` per instrument.
`demos/dictate/act.ts`: `LOUD.song` .4, `LOUD.chime` .8, `LEAD` .42.
