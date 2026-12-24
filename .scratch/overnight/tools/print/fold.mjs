/**
 * Fold the printed sheet and look at it. Every panel is cut out of a picture
 * of the finished PDF and carried through the folds in three dimensions.
 *
 *   node fold.mjs <sheet.png> <a4|letter> <out.html>
 */
import { readFileSync, writeFileSync } from "node:fs";
import { D, PAPER, W, move, panels } from "./plane.mjs";

const [png, paper, out] = process.argv.slice(2);
const H = PAPER[paper];
const buf = readFileSync(png);
const s = buf.readUInt32BE(16) / 210; /* px per u */
const [pw, ph] = [210 * s, H * s];
const src = `data:image/png;base64,${buf.toString("base64")}`;
const P = panels(H);
const LIFT = 0.12, SPLAY = 1.2, TH = 0.45;

/* a point of the folded half, flat (x' out from the crease, t back from the
   nose), as a point in the air: right, down, towards you */
const air = (name, [x, t]) => {
  const outer = name === "side" || name === "under";
  if (x <= D + 1e-6 && (name === "keel" || name === "side"))
    return [(x / D) * SPLAY + (outer ? TH : 0), D - x, H / 2 - t];
  const r = x - D;
  return [SPLAY + r * Math.cos(LIFT), -r * Math.sin(LIFT) + (outer ? TH : 0), H / 2 - t];
};
const faces = [];
for (const [name, shade] of [["keel", 0.86], ["side", 0.93], ["wing", 1], ["under", 0.9]])
  for (const side of [1, -1]) {
    const p = P[name];
    const at = (px, py) => {
      const q = move(p, [side * (px / s - 105), H - py / s]);
      const v = air(name, q);
      return [side * v[0], v[1], v[2]];
    };
    /* the maps are affine on a panel, so three of its points give all of it */
    const on = p.on.map(([x, t]) => [(105 + side * x) * s, (H - t) * s]);
    const [a, b, c] = [on[0], on[1], on[2]];
    const [A, B, C] = [a, b, c].map((q) => at(...q));
    const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
    const ux = [0, 1, 2].map((i) => ((B[i] - A[i]) * (c[1] - a[1]) - (C[i] - A[i]) * (b[1] - a[1])) / det);
    const uy = [0, 1, 2].map((i) => ((C[i] - A[i]) * (b[0] - a[0]) - (B[i] - A[i]) * (c[0] - a[0])) / det);
    const o = [0, 1, 2].map((i) => A[i] - ux[i] * a[0] - uy[i] * a[1]);
    const nrm = [ux[1] * uy[2] - ux[2] * uy[1], ux[2] * uy[0] - ux[0] * uy[2], ux[0] * uy[1] - ux[1] * uy[0]].map((v) => v * s * s);
    const m = (f, off) => `matrix3d(${[...ux.map((v) => v * f), 0, ...uy, 0, ...nrm.map((v) => v * f), 0, ...o.map((v, i) => v + (f < 0 ? ux[i] * pw : 0) + nrm[i] * off), 1].map((v) => v.toFixed(6)).join()})`;
    const clip = (f) => `polygon(${on.map(([x, y]) => `${(f < 0 ? pw - x : x).toFixed(1)}px ${y.toFixed(1)}px`).join()})`;
    faces.push(`<i class=p style="transform:${m(1, 0.03)};clip-path:${clip(1)};filter:brightness(${shade})"></i><i style="transform:${m(-1, -0.03)};clip-path:${clip(-1)};filter:brightness(${shade * 0.97})"></i>`);
  }
const plane = (turn, w, h, z, dy = 0) => `<div class=v style="width:${w}px;height:${h}px;perspective:1500px"><div class=c style="top:${50 + dy}%;transform:scale3d(${z},${z},${z}) ${turn}">${faces.join("")}</div></div>`;
writeFileSync(out, `<!doctype html><meta charset=utf-8><style>
body{margin:0;background:#7d93a8;width:1600px;display:flex;flex-wrap:wrap}
.v{position:relative;overflow:hidden}.c{position:absolute;left:50%;transform-style:preserve-3d}
i{position:absolute;left:0;top:0;width:${pw}px;height:${ph}px;transform-origin:0 0;backface-visibility:hidden;background:#fbfbf8}
i.p{background:url(${src}) 0 0/100% 100%}
</style>${plane("rotateX(-90deg)", 760, 900, 3.2)}${plane("rotateX(-38deg) rotateY(-24deg)", 840, 900, 3.6, -4)}
${plane("rotateX(-4deg) rotateY(90deg)", 800, 330, 3, -8)}${plane("rotateX(-4deg) rotateY(-90deg)", 800, 330, 3, -8)}
${plane("rotateX(90deg)", 800, 780, 2.7)}${plane("rotateX(-16deg) rotateY(8deg)", 800, 780, 4, -4)}`);
