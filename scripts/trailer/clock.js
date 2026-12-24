/* A CLOCK THE CAMERA CAN HOLD. Injected before anything else on the page by
   serve.mjs. Until `film.hold()` it is the ordinary clock. After it, time only
   moves when `film.step(ms)` says so, for everything that can ask: frames,
   timers, Date, CSS and element animations, event stamps, and audio, which is
   scheduled onto an offline context so the act's own sound comes out in time
   with its own picture. */
(() => {
  const q = new URLSearchParams(location.search);
  const real = {
    raf: requestAnimationFrame.bind(window),
    caf: cancelAnimationFrame.bind(window),
    set: setTimeout.bind(window),
    clear: clearTimeout.bind(window),
    every: setInterval.bind(window),
    stop: clearInterval.bind(window),
    now: performance.now.bind(performance),
    Date,
  };
  const born = Number(q.get("date")) || real.Date.now();
  const t0 = real.now();
  let held = false;
  let v = 0;
  /* What the sound goes by. A shot can run an act at twice its speed, and its
     sounds should then come twice as often, not an octave higher. */
  let heard = 0;
  const now = () => (held ? v : real.now() - t0);

  performance.now = now;
  const D = class extends real.Date {
    constructor(...a) {
      if (a.length) super(...a);
      else super(born + now());
    }
    static now() {
      return born + now();
    }
  };
  window.Date = D;

  /* a seeded coin, so a second take is the same take */
  let seed = Number(q.get("seed")) || 7;
  Math.random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  /* frames */
  let id = 1;
  const frames = new Map();
  const pump = () => {
    if (held || !frames.size) return;
    const due = [...frames];
    frames.clear();
    for (const [, cb] of due) safely(() => cb(now()));
  };
  window.requestAnimationFrame = (cb) => {
    frames.set(++id, cb);
    if (!held) real.raf(pump);
    return id;
  };
  window.cancelAnimationFrame = (n) => void frames.delete(n);

  /* timers */
  const timers = new Map();
  const arm = (n) => {
    const t = timers.get(n);
    if (t && !held) t.real = real.set(() => ring(n), Math.max(0, t.at - now()));
  };
  const ring = (n) => {
    const t = timers.get(n);
    if (!t) return;
    if (held && t.at > v) return;
    if (t.every !== undefined) {
      t.at = Math.max(now(), t.at) + Math.max(1, t.every);
      arm(n);
    } else timers.delete(n);
    safely(() => t.cb(...t.args));
  };
  const add = (cb, ms, args, every) => {
    const n = ++id;
    if (typeof cb !== "function") return n;
    timers.set(n, { cb, args, at: now() + (Number(ms) || 0), every });
    arm(n);
    return n;
  };
  window.setTimeout = (cb, ms, ...args) => add(cb, ms, args);
  window.setInterval = (cb, ms, ...args) => add(cb, ms, args, Number(ms) || 1);
  window.clearTimeout = window.clearInterval = (n) => {
    const t = timers.get(n);
    if (t) real.clear(t.real);
    timers.delete(n);
  };
  window.requestIdleCallback = (cb) =>
    add(() => cb({ didTimeout: false, timeRemaining: () => 12 }), 1, []);
  window.cancelIdleCallback = window.clearTimeout;

  const errors = [];
  const safely = (f) => {
    try {
      f();
    } catch (e) {
      errors.push(String(e?.stack ?? e));
      console.error(e);
    }
  };

  /* event stamps are read against performance.now() all over friend.ts */
  const stamps = new WeakMap();
  Object.defineProperty(Event.prototype, "timeStamp", {
    get() {
      if (!stamps.has(this)) stamps.set(this, now());
      return stamps.get(this);
    },
  });

  /* never hidden, and as dense as the shot asks for */
  Object.defineProperty(Document.prototype, "hidden", { get: () => false });
  Object.defineProperty(Document.prototype, "visibilityState", {
    get: () => "visible",
  });
  const dpr = Number(q.get("dpr"));
  if (dpr)
    Object.defineProperty(window, "devicePixelRatio", { get: () => dpr });

  /* an act that has nothing new to draw draws nothing, and the browser keeps
     showing the last frame. The camera has to be able to as well. */
  const get = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (kind, o) {
    return get.call(
      this,
      kind,
      /^webgl/.test(kind) && q.has("film")
        ? { ...o, preserveDrawingBuffer: true }
        : o,
    );
  };

  /* element and css animations */
  const reels = new WeakMap();
  const animate = () => {
    for (const a of document.getAnimations()) {
      let r = reels.get(a);
      if (!r) {
        if (a.playState !== "running" && !a.pending) continue;
        r = { at: v, from: Number(a.currentTime ?? 0) };
        reels.set(a, r);
        a.pause();
      }
      if (a.playState === "finished" || a.playState === "idle") continue;
      const end = Number(a.effect?.getComputedTiming().endTime ?? Infinity);
      const t = r.from + (v - r.at) * Math.abs(a.playbackRate || 1);
      if (t >= end) a.finish();
      else a.currentTime = t;
    }
  };

  /* sound: every context is an offline one whose clock is this clock */
  const Off = window.OfflineAudioContext;
  const Real = window.AudioContext;
  const LONG = 90;
  const sounds = [];
  if (Off && Real && q.has("film")) {
    const V = () => (held ? heard : now()) / 1000;
    const live = (c) => c.__film === true;
    window.AudioContext = function () {
      const c = new Off(2, 48000 * LONG, 48000);
      c.__film = true;
      let state = "running";
      Object.defineProperties(c, {
        currentTime: { get: V },
        state: { get: () => state },
        resume: { value: async () => void (state = "running") },
        suspend: { value: async () => void (state = "suspended") },
        close: { value: async () => void (state = "closed") },
        baseLatency: { value: 0.005 },
        outputLatency: { value: 0.01 },
      });
      sounds.push(c);
      return c;
    };
    window.AudioContext.prototype = Real.prototype;
    const params = new WeakMap();
    for (const k of Object.getOwnPropertyNames(window)) {
      if (!/Node$/.test(k)) continue;
      const P = window[k]?.prototype;
      if (!P) continue;
      for (const [n, d] of Object.entries(
        Object.getOwnPropertyDescriptors(P),
      )) {
        if (!d.get || d.set) continue;
        Object.defineProperty(P, n, {
          ...d,
          get() {
            const x = d.get.call(this);
            if (x instanceof AudioParam && live(this.context))
              params.set(x, this.context);
            return x;
          },
        });
      }
    }
    const val = Object.getOwnPropertyDescriptor(AudioParam.prototype, "value");
    Object.defineProperty(AudioParam.prototype, "value", {
      ...val,
      set(x) {
        if (params.has(this) && held && this.__touched !== undefined) {
          try {
            this.setValueAtTime(x, V());
            return;
          } catch {
            /* inside a curve: let it be */
          }
        }
        if (params.has(this)) this.__touched = 1;
        val.set.call(this, x);
      },
    });
    const S = AudioScheduledSourceNode.prototype;
    const { start, stop } = S;
    const B = AudioBufferSourceNode.prototype;
    const bstart = B.start;
    S.start = function (at = 0) {
      start.call(this, live(this.context) ? Math.max(at, V()) : at);
    };
    B.start = function (at = 0, ...rest) {
      bstart.call(this, live(this.context) ? Math.max(at, V()) : at, ...rest);
    };
    S.stop = function (at = 0) {
      stop.call(this, live(this.context) ? Math.max(at, V()) : at);
    };
    const { disconnect } = AudioNode.prototype;
    AudioNode.prototype.disconnect = function (...a) {
      /* a wire pulled now would be pulled from the whole recording */
      if (!live(this.context)) disconnect.apply(this, a);
    };
  }

  /* A page nobody is looking at is never told what has come into view, so it is
     told from here: a look at the boxes ten times a second. */
  window.IntersectionObserver = class {
    constructor(cb, { rootMargin = "0px", threshold = 0 } = {}) {
      this.cb = cb;
      this.root = null;
      this.rootMargin = rootMargin;
      this.thresholds = [threshold].flat();
      const m = rootMargin.split(/\s+/).map(parseFloat);
      this.m = [m[0], m[1] ?? m[0], m[2] ?? m[0], m[3] ?? m[1] ?? m[0]];
      this.seen = new Map();
    }
    look() {
      const out = [];
      const [t, r, b, l] = this.m;
      for (const [target, was] of this.seen) {
        const box = target.getBoundingClientRect();
        const w = Math.min(box.right, innerWidth + r) - Math.max(box.left, -l);
        const h = Math.min(box.bottom, innerHeight + b) - Math.max(box.top, -t);
        const isIntersecting = target.isConnected && w >= 0 && h >= 0;
        const part = isIntersecting
          ? (w * h) / (box.width * box.height || 1)
          : 0;
        const step = this.thresholds.filter((x) => part >= x).length;
        const is = isIntersecting ? step + 1 : 0;
        if (is === was) continue;
        this.seen.set(target, is);
        out.push({
          target,
          isIntersecting,
          intersectionRatio: part,
          boundingClientRect: box,
          intersectionRect: box,
          rootBounds: null,
          time: now(),
        });
      }
      if (out.length) safely(() => this.cb(out, this));
    }
    observe(el) {
      this.seen.set(el, -1);
      this.on ??= real.every(() => this.look(), 100);
    }
    unobserve(el) {
      this.seen.delete(el);
    }
    disconnect() {
      this.seen.clear();
      if (this.on) real.stop(this.on);
      this.on = undefined;
    }
    takeRecords() {
      return [];
    }
  };

  /* a real breath, for the network, the card and the workers */
  /* Waited for in a worker: in a tab nobody sees, the page's own timers may
     fire once a minute. */
  const bell = new Worker(
    URL.createObjectURL(
      new Blob([
        "onmessage = (e) => setTimeout(() => postMessage(e.data[0]), e.data[1])",
      ]),
    ),
  );
  const asleep = new Map();
  let bells = 0;
  bell.onmessage = (e) => {
    asleep.get(e.data)?.();
    asleep.delete(e.data);
  };
  const breathe = (ms = 0) =>
    new Promise((r) => {
      asleep.set(++bells, r);
      bell.postMessage([bells, ms]);
    });

  window.film = {
    real,
    errors,
    sounds,
    breathe,
    get now() {
      return now();
    },
    get heard() {
      return held ? heard : now();
    },
    get held() {
      return held;
    },
    hold() {
      if (held) return;
      v = heard = now();
      for (const t of timers.values()) real.clear(t.real);
      held = true;
    },
    /** One frame of film: timers that are due, animations, then the frame. */
    step(ms, sound = ms) {
      v += ms;
      heard += sound;
      for (let guard = 0; guard < 500; guard++) {
        let next;
        for (const [n, t] of timers)
          if (t.at <= v && (!next || t.at < next[1].at)) next = [n, t];
        if (!next) break;
        ring(next[0]);
      }
      animate();
      const due = [...frames];
      frames.clear();
      for (const [, cb] of due) safely(() => cb(v));
      animate();
    },
  };
})();
