/* Milliseconds a frame really takes, CPU and GPU: draw, then read one pixel
   back so nothing is left in the queue. Hold the bench lock. p10 is the window
   when the GPU was free; the gap from there to p50 is everyone else on it. */
window.__cost = async () => {
  const V = window.__vt; V.take(); const c = () => document.querySelector('[data-window] canvas'), gl = () => c().getContext('webgl2'), px = new Uint8Array(4);
  const real = Date.now, t = () => { const p = performance.timeOrigin; return new Event('x').timeStamp; };
  const run = (n, before) => { const a = []; for (let i = 0; i < n; i++) { before?.(); const s = t(); V.step(16.7); gl().readPixels(0, 0, 1, 1, 0x1908, 0x1401, px); a.push(t() - s); } a.sort((x, y) => x - y); return { p10: +a[Math.floor(n * .1)].toFixed(2), p50: +a[n >> 1].toFixed(2), p95: +a[Math.floor(n * .95)].toFixed(2), size: `${c().width}x${c().height}` }; };
  const b = document.querySelector('[data-window] button'); const lean = () => { b.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', clientX: b.getBoundingClientRect().x + Math.random() * 150, clientY: b.getBoundingClientRect().y + 40 })); };
  lean(); V.step(16); const rest = run(100, lean);
  b.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 })); V.run(1200, 16.7); const night = run(100); V.run(3300, 16.7); const dawn = run(100); V.run(3500, 16.7); const noon = run(100);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); V.run(500, 16.7); V.give();
  return { rest, night, dawn, noon, dpr: devicePixelRatio, view: `${innerWidth}x${innerHeight}`, timer: !!gl().getExtension('EXT_disjoint_timer_query_webgl2') };
};
