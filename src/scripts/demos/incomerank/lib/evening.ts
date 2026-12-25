/**
 * evening.ts: the sound of eight billion people having an evening, and of leaving them.
 *
 * Made entirely in code. No recordings, no network. It knows nothing about any
 * particular picture, only about the climb: how high you are, how fast you are
 * going, where you are looking, and how many people are near you.
 *
 * ── the four things it is built on, all of them the data ────────────────────
 *
 *  1. TEN TIMES THE MONEY IS ONE OCTAVE UP. $1 a day is an A (110 Hz). Everyone
 *     alive hums the note for what they make, tuned to the nearest of A C D E G,
 *     and each note is as strong as the number of people on it (see `chordOf`).
 *     The median person comes out as an E. The last figure, at $51,000 a day, is
 *     an E too, four octaves up, alone. Shah Rukh Khan is a whistle. Jeff Bezos is
 *     29.7 kHz, too high for a person to hear, but not for a dog. Musk is 61.7 kHz,
 *     too high for the dog.
 *  2. ONE TICK OF THE RATCHET IS ONE PERCENT OF EVERYONE. The old casino tick,
 *     kept, and now it counts. It races through the thick of the crowd and slows
 *     as people run out. Past the 99th there is never another one.
 *  3. HOW MANY VOICES FOLLOWS HOW MANY PEOPLE. One figure in eight is talking.
 *     Down to about a hundred the voices leave one at a time, they don't fade.
 *  4. SOUND NEEDS AIR. If a dollar is a metre, the wind picks up where a tall
 *     building would feel it, is loudest at the height of the jet stream ($10,000)
 *     and is gone at the edge of space ($100,000). So is everything outside.
 *
 * Ported from incomerank, src/lib/evening.ts, whose header says how each of the calls is meant.
 * The engine itself is ./engine.ts. What the ride never asks for (the fall, the hello) isn't here.
 */
import { below, figureCount, whoIsAt, type WhoData } from "./crowd";
import type { WorldData } from "./types";
import type { Data, Msg, Note } from "./engine";
import engine from "../evening.worklet.ts?worker&url";

/* ── from the data ────────────────────────────────────────────────────────── */

/** $1 a day. */
export const A_DOLLAR_HZ = 110;
/** The exact pitch of an income: ten times the money, one octave. */
export const noteOf = (daily: number) => A_DOLLAR_HZ * 2 ** Math.log10(daily);

const SCALE = [1, 6 / 5, 4 / 3, 3 / 2, 9 / 5]; // A C D E G, in just tuning so they don't beat

/** Everyone alive, by the note they hum. From A1 ($0.10) to E7, the last figure. */
export function chordOf(w: WorldData): Note[] {
  const n = figureCount(w),
    notes: Note[] = [];
  for (let o = -1; o < 5; o++)
    for (const r of SCALE)
      notes.push({
        z: o + Math.log2(r),
        hz: A_DOLLAR_HZ * 2 ** o * r,
        figures: 0,
      });
  notes.length = 29; // stops at E7: above it there is nobody left to hum
  let from = 0;
  notes.forEach((k, i) => {
    const to =
      i === notes.length - 1
        ? 1
        : below(w.cdfNom, 10 ** ((k.z + notes[i + 1].z) / 2));
    k.figures = (to - from) * n;
    from = to;
  });
  return notes;
}

/** Figures within `reach` factors of ten either side of an income. */
export const figuresWithin = (w: WorldData, daily: number, reach = 0.01) =>
  figureCount(w) *
  (below(w.cdfNom, daily * 10 ** reach) -
    below(w.cdfNom, daily * 10 ** -reach));

/* How speech moves, not what it says. Four kinds of rhythm, by where people are:
   even syllables, tones, stress, and very even short beats. Coarse on purpose. */
const TONES = "CN TW HK VN TH LA MM NG GH BJ TG CI CM",
  STRESS =
    "US GB IE AU NZ CA DE AT NL BE DK SE NO RU UA BY PL CZ BG PT EG SA IQ JO LB SY YE MA DZ TN LY IR IL ZA";
const kindOf = (iso2: string) =>
  iso2 === "JP" ? 3 : TONES.includes(iso2) ? 1 : STRESS.includes(iso2) ? 2 : 0;
