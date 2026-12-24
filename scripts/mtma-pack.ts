/**
 * THE ORCHESTRA'S RECORDINGS, cut down to what the music-to-my-ai row can play.
 *
 *   bun scripts/mtma-pack.ts <a checkout of music-to-my-ai>
 *
 * That project has 289 recordings, 5.1 MB, because a reply can be anything. This
 * page is one text, so the notes it asks for are known. The page's own words are
 * played at both paces and from every scroll position, everything asked for is
 * written down, and what's kept is the fewest recordings that leave no note bent
 * further than `BENT`. They go end to end into one mono mp3, because every
 * browser can read that, with a tick in front that says where it really starts:
 * decoders disagree about the silence an mp3 opens with.
 *
 * Run it again when the projects or `score.ts` change a lot. Nothing breaks if
 * nobody does: a note with no recording of its own borrows the nearest one.
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLOSER, CLOSER_ASIDE, INTRO } from "../src/intro";
import { SOCIALS } from "../src/constants";
import { Orchestra } from "../src/scripts/demos/mtma/band/players";
import type { Note, Zone } from "../src/scripts/demos/mtma/band/types";
import {
  compose,
  DWELL,
  PRESS,
  type Block,
  type Pace,
} from "../src/scripts/demos/mtma/score";

const from = process.argv[2];
if (!from) throw new Error("where is music-to-my-ai?");
const PACK = join(from, "assets/packs/orchestra");
const OUT = "public/sounds/mtma/orchestra.mp3";
const LIST = "src/scripts/demos/mtma/band/pack.json";

/** Semitones a recording may be bent: a note that's held, and a short one. */
const BENT = { held: 3, short: 4 };
const RATE = 48000;
const BITS = "64k";
/** Where the tick is, and the silence between two recordings, seconds. */
const TICK = 0.1;
const GAP = 0.06;

type Cut = Omit<Zone, "channels" | "take"> & { file: string; take?: number };
const all = (
  JSON.parse(readFileSync(join(PACK, "pack.json"), "utf8")) as { zones: Cut[] }
).zones;

/* ---- the page ---- */

const words = (s: string): string[] => s.split(/\s+/).filter(Boolean);
const DATA = "src/data/projects";
const rows = readdirSync(DATA).map((f) => {
  const text = readFileSync(join(DATA, f), "utf8");
  const of = (key: string): string =>
    new RegExp(`^${key}: "?(.*?)"?$`, "m").exec(text)![1]!;
  return {
    line: `${of("name")} ${of("description")}`,
    kind: of("kind"),
    date: of("date"),
  };
});
rows.sort((a, b) => b.date.localeCompare(a.date));
const prose = (s: string): Block => ({
  place: "prose",
  level: 0,
  ordinal: 0,
  words: words(s),
});
const heading = (s: string, level: number): Block => ({
  place: "heading",
  level,
  ordinal: 0,
  words: [s],
});
export const PAGE: Block[] = [
  heading("jass", 1),
  prose(INTRO),
  prose(`${CLOSER} ${CLOSER_ASIDE}`),
  prose(SOCIALS.map((s) => s.label).join(" ")),
  ...["thing", "toy"].flatMap((kind) => [
    heading(`${kind}s`, 2),
    ...rows
      .filter((r) => r.kind === kind)
      .map((r, i): Block => ({
        place: "list",
        level: 1,
        ordinal: i + 1,
        words: words(r.line),
      })),
  ]),
  prose("last touched 24 dec 2026"),
  prose("© jass. all rights reserved, none exercised"),
];

/* ---- what it asks for ---- */

const LETS_GO: Record<string, number> = {
  sus: 0.7,
  spic: 0.6,
  pizz: 1.6,
  stac: 0.5,
  pluck: 3,
  hit: 5,
  roll: 0.9,
  swell: 2.5,
};
interface Asked {
  midi: number;
  vel: number;
}
const asked = new Map<string, Asked[]>();
/** Plays every view of the page on `zones`; counts what's used, and for how long. */
function play(zones: Cut[]): Map<string, { times: number; long: number }> {
  const used = new Map<string, { times: number; long: number }>();
  const run = (a: number, b: number, pace: Pace): void => {
    const band = new Orchestra(RATE, {
      rate: RATE,
      zones: zones.map((z) => ({
        take: 0,
        ...z,
        channels: [new Float32Array(300)],
      })),
    });
    type Begin = (
      v: unknown,
      g: Note,
      z: Cut,
      at: number,
      handed: boolean,
    ) => void;
    const spy = band as unknown as { begin: Begin };
    const begin = spy.begin.bind(band) as Begin;
    spy.begin = (v, g, z, at, handed) => {
      const key = `${g.who} ${g.art}`;
      asked.set(key, [
        ...(asked.get(key) ?? []),
        { midi: g.midi, vel: Math.max(g.vel, g.hint?.["to"] ?? 0) },
      ]);
      const rate = g.who === "cymbal" ? 1 : 2 ** ((g.midi - z.root) / 12);
      const long = (g.hold + LETS_GO[g.art!]! * 0.7) * rate;
      const u = used.get(z.file) ?? { times: 0, long: 0 };
      used.set(z.file, { times: u.times + 1, long: Math.max(u.long, long) });
      begin(v, g, z, at, handed);
    };
    for (const g of compose(PAGE.slice(a, b), pace).gestures) band.play(g);
  };
  for (const pace of [DWELL, PRESS]) {
    run(0, PAGE.length, pace);
    for (let a = 0; a < PAGE.length - 8; a++)
      for (const b of [PAGE.length - 4, PAGE.length - 2, PAGE.length])
        if (b - a > 8) run(a, b, pace);
    for (let b = 12; b < PAGE.length; b++) run(0, b, pace);
  }
  return used;
}

