const { build } = await import('/src/scripts/window/gl.ts?c=' + Date.now());
const m = build(document.createElement('canvas')); await m.ready;
const D = Math.PI / 180, out = [];
for (const a of [-20,-18,-16,-14,-12,-10,-8,-6,-5,-4,-3,-2,-1,0,1,2,4,7,10,20,40,60,90]) {
  const scale = 10 ** Math.min(9, Math.max(0, -a * .55));
  const E = [1, .965, .93].map(c => c * scale);
  const p = m.peek({ uSun: [Math.sin(0) * Math.cos(a * D), Math.sin(a * D), -Math.cos(a * D)], uMoon: [0, -1, 0], uSunE: E, uMoonE: [0, 0, 0] });
  const avg = (lo, hi, w, off = 0) => { let r = [0, 0, 0], n = 0; for (let j = 0; j < 128; j++) { const v = (j) / 127, al = v * v * 90; if (al < lo || al > hi) continue; for (let i = -w; i <= w; i++) { const k = ((128 + off + i + 256) % 256 + j * 256) * 4; const wt = 2 * v; for (let c = 0; c < 3; c++) r[c] += p[k + c] * wt; n += wt; } } return r.map(x => x / n / scale); };
  const lum = x => Math.log10(x[0]*.2126+x[1]*.7152+x[2]*.0722).toFixed(2); const f = x => x.map(v => Math.log10(v).toFixed(2)).join('/');
  out.push(`${a}: LUM ${lum(avg(2,45,25))} L${lum(avg(1,6,15))} Z${lum(avg(80,90,127))} view ${f(avg(2, 45, 25))} low ${f(avg(1, 6, 15))} zen ${f(avg(80, 90, 127))} anti ${f(avg(2, 45, 25, 128))}`);
}
window.__cal = out.join('\n'); m.dispose();
