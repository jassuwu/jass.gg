/* Counts flashes in a video against WCAG 2.3.1. Needs ffmpeg.
 *
 *   node .scratch/overnight/tools/flash.mjs clip.mp4 340x191 [more.mp4 WxH ...]
 *
 * WxH is the size it is shown at in css px, because the rule is about how much
 * of someone's sight flashes: a quarter of a 341x256 px field, 21,824 px, all
 * told. (The W3C's own explainer uses the whole field. The normative text says
 * a quarter of it, so this does too.) Each frame is cut into a 32x18 grid. A
 * cell flashes when its relative luminance swings 0.1 or more and back, with
 * the dark side under 0.8, or when it swings into and out of saturated red. The
 * clip fails if cells adding up to that area do it together more than 3 times
 * inside one second. It looks 60 times a second, so a faster display than that
 * is out of its sight.
 *
 * That adds up the whole picture, which is right for something no bigger than
 * the field, and too strict for a whole window: the rule asks about any one
 * 341x256 of it. `--patch` slides that field over the picture and reports the
 * worst place. Use it for anything that fills the page.
 *
 * Any screen recording works too, so an act can be measured by filming it. */
import { spawnSync } from "node:child_process";
const [W, H, AREA, FPS] = [32, 18, (341 * 256) / 4, 60];
const PATCH = process.argv.includes("--patch");
const args = process.argv.slice(2).filter((a) => a !== "--patch");
if (!args.length || args.length % 2 || args.some((a, i) => i % 2 && !/^\d+x\d+$/.test(a))) {
  console.error("usage: node flash.mjs clip.mp4 340x191 [more.mp4 WxH ...]");
  process.exit(2);
}
const lin = Float32Array.from({ length: 256 }, (_, v) =>
  v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
);
/* What swings, by how much, and how dark the low side has to be. The red
   numbers are WCAG's: (R-G-B) x 320 moves by more than 20, and one end has red
   as 80% or more of the colour. */
const light = [(r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b, 0.1, 0.8];
const red = [(r, g, b) => (r > 0 && r / (r + g + b) >= 0.8 ? Math.max(0, r - g - b) * 320 : 0), 20, Infinity];

/** Flashes in the worst second, when that second starts, and where. */
function count(px, frames, need, how, field) {
  if (!field) {
    const up = new Float32Array(frames), down = new Float32Array(frames);
    swings(px, frames, how, (c, f, way) => (way > 0 ? up : down)[f]++);
    return worstOf(up, down, frames, need * W * H);
  }
  const [fw, fh] = field, at = [];
  swings(px, frames, how, (c, f, way) => at.push([c % W, (c / W) | 0, f, way]));
  let worst = [0, 0, ""];
  for (let y = 0; y <= H - fh; y++) for (let x = 0; x <= W - fw; x++) {
    const up = new Float32Array(frames), down = new Float32Array(frames);
    for (const [cx, cy, f, way] of at)
      if (cx >= x && cx < x + fw && cy >= y && cy < y + fh) (way > 0 ? up : down)[f]++;
    const got = worstOf(up, down, frames, (fw * fh) / 4);
    if (got[0] > worst[0]) worst = [...got, `${Math.round((x / W) * 100)}% ${Math.round((y / H) * 100)}%`];
  }
  return worst;
}

function swings(px, frames, [of, swing, dark], say) {
  for (let c = 0; c < W * H; c++) {
    let lo = Infinity, hi = -Infinity, dir = 0;
    for (let f = 0; f < frames; f++) {
      const o = (f * W * H + c) * 3;
      const v = of(lin[px[o]], lin[px[o + 1]], lin[px[o + 2]]);
      if (dir >= 0 && v < hi - swing && v < dark) { say(c, f, -1); dir = -1; lo = hi = v; }
      else if (dir <= 0 && v > lo + swing && lo < dark) { say(c, f, 1); dir = 1; lo = hi = v; }
      lo = Math.min(lo, v); hi = Math.max(hi, v);
    }
  }
}

function worstOf(up, down, frames, enough) {
  /* The picture turns when enough of it turns the same way within 100ms, and
     starts counting afresh from there: a strobe turns on every frame. */
  const turned = [];
  let last = 0, from = 0;
  for (let f = 0; f < frames; f++) {
    let u = 0, d = 0;
    for (let i = Math.max(from, f - FPS / 10 + 1); i <= f; i++) { u += up[i]; d += down[i]; }
    const way = last !== 1 && u >= enough ? 1 : last !== -1 && d >= enough ? -1 : 0;
    if (way) { turned.push(f); last = way; from = f + 1; }
  }
  let worst = 0, when = 0;
  for (const f of turned) {
    const n = turned.filter((x) => x >= f && x < f + FPS).length / 2;
    if (n > worst) { worst = n; when = f / FPS; }
  }
  return [worst, when];
}

let failed = false;
for (let i = 0; i < args.length; i += 2) {
  const [file, size] = [args[i], args[i + 1]];
  const [w, h] = size.split("x").map(Number);
  const out = spawnSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `fps=${FPS},scale=${W}:${H}:flags=area`, "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 30 });
  if (out.status !== 0) { console.error(String(out.stderr)); process.exit(1); }
  const px = out.stdout, frames = Math.floor(px.length / (W * H * 3));
  const need = Math.min(1, AREA / (w * h));
  /* The field in cells, rounded down: fewer cells to fill is the strict side. */
  const field = PATCH && [Math.min(W, Math.floor((341 / w) * W)), Math.min(H, Math.floor((256 / h) * H))];
  const [[a, at, where], [b, bt]] = [light, red].map((how) => count(px, frames, need, how, field));
  const bad = a > 3 || b > 3; failed ||= bad;
  console.log(`${bad ? "FAIL" : "ok  "} ${file.split("/").pop().padEnd(32)} ${(frames / FPS).toFixed(1).padStart(5)}s  shown ${size.padEnd(9)} over ${field ? `a quarter of any ${field.join("x")} cells` : `${Math.round(need * 100)}% of it`}, worst second: ${a.toFixed(1)} flashes (at ${at.toFixed(1)}s${where ? `, from ${where}` : ""}), ${b.toFixed(1)} of saturated red${b ? ` (at ${bt.toFixed(1)}s)` : ""}`);
}
process.exit(failed ? 1 : 0);
