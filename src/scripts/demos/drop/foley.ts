/**
 * THE KNOCK. Something with a weight comes down on a page of metal type, and
 * then the type it shook loose is set, a letter at a time. One buffer of
 * arithmetic, no recording: a drum skin for the page, a slap of paper, and a
 * tick for every so many letters, when it lands and from where it lands.
 */
import { play, stopAll } from "@/scripts/sound";

/** When, in seconds from the knock, and how far across, 0 to 1. */
export type Tick = readonly [number, number];

let until = 0;

/** No more of it: the reader has gone, and the type is still being set. */
export function hush(): void {
  if (performance.now() < until) stopAll();
  until = 0;
}

export function knock(weight: number, x: number, ticks: Tick[]): void {
  /* A byte is a coin; a gigabyte is a wardrobe. */
  const m = Math.min(1, Math.log10(1 + weight) / 9);
  play({
    tier: "full",
    level: 0.3 + 0.3 * m,
    room: 0.3,
    synth(ctx, out) {
      const rate = ctx.sampleRate;
      const end = Math.max(0.8, ...ticks.map((t) => t[0] + 0.05));
      until = performance.now() + end * 1000;
      const buf = ctx.createBuffer(2, Math.ceil(rate * end), rate);
      const ears = [buf.getChannelData(0), buf.getChannelData(1)] as const;
      const low = 78 - 36 * m;
      const ring = 0.07 + 0.13 * m;
      const pan = [1 - 0.5 * x, 0.5 + 0.5 * x] as const;
      let turn = 0;
      let slap = 0;
      for (let i = 0; i < rate * 0.8; i++) {
        const t = i / rate;
        turn += (Math.PI * 2 * low * (1 + 1.6 * Math.exp(-t / 0.018))) / rate;
        slap += (Math.random() * 2 - 1 - slap) * 0.22;
        const v =
          Math.sin(turn) * Math.exp(-t / ring) * 0.85 +
          slap * Math.exp(-t / 0.022) * 0.9;
        for (const e of [0, 1] as const)
          ears[e][i] = v * pan[e] * Math.min(1, t * 900);
      }
      for (const [at, across] of ticks) {
        const hz = 1900 + 3400 * Math.random();
        const loud = 0.035 + 0.075 * Math.random() ** 2;
        const from = Math.max(0, Math.floor(at * rate));
        for (let i = 0; i < rate * 0.012; i++) {
          const t = i / rate;
          const v =
            (Math.sin(Math.PI * 2 * hz * t) + (Math.random() - 0.5)) *
            loud *
            Math.exp(-t / 0.0022);
          ears[0][from + i] = ears[0][from + i]! + v * (1 - across * 0.7);
          ears[1][from + i] = ears[1][from + i]! + v * (0.3 + across * 0.7);
        }
      }
      const s = ctx.createBufferSource();
      s.buffer = buf;
      s.connect(out);
      s.start();
    },
  });
}
