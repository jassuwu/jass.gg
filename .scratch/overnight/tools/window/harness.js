import { SETS } from './sets.js';
window.__h = async (moments, W, H, o = {}) => {
  if (typeof moments === 'string') moments = SETS[moments].filter((m) => !o.only || o.only.includes(m.n));
  moments = moments.map((m) => ({ ...m, ...o.all }));
  const v = Date.now();
  const [gl_, look, sky] = await Promise.all(['gl','look','sky'].map(f => import(`/src/scripts/window/${f}.ts?t=${v}`)));
  const pad = o.pad ?? [8, 56, 94, o.right ?? 150]; // top left bottom right
  const dpr = 2, open = o.open ?? 0;
  const cw = open ? W : W + pad[1] + pad[3], ch = open ? H : H + pad[0] + pad[2];
  const c = document.createElement('canvas'); c.width = cw * dpr; c.height = ch * dpr;
  const m = gl_.build(c); if (!m) return 'no gl';
  if (!(await m.ready)) return 'no link';
  const pw = Math.round(W * dpr * (o.q ?? 1)), ph = Math.round(H * dpr * (o.q ?? 1));
  m.size(pw, ph, o.coarse ?? 1);
  await new Promise(r => setTimeout(r, 250));
  document.body.innerHTML = ''; document.body.style.background = o.dark === false ? '#fff' : '#0a0a0a'; document.documentElement.style.overflow = 'hidden';
  const z = o.zoom ?? 1, cols = o.cols ?? Math.max(1, Math.floor(innerWidth / (cw * z + 8)));
  const big = document.createElement('canvas'); const R = devicePixelRatio || 1;
  const rowH = ch * z + 16; big.width = innerWidth * R; big.height = Math.ceil(moments.length / cols) * rowH * R;
  big.style.cssText = `position:fixed;left:0;top:0;width:${innerWidth}px;height:${big.height / R}px`; document.body.append(big);
  const g = big.getContext('2d'); g.scale(R, R); g.fillStyle = o.dark === false ? '#fff' : '#0a0a0a'; g.fillRect(0, 0, 9999, 9999);
  g.font = `${11 * z}px Menlo, monospace`; let k = 0;
  const out = [];
  for (const q of moments) {
    const zone = q.zone ?? 'Asia/Kolkata';
    const ms = Date.parse(q.t);
    const place = sky.placeOf(zone, ms);
    const S = sky.skyAt(ms, place);
    let off = 0; try { off = sky.offsetAt(ms, zone); } catch { off = Math.round(place.lng / 15) * 60; }
    const hour = (((ms / 3.6e6 + off / 60) % 24) + 24) % 24;
    const face = q.face ?? look.facing(x => sky.skyAt(ms + x, place), 0, 0, place);
    const shot = look.compose({ ms, sky: S, place, hour, face, home: look.homeOf(sky.skyAt(ms + (21.25 - hour) * 36e5, place)), weather: { ...look.weatherAt(ms, place, sky.altOf(S.sun)), ...q.w }, drift: q.drift ?? (ms / 1000) % 40000, canvas: [cw, ch], time: q.time ?? 12.3,
      rect: open ? [0, 0, W * dpr, H * dpr] : [pad[1] * dpr, pad[2] * dpr, W * dpr, H * dpr], picture: [pw, ph], dpr, open, scale: 1, dark: o.dark !== false, eye: q.eye ?? [0, 0], steps: o.steps ?? 48, still: false, meteor: q.meteor, jet: q.jet });
    if (q.mod) q.mod(shot);
    m.draw(shot);
    const X = (k % cols) * (cw * z + 8), Y = Math.floor(k / cols) * rowH; k++;
    if (!open) { g.save(); g.beginPath(); g.rect(X, Y, cw * z, ch * z); g.clip(); g.font = `${10.6 * z}px Menlo, monospace`; g.fillStyle = o.dark === false ? '#707070' : '#a1a1a1'; g.fillText('last touched 23 dec 2026', X + pad[1] * z, Y + (pad[0] + H + 26) * z); g.fillText('\u00a9 jass. all rights reserved, none exercised', X + pad[1] * z, Y + (pad[0] + H + 42) * z); g.restore(); }
    g.imageSmoothingQuality = 'high'; g.drawImage(c, X, Y, cw * z, ch * z);
    g.font = '10px Menlo'; g.fillStyle = '#888'; g.fillText(`${q.n ?? q.t} sun ${sky.altOf(S.sun).toFixed(1)} moon ${sky.altOf(S.moon).toFixed(0)}/${(S.lit * 100).toFixed(0)}%`, X + 4, Y + ch * z + 11);
    out.push([q.n, face.toFixed(0)]);
  }
  const e = m.gl.getError(); m.dispose();
  return { e, out };
};
