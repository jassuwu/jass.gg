/**
 * THE TAKE: what goes into the microphone, and what comes out of the app.
 *
 * In is the song. Out is what andrew-dictate itself made of it: the clip was
 * run through the app's own multilingual model (Parakeet v3, its settings,
 * nothing cleaned up) and these are its words, with the times it gave them.
 * It is not quite the lyric. The readme says "the words and the formatting
 * aren't always right", and here is one of the times.
 *
 * A new clip needs new words: .scratch/overnight/tools/hear.swift prints them.
 */
export const SONG = "/sounds/andrew-dictate.mp3";
/** The app's own two switches: the mic is hearing you, the mic is off. */
export const CHIME = {
  on: "/sounds/dictate/start.mp3",
  off: "/sounds/dictate/end.mp3",
};

/** Seconds into the song, and the word the app heard there. */
export const HEARD: ReadonlyArray<readonly [number, string]> = [
  [0.32, "Tournez"],
  [0.88, "dans"],
  [1.04, "la"],
  [1.28, "vie"],
  [1.52, "de"],
  [1.76, "vie"],
  [2.0, "de"],
  [2.16, "tourner"],
  [2.72, "dans"],
  [2.88, "la"],
  [3.12, "vie"],
  [3.36, "de"],
  [3.52, "vie"],
  [3.76, "de"],
  [3.92, "tourner"],
];
/** The lines it stands up in, as word counts: every one but the long one ends
 * on a note the singer holds. */
export const PHRASES = [1, 5, 2, 5, 2];
/** On a phone the long one is letters no taller than the lamp, so it is two. */
export const SHORT = [1, 3, 2, 2, 3, 2, 2];

/** Samples of loudness per second. */
export const RATE = 60;

/**
 * What the song does to the lamp, sixty times a second, each 0 to 1: how loud
 * the voice is, how hard the drum hits, and how bright the light burns. The
 * app reads its microphone as decibels in a window, then lets the lamp warm in
 * 40ms and cool in 200, because a filament can't cool instantly. Same here,
 * from the recording itself. The windows are this clip's, since a mastered
 * song never gets as quiet as a person.
 *
 * The light has a slower hand than the wave, and that is not taste. At the
 * app's speed a lamp this big flashed six times in a second, and the limit is
 * three (friend.ts, FLASHES). So the beat is in how the tube moves.
 */
export function levels(
  song: AudioBuffer | null,
  seconds: number,
): Float32Array {
  const n = Math.ceil(seconds * RATE);
  const out = new Float32Array(n * 4);
  if (!song) {
    /* No clip, no lie: the lamp is on and hears nothing much. */
    return out.fill(0.25);
  }
  const d = song.getChannelData(0);
  const step = song.sampleRate / RATE;
  const k = (hz: number): number =>
    1 - Math.exp((-2 * Math.PI * hz) / song.sampleRate);
  const [k150, k300, k3400] = [k(150), k(300), k(3400)] as const;
  let lo = 0;
  let lo2 = 0;
  let hp = 0;
  let bp = 0;
  let voice = 0;
  let drum = 0;
  let light = 0;
  let i = 0;
  const shape = (e: number, floor: number, range: number): number => {
    const db = 10 * Math.log10(e / step + 1e-12);
    const x = Math.max(0, Math.min(1, (db - floor) / range));
    return Math.pow(x, 1.15);
  };
  for (let f = 0; f < n; f++) {
    let ev = 0;
    let ed = 0;
    for (const to = Math.min(d.length, (f + 1) * step); i < to; i++) {
      const x = d[i]!;
      lo += (x - lo) * k150;
      lo2 += (lo - lo2) * k150;
      hp += (x - hp) * k300;
      bp += (x - hp - bp) * k3400;
      ev += bp * bp;
      ed += lo2 * lo2;
    }
    const v = shape(ev, -29, 15);
    const b = shape(ed, -25, 14);
    voice += (v - voice) * (v > voice ? 0.34 : 0.08);
    drum += (b - drum) * (b > drum ? 0.6 : 0.12);
    const burn = Math.max(v, b * 0.8);
    light += (burn - light) * (burn > light ? 0.09 : 0.02);
    out.set([voice, drum, light], f * 4);
  }
  return out;
}