/** Shares of the four rhythms at each quarter decade from $0.10 to $300, then held. */
function tonguesOf(who?: WhoData): number[][] {
  const out: number[][] = [];
  for (let z = -1; z <= 2.5; z += 0.25) {
    const row = [0, 0, 0, 0];
    if (who)
      for (const c of whoIsAt(who, 10 ** z, 60)) row[kindOf(c.iso2)] += c.share;
    else row.splice(0, 4, 0.5, 0.25, 0.2, 0.05);
    out.push(row);
  }
  return out;
}

/* ── playing it ───────────────────────────────────────────────────────────── */

export interface Frame {
  daily: number;
  speed?: number;
  look?: number;
  near?: number;
}
export interface Evening {
  frame(f: Frame): void;
  /** the guess is made: silence. Then `snap()`, once, when they see where they are, and it is cold from there until `begin()` */
  still(): void;
  snap(): void;
  begin(): void;
  goOn(): void;
  name(daily: number): void;
  end(): void;
  /** let go of it, once it can't be heard any more */
  close(): void;
}

const dataFor = (
  world: WorldData,
  who?: WhoData,
  extra: Partial<Data> = {},
): Data => ({
  notes: chordOf(world),
  each: world.worldPopulation / figureCount(world),
  tongues: tonguesOf(who),
  ...extra,
});
/** On the grass there is still a crowd round you, so nobody stands lower than five cents or hears fewer than somebody on a dollar. */
const place = (w: WorldData, f: Frame, speed: number): Msg => [
  "at",
  Math.log10(Math.max(LOW, f.daily)),
  f.speed ?? speed,
  f.look ?? 0,
  f.near ?? figuresWithin(w, Math.max(1, f.daily)),
  below(w.cdfNom, Math.max(LOW, f.daily)),
];
const LOW = 0.05,
  okay = (x: number) => Number.isFinite(x) && x > 0;
/** Factors of ten, except that the last few metres are only metres. */
const steps = (daily: number) => Math.log10(1 + Math.max(0, daily));

/**
 * Start it, on the context and into the gain it is handed: this page has one mouth, and it isn't this one's
 * (src/scripts/sound.ts). incomerank's own version opens a context of its own and loads the engine out of its
 * source text, which the policy here doesn't let through, so the engine is a file.
 */
export async function createEvening(
  ctx: AudioContext,
  out: AudioNode,
  o: { world: WorldData; who: WhoData; seed?: number },
): Promise<Evening> {
  if (!ctx.audioWorklet) throw new Error("no worklet");
  await loaded(ctx);
  const node = new AudioWorkletNode(ctx, "evening", {
    numberOfInputs: 0,
    outputChannelCount: [2],
    processorOptions: {
      data: dataFor(o.world, o.who),
      seed: o.seed ?? (Math.random() * 2 ** 31) | 0,
    },
  });
  let prev: [number, number] | undefined,
    speed = 0;
  const post = (m: Msg) => node.port.postMessage(m);
  node.connect(out);
  return {
    frame(f) {
      if (!(f.daily >= 0) || f.daily === Infinity) return;
      const t = performance.now() / 1000,
        zed = steps(f.daily);
      if (prev && t > prev[1]) {
        const s = (zed - prev[0]) / Math.max(t - prev[1], 1 / 240);
        if (t - prev[1] < 0.25) speed += (s - speed) * 0.3;
        else speed = 0;
      }
      prev = [zed, t];
      post(place(o.world, f, speed));
    },
    still() {
      post(["still"]);
    },
    snap() {
      post(["snap"]);
    },
    begin() {
      post(["begin"]);
    },
    goOn() {
      post(["on"]);
    },
    name(d) {
      if (okay(d)) post(["name", Math.log10(d)]);
    },
    end() {
      post(["end"]);
    },
    close() {
      node.port.postMessage(["gone"]);
      node.disconnect();
    },
  };
}

const engines = new WeakMap<AudioContext, Promise<void>>();
/** the engine's file, once for each context */
function loaded(ctx: AudioContext): Promise<void> {
  let p = engines.get(ctx);
  if (!p) {
    engines.set(ctx, (p = ctx.audioWorklet.addModule(engine)));
    p.catch(() => engines.delete(ctx));
  }
  return p;
}
