/**
 * WHAT IS DROPPED ON THE PAGE: a full moon, made from the site's own. The
 * footer window ships its face and its slopes (`moon.*.webp`: how bright it is,
 * then how it leans across and down, three squares in a row, out of NASA's CGI
 * Moon Kit and so in the public domain). This lights them from high on the
 * left, so the craters have a dark side, and tints it a little by what it is
 * made of, the way people who photograph it do: the seas slate, the rest sand. Everything around it is left see-through, because the
 * act lets a cut-out say for itself where it ends.
 *
 *   bun scripts/trailer/moon.ts        # writes moon.png with the takes
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../../dist/_astro", import.meta.url));
const file = readdirSync(dist).find((f) => /^moon\..*\.webp$/.test(f));
if (!file) throw new Error("no moon in dist: build the site first");
const S = 960;
const raw = spawnSync(
  "ffmpeg",
  [
    ...["-v", "error", "-i", `${dist}/${file}`, "-vf"],
    `scale=${S * 3}:${S}:flags=lanczos,format=gray`,
    ...["-f", "rawvideo", "-"],
  ],
  { maxBuffer: 1 << 28 },
).stdout;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const SEA = [0.5, 0.54, 0.7];
const SAND = [1.0, 0.9, 0.75];
const out = Buffer.alloc(S * S * 4);
const [lx, ly] = [-0.75, -0.66];
for (let y = 0; y < S; y++)
  for (let x = 0; x < S; x++) {
    const nx = (x + 0.5 - S / 2) / (S / 2);
    const ny = (y + 0.5 - S / 2) / (S / 2);
    const r = Math.hypot(nx, ny);
    /* the texture gets ragged right at its rim */
    const alpha = 1 - smooth(0.955, 0.965, r);
    if (!alpha) continue;
    const at = (k: number): number => raw[y * S * 3 + k * S + x] / 255;
    const face = at(0);
    const [dx, dy] = [at(1) - 0.5, at(2) - 0.5];
    /* flat light for the disc, slanting light for what stands up on it */
    const lean = (dx * lx + dy * ly) * 0.95;
    const ball = 0.9 - 0.22 * (nx * 0.7 + ny * 0.6);
    const lit = Math.max(0.1, ball + lean) * (1 - 0.3 * r ** 6);
    const dry = smooth(0.26, 0.6, face);
    const deep = smooth(0.0, 0.85, face);
    for (let c = 0; c < 3; c++) {
      const v = mix(0.3, 1.08, deep) * mix(SEA[c], SAND[c], dry) * lit;
      out[(y * S + x) * 4 + c] = Math.min(255, v * 255);
    }
    out[(y * S + x) * 4 + 3] = alpha * 255;
  }
spawnSync(
  "ffmpeg",
  [
    ...["-y", "-v", "error", "-f", "rawvideo", "-pix_fmt", "rgba"],
    ...["-s", `${S}x${S}`, "-i", "-", "/tmp/jass-trailer/moon.png"],
  ],
  { input: out, stdio: ["pipe", "inherit", "inherit"] },
);
