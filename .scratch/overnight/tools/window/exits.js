/* In by a press and by the keyboard, out by every way out, twice each. Needs
   film.js first: this runs on its clock. Returns what failed. */
window.__exits = async () => {
  const V = window.__vt; V.take();
  const box = document.querySelector('[data-window]'), b = box.querySelector('button'), clock = box.querySelector(':scope > time');
  const c = () => box.querySelector('canvas');
  const bad = [], log = [], fine = V.run; V.run = (ms, dt = 50) => fine(ms, dt); /* coarse steps: this checks states, not looks */
  const is = (name, ok, more = '') => { (ok ? log : bad).push(ok ? name : `${name} ${more}`); window.__p = { bad, last: name, n: log.length }; };
  const ev = (el, e) => { Object.defineProperty(e, 'timeStamp', { value: V.now() }); el.dispatchEvent(e); return e; };
  const P = (type, x, y, o = {}) => new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, isPrimary: true, pointerType: 'mouse', button: 0, ...o });
  const at = () => { const r = b.getBoundingClientRect(); return [r.x + 60, r.y + 50]; };
  const tap = (x, y, o) => { const el = document.elementFromPoint(x, y) ?? document.body; ev(el, P('pointerdown', x, y, o)); V.step(16); ev(document.elementFromPoint(x, y) ?? document.body, P('pointerup', x, y, o)); const t = document.elementFromPoint(x, y) ?? document.body; ev(t, new MouseEvent('click', { bubbles: true, detail: 1, clientX: x, clientY: y })); return el.tagName; };
  const opened = () => box.hasAttribute('data-open');
  const rest = () => !opened() && clock.hidden && c().style.position === 'absolute' && getComputedStyle(c()).pointerEvents === 'none';
  const seat = () => scrollTo(0, 1e6);
  const enter = { press: () => tap(...at()), touch: () => tap(...at(), { pointerType: 'touch' }), key: () => { b.focus(); ev(b, new MouseEvent('click', { bubbles: true, detail: 0 })); } };
  const leave = {
    tap: () => tap(innerWidth * .8, 200), tapOnWindow: () => tap(...at()), key: () => ev(document.activeElement, new MouseEvent('click', { bubbles: true, detail: 0 })),
    escape: () => ev(document.body, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    tab: () => ev(document.body, new KeyboardEvent('keydown', { key: 'Tab', bubbles: true })), print: () => dispatchEvent(new Event('beforeprint')),
    wheel: () => ev(document.body, new WheelEvent('wheel', { deltaY: 40, bubbles: true })),
    scroll: () => { scrollBy(0, -160); dispatchEvent(new Event('scroll')); },
  };
  const mx = innerWidth * .75;
  const size0 = [c().style.width, c().style.height, c().width];
  for (const [i, wait] of [['press', 300], ['touch', 1300], ['key', 5000]])
    for (const o in leave) {
      if (o === 'key' && i !== 'key') continue;
      const n = `${i}@${wait} > ${o}`;
      seat(); V.run(1100); enter[i](); is(`${n} opens`, opened() && !clock.hidden, 'did not open'); V.run(wait);
      is(`${n} says so`, b.getAttribute('aria-expanded') === 'true'); is(`${n} up`, opened() && c().style.position === 'fixed' && getComputedStyle(c()).pointerEvents === 'auto', 'not up');
      leave[o](); is(`${n} live at once`, !opened() && b.getAttribute('aria-expanded') === 'false' && clock.hidden && getComputedStyle(c()).pointerEvents === 'none', 'page not live');
      V.run(520); is(`${n} home`, rest() && [c().style.width, c().style.height, c().width].join() === size0.join(), `${c().style.position} ${c().style.width} ${c().width}`);
      V.run(700); is(`${n} stays shut`, rest(), 'reopened'); await new Promise(r => setTimeout(r));
    }
  /* Sideways: a drag scrubs, does not open, and comes home by itself. */
  seat(); const [x, y] = at(); V.run(1200);
  const px = () => { document.dispatchEvent(new Event('visibilitychange')); V.step(1); const k = document.createElement('canvas'); k.width = 8; k.height = 6; const g = k.getContext('2d'), q = c().width / parseFloat(c().style.width); g.drawImage(c(), 66 * q, 14 * q, 130 * q, 90 * q, 0, 0, 8, 6); return [...g.getImageData(0, 0, 8, 6).data]; };
  const off = (a, z) => a.reduce((s, v, i) => s + Math.abs(v - z[i]), 0) / a.length;
  V.run(100); const p0 = px();
  ev(b, P('pointerdown', x, y)); for (let i = 1; i <= 24; i++) { ev(b, P('pointermove', x + i * 6, y)); V.step(16); }
  const p1 = px(); is('drag moves the sky', off(p0, p1) > 8, off(p0, p1)); is('drag does not open', !opened());
  V.run(120); ev(b, P('pointerup', x + 144, y)); ev(b, new MouseEvent('click', { bubbles: true, detail: 1, clientX: x + 144, clientY: y }));
  is('letting go does not open', !opened()); ev(b, new PointerEvent('pointerleave')); V.run(5200); const p2 = px(); is('and it comes home', off(p0, p2) < 3, off(p0, p2));
  /* The whole film, left alone, puts itself away. */
  V.run(1200); enter.press(); V.run(24000); is('still up near the end', opened()); V.run(4500); is('puts itself away', rest(), clock.textContent); V.run(300); /* Same moon, same stars. The clouds have moved on and are meant to: a bank of them leaving the moon reads as 26, night for day as far more. window.__home keeps both. */ const p3 = px(); is('home after film', off(p0, p3) < 40, off(p0, p3)); window.__home = { p0, p3, url: c().toDataURL() };
  /* Dragging the open sky, then a tap out. */
  V.run(1200); enter.press(); V.run(1500); const s0 = clock.textContent; ev(document.elementFromPoint(mx, 300), P('pointerdown', mx, 300)); for (let i = 1; i <= 20; i++) { ev(window, P('pointermove', mx - i * 12, 300)); V.step(16); } const s1 = clock.textContent; ev(window, P('pointerup', mx - 240, 300));
  is('drag scrubs the open sky', s0 !== s1, `${s0} ${s1}`); is('and does not close it', opened()); V.run(600); tap(mx, 300); is('tap closes after a drag', !opened()); V.run(600); is('rest after that', rest());
  /* Arrows. */
  V.run(1200); enter.press(); V.run(1300); const k0 = clock.textContent; for (let i = 0; i < 6; i++) ev(document.body, new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true })); V.step(16); is('arrows scrub', clock.textContent !== k0, k0); leave.escape(); V.run(600); is('rest at last', rest());
  V.run(1200); enter.press(); V.run(1300); dispatchEvent(new Event('resize')); V.step(16); is('an address bar is not an exit', opened()); leave.escape(); V.run(600);
  is('label only facts', /^window\. sun \d+° (up|below the horizon), moon \d+° (up|below the horizon), \d+% lit$/.test(b.getAttribute('aria-label')), b.getAttribute('aria-label'));
  is('one canvas', box.querySelectorAll('canvas').length === 1); is('no scroll lock', getComputedStyle(document.documentElement).overflow === 'visible' && getComputedStyle(document.body).overflow === 'visible');
  V.run = fine; V.give();
  return { bad, passed: log.length };
};
/* Wait for the window, run, leave the answer on window.__e. */
window.__go = () => { window.__e = null; (async () => { let ok = false; for (let i = 0; i < 5 && !ok; i++) ok = await window.__ready(); if (!ok) return window.__e = 'never ready'; await new Promise(r => setTimeout(r, 300)); const t = Date.now(); try { window.__e = { ...(await window.__exits()), ms: Date.now() - t }; } catch (e) { window.__e = String(e.stack); } })(); };
