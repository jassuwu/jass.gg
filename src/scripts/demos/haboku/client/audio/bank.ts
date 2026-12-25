/** Turns names into playable sounds. Every one of them is made here, by the synth. */
import type { Sfx, Voice } from "./api.ts";
import { prepare, type Sound } from "./loudness.ts";
import { SFX, VOICES } from "./manifest.ts";
import { level, type Drum, type Instruments } from "./music/band.ts";
import * as D from "./synth/drums.ts";
import { render, type Kit } from "./synth/kit.ts";
import { PHRASES } from "./synth/phrases.ts";
import { RECIPES } from "./synth/recipes.ts";

export interface Bank {
  sfx(name: Sfx): Sound[] | undefined;
  voice(name: Voice): Sound[] | undefined;
  instruments(): Instruments | undefined;
  /** Jump the queue. */
  want(name: Sfx): void;
  source(name: Voice): "synth" | "loading";
  /** Render no more. */
  stop(): void;
}

const INSTRUMENTS: Record<
  Drum,
  [dur: number, variants: number, (k: Kit, v: number) => void]
> = {
  odaiko: [2, 3, (k, v) => D.odaiko(k, { v })],
  nagado: [1.1, 3, (k, v) => D.nagado(k, { v })],
  ka: [0.2, 3, (k, v) => D.ka(k, { v })],
  shime: [0.3, 3, (k, v) => D.shime(k, { v })],
  kane: [0.9, 2, (k, v) => D.kane(k, { v })],
  chiki: [0.2, 2, (k, v) => D.kane(k, { v, damped: true })],
  hyoshigi: [0.3, 2, (k, v) => D.hyoshigi(k, { v })],
  moku: [0.25, 2, (k, v) => D.moku(k, { v })],
};

/** Runs jobs a few at a time so making them never freezes the page. */
function pool(width: number) {
  let waiting: { p: number; run: () => Promise<void> }[] = [];
  let busy = 0;
  const next = () => {
    while (busy < width && waiting.length) {
      let best = 0;
      for (let i = 1; i < waiting.length; i++)
        if (waiting[i].p > waiting[best].p) best = i;
      const [job] = waiting.splice(best, 1);
      busy++;
      void job
        .run()
        .catch(() => {})
        .finally(() => {
          busy--;
          setTimeout(next, 0);
        });
    }
  };
  return {
    add(p: number, run: () => Promise<void>) {
      const job = { p, run };
      waiting.push(job);
      next();
      return job;
    },
    stop: () => void (waiting = []),
  };
}

export function createBank(): Bank {
  const sfx = new Map<Sfx, Sound[]>();
  const voices = new Map<Voice, Sound[]>();
  const jobs = new Map<Sfx, { p: number }[]>();
  let kit: Instruments | undefined;
  const synth = pool(2);

  for (const name of Object.keys(RECIPES) as Sfx[]) {
    const r = RECIPES[name];
    // First take of everything before second takes of anything.
    jobs.set(
      name,
      Array.from({ length: Math.min(3, r.n ?? 1) }, (_, i) =>
        synth.add(SFX[name].priority - i * 11, async () => {
          const b = await render(
            r.dur,
            r.stereo ? 2 : 1,
            name.length * 131 + name.charCodeAt(0) * 7 + i * 977 + 1,
            r.play,
          );
          (sfx.get(name) ?? sfx.set(name, []).get(name)!).push(
            prepare(b, r.loop),
          );
        }),
      ),
    );
  }

  // The band is wanted early: the fight starts with it, and the phrases need it too.
  const band = new Promise<Instruments>((done) => {
    const made = {} as Instruments;
    let left = 0;
    for (const name of Object.keys(INSTRUMENTS) as Drum[]) {
      const [dur, n, play] = INSTRUMENTS[name];
      made[name] = { soft: [], hard: [] };
      for (const [l, v] of [0.45, 1].entries())
        for (let i = 0; i < n; i++) {
          left++;
          synth.add(20 - i, async () => {
            const b = await render(
              dur,
              1,
              300 + i * 17 + l * 5 + name.length,
              (k) => play(k, v),
            );
            made[name][l ? "hard" : "soft"].push(level(b));
            if (--left) return;
            kit = made;
            done(made);
          });
        }
    }
  });
  for (const name of Object.keys(PHRASES) as Voice[])
    void band.then((inst) =>
      synth.add(VOICES[name].priority + 6, async () => {
        const p = PHRASES[name];
        voices.set(name, [
          prepare(
            await render(p.dur, 2, 40 + name.length, (k) => p.play(k, inst)),
          ),
        ]);
      }),
    );

  return {
    sfx: (n) => sfx.get(n),
    voice: (n) => voices.get(n),
    instruments: () => kit,
    want(n) {
      for (const j of jobs.get(n) ?? []) j.p = 15;
    },
    source: (n) => (voices.has(n) ? "synth" : "loading"),
    stop: () => synth.stop(),
  };
}
