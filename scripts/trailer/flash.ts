/**
 * A trailer plays at people who did not ask, so it may flash twice a second at
 * most. That is one under WCAG 2.3.1, whose other numbers are used as they are:
 * a flash is a swing of a tenth in relative luminance and back, with the dark
 * end under 0.8 (or into and out of saturated red), by a quarter or more of any
 * 341 x 256 px of what is on the screen.
 *
 * The overnight tool (`.scratch/overnight/tools/flash.mjs`) adds up the whole
 * frame. A film fills more of a screen than an act does, so this one slides
 * that 341 x 256 field over it instead and keeps the worst place.
 *
 *   bun scripts/trailer/flash.ts film.mp4 [390x219 600x338 1280x720 ...]
 *
 * It wants the finished file. An edit made with `step=2` has every other frame
 * missing, and half the flicker with it, so it will not say "ok" to one.
 */
import { spawnSync } from "node:child_process";
import { BEAT, START } from "./cuts";

const [file, ...sizes] = process.argv.slice(2);
const FPS = 60;
const probe = spawnSync("ffprobe", [
  ...["-v", "error", "-select_streams", "v", "-show_entries"],
  ...["stream=width,height,avg_frame_rate", "-of", "csv=p=0", file],
]);
const [fw, fh, count, per] = String(probe.stdout)
  .trim()
  .split(/[,/]/)
  .map(Number);
const whole = Math.round(count / per) === FPS;
if (!whole)
  console.log(`${file} is not ${FPS} frames a second: this counts too few`);
const W = fw > fh ? 48 : 30;
const H = Math.round((W * fh) / fw);
const px = spawnSync(
  "ffmpeg",
  [
    ...["-v", "error", "-i", file, "-vf"],
    `fps=${FPS},scale=${W}:${H}:flags=area`,
    ...["-pix_fmt", "rgb24", "-f", "rawvideo", "-"],
  ],
  { maxBuffer: 1 << 30 },
).stdout;
const frames = Math.floor(px.length / (W * H * 3));
const lin = Float32Array.from({ length: 256 }, (_, v) =>
  v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
);
type Of = (r: number, g: number, b: number) => number;
const RULES: [string, Of, number, number][] = [
  ["light", (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b, 0.1, 0.8],
  [
    "red",
    (r, g, b) =>
      r > 0 && r / (r + g + b) >= 0.8 ? Math.max(0, r - g - b) * 320 : 0,
    20,
    Infinity,
  ],
];

/** For every frame, which cells swung up (1) or down (-1) on it. */
function swings([, of, swing, dark]: (typeof RULES)[number]): Int8Array {
  const out = new Int8Array(frames * W * H);
  for (let c = 0; c < W * H; c++) {
    let [lo, hi, dir] = [Infinity, -Infinity, 0];
    for (let f = 0; f < frames; f++) {
      const o = (f * W * H + c) * 3;
      const v = of(lin[px[o]], lin[px[o + 1]], lin[px[o + 2]]);
      if (dir >= 0 && v < hi - swing && v < dark) {
        out[f * W * H + c] = dir = -1;
        lo = hi = v;
      } else if (dir <= 0 && v > lo + swing && lo < dark) {
        out[f * W * H + c] = dir = 1;
        lo = hi = v;
      }
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  return out;
}

/**
 * Flashes in every second of one field. A flash is an area that goes there and
 * back, and does it together. So it takes two counts, and neither can be less
 * than the truth: how often the points of a quarter of the field turn, each by
 * itself, and how often a quarter of the field turns the same way within a
 * tenth of a second. A crowd walking past has only the first, a white thing
 * crossing the dark only the second. The lower of the two is the answer.
 */
function flashes(s: Int8Array, cells: number[], need: number): Float32Array {
  const out = new Float32Array(frames);
  const up = new Float32Array(frames);
  const down = new Float32Array(frames);
  const turns = new Uint8Array(cells.length);
  const turned = new Uint8Array(frames);
  let [last, from, together] = [0, 0, 0];
  for (let f = 0; f < frames; f++) {
    cells.forEach((c, i) => {
      const v = s[f * W * H + c];
      if (v > 0) up[f]++;
      else if (v < 0) down[f]++;
      if (v) turns[i]++;
      if (f >= FPS && s[(f - FPS) * W * H + c]) turns[i]--;
    });
    let alone = 0;
    while (turns.reduce((sum, t) => sum + +(t > alone), 0) >= need) alone++;
    let [u, d] = [0, 0];
    for (let i = Math.max(from, f - 5); i <= f; i++) {
      u += up[i];
      d += down[i];
    }
    const way = last !== 1 && u >= need ? 1 : last !== -1 && d >= need ? -1 : 0;
    if (way) [last, from, turned[f]] = [way, f + 1, 1];
    together += turned[f] - (f >= FPS ? turned[f - FPS] : 0);
    out[f] = Math.min(alone, together) / 2;
  }
  return out;
}

let failed = !whole;
const all = RULES.map((r) => [r[0], swings(r)] as const);
for (const size of sizes.length ? sizes : ["390x219", "600x338", "1280x720"]) {
  const [w, h] = size.split("x").map(Number);
  const cw = Math.min(W, Math.max(1, Math.round((341 / w) * W)));
  const ch = Math.min(H, Math.max(1, Math.round((256 / h) * H)));
  const need =
    Math.min(1, (341 * 256) / 4 / ((cw / W) * w * (ch / H) * h)) * cw * ch;
  for (const [name, s] of all) {
    let worst = 0;
    const busy = new Map<number, number>();
    for (let y0 = 0; y0 <= H - ch; y0 += Math.max(1, ch >> 2))
      for (let x0 = 0; x0 <= W - cw; x0 += Math.max(1, cw >> 2)) {
        const cells = Array.from(
          { length: cw * ch },
          (_, i) => (y0 + Math.floor(i / cw)) * W + x0 + (i % cw),
        );
        flashes(s, cells, need).forEach((n, f) => {
          worst = Math.max(worst, n);
          const beat = Math.floor(f / BEAT + START);
          if (n > 2) busy.set(beat, Math.max(busy.get(beat) ?? 0, n));
        });
      }
    failed ||= worst > 2;
    const where = [...busy].sort((a, b) => a[0] - b[0]);
    console.log(
      `${worst > 2 ? "OVER" : whole ? "ok  " : "?   "} ${size.padEnd(9)} ${name.padEnd(5)} ` +
        `worst second ${worst.toFixed(1)}  ` +
        where.map(([b, n]) => `beat ${b}: ${n}`).join(", "),
    );
  }
}
process.exit(failed ? 1 : 0);
