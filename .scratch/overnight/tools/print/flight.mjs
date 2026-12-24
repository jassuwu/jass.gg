/** Will it fly? Balance point against neutral point, by a small vortex lattice. */
import { D, PAPER, TAN, W, area, move, panels } from "./plane.mjs";

for (const [name, H] of Object.entries(PAPER)) {
  const all = Object.values(panels(H));
  let m = 0, mt = 0;
  for (const p of all) {
    const c = area(p.on.map((q) => move(p, q)));
    m += c.a; mt += c.a * c.t;
  }
  const cg = mt / m;
  /* half wing, seen from above: y = distance out from the fuselage */
  const span = W - D;
  const lead = (y) => (y + D) / TAN;
  const NY = 14, NX = 10, dy = span / NY;
  const P = [];
  for (const side of [1, -1])
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        const at = (y, f) => lead(y) + (H - lead(y)) * f;
        const [y0, y1] = [j * dy, (j + 1) * dy];
        const ym = (y0 + y1) / 2;
        const a = [at(y0, (i + 0.25) / NX), side * y0];
        const b = [at(y1, (i + 0.25) / NX), side * y1];
        P.push({ a, b, c: [at(ym, (i + 0.75) / NX), side * ym], m: [(a[0] + b[0]) / 2, side * ym], dy });
      }
  /* downwash of a flat horseshoe with unit strength */
  const w = (p, { a, b }) => {
    if (a[1] > b[1]) [a, b] = [b, a];
    const [x1, y1] = [p[0] - a[0], p[1] - a[1]];
    const [x2, y2] = [p[0] - b[0], p[1] - b[1]];
    const [x0, y0] = [b[0] - a[0], b[1] - a[1]];
    const [r1, r2] = [Math.hypot(x1, y1), Math.hypot(x2, y2)];
    const bound = ((x0 * x1 + y0 * y1) / r1 - (x0 * x2 + y0 * y2) / r2) / (x1 * y2 - x2 * y1);
    return (bound - (1 + x1 / r1) / y1 + (1 + x2 / r2) / y2) / (4 * Math.PI);
  };
  const n = P.length;
  const A = P.map((p) => [...P.map((q) => w(p.c, q)), -1]);
  for (let i = 0; i < n; i++) {
    let k = i;
    for (let r = i; r < n; r++) if (Math.abs(A[r][i]) > Math.abs(A[k][i])) k = r;
    [A[i], A[k]] = [A[k], A[i]];
    for (let r = i + 1; r < n; r++) {
      const f = A[r][i] / A[i][i];
      if (f) for (let c = i; c <= n; c++) A[r][c] -= f * A[i][c];
    }
  }
  const g = Array(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = A[i][n];
    for (let c = i + 1; c < n; c++) s -= A[i][c] * g[c];
    g[i] = s / A[i][i];
  }
  const L = P.reduce((s, p, i) => s + g[i] * p.dy, 0);
  const np = P.reduce((s, p, i) => s + g[i] * p.dy * p.m[0], 0) / L;
  const S = 2 * area(panels(H).wing.on).a;
  const CLa = (2 * L) / S;
  const mac = (() => { let c2 = 0, c1 = 0; for (let y = 0.5; y < span; y++) { const c = H - lead(y); c2 += c * c; c1 += c; } return c2 / c1; })();
  const grams = 0.08 * 0.21 * 0.297 * 1000 * (H / 297);
  const V = 5;
  const CL = (grams * 9.81e-3) / (0.5 * 1.2 * V * V * S * 1e-6);
  console.log(`${name}: ${(H - D / TAN).toFixed(0)} long, ${(2 * span).toFixed(0)} across, wing ${(S / 100).toFixed(0)} cm2, ${grams.toFixed(1)} g
  balances ${cg.toFixed(0)} from the nose, lift acts at ${np.toFixed(0)}: ${(100 * (np - cg) / mac).toFixed(0)}% of the mean chord ahead (stable above 0)
  lift slope ${CLa.toFixed(2)} per radian, flies level at 5 m/s with the nose up ${((CL / CLa) * 57.3).toFixed(1)} degrees`);
}
