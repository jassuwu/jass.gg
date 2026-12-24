/* Counts what a page is still holding: listeners, frames, timers, canvases,
 * GPU contexts, sound. First script on the page; everything on `__p`. */
(() => {
  const who = () => {
    const s = (new Error().stack ?? "").split("\n").slice(2);
    for (const l of s) {
      const m = l.match(/_astro\/(?:scripts_|components_|pages_)?(?:demos_)?([\w-]+)[\w.-]*:(\d+)/);
      if (m && !/^(friend|let-go|gl-rig|_vite)/.test(m[1])) return `${m[1]}:${m[2]}`;
    }
    for (const l of s) { const m = l.match(/_astro\/scripts_([\w-]+)[\w.-]*:(\d+)/); if (m) return `${m[1]}:${m[2]}`; }
    return "page";
  };
  /* ?touch: a phone, as far as the page can tell. */
  if (/touch/.test(location.search)) {
    const mm = window.matchMedia.bind(window);
    window.matchMedia = (q) => { const say = { "(hover: hover)": false, "(hover: none)": true, "(pointer: coarse)": true, "(pointer: fine)": false }[q]; const m = mm(q); return say === undefined ? m : new Proxy(m, { get: (t, k) => (k === "matches" ? say : typeof t[k] === "function" ? t[k].bind(t) : t[k]) }); };
  }
  /* Who starts what is not a matter of pixels, and the card has other work. */
  if (/dpr1/.test(location.search)) Object.defineProperty(window, "devicePixelRatio", { value: 1 });
  const p = (window.__p = { errors: [], frames: 0, frameBy: {}, timersFired: 0, timerBy: {}, worst: 0 });
  addEventListener("error", (e) => p.errors.push(`error: ${e.message} ${e.filename?.split("/").pop()}:${e.lineno}`));
  addEventListener("unhandledrejection", (e) => p.errors.push(`rejection: ${e.reason?.stack ?? e.reason}`.slice(0, 300)));
  for (const k of ["error", "warn"]) { const f = console[k]; console[k] = (...a) => { p.errors.push(`${k}: ${a.map(String).join(" ").slice(0, 300)}`); f.apply(console, a); }; }

  /* listeners */
  const recs = new Set();
  const byFn = new WeakMap();
  const label = (t) => t === window ? "window" : t === document ? "document" : t instanceof Element ? `${t.localName}${t.id ? "#" + t.id : ""}${t.dataset?.entry ? `[${t.dataset.entry}]` : ""}` : (t.constructor?.name ?? "?");
  const add = EventTarget.prototype.addEventListener, rem = EventTarget.prototype.removeEventListener;
  EventTarget.prototype.addEventListener = function (type, fn, o) {
    const t = this ?? window;
    if (!fn) return add.call(t, type, fn, o);
    const cap = typeof o === "boolean" ? o : !!o?.capture;
    let m = byFn.get(fn); if (!m) byFn.set(fn, (m = []));
    if (m.some((r) => r.t.deref() === t && r.type === type && r.cap === cap)) return;
    if (o?.signal?.aborted) return;
    const r = { t: new WeakRef(t), type, cap, by: who(), label: label(t) };
    r.off = () => { recs.delete(r); const i = m.indexOf(r); if (i >= 0) m.splice(i, 1); };
    m.push(r); recs.add(r);
    let real = fn;
    if (o?.once) real = r.real = function (e) { r.off(); return typeof fn === "function" ? fn.call(this, e) : fn.handleEvent(e); };
    if (o?.signal) add.call(o.signal, "abort", r.off, { once: true });
    return add.call(t, type, real, o);
  };
  EventTarget.prototype.removeEventListener = function (type, fn, o) {
    const t = this ?? window;
    const cap = typeof o === "boolean" ? o : !!o?.capture;
    const r = fn && byFn.get(fn)?.find((r) => r.t.deref() === t && r.type === type && r.cap === cap);
    if (r) { r.off(); return rem.call(t, type, r.real ?? fn, o); }
    return rem.call(t, type, fn, o);
  };
  /* Only what outlives an act: things still reachable and on the page. */
  p.listeners = () => {
    const out = {};
    for (const r of recs) {
      const t = r.t.deref();
      if (!t) { recs.delete(r); continue; }
      if (t instanceof Element && !t.isConnected) continue;
      if (!(t === window || t === document || t instanceof Element || t instanceof MediaQueryList || t === window.visualViewport)) continue;
      const k = `${r.label} ${r.type}${r.cap ? "!" : ""} ${r.by}`;
      out[k] = (out[k] ?? 0) + 1;
    }
    return out;
  };

  /* frames and timers */
  const raf = requestAnimationFrame, caf = cancelAnimationFrame;
  const rafs = new Map();
  window.requestAnimationFrame = (f) => {
    const by = who();
    const id = raf((t) => { rafs.delete(id); if (!f.__quiet) { p.frames++; p.frameBy[by] = (p.frameBy[by] ?? 0) + 1; } f(t); });
    if (!f.__quiet) rafs.set(id, by);
    return id;
  };
  window.cancelAnimationFrame = (id) => { rafs.delete(id); caf(id); };
  p.rafs = () => [...rafs.values()];
  const timers = new Map();
  for (const [set, clear] of [["setTimeout", "clearTimeout"], ["setInterval", "clearInterval"]]) {
    const S = window[set], C = window[clear];
    window[set] = (f, ms, ...a) => {
      const by = who();
      const id = S(() => { if (set === "setTimeout") timers.delete(id); if (!f.__quiet) { p.timersFired++; p.timerBy[by] = (p.timerBy[by] ?? 0) + 1; } typeof f === "function" && f(...a); }, ms);
      if (!f.__quiet) timers.set(id, { by, ms: Math.round(ms ?? 0), set });
      return id;
    };
    window[clear] = (id) => { timers.delete(id); C(id); };
  }
  p.timers = () => [...timers.values()].map((t) => `${t.by} ${t.set === "setInterval" ? "every " : ""}${t.ms}`);

  /* who made what is on the page */
  const made = new WeakMap(); p.made = made;
  for (const k of ["createElement", "createElementNS"]) {
    const f = Document.prototype[k];
    Document.prototype[k] = function (...a) { const el = f.apply(this, a); made.set(el, who()); return el; };
  }
  const clone = Node.prototype.cloneNode;
  Node.prototype.cloneNode = function (d) { const n = clone.call(this, d); made.set(n, who()); return n; };

  /* GPU */
  const gls = []; p.glMade = 0; p.glMost = 0;
  p.lost = 0;
  add.call(document, "webglcontextlost", (e) => { if (e.target.isConnected) { p.lost++; (p.lostBy ??= []).push(p.made.get(e.target) ?? "?"); } }, true);
  for (const C of [HTMLCanvasElement, window.OffscreenCanvas].filter(Boolean)) {
    const g = C.prototype.getContext;
    C.prototype.getContext = function (kind, o) {
      const c = g.call(this, kind, o);
      if (c && /webgl|webgpu/.test(kind) && !gls.some((r) => r.ref.deref() === c)) { gls.push({ ref: new WeakRef(c), by: who(), at: performance.now() }); p.glMade++; p.glMost = Math.max(p.glMost, p.gl().length); }
      return c;
    };
  }
  p.gl = () => gls.filter((r) => { const c = r.ref.deref(); return c && !c.isContextLost?.(); }).map((r) => r.by);

  /* sound */
  const acs = []; const live = new Map(); p.sources = () => [...live.values()]; p.acs = () => acs.map((c) => c.state); p.acMade = 0;
  const AC = window.AudioContext;
  if (AC) window.AudioContext = class extends AC { constructor(...a) { super(...a); acs.push(this); p.acMade++; p.acBy = who(); } };
  const nodes = window.AudioScheduledSourceNode?.prototype;
  if (nodes) {
    for (const N of [AudioBufferSourceNode, OscillatorNode, window.ConstantSourceNode].filter(Boolean)) {
      const start = N.prototype.start;
      N.prototype.start = function (...a) { if (!(this.context instanceof OfflineAudioContext)) { live.set(this, `${who()}${this.loop ? " loop" : ""}`); add.call(this, "ended", () => live.delete(this)); } return start.apply(this, a); };
    }
  }
  const play = HTMLMediaElement.prototype.play; const media = new Set();
  HTMLMediaElement.prototype.play = function () { media.add(this); return play.call(this); };
  p.media = () => [...media].filter((m) => !m.paused).map((m) => m.currentSrc.split("/").pop());

  /* a synthetic pointer has no id the browser knows, so its capture is ours */
  p.captured = null;
  Element.prototype.setPointerCapture = function (id) { p.captured = this; };
  Element.prototype.releasePointerCapture = function () { p.captured = null; };
  Element.prototype.hasPointerCapture = function () { return p.captured === this; };
})();
