/* The page's clock, in my hand. A tab nobody is looking at gets almost no
   animation frames, so nothing here waits for one: time is stepped, the
   callbacks are called, and 26 seconds of film takes three to look at.
   Load this BEFORE scrolling to the footer. */
(() => {
  if (window.__vt) return;
  const real = performance.now.bind(performance), raf = requestAnimationFrame.bind(window);
  let skew = 0, held = 0, q = new Map(), id = 1e6, own = false;
  const pump = () => { if (own || !q.size) return; const now = q; q = new Map(); for (const f of now.values()) f(V.now()); };
  const V = window.__vt = {
    now: () => own ? held : real() + skew,
    take() { if (own) return; held = V.now(); own = true; },
    give() { skew = held - real(); own = false; raf(pump); },
    step(ms) { held += ms; const now = q; q = new Map(); for (const f of now.values()) f(held); return now.size; },
    run(ms, dt = 16.7) { let n = 0; for (let s = 0; s < ms; s += dt) n += V.step(Math.min(dt, ms - s)); return n; },
  };
  performance.now = V.now;
  window.requestAnimationFrame = f => { q.set(++id, f); if (!own) raf(pump); return id; };
  window.cancelAnimationFrame = i => { q.delete(i); };
})();
window.__ready = async () => {
  document.querySelector('astro-dev-toolbar')?.remove();
  scrollTo(0, 1e6); const t = Date.now();
  const up = () => document.querySelector('[data-window] canvas')?.style.opacity === '';
  while (!up() && Date.now() - t < 9000) await new Promise(r => setTimeout(r, 50));
  return up();
};
window.__press = (x, y, dx = 0) => {
  const b = document.querySelector('[data-window] button'), r = b.getBoundingClientRect();
  x ??= r.x + 60; y ??= r.y + 50;
  const o = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0 };
  const el = document.elementFromPoint(x, y) ?? b;
  el.dispatchEvent(new PointerEvent('pointerdown', o)); el.dispatchEvent(new PointerEvent('pointerup', o));
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y }));
  return el.tagName;
};
/* Click the window, and lay chosen moments of what happens on one sheet. */
window.__film = (at, { cols = 4, press = true, dt = 16.7, page = false, bare = true, crop } = {}) => {
  const V = window.__vt; V.take();
  const c = document.querySelector('[data-window] canvas'), clock = document.querySelector('[data-window] > time');
  const cell = innerWidth / cols, ch = crop ? cell * crop[3] * innerHeight / (crop[2] * innerWidth) : cell * innerHeight / innerWidth, S = document.createElement('canvas');
  S.width = innerWidth * 2; S.height = Math.ceil(at.length / cols) * (ch + 14) * 2;
  const g = S.getContext('2d'); g.scale(2, 2); g.fillStyle = '#111'; g.fillRect(0, 0, 9999, 9999);
  if (press) window.__press();
  let now = 0; const said = [];
  at.forEach((ms, i) => {
    V.run(ms - now, dt); now = ms;
    const X = (i % cols) * cell, Y = Math.floor(i / cols) * (ch + 14), r = c.getBoundingClientRect(), k = cell / innerWidth;
    g.save(); g.beginPath(); g.rect(X, Y, cell - 4, ch); g.clip(); if (page) { g.fillStyle = page; g.fillRect(X, Y, cell, ch); }
    if (crop) { const [cx, cy, cw, chh] = crop; g.drawImage(c, cx * c.width, cy * c.height, cw * c.width, chh * c.height, X, Y, cell, cell * chh * c.height / (cw * c.width)); }
    else g.drawImage(c, X + r.x * k, Y + r.y * k, r.width * k, r.height * k); g.restore();
    g.fillStyle = '#aaa'; g.font = '9px Menlo'; const s = `${ms}ms ${clock?.hidden ? 'rest' : clock?.textContent} ${c.width}`; g.fillText(s, X + 3, Y + ch + 10); said.push(s);
  });
  document.getElementById('__sheet')?.remove();
  S.id = '__sheet'; S.style.cssText = `position:fixed;left:0;top:0;z-index:999;width:${innerWidth}px;height:${S.height / 2}px`; bare ? document.body.replaceChildren(S) : document.body.append(S);
  return said;
};
