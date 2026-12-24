/**
 * Where every printed word lands once the sheet is folded, read back out of the
 * finished PDF so that it is the print being checked and not the plan.
 *
 *   node land.mjs <sheet.pdf> [--all]
 *
 * A word passes when all of it is on one panel and none of it is within 1 u of
 * a fold. Exits 1 if any word crosses.
 */
import { execFileSync } from "node:child_process";
import { by, clip, mirror, move, panels } from "./plane.mjs";

const [file, all] = process.argv.slice(2);
const xml = execFileSync("pdftotext", ["-bbox", file, "-"]).toString();
const [, w, h] = xml.match(/<page width="([\d.]+)" height="([\d.]+)"/).map(Number);
const u = w / 210, H = h / u;
const P = panels(H);
const words = [...xml.matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">(.*?)<\/word>/g)].map((m) => {
  const [x0, y0, x1, y1] = m.slice(1, 5).map(Number);
  let [a, b] = [x1 - x0, y1 - y0].map((v) => v / u);
  const c = [(x0 + x1) / 2 / u - 105, H - (y0 + y1) / 2 / u];
  /* the only slanted words are the six links, at 45 degrees */
  const slant = c[1] < 125 && Math.abs(c[0]) > 24 && c[1] > Math.abs(c[0]) && c[1] < Math.abs(c[0]) + 34 && b > 2.6 && Math.min(a, b) / Math.max(a, b) > 0.8;
  let box;
  if (slant) {
    const tall = 2.6, long = (a + b) * Math.SQRT1_2 - tall, s = Math.sign(c[0]) * Math.SQRT1_2;
    const d = [Math.SQRT1_2, s], n = [-s, Math.SQRT1_2];
    box = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [c[0] + (i * d[0] * long + j * n[0] * tall) / 2, c[1] + (i * d[1] * long + j * n[1] * tall) / 2]);
  } else {
    /* the box pdftotext gives is the font's, taller than its ink */
    b *= 0.72;
    box = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [c[0] + (i * a) / 2, c[1] + (j * b) / 2]);
  }
  return { text: m[5], box, slant };
});
const inside = (poly, [x, t], pad) => poly.every((p, i) => {
  const q = poly[(i + 1) % poly.length];
  const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
  return ((q[0] - p[0]) * (t - p[1]) - (q[1] - p[1]) * (x - p[0])) / len >= pad;
});
const ccw = (p) => { let a = 0; p.forEach((q, i) => { const r = p[(i + 1) % p.length]; a += q[0] * r[1] - r[0] * q[1]; }); return a > 0 ? p : [...p].reverse(); };
const home = {};
let bad = 0;
for (const { text, box, slant } of words) {
  const side = Math.sign(box[0][0] + box[2][0]);
  const flip = box.map(([x, t]) => [x * side, t]);
  let found = Object.entries(P).find(([, p]) => flip.every((q) => inside(ccw(p.on), q, 0.6)));
  /* the spine is one panel across the crease as far as words are concerned */
  if (!found && box.every(([x, t]) => Math.abs(x) < 21.4 && t > Math.abs(x) * 2.4142 + 1)) found = ["keel", P.keel];
  if (!found) { bad++; console.log(`  CROSSES A FOLD: ${text} at ${box[0].map((v) => v.toFixed(0))}`); continue; }
  (home[`${found[1].what}${found[0] === "keel" || side < 0 ? "" : ""}${found[0] === "keel" ? "" : side < 0 ? ", left" : ", right"}`] ??= []).push({ text, slant, at: move(found[1], flip[0]) });
}
console.log(`${file.split("/").pop()}: ${words.length} words, ${bad} crossing`);
for (const [k, v] of Object.entries(home)) console.log(`  ${k}: ${v.length}${all ? "  " + v.map((x) => x.text).join(" ") : ""}`);
process.exit(bad ? 1 : 0);