const first = play(all);
const kept: Cut[] = [];
for (const [key, notes] of asked) {
  const shelf = all.filter((z) => `${z.inst} ${z.art}` === key);
  /* The strength it's mostly played at comes first, and another only where
     there's no recording of that. The filter in front of it does the rest. */
  const mean = notes.reduce((n, a) => n + a.vel, 0) / notes.length;
  let mine = shelf.filter((z) => !z.take);
  const most = /sus|roll|swell/.test(key) ? BENT.held : BENT.short;
  const wanted = [...new Set(notes.map((n) => n.midi))];
  const worst = (zones: Cut[]): number =>
    key.startsWith("cymbal")
      ? 0
      : Math.max(
          ...wanted.map((m) =>
            Math.min(...zones.map((z) => Math.abs(z.root - m))),
          ),
        );
  const limit = Math.max(most, worst(mine));
  const worth = (z: Cut): number =>
    (first.get(z.file)?.times ?? 0) - 1e4 * Math.abs(z.vel - mean);
  for (const z of [...mine].sort((a, b) => worth(a) - worth(b))) {
    const without = mine.filter((o) => o !== z);
    if (without.length && worst(without) <= limit) mine = without;
  }
  /* A bow that bounces twice on the same recording sounds like a machine. */
  if (/spic/.test(key))
    mine.push(
      ...shelf.filter(
        (z) =>
          z.take === 1 &&
          mine.some((o) => o.vel === z.vel && Math.abs(o.root - z.root) < 0.6),
      ),
    );
  kept.push(...mine);
}
kept.sort((a, b) => all.indexOf(a) - all.indexOf(b));
const used = play(kept);

/* ---- one file ---- */

const ffmpeg = (...args: string[]): Buffer =>
  execFileSync("ffmpeg", ["-v", "error", ...args], { maxBuffer: 2 ** 28 });

const tmp = mkdtempSync(join(tmpdir(), "mtma-"));
const parts: Float32Array[] = [];
let at = 0;
const put = (d: Float32Array): void => {
  parts.push(d);
  at += d.length;
};
const silence = (s: number): Float32Array =>
  new Float32Array(Math.round(s * RATE));
put(silence(TICK));
const tick = new Float32Array(48).map(
  (_, i) => 0.9 * Math.cos((i / 48) * Math.PI * 4) * (1 - i / 48),
);
put(tick);
put(silence(TICK));
const zones = [];
for (const z of kept) {
  const u = used.get(z.file);
  if (!u) continue;
  const raw = ffmpeg(
    ...["-i", join(PACK, z.file)],
    ...["-ac", "1", "-ar", `${RATE}`, "-f", "f32le", "-"],
  );
  const d = new Float32Array(new Uint8Array(raw).buffer);
  const need = z.loop ? z.loop[1] + 0.02 : u.long + 0.05;
  const n = Math.min(d.length, Math.round(need * RATE));
  const cut = d.slice(0, n);
  /* The players fade the end of a recording themselves, but only its last 30 ms. */
  if (!z.loop && n < d.length) {
    const out = Math.min(n, Math.round(0.25 * RATE));
    for (let i = 0; i < out; i++) cut[n - 1 - i]! *= i / out;
  }
  let sum = 0;
  let peak = 0;
  for (const x of cut) {
    sum += x * x;
    peak = Math.max(peak, Math.abs(x));
  }
  zones.push({
    inst: z.inst,
    art: z.art,
    root: z.root,
    vel: z.vel,
    ...(z.take ? { take: z.take } : {}),
    level: z.level,
    ...(z.loop ? { loop: z.loop } : {}),
    ...(z.ready ? { ready: z.ready } : {}),
    ...(z.peak ? { peak: z.peak } : {}),
    from: +(at / RATE).toFixed(6),
    long: +(n / RATE).toFixed(6),
  });
  put(cut);
  put(silence(GAP));
}
const whole = new Float32Array(at);
let o = 0;
for (const p of parts) {
  whole.set(p, o);
  o += p.length;
}
const wav = join(tmp, "all.f32");
writeFileSync(wav, whole);
mkdirSync("public/sounds/mtma", { recursive: true });
ffmpeg(
  ...["-y", "-f", "f32le", "-ar", `${RATE}`, "-ac", "1", "-i", wav],
  ...["-c:a", "libmp3lame", "-b:a", BITS, "-map_metadata", "-1", OUT],
);
writeFileSync(LIST, JSON.stringify({ tick: TICK, zones }));
rmSync(tmp, { recursive: true });
execFileSync("bunx", ["prettier", "--write", LIST]);
console.log(
  `${first.size} of ${all.length} asked for, ${zones.length} kept, ${(at / RATE).toFixed(1)} s, ${(statSync(OUT).size / 1e6).toFixed(2)} MB`,
);
const by: Record<string, number> = {};
for (const z of zones)
  by[`${z.inst} ${z.art}`] = (by[`${z.inst} ${z.art}`] ?? 0) + z.long;
console.log(
  Object.entries(by)
    .map(([k, v]) => `${k} ${v.toFixed(1)}`)
    .join(", "),
);
