/* The engine out of incomerank's src/lib/evening.ts, whole. The audio thread runs it (../evening.worklet.ts), and nothing else imports it. */
/** $1 a day is this many hertz, and ten times the money is one octave. */
export interface Note {
  z: number;
  hz: number;
  figures: number;
}
export interface Data {
  notes: Note[];
  each: number;
  tongues: number[][];
  mix?: number[];
  watch?: boolean;
}
/** What the engine hears of the picture: log10 of income, speed, look, figures near, fraction below. */
export type Msg = [kind: string, ...args: number[]];
/** The parts, in the order `mix` and the meter use. */
export const PARTS = [
  "near",
  "things",
  "crowd",
  "below",
  "chord",
  "rush",
  "wind",
  "blood",
  "moments",
] as const;
export interface Meter {
  parts: number[];
  voices: { u: number; side: number; level: number; what: string }[];
  notes: number[];
  talking: number;
}

/* ── the engine ───────────────────────────────────────────────────────────────
   One function that closes over nothing, because its own source text is what the
   audio thread loads. Everything voice-like runs at half the output rate. */
/* eslint-disable */
export function dsp(SR: number, D: Data, seed: number) {
  const half = SR > 32000,
    fs = half ? SR / 2 : SR,
    BL = 64,
    DT = BL / fs,
    PI = Math.PI,
    TAU = 2 * PI;
  const { exp, sin, cos, sqrt, max, min, abs, pow, floor, log2, log10, round } =
    Math;
  let rs = seed | 0 || 1;
  const rnd = () => {
    rs ^= rs << 13;
    rs ^= rs >>> 17;
    rs ^= rs << 5;
    return (rs >>> 0) / 4294967296;
  };
  const rr = (a: number, b: number) => a + (b - a) * rnd();
  const pick = (a: any) => a[floor(rnd() * a.length)];
  const clamp = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const ease = (a: number, b: number, x: number) => {
    x = clamp((x - a) / (b - a));
    return x * x * (3 - 2 * x);
  };
  const dB = (x: number) => pow(10, x / 20);
  const kOf = (tau: number) => 1 - exp(-DT / tau); // one step of smoothing
  const F = (n: number) => new Float32Array(n);
  const SN = F(4096);
  for (let i = 0; i < 4096; i++) SN[i] = sin((TAU * i) / 4096); // one turn of a sine

  /* ── a voice: a throat and a mouth ──────────────────────────────────────────
     Pulses of air (KLGLOTT88) through four resonances in a row, plus hiss. The
     vowels are where Peterson & Barney measured them (men; everyone else scales). */
  const V: any = {
    i: [270, 2290, 3010],
    I: [390, 1990, 2550],
    e: [440, 2090, 2690],
    E: [530, 1840, 2480],
    A: [660, 1720, 2410],
    a: [730, 1210, 2440],
    O: [570, 840, 2410],
    o: [480, 900, 2430],
    U: [440, 1020, 2240],
    u: [300, 870, 2240],
    V: [640, 1190, 2390],
    y: [280, 1850, 2200],
    "@": [500, 1450, 2450],
    m: [250, 950, 2200],
    n: [250, 1600, 2600],
    g: [250, 2100, 2700],
    l: [350, 1150, 2650],
    r: [330, 1150, 1650],
    t: [350, 1500, 2400],
    w: [300, 650, 2200],
    j: [270, 2200, 3000],
    B: [220, 850, 2200],
    D: [220, 1750, 2600],
    G: [220, 2100, 2500],
    K: [220, 1150, 2300],
  };
  const TONGUE = [
    {
      d: 0.158,
      j: 0.16,
      coda: 0.22,
      vot: 0.022,
      on: "ttkkppbdgmnnnrrrlsSjvhc",
      v: "aaeeiioouuV@",
      end: "nnmrsl",
    },
    {
      d: 0.2,
      j: 0.16,
      coda: 0.3,
      vot: 0.055,
      on: "ttkkpbdgmnlSscxhjwc",
      v: "aaeiouy@O",
      end: "nng",
    },
    {
      d: 0.2,
      j: 0.2,
      coda: 0.5,
      vot: 0.05,
      on: "ttkkpbdgmnrlssSfvwhz",
      v: "aAEIOUioeV",
      end: "ntslrdkmz",
    },
    {
      d: 0.122,
      j: 0.07,
      coda: 0.1,
      vot: 0.03,
      on: "kktstnnmrrsSjwhg",
      v: "aaiiueeoo",
      end: "n",
    },
  ];

  const newVoice = (): any => ({
    s: 1,
    f0: 120,
    kind: 0,
    br: 0.05,
    oq: 0.6,
    tilt: 0.8,
    range: 1,
    vib: 0,
    q: [],
    qi: 0,
    left: 1,
    done: true,
    dop: 1,
    f1: 500,
    f2: 1500,
    f3: 2500,
    t1: 500,
    t2: 1500,
    t3: 2500,
    k: 0.2,
    av: 0,
    ah: 0,
    af: 0,
    tv: 0,
    th: 0,
    ta: 0,
    ff: 4000,
    fb: 2000,
    st: 0,
    ts: 0,
    kp: kOf(0.03),
    ph: rnd(),
    jit: 1,
    lfo: rnd() * 9,
    ns: (rnd() * 4e9) | 1,
    lt: 0,
    y: new Float64Array(18),
    what: "talk",
    age: 0,
    sf: 0,
    ts2: 0,
    air: 0,
    brief: false,
  });
  /** Who somebody is: a man, a woman or a child, in the world's proportions (one in four is under fifteen). */
  const person = (v: any, z: number, who = rnd()) => {
    v.age = who < 0.25 ? 2 : who < 0.62 ? 1 : 0;
    v.s = [rr(0.95, 1.05), rr(1.1, 1.21), rr(1.25, 1.42)][v.age];
    v.f0 = [rr(95, 150), rr(175, 245), rr(240, 330)][v.age];
    v.br = rr(0.03, 0.1);
    v.oq = rr(0.52, 0.72);
    v.tilt = rr(0.6, 0.95);
    v.range = rr(0.8, 1.5);
    v.vib = 0;
    v.dop = 1;
    v.kp = kOf(0.03);
    v.air = 0;
    const row = D.tongues[clamp(round((z + 1) * 4), 0, D.tongues.length - 1)];
    let r = rnd() * (row[0] + row[1] + row[2] + row[3]);
    v.kind = 0;
    for (let i = 0; i < 4; i++) {
      r -= row[i];
      if (r < 0) {
        v.kind = i;
        break;
      }
    }
    return v;
  };
  let W: any; // the voice being written for
  const seg = (
    d: number,
    f: number[],
    av: number,
    st = 0,
    ah = 0,
    af = 0,
    ff = 5000,
    fb = 2500,
    tau = 0.013,
  ) =>
    W.q.push([
      max(1, round(d / DT)),
      f[0] * W.s,
      f[1] * W.s,
      f[2] * W.s,
      av,
      ah,
      af,
      ff,
      fb,
      st,
      kOf(tau),
      0,
    ]);
  /** Somebody worth taking trouble over: everything about the voice drawn as its own curve, [seconds, value] and
      eased between, in steps too short to hear. `soft` is how loosely the throat closes: 0 talking, 1 all breath. */
  const draw = (
    sec: number,
    c: Record<"f1" | "f2" | "f3" | "av" | "ah" | "st" | "soft", number[][]>,
  ) => {
    const at = (k: number[][], t: number) => {
      let j = 0;
      while (j < k.length - 1 && t >= k[j + 1][0]) j++;
      const a = k[j],
        b = k[min(j + 1, k.length - 1)];
      return a === b ? a[1] : a[1] + (b[1] - a[1]) * ease(a[0], b[0], t);
    };
    for (let t = 0; t < sec; t += 3 * DT)
      W.q.push([
        3,
        at(c.f1, t) * W.s,
        at(c.f2, t) * W.s,
        at(c.f3, t) * W.s,
        at(c.av, t),
        at(c.ah, t),
        at(c.ah, t) * 0.12,
        6800,
        5200,
        at(c.st, t),
        kOf(0.007),
        at(c.soft, t),
      ]);
  };
  /** The same looseness for words put together out of pieces: breath at the start, and more and more of it over the last `out` seconds. */
  const loosen = (v: any, into: number, out: number) => {
    const q: number[][] = [];
    let all = 0,
      t = 0;
    for (const e of v.q) all += e[0] * DT;
    for (const e of v.q)
      for (let n = e[0]; n > 0; n -= 3) {
        const c = e.slice();
        c[0] = min(3, n);
        c[11] = max(
          0.9 * (1 - ease(0, into, t)),
          ease(all - out - 0.25, all - 0.25, t),
          0.16,
        );
        q.push(c);
        t += c[0] * DT;
      }
    v.q = q;
  };
  /** One consonant leading into (or out of) vowel `f`. Returns how long it took. */
  const cons = (c: string, f: number[], st: number, vot: number): number => {
    const at =
        c === "p" || c === "b"
          ? V.B
          : c === "k" || c === "g"
            ? f[1] > 1500
              ? V.G
              : V.K
            : V.D,
      ff = at === V.B ? 1200 : at === V.D ? 4600 : f[1] * 1.15;
    if ("mn".includes(c)) {
      seg(0.055, V[c], 0.5, st);
      return 0.055;
    }
    if ("lwj".includes(c)) {
      seg(0.05, V[c], 0.65, st);
      return 0.05;
    }
    if (c === "r") {
      if (W.kind === 2) {
        seg(0.055, V.r, 0.6, st);
        return 0.055;
      }
      seg(0.02, V.t, 0.22, st, 0, 0, 5000, 2500, 0.006);
      return 0.02;
    }
    if ("bdg".includes(c)) {
      seg(0.05, at, 0.13, st);
      seg(0.008, at, 0.2, st, 0.05, 0.3, ff, 1500, 0.006);
      return 0.058;
    }
    if ("ptk".includes(c)) {
      seg(0.055, at, 0, st, 0, 0, ff, 1500);
      seg(0.01, at, 0, st, 0.1, 0.55, ff, 1500, 0.006);
      seg(vot * rr(0.7, 1.3), f, 0.05, st, 0.4);
      return 0.065 + vot;
    }
    if (c === "c") {
      seg(0.045, V.D, 0, st);
      seg(0.055, V.D, 0, st, 0.05, 0.5, 3600, 1700);
      return 0.1;
    }
    if (c === "h") {
      seg(0.055, f, 0.1, st, 0.45);
      return 0.055;
    }
    if (c === "x") {
      seg(0.075, f, 0, st, 0.1, 0.35, 1700, 1000);
      return 0.075;
    }
    if (c === "v") {
      seg(0.05, V.B, 0.4, st, 0, 0.06, 6000, 5000);
      return 0.05;
    }
    if (c === "z") {
      seg(0.065, V.D, 0.35, st, 0, 0.3, 6800, 2600);
      return 0.065;
    }
    const d = c === "f" ? 0.075 : 0.085;
    seg(
      d,
      c === "f" ? V.B : V.D,
      0,
      st,
      0.03,
      c === "f" ? 0.14 : 0.5,
      c === "S" ? 3300 : c === "s" ? 6700 : 6500,
      c === "S" ? 1500 : c === "s" ? 2600 : 6000,
    );
    return d;
  };
  const syllable = (
    T: any,
    d: number,
    st0: number,
    st1: number,
    loud: number,
    vow: string,
    coda: boolean,
  ) => {
    const f = V[vow],
      g = rnd() < 0.18 && W.kind !== 3 ? V[pick("iuIU")] : f;
    const c = rnd() < 0.9 ? cons(pick(T.on), f, st0, T.vot) : 0,
      e = coda ? 0.055 : 0,
      left = max(0.045, d - c - e);
    seg(left * 0.5, f, loud, st0, 0, 0, 5000, 2500, 0.016);
    seg(
      left * 0.5,
      g,
      loud * 0.88,
      st1,
      0,
      0,
      5000,
      2500,
      g === f ? 0.02 : 0.045,
    );
    if (coda) cons(pick(T.end), f, st1, 0.01);
  };
  /** Give a voice something to do. No word in here is a word anywhere. */
  const say = (v: any, what: string, wait = 0) => {
    W = v;
    v.q.length = 0;
    v.qi = 0;
    v.left = 0;
    v.done = false;
    v.what = what;
    if (wait > 0) seg(wait, V["@"], 0);
    const R = v.range;
    if (what === "talk") {
      const T = TONGUE[v.kind],
        n = 4 + floor(rnd() * 13),
        ask = rnd() < 0.22,
        pace = rr(0.86, 1.16);
      let foot = 0,
        up = 0,
        drop = rnd() < 0.5 ? 1 : 0;
      for (let i = 0; i < n; i++) {
        const p = i / n,
          dec = -3.2 * p * R,
          last = i === n - 1;
        let d = T.d * pace * (1 + rr(-T.j, T.j)),
          a = 0,
          b = 0,
          loud = rr(0.75, 1),
          vow = pick(T.v);
        if (v.kind === 0) {
          if (foot-- <= 0) {
            foot = 1 + floor(rnd() * 3);
            up = 0;
          } else up += 1.7;
          a = up * R;
          b = a + 1.2 * R;
        } else if (v.kind === 1) {
          const t = pick([
            [5, 5],
            [0, 5],
            [-3, -4],
            [6, -2],
            [5, 5],
            [1, 1],
          ]);
          a = t[0] * R;
          b = t[1] * R;
        } else if (v.kind === 2) {
          if (foot-- <= 0) {
            foot = 1 + floor(rnd() * 2);
            a = 4.5 * R;
            b = 1.5 * R;
            d *= 1.2;
          } else {
            d *= 0.56;
            loud *= 0.6;
            vow = pick("@@I@V");
          }
        } else {
          if (foot-- <= 0) {
            foot = 3 + floor(rnd() * 3);
            drop = rnd() < 0.6 ? 1 : 0;
            a = -1;
            b = 2;
          } else {
            a = b = drop && foot === 0 ? -2 : 3 * R;
          }
        }
        if (last) {
          d *= 1.6;
          if (ask) b += 7 * R;
          else {
            a -= 1;
            b -= 4;
          }
        }
        syllable(
          T,
          d,
          a + dec,
          b + dec,
          loud * (1 - 0.25 * p),
          vow,
          rnd() < T.coda,
        );
      }
    } else if (what === "laugh") {
      // about five a second, an octave up from talking, and it runs out of air
      const n = 4 + floor(rnd() * 5),
        f = pick([V["@"], V.a, V.A, V.V]),
        top = v.age === 2 ? 7 : 11;
      seg(0.05, f, 0, top, 0.3);
      for (let i = 0; i < n; i++) {
        const p = i / n;
        seg(0.085, f, 0, top - p * 7, 0.42 * (1 - p * 0.5));
        seg(
          rr(0.09, 0.12),
          f,
          (1 - 0.65 * p) * 0.95,
          top - 1 - p * 8 + rr(-1, 1),
          0.12,
        );
      }
      seg(0.12, f, 0, 0, 0.12);
      seg(0.26, V.i, 0, 0, 0.2, 0.02, 2500, 2500, 0.05);
    } else if (what === "hum") {
      // a tune nobody wrote, on the notes the whole world is humming
      let k = 0,
        best = 99;
      const base = v.age === 0 ? v.f0 * 1.3 : v.f0 * 1.15;
      D.notes.forEach((o, i) => {
        const e = abs(log2(o.hz / base));
        if (e < best) {
          best = e;
          k = i;
        }
      });
      const home = k;
      v.vib = 0.3;
      v.kp = kOf(0.045);
      const n = 5 + floor(rnd() * 4);
      for (let i = 0; i < n; i++) {
        const st = 12 * log2(D.notes[k].hz / v.f0),
          d = pick([0.3, 0.3, 0.45, 0.6]) * (i === n - 1 ? 2.4 : 1);
        seg(d - 0.05, V.m, 0.62, st, 0.012, 0, 5000, 2500, 0.05);
        seg(0.05, V.m, i === n - 1 ? 0 : 0.42, st, 0, 0, 5000, 2500, 0.05);
        k =
          i === n - 2
            ? home
            : clamp(k + pick([-1, 1, 1, -1, 2, -2, 0]), home - 2, home + 4);
      }
    } else if (what === "mhm") {
      seg(0.13, V.m, 0.5, -1);
      seg(0.05, V.m, 0.05, 0, 0.12);
      seg(0.24, V.m, 0.6, 4);
      seg(0.05, V.m, 0, 4);
    } else if (what === "snore") {
      v.f0 = rr(38, 52);
      v.br = 0.5;
      seg(0.1, V.U, 0);
      seg(1.05, V.V, 0.6, 3, 0.35, 0, 5000, 2500, 0.3);
      seg(0.5, V.V, 0, 0, 0.02);
      seg(0.9, V.u, 0, 0, 0.22, 0.03, 1600, 900, 0.2);
    } else if (what === "sneeze") {
      seg(0.28, V.E, 0.06, 4, 0.3, 0, 5000, 2500, 0.05);
      seg(0.16, V.E, 0);
      seg(0.1, V.a, 0.9, 8, 0.2);
      seg(0.04, V.D, 0);
      seg(0.08, V.u, 0, 5, 0.3, 0.95, 3400, 2600);
      seg(0.24, V.u, 0.8, 3, 0.2);
      seg(0.12, V.u, 0, -4, 0.15);
    } else if (what === "call") {
      // the falling minor third everybody uses to shout up a stairwell
      v.vib = 0.12;
      seg(0.24, V.u, 1, 12 * log2(396 / v.f0), 0.03, 0, 5000, 2500, 0.03);
      seg(0.05, V.u, 0.25, 12 * log2(396 / v.f0));
      seg(0.62, V.u, 0.9, 12 * log2(330 / v.f0), 0.03, 0, 5000, 2500, 0.03);
      seg(0.1, V.u, 0, 12 * log2(330 / v.f0));
    } else if (what === "home") {
      // one person, on the note half the world is under. Then they breathe
      v.f0 = 165;
      v.vib = 0.16;
      seg(0.5, V.m, 0.35, 0, 0.012, 0, 5000, 2500, 0.05);
      seg(1.6, V.m, 0.8, 0, 0.012);
      seg(0.7, V.U, 0.7, 0, 0.012, 0, 5000, 2500, 0.35);
      seg(1.1, V.m, 0.45, 0, 0.012, 0, 5000, 2500, 0.3);
      seg(0.5, V.m, 0, -0.5, 0.01);
    } else if (what === "hello") {
      // whoever is reading looks up: a small breath in, "hi" with a smile on it, and it comes to rest on the note from
      // home, which is the note half the world is under. Then what's left of the breath
      v.vib = 0.05;
      v.kp = kOf(0.02);
      draw(2.1, {
        f1: [
          [0, 480],
          [0.24, 560],
          [0.32, 760],
          [0.5, 770],
          [0.76, 400],
          [1.3, 380],
          [1.5, 300],
        ],
        f2: [
          [0, 1700],
          [0.24, 1450],
          [0.34, 1270],
          [0.45, 1290],
          [0.72, 2120],
          [1.3, 2080],
          [1.6, 1700],
        ],
        f3: [
          [0, 2600],
          [0.45, 2520],
          [0.72, 2760],
          [1.4, 2700],
        ],
        av: [
          [0, 0],
          [0.32, 0],
          [0.41, 0.72],
          [0.5, 0.84],
          [0.72, 0.6],
          [0.98, 0.44],
          [1.32, 0],
        ],
        ah: [
          [0, 0],
          [0.12, 0.2],
          [0.22, 0.02],
          [0.26, 0.02],
          [0.33, 0.36],
          [0.42, 0.05],
          [0.8, 0.04],
          [1.3, 0.1],
          [1.75, 0.03],
          [2, 0],
        ],
        st: [
          [0, 1.5],
          [0.36, 1.5],
          [0.49, 4.6],
          [0.8, -0.25],
          [0.95, 0],
        ],
        soft: [
          [0, 1],
          [0.34, 1],
          [0.46, 0.12],
          [0.75, 0.3],
          [1.25, 1],
        ],
      });
    } else if (what === "hi") {
      // everybody else's: hi, hey, oh, or just mm
      const [f, g] = pick([
          [V.a, V.I],
          [V.E, V.I],
          [V.E, V.I],
          [V.o, V.U],
          [V.m, V.m],
        ]),
        up = rr(2.5, 6.5),
        hum = f === V.m,
        d = rr(0.8, 1.25);
      if (!hum) seg(0.06, f, 0, up - 2, 0.32);
      seg(0.11 * d, f, 0.85, up, 0.04);
      seg(0.13 * d, g, 0.8, up - 2, 0.03, 0, 5000, 2500, 0.045);
      seg(0.2 * d, g, 0.5, rr(-3, 0), 0.04, 0, 5000, 2500, 0.06);
      seg(0.1, g, 0, -3, 0.04);
    } else if (what === "greet") {
      // everybody else's, in whatever they say at home. The last of it stays on their own note a moment, so the word turns into the chord
      const w = v.word || pick(HELLOS),
        up = rr(2, 5),
        to = v.to || 0,
        vow = (c: string) => "iIeEAaOoUuVy".includes(c),
        n = w.split("").filter(vow).length;
      let k = 0;
      v.vib = rr(0.04, 0.1);
      v.kp = kOf(0.032);
      seg(
        0.07,
        V[w.split("").find(vow) as string],
        0,
        to + up * 0.4,
        0.07,
        0,
        5000,
        2500,
        0.03,
      ); // the breath before it
      for (let i = 0; i < w.length; i++) {
        const c = w[i],
          p = n > 1 ? k / (n - 1) : 1,
          two = vow(w[i + 1] || ""),
          glide = i > 0 && vow(w[i - 1]);
        if (vow(c)) {
          k++;
          const top = two || (k === n && !glide);
          seg(
            two ? 0.13 : k === n ? 0.12 : 0.1,
            V[c],
            top ? 0.85 : k === n ? 0.72 : 0.6,
            top ? to + up : glide ? to + up * 0.35 : to + up * (0.3 + 0.3 * p),
            0.03,
            0,
            5000,
            2500,
            glide ? 0.045 : 0.02,
          );
        } else {
          let j = i;
          while (j < w.length && !vow(w[j])) j++;
          const f = V[w[j]] || V["@"],
            st = to + up * (0.3 + 0.5 * p);
          if (c === "h") {
            seg(0.03, f, 0, st, 0.35);
            seg(0.055, f, 0, st, 0.72, 0.05, 6000, 5000);
          } else cons(c, f, st, 0.02);
        }
      }
      const f = V[w[w.length - 1]];
      if (v.brief) {
        seg(rr(0.05, 0.1), f, 0.45, to - 0.5, 0.05, 0, 5000, 2500, 0.05);
        seg(0.16, f, 0, to - 2, 0.06, 0, 5000, 2500, 0.08);
        seg(0.1, f, 0, to - 2, 0);
        loosen(v, 0.14, 0.4);
        return;
      } // most people just say it
      seg(rr(0.18, 0.4), f, 0.5, to, 0.04, 0, 5000, 2500, 0.07);
      seg(rr(0.25, 0.5), f, 0.2, to, 0.07, 0, 5000, 2500, 0.1);
      seg(0.35, f, 0, to - 0.4, 0.045, 0, 5000, 2500, 0.12);
      seg(0.2, f, 0, to - 0.4, 0);
      loosen(v, 0.18, 0.95);
    } else if (what === "glad") {
      // you said it back. The breath that gets out before a smile does, and then they hum the note it came to rest on, and it opens
      v.vib = 0.13;
      draw(5.4, {
        f1: [
          [0, 270],
          [1, 280],
          [2.4, 520],
          [4, 420],
          [5.2, 300],
        ],
        f2: [
          [0, 1000],
          [1, 1000],
          [2.4, 1080],
          [4, 1000],
        ],
        f3: [
          [0, 2300],
          [2.4, 2450],
          [5, 2300],
        ],
        av: [
          [0, 0],
          [0.22, 0],
          [0.6, 0.55],
          [2.2, 0.78],
          [3.6, 0.6],
          [5, 0],
        ],
        ah: [
          [0, 0],
          [0.05, 0.24],
          [0.13, 0.05],
          [0.18, 0.15],
          [0.3, 0.015],
          [2.2, 0.05],
          [4.6, 0.09],
          [5.3, 0],
        ],
        st: [
          [0, -0.6],
          [0.25, 0],
        ],
        soft: [
          [0, 0.8],
          [0.6, 0.35],
          [2.2, 0.25],
          [4.8, 1],
        ],
      });
    } else if (what === "stay") {
      // one breath's worth of somebody's own note. Nobody here can sing: they slide up to it, and run out
      const to = v.to || 0,
        o = pick([V.O, V.V, V.U, V.a]),
        c = pick([V.m, V.U, V.u]),
        a = rr(0.75, 1.15),
        m = (i: number) => [
          [0, c[i]],
          [0.35, c[i]],
          [1.3 * a, o[i]],
          [2.1, c[i]],
        ];
      v.vib = rr(0.03, 0.13);
      draw(2.9, {
        f1: m(0),
        f2: m(1),
        f3: m(2),
        av: [
          [0, 0],
          [1.15 * a, 0.75],
          [1.7, 0.6],
          [2.7, 0],
        ],
        ah: [
          [0, 0.03],
          [1.2, 0.05],
          [2.3, 0.1],
          [2.85, 0],
        ],
        st: [
          [0, to - rr(0.3, 1.2)],
          [rr(0.25, 0.5), to],
        ],
        soft: [
          [0, 1],
          [1 * a, 0.35],
          [1.8, 0.45],
          [2.7, 1],
        ],
      });
    } else if (what === "rest") {
      // somebody sitting next to you, breathing
      const a = rr(0.8, 1.2),
        g = rr(0.75, 1);
      draw(3.1, {
        f1: [
          [0, 420],
          [1.1, 560],
          [1.5, 380],
          [3, 330],
        ],
        f2: [
          [0, 1650],
          [1.2, 1500],
          [1.6, 1200],
          [3, 1050],
        ],
        f3: [[0, 2550]],
        av: [[0, 0]],
        ah: [
          [0, 0],
          [0.55 * a, 0.15 * g],
          [1.1 * a, 0],
          [1.42 * a, 0],
          [1.7 * a, 0.19 * g],
          [2.95, 0],
        ],
        st: [[0, 0]],
        soft: [[0, 1]],
      });
    } else if (what === "in" || what === "out") {
      // your own breath: a long one in when you let go, and out again on the grass
      const n = what === "in" ? 34 : 38,
        a = what === "in" ? V.I : V.V,
        b = what === "in" ? V.E : V.u;
      for (let k = 0; k < n; k++) {
        const p = k / n,
          l =
            what === "in"
              ? 0.36 * pow(sin(PI * 0.5 * p), 1.4) * min(1, (1 - p) * 7)
              : 0.4 * min(1, p * 9) * exp(-3 * p);
        seg(
          0.045,
          [0, 1, 2].map((j) => a[j] + (b[j] - a[j]) * p),
          0,
          0,
          l,
          l * 0.08,
          2600,
          3000,
          0.05,
        );
      }
    } else if (what === "ask") {
      // "hm?" on the note of the guess, then holding it
      v.vib = 0.18;
      v.kp = kOf(0.05);
      seg(0.16, V.m, 0.75, -4);
      seg(0.3, V.m, 0.8, 0.5, 0.02, 0, 5000, 2500, 0.05);
      seg(1.1, V.m, 0.55, 0);
      seg(0.6, V.m, 0, 0, 0, 0, 5000, 2500, 0.2);
    } else if (what === "bark" || what === "woof") {
      v.f0 = 420;
      v.s = 1;
      v.br = 0.5;
      v.oq = 0.45;
      v.tilt = 0.9;
      v.kp = kOf(0.02);
      const n = what === "woof" ? 1 : 1 + floor(rnd() * 2.6);
      for (let i = 0; i < n; i++) {
        seg(0.02, V.U, 0.1, -3, 0.5);
        seg(0.05, [900, 1500, 2700], 1, 7, 0.5);
        seg(0.07, [650, 1200, 2500], 0.8, -4, 0.4);
        seg(rr(0.16, 0.3), V.U, 0, -6);
      }
    }
  };
  /** Hi, hey, halo, ni hao, hola, namaste, salaam, oi, mambo, alo, hello, merhaba: as near as this throat gets. */
  const HELLOS = [
    "haI",
    "hEI",
    "halo",
    "nihaU",
    "ola",
    "namastE",
    "salam",
    "OI",
    "mambo",
    "alo",
    "hElo",
    "marhaba",
  ];
  const SRC = F(BL),
    cA = new Float64Array(4),
    cB = new Float64Array(4),
    cC = new Float64Array(4);
  const speakInto = (v: any, out: Float32Array) => {
    while (v.left <= 0) {
      if (v.qi >= v.q.length) {
        v.done = true;
        v.tv = v.th = v.ta = v.ts2 = 0;
        v.left = 1e9;
        break;
      }
      const s = v.q[v.qi++];
      v.left += s[0];
      v.t1 = s[1];
      v.t2 = s[2];
      v.t3 = s[3];
      v.tv = s[4];
      v.th = s[5];
      v.ta = s[6];
      if (s[6] > 0) {
        v.ff = s[7];
        v.fb = s[8];
      }
      v.ts = s[9];
      v.k = s[10];
      v.ts2 = s[11];
    }
    v.left--;
    const av0 = v.av,
      ah0 = v.ah,
      af0 = v.af,
      y = v.y;
    v.av += (v.tv - v.av) * 0.42;
    v.ah += (v.th - v.ah) * 0.42;
    v.af += (v.ta - v.af) * 0.5;
    v.f1 += (v.t1 - v.f1) * v.k;
    v.f2 += (v.t2 - v.f2) * v.k;
    v.f3 += (v.t3 - v.f3) * v.k;
    v.st += (v.ts - v.st) * v.kp;
    if (v.done && v.av + v.ah + v.af < 1e-4) {
      out.fill(0);
      y.fill(0);
      return false;
    }
    v.lfo += DT;
    v.sf += (v.ts2 - v.sf) * 0.3;
    const sf = v.sf;
    const f0 =
        v.f0 *
        v.dop *
        pow(2, (v.st + v.vib * sin(v.lfo * 33) + 0.12 * sin(v.lfo * 7.1)) / 12),
      inc = min(0.2, f0 / fs);
    for (let i = 0; i < 4; i++) {
      const f = min(
          (i === 0 ? v.f1 : i === 1 ? v.f2 : i === 2 ? v.f3 : 3450 * v.s) *
            v.dop,
          fs * 0.46,
        ),
        r = exp(
          (-PI *
            (i === 0
              ? 65 + 0.04 * f + 70 * sf
              : i === 1
                ? 95 + 40 * sf
                : i === 2
                  ? 150
                  : 280)) /
            fs,
        );
      cC[i] = -r * r;
      cB[i] = 2 * r * cos((TAU * f) / fs);
      cA[i] = 1 - cB[i] - cC[i];
    }
    const g4 = cA[0] * cA[1] * cA[2] * cA[3],
      b1 = cB[0],
      b2 = cB[1],
      b3 = cB[2],
      b4 = cB[3],
      c1 = cC[0],
      c2 = cC[1],
      c3 = cC[2],
      c4 = cC[3];
    const hr = exp((-PI * v.fb) / fs),
      hf = min(v.ff, fs * 0.42),
      hb = 2 * hr * cos((TAU * hf) / fs),
      hc = -hr * hr,
      ha = (1 - hr) * 1.6;
    let ph = v.ph,
      jit = v.jit,
      ns = v.ns,
      lt = v.lt,
      av = av0,
      ah = ah0,
      af = af0;
    const dv = (v.av - av0) / BL,
      dh = (v.ah - ah0) / BL,
      da = (v.af - af0) / BL,
      oq = v.oq + (0.88 - v.oq) * sf,
      br = v.br + 0.14 * sf,
      tilt = v.tilt * (1 - 0.5 * sf);
    let p1 = y[0],
      p2 = y[1],
      q1 = y[2],
      q2 = y[3],
      r1 = y[4],
      r2 = y[5],
      s1 = y[6],
      s2 = y[7],
      h1 = y[8],
      h2 = y[9],
      lo = y[10];
    for (let i = 0; i < BL; i++) {
      const w = inc * jit;
      ph += w;
      if (ph >= 1) {
        ph -= 1;
        ns = (Math.imul(ns, 1664525) + 1013904223) | 0;
        jit = 1 + ns * 6e-12;
      }
      let g = 0;
      const e = ph / oq;
      if (e < 1) g = e * (2 - 3 * e);
      const t = (ph - oq) / w; // round the corner where the throat snaps shut, or it whistles
      if (t >= 0 && t < 1) g += 0.5 * (2 * t - t * t - 1);
      else if (t < 0 && t > -1) g += 0.5 * (t * t + 2 * t + 1);
      ns = (Math.imul(ns, 1664525) + 1013904223) | 0;
      const n = ns * 4.656612873e-10;
      lt += tilt * (g * av - lt);
      const x = lt + n * (ah * 0.22 + av * br * (e < 1 ? 1 : 0.25));
      SRC[i] = x;
      const p = g4 * x + b1 * p1 + c1 * p2;
      p2 = p1;
      p1 = p;
      const q = p + b2 * q1 + c2 * q2;
      q2 = q1;
      q1 = q;
      const r = q + b3 * r1 + c3 * r2;
      r2 = r1;
      r1 = r;
      const s = r + b4 * s1 + c4 * s2;
      s2 = s1;
      s1 = s;
      const h = n * af * ha + hb * h1 + hc * h2;
      h2 = h1;
      h1 = h;
      const o = s + h;
      lo += 0.54 * (o - lo);
      out[i] = (o + 0.6 * (o - lo)) * 0.25; // lips: a little lift above 3 kHz
      av += dv;
      ah += dh;
      af += da;
    }
    if (v.air) {
      // the top of the throat, which is most of how near somebody sounds: three small resonances side by side, on the edges of the same breath
      for (let k = 0; k < 3; k++) {
        const f = min([3850, 5600, 8100][k] * v.s * 0.95, fs * 0.45),
          r = exp((-PI * [260, 420, 700][k]) / fs),
          B = 2 * r * cos((TAU * f) / fs),
          C = -r * r,
          g = v.air * [0.03, 0.013, 0.007][k] * (1 - 0.35 * sf);
        let a = y[11 + k * 2],
          b = y[12 + k * 2],
          x0 = y[17];
        for (let i = 0; i < BL; i++) {
          const x = SRC[i],
            z = x - x0 + B * a + C * b;
          x0 = x;
          b = a;
          a = z;
          out[i] += z * g;
        }
        y[11 + k * 2] = a;
        y[12 + k * 2] = b;
      }
      y[17] = SRC[BL - 1];
    }
    v.ph = ph;
    v.jit = jit;
    v.ns = ns;
    v.lt = lt;
    y[0] = p1;
    y[1] = p2;
    y[2] = q1;
    y[3] = q2;
    y[4] = r1;
    y[5] = r2;
    y[6] = s1;
    y[7] = s2;
    y[8] = h1;
    y[9] = h2;
    y[10] = lo;
    return true;
  };

  /* ── things that ring: plates, bells, ticks ───────────────────────────────── */
  const ring: any[] = [];
  const struck = (
    f: number,
    t60: number,
    amp: number,
    l: number,
    r: number,
    hall: number,
    room = 0.3,
  ) => {
    if (f > fs * 0.46 || ring.length > 60) return;
    const w = (TAU * f) / fs,
      q = pow(10, -3 / (t60 * fs));
    ring.push({
      b: 2 * q * cos(w),
      c: -q * q,
      y1: 0,
      y2: (-amp * sin(w)) / (q * q),
      l,
      r,
      hall,
      room,
      left: ceilTicks(t60 * 1.2),
    });
  };
  const ceilTicks = (s: number) => Math.ceil(s / DT);
  const pan = (p: number) => [cos(((p + 1) * PI) / 4), sin(((p + 1) * PI) / 4)];
  const plate = (amp: number, p: number, hall = 0.1) => {
    if (ring.length > 34) return; // leave room for the bell
    const [l, r] = pan(p),
      k = rnd(),
      glass = k > 0.82,
      fork = k < 0.4,
      f = glass ? rr(2300, 3600) : fork ? rr(3200, 5200) : rr(1300, 2600),
      t = glass ? rr(0.25, 0.5) : fork ? rr(0.05, 0.16) : rr(0.05, 0.13);
    [1, 1.58, 2.24, 2.92, 3.7].forEach((m, i) =>
      struck(
        f * m * rr(0.985, 1.015),
        t / (1 + i * 0.5),
        (amp * rr(0.4, 1)) / (1 + i * 0.6),
        l,
        r,
        hall,
      ),
    );
  };
  const thud = (amp: number, p: number, f = 82) => {
    const [l, r] = pan(p);
    struck(f, 0.4, amp, l, r, 0.35);
    struck(f * 2.1, 0.2, amp * 0.45, l, r, 0.3);
    struck(f * 4.4, 0.08, amp * 0.22, l, r, 0.2);
  };
  const bell = (f: number, amp: number, t = 2.6) => {
    struck(f, t, amp, 0.75, 0.7, 0.8);
    struck(f * 1.0021, t * 0.9, amp * 0.5, 0.6, 0.8, 0.8);
    struck(f * 4, t * 0.3, amp * 0.16, 0.8, 0.6, 0.6);
    struck(f * 2.99, t * 0.45, amp * 0.1, 0.6, 0.8, 0.6);
  };
  const tick = (amp: number, low = 1) => {
    const f = rr(1500, 1720) * low,
      p = rr(-0.12, 0.12),
      [l, r] = pan(p);
    struck(f, 0.045, amp, l, r, 0.12);
    struck(f * 1.83, 0.028, amp * 0.5, l, r, 0.08);
    struck(205 * low, 0.05, amp * 0.8, l, r, 0.1);
  };

  /* ── the crowd, on tape: recorded once, in here, by the voices above ────────
     Three tapes of six people at dinner, and one of all three talking over
     themselves twenty-eight times, which is a few hundred people. Nobody loops:
     listeners (`taps`) wander onto a tape at a random place and speed and leave. */
  const TL = floor(fs * 9),
    tapes: Float32Array[] = [],
    tmp = F(BL),
    v0 = newVoice();
  for (let t = 0; t < 3; t++) {
    const T = F(TL + 64);
    for (let j = 0; j < 6; j++) {
      person(v0, rr(-0.3, 1.6), t === 2 && j < 2 ? 0.1 : rnd());
      say(v0, "talk");
      let skip = floor(rr(0, 200));
      const g = rr(0.6, 1.1);
      for (let p = 0; p + BL <= TL; p += BL) {
        if (v0.done)
          say(
            v0,
            rnd() < 0.1 ? "laugh" : rnd() < 0.12 ? "mhm" : "talk",
            rr(0.1, 0.9) + (rnd() < 0.25 ? 1 : 0),
          );
        if (speakInto(v0, tmp) && skip-- < 0)
          for (let i = 0; i < BL; i++) T[p + i] += tmp[i] * g;
      }
    }
    for (let k = 0; k < 20; k++) {
      // somebody is always putting a plate down
      ring.length = 0;
      plate(0.09, 0);
      let p = floor(rnd() * (TL - fs * 0.6));
      for (const m of ring) {
        let a = m.y1,
          b = m.y2;
        for (let i = 0, n = min(m.left * BL, TL - p); i < n; i++) {
          const y = m.b * a + m.c * b;
          b = a;
          a = y;
          T[p + i] += y;
        }
      }
    }
    tapes.push(T);
  }
  ring.length = 0;
  const all = F(TL + 64);
  for (let k = 0; k < 28; k++) {
    const T = tapes[k % 3],
      rate = rr(0.82, 1.2),
      g = 0.2;
    let p = rnd() * TL;
    for (let i = 0; i < TL; i++) {
      const q = p | 0,
        f = p - q;
      all[i] += (T[q] + (T[q + 1] - T[q]) * f) * g;
      p += rate;
      if (p >= TL - 1) p -= TL - 1;
    }
  }
  tapes.push(all);
  /* and one more: a crowd that breathes in and goes "ohhh". Ten people, played as forty. */
  const OH = floor(fs * 2.7),
    oh = F(OH + 64),
    OHAT = 0.42;
  for (let j = 0; j < 10; j++) {
    person(v0, 1, j / 10);
    W = v0;
    v0.q.length = 0;
    v0.qi = 0;
    v0.left = 0;
    v0.done = false;
    v0.vib = 0.1;
    v0.kp = kOf(0.07);
    const late = rr(0, 0.07),
      hi = rr(4, 8);
    seg(0.06 + late, V["@"], 0);
    seg(0.3 - late / 2, V.E, 0, hi, 0.3, 0.02, 2600, 3000, 0.08);
    seg(0.06, V.o, 0, hi);
    seg(0.22, V.O, 1, hi + 1, 0.05, 0, 5000, 2500, 0.04);
    seg(rr(0.3, 0.6), V.o, 0.9, hi - 3, 0.05, 0, 5000, 2500, 0.1);
    seg(rr(0.4, 0.7), V.u, 0.5, hi - 8, 0.04, 0, 5000, 2500, 0.2);
    seg(0.3, V.u, 0, hi - 10, 0.02);
    for (let p = 0; p + BL <= OH; p += BL)
      if (speakInto(v0, tmp))
        for (let i = 0; i < BL; i++) oh[p + i] += tmp[i] * 0.42;
  }

  /* sixteen people saying hi. Each comes to rest on the note for what somebody makes, picked the way people are spread */
  const HIS: Float32Array[] = [],
    HZ: number[] = [],
    folk = D.notes.reduce((a, k) => a + k.figures, 0);
  for (let j = 0; j < 28; j++) {
    // and twelve of them staying on it, for one breath
    const stay = j > 15,
      HIL = floor(fs * (stay ? 3 : 1.7));
    person(v0, rr(-0.3, 1.8), stay ? (j - 15.5) / 12 : (j + 0.5) / 16);
    let r = rnd() * folk,
      i = 0;
    while (i < D.notes.length - 1 && (r -= D.notes[i].figures) > 0) i++;
    let hz = D.notes[i].hz;
    while (hz > v0.f0 * 1.75) hz /= 2;
    while (hz < v0.f0 * 0.87) hz *= 2;
    v0.to = 12 * log2(hz / v0.f0);
    v0.air = stay ? 0.5 : 0.8;
    v0.brief = !stay && j % 8 < 5;
    v0.word = stay ? "" : HELLOS[(j * 5) % 12];
    const T = F(HIL + 64);
    say(v0, stay ? "stay" : "greet");
    for (let p = 0; p + BL <= HIL; p += BL)
      if (speakInto(v0, tmp))
        for (let i = 0; i < BL; i++)
          T[p + i] = tmp[i] * min(1, (HIL - p - i) / 2000);
    HIS.push(T);
    HZ.push(hz);
  }

  /* ── everybody ───────────────────────────────────────────────────────────────
     When they all answer it has to be people, not a chord with people in it. So: five registers of the world, from
     whoever hums lowest to whoever hums highest, and for each a few seconds of a hundred of them saying hi, and of
     sixty of them staying on their note, going round. Everybody is on the note for what they make, and nearly
     everybody's note is one a person can sing. They gather one at a time while the page is young, a block each,
     so nobody waits for them. */
  const KIN = [
      [2, 5],
      [6, 8],
      [9, 11],
      [12, 14],
      [15, 18],
    ],
    MANY = [110, 60],
    ROUND = [1920, 2208];
  const folks = [0, 1].map((k) =>
    KIN.map(() => ({ T: F(ROUND[k] * BL), n: 0, g: 0 })),
  );
  let got = 0,
    dice = 77;
  const die = () => {
    dice = (Math.imul(dice, 1664525) + 1013904223) | 0;
    return (dice >>> 0) / 4294967296;
  };
  const gather = () => {
    const turnOf = floor(got / 5),
      b = got % 5,
      k = turnOf < 2 * MANY[1] ? turnOf & 1 : 0,
      nth = turnOf < 2 * MANY[1] ? turnOf >> 1 : turnOf - MANY[1],
      o = folks[k][b],
      N = o.T.length;
    got++;
    if (nth >= MANY[k]) return;
    let r = 0,
      i = KIN[b][0];
    for (let n = i; n <= KIN[b][1]; n++) r += D.notes[n].figures;
    r *= die();
    while (i < KIN[b][1] && (r -= D.notes[i].figures) > 0) i++;
    const hz = D.notes[i].hz,
      from = k ? 16 : 0,
      all = k ? 12 : 16;
    let j = from,
      best = 99; // somebody whose voice is about that high
    for (let t = 0; t < 7; t++) {
      const c = from + floor(die() * all),
        d = abs(log2(hz / HZ[c]));
      if (d < best) {
        best = d;
        j = c;
      }
      if (d < 0.3) break;
    }
    if (best > 0.45)
      for (let c = from; c < from + all; c++) {
        const d = abs(log2(hz / HZ[c]));
        if (d < best) {
          best = d;
          j = c;
        }
      }
    const S0 = HIS[j],
      w = (hz / HZ[j]) * pow(2, (die() - 0.5) * 0.02),
      a = 0.4 + 0.8 * die() * die(),
      end = floor((S0.length - 66) / w);
    let q = floor(die() * N),
      p = 0;
    for (let n = 0; n < end; n++) {
      const x = p | 0;
      o.T[q] += (S0[x] + (S0[x + 1] - S0[x]) * (p - x)) * a;
      p += w;
      if (++q >= N) q = 0;
    }
    if (nth === MANY[k] - 1) {
      let e = 0,
        lp = 0;
      for (let n = 0; n < N; n++) {
        const x = o.T[n];
        lp += 0.32 * (x - lp);
        const y = x + (k ? 1.1 : 2.2) * (x - lp);
        /* the breath and the edges of the words are what says people */ o.T[
          n
        ] = y;
        e += y * y;
      }
      o.n = 1 / sqrt(e / N + 1e-9);
    }
  };

  const newTap = (tape: number, far = 0): any => ({
    tape,
    pos: rnd() * TL * 0.5,
    rate: 1,
    life: 0,
    len: 1,
    l: 0.7,
    r: 0.7,
    itd: 0,
    g: 0,
    on: 0,
    far,
    lp: 0,
  });
  const taps: any[] = [];
  for (let i = 0; i < 18; i++) taps.push(newTap(i % 3));
  for (let i = 0; i < 3; i++) taps.push(newTap(3)); // the hundreds behind them
  for (let i = 0; i < 2; i++) taps.push(newTap(3, 1)); // everyone below, from far off
  const settle = (t: any, first = false) => {
    t.rate = t.far
      ? rr(0.88, 1.06)
      : t.tape === 3
        ? rr(0.9, 1.12)
        : rr(0.86, 1.2);
    t.len = ceilTicks(rr(2.6, 5.5));
    t.pos = rnd() * (TL - t.len * BL * t.rate - 80);
    t.life = first ? floor(rnd() * t.len) : 0;
    const p = rr(-1, 1);
    [t.l, t.r] = pan(p * 0.85);
    t.itd = round(p * 0.00062 * fs);
    t.own = t.tape === 3 ? 1 : rr(0.55, 1.25);
  };
  taps.forEach((t) => settle(t, true));

  /* ── everyone's note: a choir made in one breath ────────────────────────────
     Each partial of a hum smeared by as much as a crowd is out of tune with itself,
     then turned into sound. The top of the range is one person, so hardly smeared. */
  const PN = 65536,
    pads: Float32Array[] = [];
  const ifft = (re: Float64Array, im: Float64Array) => {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let b = n >> 1;
      for (; j & b; b >>= 1) j ^= b;
      j ^= b;
      if (i < j) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let L = 2; L <= n; L <<= 1) {
      const H = L >> 1,
        wr = cos(TAU / L),
        wi = sin(TAU / L);
      for (let i = 0; i < n; i += L) {
        let cr = 1,
          ci = 0;
        for (let k = i; k < i + H; k++) {
          const m = k + H,
            xr = re[m] * cr - im[m] * ci,
            xi = re[m] * ci + im[m] * cr;
          re[m] = re[k] - xr;
          im[m] = im[k] - xi;
          re[k] += xr;
          im[k] += xi;
          const t = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = t;
        }
      }
    }
  };
  for (let r = 0; r < 5; r++) {
    const re = new Float64Array(PN),
      im = new Float64Array(PN),
      fb = 110 * pow(2, r),
      cents = [15, 14, 11, 7, 3][r];
    for (let h = 1; h * fb < 4800; h++) {
      const f = h * fb,
        pk = (c: number, w: number) => 1 / (1 + pow((f - c) / w, 2));
      const a =
          pow(h, -1.05) *
          (pk(330, 190) +
            0.2 * pk(900, 260) +
            0.06 * pk(2300, 500) +
            (h === 1 ? 0.5 : 0.015)),
        s = (f * (pow(2, cents / 1200) - 1) * PN) / fs,
        c = (f * PN) / fs;
      for (let k = max(1, floor(c - 3 * s)); k <= c + 3 * s; k++) {
        const e = (k - c) / s,
          m = (a * exp(-0.5 * e * e)) / sqrt(s),
          p = rnd() * TAU;
        re[k] += m * cos(p);
        im[k] += m * sin(p);
      }
    }
    ifft(re, im);
    let e = 0;
    for (let i = 0; i < PN; i++) e += re[i] * re[i];
    const g = 1 / sqrt(e / PN),
      o = F(PN + 1);
    for (let i = 0; i < PN; i++) o[i] = re[i] * g;
    o[PN] = o[0];
    pads.push(o);
  }
  const most = max(...D.notes.map((k) => k.figures)),
    total = D.notes.reduce((a, k) => a + k.figures, 0);
  const notes: any[] = D.notes.map((k) => {
    const r = clamp(floor(log2(k.hz / 78)), 0, 4);
    return {
      z: k.z,
      w: pow(k.figures / most, 0.3),
      r,
      inc: (k.hz / (110 * pow(2, r))) * (PN / fs) * (fs / PN),
      p: rnd() * PN,
      g: 0,
      br: 1,
      bt: 1,
      bn: 0,
      ex: 0,
      et: 0,
      up: 0,
      al: 0,
      d: 0,
      want: 0,
      to: 0,
    };
  });

  /* ── rooms ──────────────────────────────────────────────────────────────────
     A small one for whoever is close, and the shaft itself. */
  const room = (ms: number[], ap: number[]) => {
    const n = ms.length;
    return {
      n,
      buf: ms.map((m) => F(floor((m * fs) / 1000) + 8)),
      at: new Int32Array(n),
      lp: new Float64Array(n),
      g: new Float64Array(n),
      k: 0.4,
      rt: 0,
      ap: ap.map((m) => F(floor((m * fs) / 1000))),
      ai: new Int32Array(ap.length),
      nrm: 1,
    };
  };
  const tune = (R: any, rt: number, bright: number) => {
    R.k = bright;
    if (abs(rt / R.rt - 1) < 0.01) return;
    R.rt = rt;
    let e = 0;
    for (let i = 0; i < R.n; i++) {
      R.g[i] = pow(10, (-3 * R.buf[i].length) / (fs * rt));
      e += R.g[i] * R.g[i];
    }
    R.nrm = sqrt(1 - e / R.n);
  };
  const small = room([13.1, 17.9, 23.3, 29.7], [3.7, 5.3]),
    shaft = room(
      [31.3, 37.1, 42.9, 49.3, 57.1, 63.7, 71.3, 79.9],
      [7.1, 11.9, 8.3, 12.7],
    );
  const lines = Array.from({ length: 8 }, () => F(BL)),
    sums = F(BL),
    il = F(BL),
    ir = F(BL);
  /* every delay in here is longer than one block, so each line can do its block in one go */
  const through = (b: Float32Array, at: number, x: Float32Array) => {
    const n = b.length;
    for (let i = 0; i < BL; i++) {
      const d = b[at],
        y = x[i] - 0.6 * d;
      b[at] = y;
      x[i] = d + 0.6 * y;
      if (++at >= n) at = 0;
    }
    return at;
  };
  const wash = (
    R: any,
    inL: Float32Array,
    inR: Float32Array,
    oL: Float32Array,
    oR: Float32Array,
    wet: number,
  ) => {
    const n = R.n,
      two = R.ap.length > 2,
      k = R.k,
      G = R.nrm * 1.2,
      m2 = 2 / n;
    for (let i = 0; i < BL; i++) {
      il[i] = inL[i] * G + 1e-15;
      ir[i] = inR[i] * G - 1e-15;
      /* never quite zero: some chips crawl near it */ sums[i] = 0;
    }
    for (let a = 0; a < R.ap.length; a++)
      R.ai[a] = through(R.ap[a], R.ai[a], two && a > 1 ? ir : il);
    if (!two) for (let i = 0; i < BL; i++) ir[i] = ir[i] * 0.6 + il[i] * 0.4;
    for (let j = 0; j < n; j++) {
      const b = R.buf[j],
        len = b.length,
        g = R.g[j],
        o = lines[j],
        sg = (j & 2 ? -1 : 1) * wet,
        to = j & 1 ? oR : oL;
      let at = R.at[j],
        lp = R.lp[j];
      for (let i = 0; i < BL; i++) {
        lp += k * (b[at] - lp);
        const x = lp * g;
        o[i] = x;
        sums[i] += x;
        to[i] += x * sg;
        if (++at >= len) at = 0;
      }
      R.lp[j] = lp;
    }
    for (let j = 0; j < n; j++) {
      const b = R.buf[j],
        len = b.length,
        o = lines[j],
        src = j & 1 ? ir : il;
      let at = R.at[j];
      for (let i = 0; i < BL; i++) {
        b[at] = o[i] - sums[i] * m2 + src[i];
        if (++at >= len) at = 0;
      }
      R.at[j] = at;
    }
  };

  /* ── where you are ────────────────────────────────────────────────────────── */
  let z = 0,
    tz = 0,
    v = 0,
    tv = 0,
    look = 0,
    tl = 0,
    heard = 0,
    th = 0,
    f = 0,
    tf = 0,
    fresh = true,
    now = 0,
    lastTick = -1;
  let moving = 0,
    gz = NaN,
    gSide = 0.35,
    gPassed = false,
    gBreath = false,
    gT = 9,
    dead = false;
  /* what's going on ("" a visit, "fall", "grass" just landed), and the height that is yours */
  let asked = 0,
    saidAt = -9,
    saidBack = -9,
    aside = 9,
    late = 0,
    breath = -1,
    stir = 6; // 1: somebody holds a light up to you, and waits. 2: and you've answered
  let leaving = 0; // on the way out, past everybody
  let mode = "",
    out = false,
    flew = false,
    mine = NaN,
    zEnd = 99,
    since = 0,
    still = 0,
    page = 0,
    greeted = -9,
    chimed = -9,
    roar = 0,
    down0 = -9;
  const met: number[] = []; // who went by on the way up. They go by again on the way down
  /** lights held up: since when, until when, from how high, and how many near there are to answer */
  const ups: {
    on: number;
    off: number;
    h: number;
    per: number;
    size: number;
    back: number;
    all?: boolean;
    cut: number;
  }[] = [];
  /** everybody's hi, each in its place: which tape, from when, how far into it, how loud on either side, and through how much air (0, 1 or 2) */
  let flock: {
    b: number;
    at: number;
    p: number;
    r: number;
    l: number;
    q: number;
    air: number;
  }[] = [];
  /** single high notes, one person each */
  let specks: {
    at: number;
    hz: number;
    p: number;
    a: number;
    len: number;
    l: number;
    r: number;
    hall: number;
    e: number;
    by: number;
    part: number;
  }[] = [];
  /* slow levels: [now, going to, smoothing] */
  const S: any = {},
    SL: number[][] = [];
  const slow = (name: string, x: number, tau = 0.3) =>
    SL.push((S[name] = [x, x, kOf(tau)]));
  const go = (name: string, x: number, tau: number) => {
    S[name][1] = x;
    S[name][2] = kOf(tau);
  };
  slow("on", 0);
  slow("hush", 1);
  slow("held", 1);
  slow("duck", 1);
  slow("open", 0);
  slow("cab", 0);
  slow("blood", 0);
  slow("home", 0);
  slow("bed", 0);
  slow("thou", 0);
  slow("far", 0);
  slow("fc", 900);
  slow("chord", 0);
  slow("wind", 0);
  slow("rt", 2);
  slow("width", 1);
  slow("air", 1);
  slow("fill", 0);
  slow("glow", 0);
  slow("sing", 0);
  slow("whole", 0, 0.6);
  go("on", 1, 0.35);
  let jobs: any[] = [];
  const later = (s: number, fn: () => void) => jobs.push([now + s, fn]);
  /** the same, unless they have moved on by then */
  const next = (s: number, fn: () => void) => {
    const p = page;
    later(s, () => {
      if (p === page) fn();
    });
  };
  const moveOn = () => {
    const d = extra[1];
    if (
      !d.done &&
      (d.what === "glad" || d.what === "rest" || d.what === "hello")
    ) {
      W = d;
      d.q.length = 0;
      d.qi = 0;
      d.left = 0;
      seg(0.6, V.m, 0, d.ts, 0, 0, 5000, 2500, 0.2);
    } // you've left them there
    page++;
    leaving = 0;
    since = now;
    flew = false;
    asked = 0;
    flock = flock.filter((o) => o.at <= now);
    specks = specks.filter((o) => o.at <= now);
    for (const o of notes) o.et = 0;
    for (const u of ups) {
      u.off = min(u.off, now);
      u.cut = min(u.cut, now);
    }
    go("held", 1, 0.4);
    go("duck", 1, 0.4);
  };
  const wake = () => {
    dead = false;
    go("blood", 0, 0.8);
    go("home", 0, 0.8);
  };

  /* ── whoever is close, and whatever is close ──────────────────────────────── */
  const slots: any[] = [];
  for (let i = 0; i < 14; i++)
    slots.push({
      i,
      thing: i >= 10,
      v: i < 10 ? newVoice() : null,
      on: false,
      u: 0,
      d: 2,
      side: 0,
      gl: 0,
      gr: 0,
      fade: 0,
      lp: 0,
      sh: 0,
      itd: 0,
      what: "",
      t: 0,
      life: 1,
      rest: 0,
      own: 1,
      x: {},
      m: 0,
    });
  const DECK = [
    "plates",
    "radio",
    "tap",
    "kid",
    "pan",
    "door",
    "hum",
    "plates",
    "crickets",
    "radio",
    "snore",
    "dog",
    "kettle",
    "tap",
    "sneeze",
    "plates",
    "radio",
    "pan",
    "kid",
    "hum",
  ];
  let card = 0,
    station = 0,
    wait = 0;
  const seat = (s: any, moved: boolean) => {
    const dir = v < 0 ? -1 : 1;
    s.on = true;
    s.fade = 0;
    s.t = 0;
    s.u = moved && moving > 0.3 ? dir : rr(-0.45, 0.45);
    s.d = 1.1 + 5 * rnd() * rnd();
    s.side = (rnd() < 0.5 ? -1 : 1) * rr(0.25, 1);
    s.life = 1;
    s.own = 1;
    s.lp = s.sh = 0;
    s.gl = s.gr = 0;
    s.itd = round(abs(s.side) * 0.00066 * fs);
  };
  const seatVoice = (s: any, moved: boolean) => {
    seat(s, moved);
    person(s.v, z);
    s.what = "talk";
    if (heard < 2.6 || rnd() < 0.03) {
      person(s.v, z, rr(0.25, 1));
      say(s.v, "hum", rr(0, 0.2));
      s.what = "hum";
      s.d = rr(1.2, 2.2);
      s.life = 0.6;
      s.own = 1.5;
    } else say(s.v, rnd() < 0.09 ? "laugh" : "talk", moved ? 0 : rr(0, 1.2));
    // walk in on the middle of a sentence
    if (moved)
      for (let k = floor(rnd() * 160); k > 0 && !s.v.done; k--) {
        s.v.left--;
        if (s.v.left <= 0 && s.v.qi < s.v.q.length)
          s.v.left += s.v.q[s.v.qi++][0];
      }
  };
  const extra = [newVoice(), newVoice()];
  let xr1: any = null,
    xr2: any = null; // the guess, and whoever calls from far off
  const me = newVoice(),
    far = (g: number, side: number, fc: number, hall: number, room = 0) => ({
      g,
      side,
      lp: 0,
      fc,
      hall,
      room,
      gl: 0,
      gr: 0,
      sh: 0,
      itd: round(abs(side) * 0.00066 * fs),
    });
  let xme: any = far(0.3, 0, 9000, 0); // you
  /** The one who hums the note from home, and the one who says hi, are the same person. */
  const friendly = (d: any) => {
      person(d, 0.6, 0.5);
      d.s = 1.08;
      d.f0 = 165;
      d.br = 0.07;
      d.oq = 0.66;
      d.tilt = 0.62;
      d.air = 1;
      return d;
    },
    friend = () => friendly(extra[1]);
  /** The nearest few say something back, the nearest first. Whoever was talking stops to do it. */
  const greet = (n: number, all = false) => {
    let k = 0;
    for (const s of slots) {
      if (s.thing || k >= n || (s.on && s.what !== "talk" && s.what !== "hum"))
        continue;
      const way = 1.4 * pow(1.55, k); // metres. They hear about it at the speed the lights go up
      if (!s.on) {
        seat(s, false);
        person(s.v, z);
        s.d = min(way, 5.5);
        s.side = (k & 1 ? -1 : 1) * rr(0.2, 1);
        s.fade = 1;
      }
      s.what = "hi";
      if (all) {
        s.own = 0.65;
        let hz = ownNote(rr(0.2, 1.3)).z;
        hz = 110 * pow(2, hz);
        while (hz > s.v.f0 * 1.75) hz /= 2;
        while (hz < s.v.f0 * 0.87) hz *= 2;
        s.v.to = 12 * log2(hz / s.v.f0);
      }
      s.v.air = 0.8;
      s.v.brief = rnd() < 0.5;
      say(
        s.v,
        all ? "greet" : "hi",
        all
          ? 0.35 + outTo(way) + rnd() * 0.4
          : 0.9 * pow(way / 9, 0.55) + rnd() * 0.35,
      );
      k++;
    }
  };
  const seatThing = (s: any, moved: boolean) => {
    const what = DECK[card++ % DECK.length];
    if (what === "door") {
      doorSlam(rr(-0.8, 0.8));
      return;
    }
    if (what === "dog") {
      dog(0.3);
      return;
    }
    if (
      what === "kid" ||
      what === "hum" ||
      what === "snore" ||
      what === "sneeze"
    ) {
      const q = slots.find((o) => !o.thing && (!o.on || abs(o.u) > 0.94));
      if (!q) {
        card--;
        return;
      }
      seat(q, moved);
      q.what = what;
      person(q.v, z, what === "kid" ? 0.1 : rr(0.3, 1));
      q.d = rr(1.1, 1.9);
      q.life = what === "kid" ? 0.8 : 0.62;
      q.own = what === "snore" ? 1.6 : 1.35;
      if (q.u > 0.6) q.u = 0.75 * (v < 0 ? -1 : 1);
      say(q.v, what === "kid" ? "laugh" : what, what === "sneeze" ? 0.1 : 0);
      return;
    }
    seat(s, moved);
    s.what = what;
    s.d = rr(1.3, 3);
    s.x = { a: 0, b: 0, c: 0, p: 0, q: 0, e: 0, n: 0 };
    if (what === "radio") {
      s.life = 0.42;
      s.m = station++ % 3;
      s.own = 0.95;
      s.x = { step: floor(rnd() * 4) * 8, t: 0, v: [], h: 0, l: 0, l2: 0 };
      if (moved) s.d = rr(1.4, 2);
    }
    if (what === "crickets" || what === "kettle" || what === "tap")
      s.life = 0.6;
  };
  const doorSlam = (p: number) => {
    later(0, () => thud(0.12, p, 96));
    later(0.03, () => plate(0.02, p, 0.4));
    later(0.05, () => thud(0.05, p, 140));
  };
  const dog = (g: number, once = false) => {
    const d = extra[1];
    if (!d.done) return;
    person(d, 0);
    say(d, once ? "woof" : "bark");
    xr2 = far(g, rr(-0.7, 0.7), 1500, 0.9);
  };

  /* ── a radio, three stations, all of them in tune with everyone ───────────── */
  const N = (deg: number, o = 0) =>
    220 *
    pow(2, o + floor(deg / 5)) *
    [1, 1.2, 4 / 3, 1.5, 1.8][((deg % 5) + 5) % 5];
  const RAD: any[] = [
    {
      bpm: 176,
      bar: 6,
      lead: [
        5, 0, 7, 0, 6, 5, 3, 0, 5, 0, 0, 0, 4, 0, 6, 0, 5, 4, 2, 0, 3, 0, 0, 0,
      ],
      bass: [
        0, 5, 5, 0, 5, 5, 3, 6, 6, 3, 6, 6, 1, 6, 6, 1, 6, 6, 0, 5, 5, 0, 5, 5,
      ],
      drum: "x.........................",
      fm: 1.2,
      dec: 0.32,
    }, // a waltz on a squeezebox
    {
      bpm: 236,
      bar: 8,
      lead: [
        0, 0, 7, 0, 0, 7, 0, 5, 0, 0, 6, 0, 0, 6, 0, 8, 0, 0, 5, 0, 0, 5, 0, 3,
        0, 0, 6, 0, 0, 7, 0, 5,
      ],
      bass: [
        0, 9, 0, 0, 9, 0, 0, 0, 3, 9, 3, 3, 9, 3, 3, 3, 1, 9, 1, 1, 9, 1, 1, 1,
        4, 9, 4, 4, 9, 4, 4, 4,
      ],
      drum: "x.s.x.s.",
      fm: 2.2,
      dec: 0.16,
    }, // four on the floor, two rooms away
    {
      bpm: 260,
      bar: 12,
      lead: [
        5, 7, 8, 7, 5, 8, 7, 5, 8, 10, 8, 7, 5, 6, 8, 6, 5, 8, 6, 5, 8, 9, 8, 6,
      ],
      bass: [
        0, 9, 9, 0, 9, 9, 3, 9, 9, 3, 9, 9, 1, 9, 9, 1, 9, 9, 4, 9, 9, 4, 9, 9,
      ],
      drum: "h.hh.h.h.hh.",
      fm: 0.35,
      dec: 0.4,
    }, // two guitars going round
  ];
  const radio = (s: any, out: Float32Array) => {
    const x = s.x,
      R = RAD[s.m];
    x.t -= DT;
    if (x.t <= 0) {
      x.t += 60 / R.bpm;
      const i = x.step++ % R.lead.length,
        L = R.lead[i],
        B = R.bass[i],
        d = R.drum[i % R.bar];
      if (L) x.v.push({ f: N(L, 0), p: 0, e: 0.5, d: R.dec * 1.6, m: R.fm });
      if (L && s.m === 0)
        x.v.push({ f: N(L, 0) * 1.006, p: 0, e: 0.4, d: 0.5, m: 1.4 });
      if (B < 9)
        x.v.push({
          f: N(B, B > 4 ? 0 : -1),
          p: 0,
          e: 0.6,
          d: B > 4 ? 0.12 : 0.3,
          m: 0.5,
        });
      if (d === "x") x.v.push({ f: 120, p: 0, e: 0.9, d: 0.1, m: 0 });
      if (d === "s" || d === "h") x.n = d === "s" ? 0.5 : 0.2;
      while (x.v.length > 9) x.v.shift();
    }
    out.fill(0);
    for (const o of x.v) {
      const w = o.f / fs,
        k = pow(0.001, 1 / (o.d * 3 * fs));
      let p = o.p,
        e = o.e;
      for (let i = 0; i < BL; i++) {
        p += w;
        out[i] +=
          e * SN[((p + o.m * e * 0.318 * SN[(p * 8192) & 4095]) * 4096) & 4095];
        e *= k;
      }
      o.p = p % 1;
      o.e = e;
    }
    x.v = x.v.filter((o: any) => o.e > 0.004);
    let h = x.h,
      l = x.l,
      l2 = x.l2,
      n = x.n || 0;
    const kh = 1 - exp((-TAU * 380) / fs),
      kl = 1 - exp((-TAU * 2600) / fs);
    for (let i = 0; i < BL; i++) {
      const y = out[i] + (n > 0.001 ? n * (rnd() * 2 - 1) : 0);
      n *= 0.9985;
      h += kh * (y - h);
      const u = y - h;
      l += kl * ((u * 1.6) / (1 + abs(u)) - l);
      l2 += kl * (l - l2);
      out[i] = l2 * 0.5;
    }
    x.h = h;
    x.l = l;
    x.l2 = l2;
    x.n = n;
  };
  /** Water, a pan, a kettle, crickets. */
  const drops = Array.from({ length: 12 }, () => ({
    p: 0,
    w: 0,
    e: 0,
    k: 0.999,
    r: 1,
  }));
  const thing = (s: any, out: Float32Array) => {
    const x = s.x,
      w = s.what;
    s.t += DT;
    if (w === "radio") return radio(s, out);
    out.fill(0);
    if (w === "plates") {
      x.a -= DT;
      if (x.a <= 0) {
        x.a = rnd() < 0.45 ? rr(0.05, 0.13) : rr(0.2, 0.6);
        plate(rr(0.03, 0.12) * s.gm, s.side * 0.9, 0.12);
      }
      return;
    }
    if (w === "tap") {
      if (rnd() < 0.3) {
        const d = drops[x.n++ % 12],
          f0 = 500 * pow(6, rnd());
        d.p = 0;
        d.w = f0 / fs;
        d.e = 0.3 * pow(900 / (f0 + 400), 0.6);
        const t = 0.004 + 9 / f0;
        d.k = exp(-1 / (t * fs));
        d.r = 1 + (0.18 * rnd()) / (t * fs);
      }
      for (const d of drops)
        if (d.e > 1e-4) {
          let { p, w: q, e } = d;
          for (let i = 0; i < BL; i++) {
            p += q;
            q *= d.r;
            e *= d.k;
            out[i] += e * SN[(p * 4096) & 4095];
          }
          d.p = p % 1;
          d.w = q;
          d.e = e;
        }
      let a = x.a,
        b = x.b;
      for (let i = 0; i < BL; i++) {
        const n = rnd() * 2 - 1;
        a += 0.55 * (n - a);
        b += 0.2 * (a - b);
        out[i] += (a - b) * 0.13;
      }
      x.a = a;
      x.b = b;
      return;
    }
    if (w === "pan") {
      let a = x.a,
        b = x.b,
        e = x.e;
      for (let i = 0; i < BL; i++) {
        if (rnd() < 0.0035) e = min(1.6, e + rr(0.2, 1));
        e *= 0.985;
        const n = rnd() * 2 - 1;
        a += 0.6 * (n - a);
        b += 0.3 * (a - b);
        out[i] = (a - b) * (0.12 + 0.6 * e) * 0.5;
      }
      x.a = a;
      x.b = b;
      x.e = e;
      return;
    }
    if (w === "crickets") {
      if (rnd() < DT / 3.2) x.n = rnd() < 0.2 ? 0 : rr(0.35, 1);
      x.a += ((x.n || 0) - x.a) * 0.004;
      const some = x.a; // they go quiet for a bit, for reasons of their own
      for (let c = 0; c < 2; c++) {
        const T = c ? 0.47 : 0.41,
          q = (s.t + c * 0.2) % T,
          n = c ? 3 : 4,
          i0 = q / 0.03,
          g = i0 < n ? sin(PI * (i0 % 1)) : 0,
          hz = c ? 4720 : 4310;
        let p = c ? x.q : x.p,
          e = c ? x.c : x.b;
        for (let i = 0; i < BL; i++) {
          p += hz / fs;
          e += 0.02 * (g - e);
          out[i] += 0.1 * some * e * SN[(p * 4096) & 4095];
        }
        if (c) {
          x.q = p % 1;
          x.c = e;
        } else {
          x.p = p % 1;
          x.b = e;
        }
      }
      return;
    }
    // the kettle: it hisses, it climbs, and just before it is anybody's problem it whistles
    const up = clamp(s.t / 1.3),
      wh = ease(0.55, 1, up),
      f0 = 900 + 1500 * up;
    let a = x.a,
      b = x.b,
      p = x.p;
    const r = 0.985,
      bb = 2 * r * cos((TAU * f0) / fs);
    for (let i = 0; i < BL; i++) {
      const n = rnd() * 2 - 1,
        y = n * 0.03 * (0.4 + up) + bb * a - r * r * b;
      b = a;
      a = y;
      p += (f0 * (1 + 0.004 * sin(s.t * 40))) / fs;
      out[i] =
        y * 0.6 +
        wh * 0.1 * (SN[(p * 4096) & 4095] + 0.4 * SN[(p * 5108) & 4095]);
    }
    x.a = a;
    x.b = b;
    x.p = p % 1000;
  };

  /* ── putting it together ──────────────────────────────────────────────────── */
  const TAIL = 24,
    L = F(BL + TAIL),
    R = F(BL + TAIL),
    rmL = F(BL + TAIL),
    rmR = F(BL + TAIL),
    hL = F(BL),
    hR = F(BL),
    bL = F(BL),
    bR = F(BL),
    one = F(BL);
  const mix = D.mix || [1, 1, 1, 1, 1, 1, 1, 1, 1],
    lev = new Float64Array(9),
    acc = new Float64Array(9),
    pow9 = (i: number, x: number) => {
      acc[i] += x;
    };
  const put = (
    o: any,
    buf: Float32Array,
    part: number,
    amp: number,
    fc: number,
    roomS: number,
    hallS: number,
  ) => {
    // two ears: level, a fraction of a millisecond, and the head in the way of the far one
    const s = o.side,
      near = amp * (0.72 + 0.28 * abs(s)) * mix[part],
      far = amp * (0.72 - 0.42 * abs(s)) * mix[part],
      itd = o.itd || 0,
      k = 1 - exp((-TAU * fc) / fs),
      ks = 1 - exp((-TAU * (6500 - 4300 * abs(s))) / fs);
    const A = s < 0 ? L : R,
      B = s < 0 ? R : L,
      RA = s < 0 ? rmL : rmR,
      RB = s < 0 ? rmR : rmL;
    let g = o.gl,
      h = o.gr,
      lp = o.lp,
      sh = o.sh || 0,
      e = 0;
    const dg = (near - g) / BL,
      dh = (far - h) / BL;
    for (let i = 0; i < BL; i++) {
      lp += k * (buf[i] - lp);
      sh += ks * (lp - sh);
      const a = lp * g,
        b = sh * h;
      A[i] += a;
      B[i + itd] += b;
      RA[i] += (a * 0.8 + b * 0.2) * roomS;
      RB[i] += (b * 0.8 + a * 0.2) * roomS;
      hL[i] += a * hallS;
      hR[i] += b * hallS;
      e += a * a;
      g += dg;
      h += dh;
    }
    o.gl = near;
    o.gr = far;
    o.lp = lp;
    o.sh = sh;
    pow9(part, e / BL);
    o.m2 = sqrt(e / BL);
  };
  let turn = 0,
    crowdLow = 0,
    crowdDist = 1,
    nz = 7,
    gust = 0.5,
    gustT = 0.5,
    beat = 0;
  const whistles: any[] = [],
    ohs: any[] = [];

  const passing = () => {
    if (gPassed) return;
    gPassed = true;
    gT = 0;
    const late = gBreath ? 0 : OHAT;
    if (!gBreath) breathe(late);
    go("duck", 1, 0.5);
    const g = extra[0];
    W = g;
    g.q.length = 0;
    g.qi = 0;
    g.left = 0;
    g.done = false;
    seg(0.35, V.O, 1, 0, 0.03, 0, 5000, 2500, 0.06);
    seg(0.9, V.o, 0.9, 0, 0.03, 0, 5000, 2500, 0.2);
    seg(1.2, V.u, 0.5, 0, 0.03, 0, 5000, 2500, 0.5);
    seg(0.6, V.u, 0, 0, 0, 0, 5000, 2500, 0.3);
    thud(0.1, 0.2, 98);
  };
  const breathe = (skip = 0) => {
    [0.86, 0.96, 1.07, 1.22].forEach((rate, i) => {
      const p = [-0.8, 0.45, -0.3, 0.85][i];
      ohs.push({
        p: skip * fs,
        r: rate,
        w: i * 0.022,
        l: pan(p)[0],
        r2: pan(p)[1],
      });
    });
  };
  const ownNote = (at: number) => {
    let k = notes[0];
    for (const o of notes) if (abs(o.z - at) < abs(k.z - at)) k = o;
    return k;
  };

  let cold = false;
  const events: Record<string, (a: number) => void> = {
    /** the guess is made, and it stops. All of it, at once */
    still() {
      moveOn();
      go("on", 0, 0.005);
    },
    /** and then one hit, as low as a room goes, and nobody is having an evening any more */
    snap() {
      moveOn();
      wake();
      quiet();
      cold = true;
      mode = "";
      mine = NaN;
      out = false;
      ring.length = 0;
      for (const k of notes) k.et = 0;
      go("fill", 0, 0.05);
      go("open", 0, 0.05);
      go("cab", 0, 0.05);
      go("held", 0.5, 0.05);
      go("hush", 1, 0.05);
      go("duck", 1, 0.05);
      go("blood", 0.8, 0.8);
      S.on[0] = 1;
      go("on", 1, 0.004);
      struck(41, 2.6, 0.62, 0.7, 0.7, 0.7);
      struck(61.5, 1.5, 0.3, 0.7, 0.7, 0.6);
      struck(123, 0.35, 0.2, 0.7, 0.7, 0.5);
      struck(437, 0.09, 0.12, 0.7, 0.7, 0.6);
      struck(1310, 0.04, 0.08, 0.7, 0.7, 0.8);
    },
    /** from the start again */
    begin() {
      cold = false;
    },
    guess(at) {
      moveOn();
      wake();
      mode = "";
      out = false;
      mine = NaN;
      met.length = 0;
      go("hush", 1, 0.5);
      go("fill", 0, 0.5); // a ride starts here, the first or the fifth
      gz = at;
      gPassed = at <= z && moving > 0.2;
      gBreath = false;
      gT = 9;
      const g = extra[0],
        hz = foldHz(at);
      person(g, 1, 0.5);
      g.f0 = hz;
      g.s = 1.12;
      say(g, "ask");
      xr1 = { side: 0.12, lp: 0, itd: 3, gl: 0, gr: 0, sh: 0, own: 1 };
      bell(hz * 2, 0.05, 1.6);
      tick(0.11, 0.8);
    },
    pass() {
      passing();
    },
    arrive() {
      moveOn();
      wake();
      mode = "";
      mine = tz;
      out = false;
      go("fill", 0, 0.5);
      go("held", 0.1, 0.12);
      go("hush", 0.03, 0.09);
      go("duck", 0.4, 0.15);
      go("cab", 1, 0.2);
      thud(0.2, 0, 74);
      next(0.07, () => struck(1320 / 8, 0.12, 0.05, 0.7, 0.7, 0.3));
      next(0.16, () => thud(0.055, 0, 88));
      const k = ownNote(tz),
        hz = 110 * pow(2, k.z),
        b = hz * pow(2, round(log2(700 / hz)));
      next(0.72, () => {
        bell(b, 0.072);
        k.et = 1;
      });
      next(2.4, () => {
        k.et = 0;
      });
      next(1.05, () => {
        go("open", 1, 0.45);
        go("held", 1, 1.1);
        go("duck", 1, 0.9);
      });
      next(1.2, () => {
        go("cab", 0, 0.55);
        go("hush", 1, 1.5);
        out = true;
      });
    },
    down() {
      const lo = notes.filter((k) => k.z <= z + 0.05);
      lo.forEach((k, i) => {
        const t = (2.3 * i) / lo.length;
        next(t, () => {
          k.et = 1;
        });
        next(t + 1.5, () => {
          k.et = 0;
        });
      });
      next(1.5, () => {
        const d = extra[1];
        if (!d.done) return;
        person(d, 1, rr(0.1, 0.6));
        say(d, "call");
        xr2 = far(0.2, -0.35, 1900, 1.3);
      });
      next(3.3, () => {
        const d = extra[1];
        if (!d.done) return;
        person(d, 1, 0.12);
        say(d, "laugh");
        xr2 = far(0.12, 0.45, 1700, 1.2);
      });
    },
    on() {
      moveOn();
      wake();
      mode = "";
      out = false;
      go("fill", 0, 0.8);
      go("hush", 1, 1.2);
      go("open", 0, 0.5);
      go("cab", 0.2, 0.8);
      leaving = 1;
    },
    name(at) {
      const hz = 110 * pow(2, at),
        quick = abs(v) > 0.08;
      if (!quick && z < 8) tick(0.05, 0.75);
      if (met.indexOf(at) < 0) met.push(at);
      if (hz < 15500 || hz < SR * 0.42) {
        const p2 = rr(-0.5, 0.5);
        whistles.push({
          hz,
          p: 0,
          t: 0,
          a: dB((quick ? -33 : -37) - 5 * max(0, log2(hz / 3500))),
          len: quick ? 0.4 : 1.0,
          p2,
          by: quick ? 1 : 0,
          slow: 3,
        });
        if (quick) speck(now, at - 1, dB(-41), 1.5, p2, 0.8, 0.03); // the same name an octave down
      }
      if (hz > 15500 && hz < 45000)
        later(quick ? 0.02 : rr(0.35, 0.5), () =>
          dog(quick ? 0.05 : 0.07, quick),
        ); // you can't. she can
    },
    end() {
      moveOn();
      dead = true;
      zEnd = tz;
      mode = "";
      out = false;
      go("wind", 0, 0.5);
      go("blood", 1, 1.4);
      next(5, () => {
        go("home", 1, 1.6);
        say(friend(), "home");
        xr2 = far(0.12, -0.1, 1500, 1.1);
      });
      next(5.4, () => go("blood", 0.35, 2));
    },
    fall() {
      // letting go. A long breath in, and from here everything is where it was on the way up, coming the other way
      moveOn();
      dead = false;
      mode = "fall";
      out = false;
      still = 0;
      go("open", 0, 0.3);
      go("cab", 0, 0.3);
      go("hush", 0.85, 0.3);
      go("fill", 1, 0.5);
      go("home", 1, 0.6);
      go("blood", 0.9, 0.7);
      go("wind", 0, 0.14);
      say(me, "in", 0.08);
      xme = far(1.5, 0, 9000, 0);
      next(1.3, () => {
        const d = extra[1];
        if (!d.done && d.what === "home") return;
        say(friend(), "home");
        xr2 = far(0.12, -0.1, 1500, 1.1);
      });
    },
    land() {
      // somebody lifts their light to you, and says hi. After that it's your turn, and there's no hurry
      if (mode === "fall") touch();
      moveOn();
      wake();
      quiet();
      go("open", 0, 2);
      go("cab", 0, 0.5);
      mode = "grass";
      asked = 1;
      const t = max(0.03, 1.15 - (now - down0));
      saidAt = now + t;
      aside = 5.2;
      later(0.5, chirp);
      next(t, () => {
        say(friend(), "hello");
        xr2 = far(0.42, 0.14, 9500, 0.1, 0.35);
      });
      next(t + 2.4, () => {
        go("hush", 0.16, 2.5);
        go("duck", 0.45, 2.5);
        go("held", 0.6, 2);
      }); // some of the evening comes back. They don't look away
    },
    hold(on) {
      const u = ups[ups.length - 1],
        up = !!u && u.off > 1e8;
      if (!on) {
        if (up) u.off = now;
        if (up && u.all)
          next(max(6.5, saidBack + 10 - now), () => {
            go("hush", 0.6, 3);
            go("duck", 0.85, 3);
            go("held", 0.9, 3);
          });
        return;
      }
      if (up) return;
      if (asked) return everybody();
      // as many as are near. Three dollars is a stadium, fifty-one kilometres is one other light
      const h = pow(10, z);
      ups.push({
        on: now,
        off: 1e9,
        h,
        per: max(1, h / 25),
        size: dead ? 0 : min(1, pow(heard / 1150, 0.3)),
        back: 0.35,
        cut: 1e9,
      });
      if (ups.length > 4) ups.shift();
      if (now - chimed > 0.45) lamp(z, 0.036);
      if (now - greeted > 2.6 && !dead) {
        greeted = now;
        const n = min(6, round(heard * 0.7));
        greet(n);
        if (!n && (1 - f) * total > 0.4)
          next(1, () =>
            whistles.push({
              hz: 110 * pow(2, ownNote(z).z),
              p: 0,
              t: 0,
              a: dB(-43),
              len: 0.4,
              p2: 0.4,
            }),
          ); // up here it's one person, a long way off, whistling back
      }
    },
    mute(m) {
      go("on", m ? 0 : 1, m ? 0.05 : 0.18);
    },
  };
  const chirp = () => {
    const s = slots[10];
    if (s.on && s.what === "crickets") return;
    seat(s, false);
    s.what = "crickets";
    s.d = 3.2;
    s.x = { a: 0, b: 0, c: 0, p: 0, q: 0, e: 0, n: 0.8 };
  };
  /** The grass. No thunk and no doors: the breath goes out, and the ones near you stop talking to look. */
  const touch = () => {
    moveOn();
    wake();
    mode = "grass";
    out = false;
    down0 = now;
    z = tz;
    f = tf;
    lastTick = -1;
    card = station = 0; // the evening starts over
    go("open", 0, 0.3);
    go("cab", 0, 0.3);
    go("wind", 0, 0.25);
    go("fill", 0, 1.1);
    quiet();
    say(me, "out");
    xme = far(0.9, 0, 6000, 0);
    later(0.35, chirp);
    next(4, dawdle); // nobody said hi. The evening goes on anyway
  };
  /** Seconds until somebody that many metres off across the grass has seen it, and until somebody that high up has: the lights' own rule. */
  const outTo = (m: number) => 0.1 + 0.46 * pow(m / 3, 0.6),
    upTo = (m: number) => 0.1 + 0.5 * log2(1 + m / 2.5);
  /** One of them, `wait` seconds from now. */
  const someone = (
    wait: number,
    g: number,
    side: number,
    air: number,
    b = floor(rnd() * 16),
  ) => {
    const [l, r] = pan(side);
    flock.push({
      b,
      at: now + wait,
      p: 0,
      r: rr(0.994, 1.006),
      l: l * g,
      q: r * g,
      air,
    });
  };
  /**
   * You said hi back, and everybody says it back to you. Yours first, then whoever was waiting for it, then the
   * ones beside you, and from there it runs outwards and up, everyone in their own words, each of them quiet.
   */
  const everybody = () => {
    const again = asked === 2;
    asked = 2;
    ups.push({
      on: now,
      off: 1e9,
      h: 0,
      per: 1,
      size: 1,
      back: 1,
      all: true,
      cut: 1e9,
    });
    if (ups.length > 4) ups.shift();
    const own = ownNote(mine === mine ? mine : -1);
    if (now - chimed > 0.45) lamp(own.z, 0.06);
    own.et = 1;
    next(2.6, () => {
      own.et = 0;
    }); // the note they were given when they arrived
    if (again && now - saidBack < 7) return; // tap it as often as you like. They've said it
    saidBack = now;
    go("hush", 0.05, 0.5);
    go("duck", 0.2, 0.5);
    go("held", 0.3, 0.5);
    next(max(0.22, 1.5 - (now - saidAt)), () => {
      say(friend(), "glad");
      xr2 = far(0.5, 0.14, 9000, 0.16, 0.35);
    });
    greet(6, true);
    // as many each second all the way out, because there are more of them the further you go, and each is smaller
    for (let k = 0; k < 200; k++) {
      const x = (k + rnd()) / 200,
        t = 0.62 + 4.9 * x,
        m = 3 * pow((t - 0.1) / 0.46, 1 / 0.6);
      someone(
        t + rnd() * 0.45,
        0.058 * pow(4 / (m + 1), 0.22) * rr(0.55, 1.3),
        rr(-1, 1),
        m < 9 ? 0 : m < 40 ? 1 : 2,
      );
    }
    for (let k = 0; k < 110; k++) {
      const x = (k + rnd()) / 110,
        t = 1 + 5.2 * x,
        m = 2.5 * (pow(2, (t - 0.1) / 0.5) - 1);
      someone(
        t + rnd() * 0.45,
        0.052 * pow(4 / (m + 4), 0.14) * rr(0.55, 1.3),
        rr(-0.7, 0.7),
        m < 10 ? 0 : m < 80 ? 1 : 2,
      );
    }
    for (let k = 0; k < 90; k++) {
      const m = 34065 * pow(rnd() + 1e-4, -0.59);
      speck(
        now + 0.2 + upTo(m) + rnd() * 1.6,
        log10(m),
        dB(-49),
        rr(0.5, 1.1),
        rr(-0.9, 0.9),
        0.9,
      );
    } // the last ten thousand, very high up
    someone(11.4, 0.05, 0.55, 0, 1); // and one small one, late
    next(12, () => {
      go("hush", 0.26, 4);
      go("duck", 0.5, 4);
      go("held", 0.6, 4);
    });
  };
  const quiet = () => {
      go("hush", 0.05, 0.16);
      go("duck", 0.13, 0.22);
      go("held", 0.2, 0.3);
    },
    dawdle = () => {
      go("hush", 1, 2);
      go("duck", 1, 2);
      go("held", 1, 2);
    };
  /** your own light going up: your own note, small */
  const lamp = (at: number, amp: number) => {
    chimed = now;
    const hz = 110 * pow(2, ownNote(at).z);
    bell(hz * pow(2, round(log2(620 / hz))), amp, 1.1);
  };
  /** Somebody goes by the other way. */
  const again = (at: number) => {
    const hz = 110 * pow(2, at);
    if (hz < 15500)
      whistles.push({
        hz,
        p: 0,
        t: 0,
        a: dB(-38 - 5 * max(0, log2(hz / 3500))),
        len: 0.12,
        p2: rr(-0.6, 0.6),
        by: 1,
      });
    else if (hz < 45000 && me.done) {
      person(me, 0);
      say(me, "bark", 0.05);
      xme = far(0.06, rr(-0.6, 0.6), 1500, 0.9);
    }
  };
  /** How long until a height answers a light at another: the same rule the lights in the picture go by, on past 400 m by powers. */
  const until = (u: any, h: number) => {
    const d = abs(h - u.h) / u.per;
    return (
      0.1 +
      0.9 * pow(min(d, 400) * 0.0667 + 0.02, 0.55) +
      (d > 400 ? 0.35 * log10(d / 400) : 0)
    );
  };
  const foldHz = (at: number) => {
    let h = 110 * pow(2, ownNote(at).z);
    while (h > 460) h /= 2;
    while (h < 160) h *= 2;
    return h;
  };

  /* The loops that run for every sample, each one small, with nothing but locals inside. */
  const listen = (
    T: Float32Array,
    pos: number,
    rate: number,
    le: number,
    re: number,
    a: number,
    da: number,
    l: number,
    r: number,
    oL: Float32Array,
    oR: Float32Array,
  ) => {
    for (let i = 0; i < BL; i++) {
      const q = pos | 0,
        f = pos - q,
        x = T[q + le],
        y = T[q + re];
      oL[i] += (x + (T[q + le + 1] - x) * f) * a * l;
      oR[i] += (y + (T[q + re + 1] - y) * f) * a * r;
      pos += rate;
      a += da;
    }
    return pos;
  };
  const E = F(4); // energy, handed back
  const hum = (
    T: Float32Array,
    p: number,
    inc: number,
    a: number,
    da: number,
    ho: number,
  ) => {
    let e = 0;
    for (let i = 0; i < BL; i++) {
      const q = p | 0,
        f = p - q,
        q2 = (q + 23171) & 65535,
        x0 = T[q],
        y0 = T[q2],
        x = (x0 + (T[q + 1] - x0) * f) * a,
        y = (y0 + (T[q2 + 1] - y0) * f) * a;
      L[i] += x * 0.7;
      R[i] += y * 0.7;
      hL[i] += x * ho;
      hR[i] += y * ho;
      e += x * x;
      p += inc;
      if (p >= PN) p -= PN;
      a += da;
    }
    E[0] = e;
    return p;
  };
  const lay = (
    x: Float32Array,
    y: Float32Array,
    st: Float64Array,
    k: number,
    poles: number,
    dry: number,
    rm: number,
    hall: number,
  ) => {
    let a = st[0],
      b = st[1],
      c = st[2],
      d = st[3],
      e = 0;
    for (let i = 0; i < BL; i++) {
      a += k * (x[i] - a);
      b += k * (y[i] - b);
      let u = a,
        v = b;
      if (poles > 1) {
        c += k * (a - c);
        d += k * (b - d);
        u = c;
        v = d;
      }
      L[i] += u * dry;
      R[i] += v * dry;
      rmL[i] += u * rm;
      rmR[i] += v * rm;
      hL[i] += u * hall;
      hR[i] += v * hall;
      e += u * u;
    }
    st[0] = a;
    st[1] = b;
    st[2] = c;
    st[3] = d;
    return e;
  };
  const chime = (m: any, mx: number) => {
    const { b: B, c: C } = m,
      l = m.l * mx,
      r = m.r * mx,
      hall = m.hall,
      ro = m.room;
    let a = m.y1,
      b = m.y2,
      e = 0;
    for (let i = 0; i < BL; i++) {
      const y = B * a + C * b;
      b = a;
      a = y;
      const u = y * l,
        v = y * r;
      L[i] += u;
      R[i] += v;
      hL[i] += u * hall;
      hR[i] += v * hall;
      rmL[i] += u * ro;
      rmR[i] += v * ro;
      e += y * y;
    }
    m.y1 = a;
    m.y2 = b;
    m.left--;
    return e;
  };
  const n1 = F(BL),
    n2 = F(BL),
    ws = new Float64Array(6),
    bs = new Float64Array(4);
  const hiss = () => {
    let s = nz;
    for (let i = 0; i < BL; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      n1[i] = s * 4.656612873e-10;
      s = (Math.imul(s, 1664525) + 1013904223) | 0;
      n2[i] = s * 4.656612873e-10;
    }
    nz = s;
  };
  const blow = (w: number, b1: number, b2: number, k1: number, k2: number) => {
    let a = ws[0],
      b = ws[1],
      c = ws[2],
      d = ws[3],
      h = ws[4],
      g = ws[5],
      e = 0;
    for (let i = 0; i < BL; i++) {
      a += k1 * (n1[i] - a);
      b += k2 * (a - b);
      c += k1 * (n2[i] - c);
      d += k2 * (c - d);
      const o = (n1[i] + n2[i]) * 0.0035 + b1 * h - b2 * g;
      g = h;
      h = o;
      const x = b * w * 2.9,
        y = o * w * 0.32;
      L[i] += x + y * 0.8;
      R[i] += d * w * 2.9 + y;
      e += x * x;
    }
    ws[0] = a;
    ws[1] = b;
    ws[2] = c;
    ws[3] = d;
    ws[4] = h;
    ws[5] = g;
    return e;
  };
  const pulse = (g: number, lub: number, dub: number, flow: number) => {
    let p = bs[0],
      a = bs[1],
      b = bs[2],
      c = bs[3],
      e = 0;
    const dp = (46 + 8 * lub) / fs,
      th = 0.055 * lub + 0.034 * dub,
      fl = 0.12 * flow + 0.012;
    for (let i = 0; i < BL; i++) {
      p += dp;
      a += 0.075 * (n1[i] - a);
      b += 0.03 * (a - b);
      const u = a - b,
        x =
          (SN[(p * 4096) & 4095] * th +
            (c += 0.12 * (u - c)) * fl * 1.5 +
            n2[i] * 0.0002) *
          g;
      L[i] += x;
      R[i] += x * 0.9 + u * flow * g * 0.02;
      e += x * x;
    }
    bs[0] = p % 1;
    bs[1] = a;
    bs[2] = b;
    bs[3] = c;
    return e;
  };
  const cs = new Float64Array(4),
    fsx = new Float64Array(4),
    dcs = new Float64Array(2);
  const finish = (wd: number) => {
    const mi = 0.5 * (1 + wd),
      si = 0.5 * (1 - wd);
    let x = dcs[0],
      y = dcs[1];
    for (let i = 0; i < BL; i++) {
      const a = L[i] * mi + R[i] * si,
        b = R[i] * mi + L[i] * si;
      x += 0.004 * (a - x);
      y += 0.004 * (b - y);
      bL[i] = a - x;
      bR[i] = b - y;
    }
    dcs[0] = x;
    dcs[1] = y;
  };

  let hush = 1,
    duck = 1,
    cab = 0,
    AIR = 1,
    down = 0,
    open = 0;
  /* people and things going past */
  const passers = () => {
    const W1 = 0.03 + 0.6 * abs(v),
      du = (v / W1) * DT;
    wait -= DT;
    for (let n = 0; n < slots.length; n++) {
      const s = slots[n];
      const many =
        leaving && (z > 3.3 || S.whole[1])
          ? 0
          : s.thing
            ? clamp(heard / 40) * 4
            : heard < 1
              ? min(1, heard * 5)
              : heard * 1.15; // in the quiet one voice carries further
      if (!s.on) {
        s.rest -= DT;
        if (s.rest > 0) continue;
        s.rest = s.thing ? rr(0.15, 0.5) : rr(0.02, 0.2);
        const i = s.thing ? s.i - 10 : s.i;
        if ((hush < 0.2 && !s.thing) || (s.thing && (wait > 0 || hush < 0.7))) {
          s.rest = 0.12;
          continue;
        }
        if (rnd() > many - i) {
          s.rest = mode === "fall" ? 0.2 : rr(0.9, 1.7);
          continue;
        }
        if (s.thing) {
          wait = moving > 0.3 ? 0.28 : 0.7;
          seatThing(s, moving > 0.3);
        } else seatVoice(s, moving > 0.3);
        if (!s.on) continue;
      }
      s.u -= du * s.life;
      s.t += s.thing ? 0 : DT;
      const gone =
        abs(s.u) > 1.02 ||
        (s.thing &&
          moving < 0.2 &&
          s.t >
            (s.what === "kettle"
              ? 3
              : s.what === "crickets" && asked
                ? 1e9
                : 7)) ||
        (!s.thing && s.i > many + 0.5 && s.what !== "hi");
      if (gone) s.fade -= DT * (abs(s.u) > 1 ? 40 : 2.5);
      else s.fade = min(1, s.fade + DT * (moving > 0.3 ? 9 : 2));
      if (s.fade <= 0) {
        s.on = false;
        if (s.v) {
          s.v.done = true;
          s.v.q.length = 0;
          s.v.qi = 0;
          s.v.av = s.v.ah = s.v.af = 0;
          s.v.y.fill(0);
          s.v.left = 0;
        }
        continue;
      }
      const w = 1 - min(1, s.u * s.u),
        y = 7 * s.u,
        r = sqrt(s.d * s.d + y * y),
        g =
          ((w * w * s.fade * s.own * 1.5) / (0.45 + r)) *
          (s.what === "hi"
            ? max(hush, 0.95)
            : s.what === "crickets"
              ? max(hush, 0.45)
              : hush * (1 - 0.4 * S.glow[0])) *
          AIR *
          (1 - 0.45 * down),
        dop = 1 + (0.05 * moving * y * sgn(v)) / r;
      const fc = clamp(
        (s.u < 0 ? 8000 + 5200 * s.u : 8000 + 1500 * s.u) * (1 - 0.35 * cab),
        1200,
        9800,
      );
      if (s.thing) {
        s.gm = g;
        thing(s, one);
        if (s.what !== "plates")
          put(s, one, 1, g * 0.72, fc, s.what === "radio" ? 0.9 : 0.4, 0.05);
        else s.m2 = g * 0.05;
      } else {
        s.v.dop = dop;
        if (s.v.done) {
          if (s.what === "talk" || s.what === "hum") {
            if (moving < 0.2 && rnd() < 0.3) {
              s.u = 1.01 * (rnd() < 0.5 ? 1 : -1);
              s.fade = 0;
              s.on = false;
              s.rest = rr(0.2, 1.5);
              continue;
            }
            say(
              s.v,
              s.what === "hum"
                ? "hum"
                : rnd() < 0.1
                  ? "laugh"
                  : rnd() < 0.12
                    ? "mhm"
                    : "talk",
              rr(0.15, 0.7),
            );
          } else if (s.v.what === "snore") say(s.v, "snore");
          else if (s.what === "kid" && rnd() < 0.5) say(s.v, "laugh", 0.2);
          else {
            s.what = "talk";
            say(s.v, "talk", 0.4);
          }
        }
        if (speakInto(s.v, one))
          put(s, one, 0, g * 0.55, fc, 0.4, 0.05 + 0.1 * ease(1, 2.5, z));
        else {
          s.gl = s.gr = 0;
          s.m2 = 0;
        }
      }
    }
  };
  /* the guess, holding its note where you left it */
  const theGuess = () => {
    if (xr1 && gz === gz) {
      const g = extra[0];
      const dz = gz - z,
        tt = abs(v) > 0.01 ? dz / v : 99;
      if (!gPassed) {
        if (g.done) say(g, "ask");
        else if (
          g.what === "ask" &&
          g.qi >= g.q.length - 1 &&
          !g.done &&
          moving > 0.2
        ) {
          W = g;
          g.q.length = 0;
          g.qi = 0;
          seg(3, V.m, 0.7, 0, 0.015);
          g.what = "hold";
          g.left = 0;
        }
        if (!gBreath && moving > 0.3 && tt > 0 && tt < OHAT + 0.03) {
          gBreath = true;
          breathe(max(0, OHAT - tt));
          go("duck", 0.42, 0.12);
        }
        if (dz * sgn(v) <= 0 && moving > 0.15) passing();
      } else gT += DT;
      const t = gPassed ? gT : clamp(tt, 0, 9),
        close =
          moving > 0.15
            ? 1 / (1 + pow(t / 0.42, 1.6))
            : 0.16 * exp(-abs(dz) * 5);
      xr1.fresh = xr1.fresh === undefined ? 1.6 : xr1.fresh - DT;
      const amp =
        max(
          gPassed ? exp(-gT / 1.1) * 0.75 : 0.34 * close,
          xr1.fresh > 0 ? 0.3 : 0,
          gPassed ? 0 : 0,
        ) *
        AIR *
        (gPassed ? 1 : 1) *
        (0.3 + 0.7 * hush);
      g.dop = pow(
        2,
        (moving > 0.05 || gPassed
          ? gPassed
            ? -2.6 * clamp(gT / 0.16) - 1.2 * clamp(gT / 2)
            : 2.4 * (t / (t + 0.12)) * moving
          : 0) / 12,
      );
      if (speakInto(g, one))
        put(
          xr1,
          one,
          8,
          amp * 0.5,
          gPassed ? max(900, 7000 * exp(-gT * 1.4)) : 7500,
          0.3,
          gPassed ? 0.25 + 0.4 * clamp(gT) : 0.2,
        );
    }
    if (xr2 && !(extra[1].done && extra[1].av < 1e-3)) {
      const o = xr2;
      o.gl ??= 0;
      o.gr ??= 0;
      if (speakInto(extra[1], one))
        put(
          o,
          one,
          8,
          o.g *
            1.3 *
            (mode === "fall" && extra[1].what === "home"
              ? 1 + 2.2 * ease(9, 4.5, z)
              : 1),
          o.fc,
          o.room || 0,
          o.hall,
        );
    }
    if (!(me.done && me.ah + me.av < 1e-3) && speakInto(me, one))
      put(xme, one, 8, xme.g, xme.fc, 0.1, xme.hall);
    for (const o of ohs) {
      let p = o.p,
        e = 0;
      const g = 0.25 * mix[8];
      if (o.w > 0) {
        o.w -= DT;
        continue;
      }
      for (let i = 0; i < BL; i++) {
        const q = p | 0;
        if (q >= OH) break;
        const x = (oh[q] + (oh[q + 1] - oh[q]) * (p - q)) * g;
        L[i] += x * o.l;
        R[i] += x * o.r2;
        hL[i] += x * o.l * 0.4;
        hR[i] += x * o.r2 * 0.4;
        e += x * x;
        p += o.r;
      }
      o.p = p;
      pow9(8, e / BL);
    }
    while (ohs.length && ohs[0].p >= OH) ohs.shift();
  };
  /* the crowd, one listener at a time */
  const crowd = () => {
    const gb = S.bed[0] * hush * duck * AIR * (1 - 0.5 * down) * mix[2],
      gt = S.thou[0] * hush * duck * AIR * (1 - 0.5 * down) * mix[2],
      gf = S.far[0] * (0.35 + 0.65 * duck) * S.held[0] * mix[3];
    const flT = one;
    flT.fill(0);
    const fR = tmp;
    fR.fill(0);
    for (let j = 0; j < taps.length; j++) {
      const t = taps[j];
      if (++t.life >= t.len) settle(t);
      const p = t.life / t.len,
        win = min(1, p * 9, (1 - p) * 9),
        here = t.far ? 1 : t.tape === 3 ? 1 : clamp((heard - j * 6 - 4) / 6);
      t.on += (here - t.on) * 0.02;
      const g =
          (t.far
            ? gf * 0.76
            : t.tape === 3
              ? gt * 0.64
              : (gb * 0.42) / sqrt(clamp(heard / 112, 0.15))) *
          win *
          t.own *
          t.on,
        g0 = t.g;
      t.g = g;
      if (g < 1e-5 && g0 < 1e-5) {
        t.pos += t.rate * BL;
        continue;
      }
      const w2 = t.far ? 40 : abs(t.itd),
        left = t.itd > 0;
      t.pos = listen(
        tapes[t.tape],
        t.pos,
        t.rate,
        left ? w2 : 0,
        left ? 0 : w2,
        g0,
        (g - g0) / BL,
        t.l,
        t.r,
        t.far ? flT : bL,
        t.far ? fR : bR,
      );
    }
    pow9(
      2,
      lay(
        bL,
        bR,
        cs,
        1 - exp((-TAU * (9500 - 5600 * cab)) / fs),
        1,
        1,
        0.22,
        0.05 + 0.14 * ease(0.8, 2.3, z),
      ) / BL,
    );
    pow9(
      3,
      (2.2 *
        lay(flT, fR, fsx, 1 - exp((-TAU * S.fc[0]) / fs), 2, 0.9, 0, 0.5)) /
        BL,
    );
  };
  /*
   * Above the last figure one light is one person, and there are ten thousand of them. Every one you go past is one note,
   * their own, tuned like everybody's. Two thousand in a quarter of a second is a single sound. Then there are fewer.
   */
  let above = NaN,
    above1 = NaN,
    due1 = 0,
    rate = 0,
    veil = 0;
  const vs = new Float64Array(4);
  const tuned = (at: number) => {
    const o = floor(at + 1e-9),
      k = [0, log2(1.2), log2(4 / 3), log2(1.5), log2(1.8), 1];
    let b = 0;
    for (let i = 1; i < 6; i++)
      if (abs(at - o - k[i]) < abs(at - o - k[b])) b = i;
    return o + k[b];
  };
  const people = () => {
    if (above !== above) above = above1;
    const was = above;
    above += (above1 - above) * 0.13;
    if (abs(above1 - above) < 1e-4) above = above1;
    let n =
      was < 10050 && above < 10050 && mode !== "grass" ? abs(was - above) : 0;
    if (n > 60) {
      n = 0;
      above = above1;
    } // that was a cut, nobody flew past anybody
    rate += (n / DT - rate) * (n / DT > rate ? 0.12 : 0.035);
    due1 += n;
    let left = 5;
    const a = dB(-30) * pow(max(1, rate), -0.1),
      len = clamp(5 / (rate + 0.01), 0.1, 1.15),
      wide = 0.05 + 0.2 * ease(30, 2000, rate); // in the thick of it you hear some way ahead and behind
    for (; due1 >= 1 && left > 0 && specks.length < 130; left--) {
      due1--;
      const at = tuned(z + rr(-wide, wide)) + rr(-0.004, 0.004),
        side = (rnd() < 0.5 ? -1 : 1) * rr(0.25, 1),
        t = now + rnd() * 0.02,
        k = a * rr(0.7, 1.3),
        l = len * rr(0.8, 1.3),
        over = at > 5.6 ? 2 : 1;
      speck(
        t,
        at,
        k * min(1, pow(2, 5.3 - at)),
        l,
        side,
        0.8,
        0.02 * sgn(v),
        5,
      );
      speck(t, at - over, k * 0.5, l * 1.15, side, 0.8, 0.02 * sgn(v), 5); // and the same an octave or two down, for whoever can't hear that high any more
    }
    if (due1 > 40) due1 = 40; // the rest of them are the shimmer behind
    const to = due1 > 30 ? dB(-41) * pow(rate / 2000, 0.3) : 0;
    veil += (to - veil) * 0.02;
    if (veil > 1e-5) {
      const f1 = min(110 * pow(2, z), fs * 0.4),
        r1 = exp((-PI * f1 * 0.22) / fs),
        B = 2 * r1 * cos((TAU * f1) / fs),
        C = -r1 * r1,
        g = veil * (1 - r1) * 2.2 * mix[5];
      let p = vs[0],
        q = vs[1],
        u = vs[2],
        w = vs[3],
        e = 0;
      for (let i = 0; i < BL; i++) {
        const a1 = n1[i] + B * p + C * q,
          b1 = n2[i] + B * u + C * w;
        q = p;
        p = a1;
        w = u;
        u = b1;
        L[i] += a1 * g;
        R[i] += b1 * g;
        e += a1 * a1 * g * g;
      }
      vs[0] = p;
      vs[1] = q;
      vs[2] = u;
      vs[3] = w;
      pow9(5, e / BL);
    }
  };
  /*
   * The moon is 384,400 km up, and at a dollar a metre that is 42.2 kHz: an E, the note from home, eight octaves above it and
   * right to the tenth of a hertz in a thousand. Ten octaves down it is something you feel. It comes up out of nothing, goes through you and is gone
   */
  const moonPh = new Float64Array(2),
    MASS = [
      [1, 1],
      [2, 0.75],
      [3, 0.36],
      [4, 0.42],
      [6, 0.2],
      [8, 0.24],
      [12, 0.1],
      [16, 0.07],
    ];
  let mass = 0; // only the overtones that are an E or a B, and enough of them that a phone has something to play
  const moon = () => {
    const d = (pow(10, z) - 384.4e6) / 1.737e6,
      g0 = mass,
      want = dB(-17.5) * mix[8] * max(0, 1.14 / (1 + d * d) - 0.14),
      g1 = (mass += (want - mass) * (want > mass ? 0.07 : 0.009));
    if (g1 < 1e-5 && g0 < 1e-5) return;
    const w =
        (41.25 *
          (1 - 0.012 * sgn(v) * min(1, abs(v) * 90) * Math.atan(d * 1.4))) /
        fs,
      dg = (g1 - g0) / BL;
    let p = moonPh[0],
      q = moonPh[1],
      g = max(0, g0),
      e = 0;
    for (let i = 0; i < BL; i++) {
      p += w;
      q += w * 1.0016;
      g = max(0, g + dg);
      let x = 0,
        y = 0;
      for (const [h, a] of MASS) {
        x += a * SN[(p * h * 4096) & 4095];
        y += a * SN[(q * h * 4096) & 4095];
      }
      L[i] += (x + 0.25 * y) * g;
      R[i] += (x * 0.25 + y) * g;
      e += x * x * g * g;
    }
    moonPh[0] = p % 1;
    moonPh[1] = q % 1;
    pow9(8, e / BL);
  };
  /* everybody's hi, through three depths of air */
  const airs = [0, 1, 2].map(() => ({
    l: F(BL),
    r: F(BL),
    st: new Float64Array(4),
    n: 0,
  }));
  const flocking = () => {
    for (let i = flock.length - 1; i >= 0; i--) {
      const o = flock[i];
      if (o.at > now) continue;
      const A = airs[o.air];
      if (!A.n) {
        A.l.fill(0);
        A.r.fill(0);
      }
      A.n = 40;
      o.p = listen(HIS[o.b], o.p, o.r, 0, 0, 1, 0, o.l, o.q, A.l, A.r);
      if (o.p > HIS[o.b].length - 64 - BL * 1.1) flock.splice(i, 1);
    }
    airs.forEach((A, i) => {
      if (A.n <= 0) return;
      pow9(
        8,
        lay(
          A.l,
          A.r,
          A.st,
          1 - exp((-TAU * [8500, 4200, 2300][i]) / fs),
          i ? 2 : 1,
          [1, 0.85, 0.7][i] * mix[8],
          [0.3, 0.2, 0.05][i] * mix[8],
          [0.12, 0.4, 0.8][i] * mix[8],
        ) / BL,
      );
      if (--A.n) {
        A.l.fill(0);
        A.r.fill(0);
      }
    });
  };
  /* the hundreds of them behind those. Each register comes in when the lights get up to it, saying hi; the words run together, and under them all of them are on their own note, breathing. Somebody is always still saying it: when it was only the note that stayed, it turned into an organ */
  const mt = [0, 1].map(() => new Float64Array(4)),
    ml = F(BL),
    mr = F(BL);
  let massOn = false;
  const masses = () => {
    if (!massOn && !(asked === 2 && ups.length)) return;
    massOn = false;
    const said = now - saidBack;
    for (let part = 0; part < 2; part++) {
      ml.fill(0);
      mr.fill(0);
      for (let b = 0; b < 5; b++) {
        const o = folks[part][b],
          w = [0.5, 0.75, 1.4, 2.2, 3.3][b];
        let to = 0;
        for (const u of ups)
          if (u.all) {
            const k = now - u.on,
              gone = now - max(u.off, u.on + 2.2),
              on = part
                ? ease(w + 1.4, w + 5, k) *
                  (0.62 +
                    0.62 *
                      pow(
                        0.5 - 0.5 * cos((k - 1.42 - 0.3 * (w - 0.32)) * 1.65),
                        2,
                      )) *
                  (0.6 + 0.4 * ease(4, 8, k)) *
                  (1 - 0.4 * ease(9.6, 14.5, k))
                : ease(w, w + 3.2, said) *
                  (1 - 0.45 * ease(6, 11, said)) *
                  ease(0, 0.6, k);
            to = max(
              to,
              on *
                (1 - ease(0, part ? 6 : 2.4, gone - w * 0.5)) *
                (1 - ease(0, 1.8, now - u.cut)),
            ); // put it down and up again and they don't stop
          }
        to *=
          [0.8, 1, 0.95, 0.75, 0.5][b] * dB(part ? -28.5 : -27) * o.n * mix[8];
        const g0 = o.g,
          dg = ((to - g0) * 0.03) / BL;
        o.g += dg * BL;
        if (o.g < 1e-6 && to === 0) {
          o.g = 0;
          continue;
        }
        massOn = true;
        const N = o.T.length,
          T = o.T;
        let q = (turn * BL + b * 9600) % N,
          y = (q + (N >> 1)) % N,
          g = g0;
        const l = 0.97 - 0.02 * b,
          r = sqrt(1 - l * l); // each ear mostly has its own people
        for (let i = 0; i < BL; i++) {
          g += dg;
          const x1 = T[q + i] * g,
            x2 = T[y + i] * g;
          ml[i] += x1 * l + x2 * r;
          mr[i] += x2 * l + x1 * r;
        }
      }
      pow9(
        8,
        lay(
          ml,
          mr,
          mt[part],
          1 - exp((-TAU * (part ? 5200 : 6500)) / fs),
          1,
          0.85,
          0.12,
          0.3,
        ) / BL,
      );
    }
  };
  const speck = (
    at: number,
    z: number,
    a: number,
    len: number,
    side: number,
    hall: number,
    by = 0,
    part = 8,
  ) => {
    const hz = 110 * pow(2, z),
      [l, r] = pan(side);
    if (hz < fs * 0.47)
      specks.push({ at, hz, p: 0, a, len, l, r, hall, e: 0, by, part });
  };
  const twinkle = () => {
    for (let j = specks.length - 1; j >= 0; j--) {
      const o = specks[j],
        t = now - o.at;
      if (t < 0) continue;
      let e = 0;
      const to = o.a * mix[o.part] * min(1, t / 0.012) * exp((-4 * t) / o.len),
        dg = (to - o.e) / BL,
        w = (o.hz * (1 - o.by * ease(0, o.len, t))) / fs;
      let p = o.p,
        g = o.e;
      for (let i = 0; i < BL; i++) {
        p += w;
        g += dg;
        const x = SN[(p * 4096) & 4095] * g;
        L[i] += x * o.l;
        R[i] += x * o.r;
        hL[i] += x * o.l * o.hall;
        hR[i] += x * o.r * o.hall;
        e += x * x;
      }
      o.p = p % 1;
      o.e = to;
      pow9(o.part, e / BL);
      if (t > o.len * 1.8) specks.splice(j, 1);
    }
  };
  /* The one thing in here that no single person is singing: the note at the bottom, an A or a C, five partials, so that a
     phone can tell which it is. Nobody changes what they're humming, but over the C the note from home is a different note */
  const under = new Float64Array(2),
    turns = new Float64Array(4),
    PART = [1, 0.6, 0.42, 0.26, 0.2];
  const root = () => {
    let e = 0;
    for (let n = 0; n < 2; n++) {
      const g0 = under[n],
        g1 =
          g0 + ((n ? dawn : deep) * dB(n ? -27.5 : -30) * mix[4] - g0) * 0.012,
        dg = (g1 - g0) / BL,
        w = (n ? 66 : 55) / fs;
      under[n] = g1;
      if (g1 + g0 < 1e-5) continue;
      let p = turns[n * 2],
        q = turns[n * 2 + 1],
        g = g0;
      for (let i = 0; i < BL; i++) {
        p += w * 1.0011;
        q += w * 0.9989;
        g += dg;
        let x = 0,
          y = 0;
        for (let h = 0; h < 5; h++) {
          x += PART[h] * SN[(p * (h + 1) * 4096) & 4095];
          y += PART[h] * SN[(q * (h + 1) * 4096) & 4095];
        }
        L[i] += x * g;
        R[i] += y * g;
        hL[i] += x * g * 0.12;
        hR[i] += y * g * 0.12;
        e += x * x * g * g;
      }
      turns[n * 2] = p % 1;
      turns[n * 2 + 1] = q % 1;
    }
    return e;
  };
  /* everyone's note */
  const LEAN = dB(-9);
  let deep = 0,
    dawn = 0; // what's under them when they all answer: an A, and when the last ones have joined in, a C
  const everyone = () => {
    const part = turn & 7; // where each note is going is worked out every eighth block, and walked to
    if (part === 0) {
      let P = 0;
      const fill = S.fill[0],
        whole = S.whole[0];
      while (ups.length && now - ups[0].off > 12) ups.shift();
      deep = dawn = 0;
      for (const u of ups)
        if (u.all) {
          const k = now - u.on,
            on =
              (1 - ease(5.5, 9, now - max(u.off, u.on + 2.2))) *
              (1 - ease(0, 1.8, now - u.cut));
          deep = max(deep, on * ease(0.4, 3, k) * (1 - ease(7, 8.6, k)));
          dawn = max(dawn, on * ease(6.8, 8.8, k));
        }
      for (let i = 0; i < notes.length; i++) {
        const o = notes[i];
        o.bn -= 8 * DT;
        if (o.bn <= 0) {
          o.bn = rr(1.2, 3.6);
          o.bt = rr(0.45, 1);
        }
        o.br += (o.bt - o.br) * 0.031;
        o.ex += (o.et - o.ex) * (o.et > o.ex ? 0.092 : 0.0175);
        const d = z - o.z,
          q = d / 0.12,
          close = exp(-q * q);
        o.want =
          o.w * exp(d > 0 ? -0.76 * d : 1.43 * d) * (0.55 + 1.4 * close) * o.br;
        // falling in, a note is there from when you pass whoever hums it: the top one first, and all of them by the grass
        if (fill > 0.01) {
          o.want +=
            (o.w *
              o.br *
              (ease(0.05, -0.03, d) * (exp(0.12 * min(0, d)) + 0.6 * close) +
                0.002) -
              o.want) *
            fill;
          if (mode === "fall" && d <= 0 && o.d > 0) o.ex = max(o.ex, 0.8);
        }
        if (whole > 0.01) o.want += (o.w * (0.6 + 0.4 * o.br) - o.want) * whole;
        o.d = d;
        P += o.want * o.want;
        let a = 0,
          al = 0;
        for (const u of ups) {
          if (u.all) {
            // each comes in when their light does, a little forward, and then they all breathe: one breath in 3.8 seconds, running outwards from you
            const w = upTo(pow(10, o.z)) + 0.22,
              k = now - u.on - w;
            if (k <= 0) continue; // the ear wants one breath where the eye likes to see it run, so it only leans that way
            al = max(
              al,
              ease(0, 0.7, k) *
                (0.6 +
                  0.55 * exp(-0.8 * k) +
                  0.62 *
                    ease(1.2, 3, k) *
                    pow(
                      0.5 -
                        0.5 *
                          cos((now - u.on - 1.42 - 0.3 * (w - 0.32)) * 1.65),
                      3,
                    )) *
                (0.4 + 1.25 * ease(1.5, 7.8, now - u.on)) *
                (1 - 0.3 * ease(3.5, 7.5, now - u.on)) *
                (1 - 0.52 * ease(9.6, 14.5, now - u.on)) *
                (1 - ease(0, 1.8, now - max(u.off, u.on + 2.2) - w)) *
                (1 - ease(0, 1.8, now - u.cut)) *
                (i < 19 ? LEAN : 0.45),
            );
            continue; // (cut: leave, and it stays behind. LEAN: the notes are only there to keep the people in tune)
          }
          const w = until(u, pow(10, o.z)),
            k = now - u.on - w;
          if (k > 0)
            a = max(
              a,
              u.size *
                ease(0, 0.35, k) *
                (1 + 0.9 * exp(-1.8 * k)) *
                /* each one steps forward, then joins in */ (1 -
                  ease(0, u.back < 1 ? 1 : 1.8, now - u.off - w * u.back)),
            );
        }
        o.up += (a - o.up) * 0.25;
        o.al += (al - o.al) * 0.25;
      }
      const cg =
        S.chord[0] *
        pow(P + 1e-9, -0.32) *
        (0.3 + 0.7 * duck) *
        max(AIR, 0.004, 0.4 * fill * ease(5, 4.3, z)) *
        (1 - fill * (0.68 - 1.2 * ease(3.6, 0.2, z))) *
        S.held[0] *
        mix[4] *
        (1 + 2.2 * whole);
      for (let i = 0; i < notes.length; i++) {
        const o = notes[i];
        o.to =
          o.want * cg +
          o.ex * dB(-38) * mix[4] * (0.25 + 0.75 * o.w) * max(AIR, 0.1) +
          o.up * dB(-35.5) * mix[4] * (0.42 + 0.58 * o.w) * max(AIR, 0.12) +
          o.al * dB(-30) * mix[4] * (0.4 + 0.6 * o.w + 0.3 * ease(12, 24, i)) +
          (o === homeNote ? S.home[0] * dB(-41) * mix[4] : 0);
      }
    }
    let ec = 0;
    for (let j = 0; j < notes.length; j++) {
      const o = notes[j],
        g = o.g + (o.to - o.g) / (8 - part);
      const g0 = o.g;
      o.g = g;
      if (g < 1.5e-4 && g0 < 1.5e-4) continue;
      o.p = hum(pads[o.r], o.p, o.inc, g0, (g - g0) / BL, 0.18 + 0.2 * open);
      ec += E[0];
    }
    if (deep + dawn + under[0] + under[1] > 1e-4) ec += root();
    pow9(4, ec / BL);
  };
  /* the wind, and your own blood */
  const weather = () => {
    const wg = S.wind[0] * dB(-9.5) * mix[6];
    if (rnd() < DT / 0.7) gustT = rr(0.25, 1);
    gust += (gustT - gust) * 0.004;
    const w = wg * (0.35 + 0.75 * gust),
      whf = 260 + 420 * gust + 120 * ease(2, 4, z) + 420 * roar,
      hr = 0.992,
      hb1 = 2 * hr * cos((TAU * whf) / fs);
    hiss();
    beat +=
      DT *
      (mode === "fall" ? 1.06 + 0.5 * min(1, abs(v)) : 1.06 - 0.12 * S.home[0]);
    if (beat >= 1) beat -= 1;
    const lub = beat < 0.5 ? pow(sin(PI * min(1, beat / 0.13)), 2) : 0,
      dub = beat > 0.3 ? pow(sin(PI * clamp((beat - 0.3) / 0.11)), 2) : 0,
      flow = pow(max(0, sin(PI * clamp((beat - 0.04) / 0.42))), 1.5),
      bg = S.blood[0] * mix[7];
    if (wg > 1e-5)
      pow9(
        6,
        blow(w, hb1, hr * hr, 0.017 + 0.06 * roar, 0.13 + 0.12 * roar) / BL,
      );
    if (bg > 1e-5) pow9(7, pulse(bg, lub, dub, flow) / BL);
  };

  const block = () => {
    now += DT;
    if (jobs.length) {
      const due = jobs.filter((j) => j[0] <= now);
      if (due.length) {
        jobs = jobs.filter((j) => j[0] > now);
        due.forEach((j) => j[1]());
      }
    }
    // falling, the picture may drop a few frames or be skipped. The ear still goes past everything in between
    let k1 = 0.13;
    const gap = tz - z,
      zp = z;
    if (mode === "fall") {
      const most = max(6, 8 * abs(gap)) * DT;
      if (abs(gap) * k1 > most) {
        k1 = most / abs(gap);
        tv = min(tv, -1.5);
      }
    }
    z += gap * k1;
    v += (tv - v) * 0.06;
    look += (tl - look) * 0.03;
    heard += (th - heard) * min(0.05, k1);
    f += (tf - f) * k1;
    moving += (ease(0.004, 0.06, abs(v)) - moving) * 0.03;
    // the ratchet: every whole percent of everyone
    const pc = floor(f * 100);
    if (lastTick < 0) lastTick = pc;
    if (pc !== lastTick) {
      if (abs(pc - lastTick) < 4 && !dead && mode !== "grass")
        tick(
          (pc % 10 === 0 ? 0.13 : 0.085) *
            (1 - (mode === "fall" ? 0.5 : 0.25) * moving),
          (pc % 10 === 0 ? 0.76 : 1) * (mode === "fall" ? 0.7 + 0.3 * f : 1),
        );
      lastTick = pc;
    }

    // what's going on
    if (dead && max(z, tz) < zEnd - 0.04) {
      wake();
      page++;
      go("hush", 1, 0.5);
    } // down from the top again, whichever way they went
    if (mode === "fall") {
      for (const m of met) if (zp > m && z <= m) again(m);
      if (zp > mine && z <= mine) {
        const k = ownNote(mine),
          hz = 110 * pow(2, k.z);
        bell(hz * pow(2, round(log2(700 / hz))), 0.05, 1.8);
      } // your own bell, without stopping
      S.blood[1] = 0.9 * ease(4.2, 5.1, z);
      S.home[1] = z > 4 ? 1 + 3 * ease(9.1, 4.6, z) : 4 * ease(1.2, 4, z);
      if (z < -0.65 || (z < 0 && moving < 0.05 && (still += DT) > 1)) touch(); // the last hand's breadth, or stopped a little over it
    } else if (mode === "grass" && moving > 0.3 && z > -0.4) {
      mode = "";
      asked = 0;
    }
    if (moving > 0.5) flew = true;
    if (mode === "" && !dead && (turn & 7) === 0) {
      if (
        !out &&
        flew &&
        moving < 0.05 &&
        abs(z - mine) < 0.02 &&
        now - since > 2.6
      ) {
        out = true;
        go("hush", 1, 1.5);
      } // back at your own height
      if (out) {
        S.hush[1] = 1 - 0.76 * ease(0.35, 0.8, f);
        if (moving < 0.05 && S.open[1] < 0.5) {
          go("open", 1, 0.6);
          go("cab", 0, 0.7);
        }
      }
    }
    if (asked === 1) {
      // they're still looking at you. The note they ended on hangs there, as quiet as a note gets, and you can hear them breathe
      S.home[1] =
        now - saidAt < 0.9 ? 0 : 0.75 + 0.3 * sin((now - saidAt) * 1.1);
      aside -= DT;
      if (aside < 0 && extra[1].done) {
        say(friend(), "rest");
        xr2 = far(0.42, 0.14, 9000, 0.02, 0.25);
        aside = rr(4.6, 7);
      }
      // and a long way off somebody's evening is going on: a plate, a door, a dog
      if ((stir -= DT) < 0) {
        stir = rr(7, 14);
        const side = rr(-0.9, 0.9),
          r = rnd();
        if (r < 0.55)
          for (let k = 0; k < 1 + r * 5; k++)
            later(k * rr(0.12, 0.3), () => plate(rr(0.0025, 0.005), side, 0.9));
        else if (r < 0.8) later(0, () => thud(0.02, side, 120));
        else dog(0.035, r < 0.9);
      }
    } else if (asked) S.home[1] = 0;
    S.sing[1] = 0;
    for (const u of ups)
      if (u.all && now < max(u.off, u.on + 2.2) + 6 && now < u.cut)
        S.sing[1] = 1;
    // there are eight billion of them. For as long as your light is up somebody, somewhere, has only just seen it
    if (S.sing[1] && asked === 2 && now - saidBack > 5 && (late -= DT) < 0) {
      late = rr(0.15, 0.7);
      someone(0, rr(0.045, 0.09), rr(-1, 1), rnd() < 0.3 ? 1 : 2);
    }
    // and every time the lights breathe in, some of them are heard doing it
    if (asked === 2 && ups.length) {
      const u = ups[ups.length - 1],
        n = floor((now - u.on - 1.1) * 0.2626);
      if (u.all && u.off > now && n !== breath && n >= 0) {
        for (let k = 0; k < (n ? 20 : 9); k++) {
          const near = rnd();
          someone(
            rnd() * 0.8,
            0.21 * (0.45 + 0.55 * near),
            rr(-1, 1),
            near > 0.8 ? 0 : near > 0.35 ? 1 : 2,
            16 + floor(rnd() * 12),
          );
        }
      }
      breath = n;
    }
    S.whole[1] =
      leaving && now - since > 2 && abs(v) < 0.12 && z > 1.8 && z < 4.3 ? 1 : 0; // far enough off to see all of it, and holding still: nobody is near, and everybody is one sound
    S.glow[1] = 0;
    for (const u of ups)
      if (now < u.off + 0.2) S.glow[1] = max(S.glow[1], u.size);

    // what the numbers say each thing should be
    const km = pow(10, z),
      air = clamp(sqrt(exp(-km / 8500)), 0.006, 1),
      up = clamp(look);
    down = clamp(-look);
    open = S.open[0];
    if ((++turn & 7) === 1) {
      let low = 0,
        dist = 0;
      for (let i = 0; i < notes.length; i++) {
        const o = notes[i],
          dz = z - o.z;
        const p =
          D.notes[i].figures *
          exp(-1.957 * abs(dz)) *
          (dz > 0.04 ? 1 : dz < -0.04 ? 0.3 : 0);
        low += p;
        dist += p * abs(dz);
      }
      crowdLow = sqrt(low / 4e5);
      crowdDist = dist / (low || 1);
    }
    const low = crowdLow,
      dist = crowdDist;
    const bed = dB(-16) * min(1, sqrt(heard / 112)),
      thou =
        heard > 60
          ? dB(-14.5 + 4.5 * log10(heard / 156)) * ease(60, 400, heard)
          : 0;
    S.air[1] = air;
    S.bed[1] = bed;
    S.thou[1] = thou;
    S.far[1] =
      dB(-18) *
      low *
      (1 + 0.9 * down - 0.4 * up) *
      (0.6 + 0.85 * open) *
      max(air, down * 0.05);
    S.fc[1] = clamp(
      500 + 1500 * exp(-dist * 1.3) + 900 * down + 500 * open,
      300,
      3500,
    );
    S.chord[1] = dB(-33.5) * (1 + 0.1 * open + 0.3 * down);
    roar =
      (v < 0 ? 1 : 0.35) *
      exp(-pow((z - 4) / (z > 4 ? 0.5 : 0.7), 2)) *
      min(1, abs(v) * 1.4);
    if (!dead) {
      S.wind[1] =
        air *
          ease(1.1, 3.9, z) *
          (0.35 + 0.65 * min(1, abs(v) * 2.2)) *
          (1 - 0.35 * S.cab[0]) *
          (1 + 0.3 * up) +
        0.8 * roar +
        (v < 0 ? 0.5 : 0.22) *
          min(1, abs(v) * 1.4) *
          ease(4.2, 3.2, z) *
          ease(-1, 0.7, z);
    }
    S.rt[1] =
      1.3 +
      (mode === "fall" || mode === "grass" ? 2.2 : 3.4) * ease(0.2, 2.2, z) +
      1.0 * open +
      2.2 * S.sing[0];
    S.width[1] = 1 - 0.45 * S.cab[0];
    for (let i = 0; i < SL.length; i++) {
      const s = SL[i];
      s[0] += (s[1] - s[0]) * s[2];
    }
    if (
      !dead &&
      mode === "" &&
      moving > 0.5 &&
      (open > 0.3 || S.cab[1] < 0.3)
    ) {
      go("open", 0, 0.5);
      go("cab", 0.4, 0.9);
    }
    hush = S.hush[0] * (cold ? 0.13 : 1);
    duck = S.duck[0] * (1 - 0.5 * S.glow[0]) * (cold ? 0.4 : 1);
    cab = S.cab[0];
    AIR = S.air[0];
    L.copyWithin(0, BL);
    R.copyWithin(0, BL);
    rmL.copyWithin(0, BL);
    rmR.copyWithin(0, BL);
    L.fill(0, TAIL);
    R.fill(0, TAIL);
    rmL.fill(0, TAIL);
    rmR.fill(0, TAIL);
    hL.fill(0);
    hR.fill(0);
    bL.fill(0);
    bR.fill(0);

    passers();
    theGuess();
    crowd();
    everyone();
    weather();
    if (flock.length || airs[0].n + airs[1].n + airs[2].n > 0) flocking();
    people();
    if (specks.length) twinkle();
    moon();
    if (got < 5 * (MANY[0] + MANY[1])) gather();
    masses();

    /* plates and bells */
    let er = 0;
    for (let i = 0; i < ring.length; i++) er += chime(ring[i], mix[8]);
    for (let i = ring.length - 1; i >= 0; i--)
      if (ring[i].left <= 0) ring.splice(i, 1);
    if (er) pow9(8, er / BL);

    for (let i = 0; i < 9; i++) {
      lev[i] += (acc[i] - lev[i]) * 0.05;
      acc[i] = 0;
    }

    tune(small, 0.46, 0.5);
    tune(shaft, S.rt[0], 0.42 - 0.1 * ease(0.5, 2, z));
    wash(small, rmL, rmR, L, R, 0.8 * (0.4 + 0.6 * hush));
    wash(shaft, hL, hR, L, R, 1 * max(AIR, 0.12 + 0.5 * min(1, S.home[0])));
    // stand in a glass box and the sides come in; step out and they go
    finish(S.width[0]);
  };
  const sgn = (x: number) => (x < 0 ? -1 : 1);
  const homeNote = (() => {
    let c = 0,
      t = 0;
    D.notes.forEach((k) => (t += k.figures));
    for (let i = 0; i < notes.length; i++) {
      c += D.notes[i].figures;
      if (c > t / 2) return notes[i];
    }
    return notes[0];
  })();

  /* ── out: back up to full rate, and a limiter that sees it coming ─────────── */
  const Q = half ? 2 : 1,
    FB = BL * Q,
    TP = 8,
    uL = F(BL + 2 * TP),
    uR = F(BL + 2 * TP),
    HB = F(TP),
    SUB = 32,
    LA = 3,
    dly = SUB * LA,
    qL = F(FB + dly),
    qR = F(FB + dly),
    need: number[] = [1, 1, 1, 1, 1, 1, 1, 1];
  {
    let s = 0;
    for (let i = 0; i < TP; i++) {
      const x = i + 0.5,
        w = cos((PI * x) / (2 * TP + 1));
      HB[i] = (sin(PI * x) / (PI * x)) * w * w;
      s += 2 * HB[i];
    }
    for (let i = 0; i < TP; i++) HB[i] /= s;
  }
  const oL = F(FB),
    oR = F(FB);
  let used = FB,
    gNow = 1,
    on = 0;
  const CEIL = dB(-2.2);
  const blown = (w: any) =>
    w.a *
    mix[8] *
    (w.t < 0.16
      ? ease(0, 0.16, w.t)
      : w.t < w.len
        ? 1
        : exp(-(w.t - max(w.len, 0.16)) * (w.by && !w.slow ? 7 : 3.2)));
  const produce = () => {
    block();
    uL.copyWithin(0, BL);
    uR.copyWithin(0, BL);
    uL.set(bL, 2 * TP);
    uR.set(bR, 2 * TP);
    qL.copyWithin(0, FB);
    qR.copyWithin(0, FB);
    if (half)
      for (let i = 0; i < BL; i++) {
        const c = i + TP;
        let a = 0,
          b = 0;
        for (let k = 0; k < TP; k++) {
          a += HB[k] * (uL[c - k] + uL[c + k + 1]);
          b += HB[k] * (uR[c - k] + uR[c + k + 1]);
        }
        const o = dly + i * 2;
        qL[o] = uL[c];
        qR[o] = uR[c];
        qL[o + 1] = a;
        qR[o + 1] = b;
      }
    else
      for (let i = 0; i < BL; i++) {
        qL[dly + i] = uL[i + TP];
        qR[dly + i] = uR[i + TP];
      }
    for (let j = whistles.length - 1; j >= 0; j--) {
      const w = whistles[j],
        [l, r] = pan(w.p2),
        dp =
          (w.hz *
            (w.by
              ? 1.03 - 0.07 * ease(0, 0.4, w.t)
              : 1 + 0.0028 * sin(w.t * 34) * ease(0.2, 0.6, w.t))) /
          SR;
      let p = w.p,
        g = blown(w);
      w.t += FB / SR;
      const dg = (blown(w) - g) / FB;
      for (let i = 0; i < FB; i++) {
        p += dp;
        if (p >= 1) p -= 1;
        const q = p * 4096,
          n = q | 0,
          x = (SN[n] + (SN[(n + 1) & 4095] - SN[n]) * (q - n)) * g;
        g += dg;
        qL[dly + i] += x * l;
        qR[dly + i] += x * r;
      }
      w.p = p;
      if (w.t > w.len + (w.by && !w.slow ? 1 : 2.2)) whistles.splice(j, 1);
    }
    const o0 = on;
    on = S.on[0] * 1.0;
    const n = FB / SUB;
    for (let b = 0; b < n; b++) {
      let pk = 0;
      for (let i = b * SUB + dly; i < (b + 1) * SUB + dly; i++) {
        const g = o0 + ((on - o0) * (i - dly)) / FB;
        qL[i] *= g;
        qR[i] *= g;
        pk = max(pk, abs(qL[i]), abs(qR[i]));
      }
      need.push(pk > CEIL ? CEIL / pk : 1);
      need.shift();
      // the gain at a boundary is the least anything on either side of it will ask for
      const m = need.length,
        to = min(need[m - 1], need[m - 2], need[m - 3], need[m - 4]),
        g1 = min(to, gNow + 0.0025),
        dg = (g1 - gNow) / SUB;
      for (let i = 0; i < SUB; i++) {
        const g = gNow + dg * (i + 1),
          k = b * SUB + i;
        oL[k] = qL[k] * g;
        oR[k] = qR[k] * g;
      }
      gNow = g1;
    }
    used = 0;
  };

  return {
    /** Fill `n` samples of each ear. */
    process(a: Float32Array, b: Float32Array, n = a.length) {
      for (let i = 0; i < n;) {
        if (used >= FB) produce();
        const m = min(n - i, FB - used);
        for (let k = 0; k < m; k++) {
          a[i + k] = oL[used + k];
          b[i + k] = oR[used + k];
        }
        used += m;
        i += m;
      }
    },
    send(m: Msg) {
      const [kind, a, b, c, d, e] = m as [
        string,
        number,
        number,
        number,
        number,
        number,
      ];
      if (kind !== "at") {
        if (!(kind in events)) return;
        events[kind](a);
        return;
      }
      if (fresh || (mode !== "fall" && abs(a - tz) > 0.4)) {
        // a jump is a cut, not a ride
        z = a;
        f = e;
        lastTick = -1;
        heard = d / 8;
        fresh = false;
        above = NaN;
        above1 = (1 - e) * total * D.each;
        if (dead && a < zEnd - 0.04) {
          wake();
          page++;
          go("hush", 1, 0.3);
        }
        if (a < -1 && mode === "") {
          out = false;
          mine = NaN;
          go("hush", 1, 0.3);
          go("open", 0, 0.3);
          go("cab", 0, 0.3);
        } // back to the start
      }
      tz = a;
      tv = clamp(b, -3, 3);
      tl = c;
      th = d / 8;
      tf = e;
      above1 = (1 - e) * total * D.each;
    },
    meter(): Meter {
      return {
        parts: Array.from(lev, (x) => sqrt(x)),
        voices: slots
          .filter((s) => s.on)
          .map((s) => ({
            u: s.u,
            side: s.side,
            level: s.m2 || 0,
            what: s.what,
          })),
        notes: notes.map((o) => o.g),
        talking: heard,
      };
    },
    /** For the tests: one vowel, held, by somebody of a given size. */
    vowel(name: string, size: number, hz: number, sec: number) {
      const o = newVoice(),
        out = F(floor(sec / DT) * BL);
      o.s = size;
      o.f0 = hz;
      o.br = 0.01;
      W = o;
      o.done = false;
      o.left = 0;
      seg(sec, V[name], 1);
      for (let p = 0; p < out.length; p += BL) {
        speakInto(o, tmp);
        out.set(tmp, p);
      }
      return { out, fs, chart: V[name] as number[] };
    },
    /** For the tests: a clap in the big room, set to die in `rt` seconds, or in the small one. */
    clap(rt: number, sec: number) {
      const big = rt > 0,
        o = F(floor(sec / DT) * BL),
        a = F(BL),
        b = F(BL),
        l = F(BL),
        r = F(BL);
      a[0] = b[0] = 1;
      tune(shaft, rt || 1, 0.32);
      tune(small, 0.46, 0.5);
      for (let p = 0; p < o.length; p += BL) {
        l.fill(0);
        r.fill(0);
        wash(big ? shaft : small, a, b, l, r, 1);
        o.set(l, p);
        a[0] = b[0] = 0;
      }
      return { out: o, fs };
    },
    /** For listening closely: one person saying one thing, alone. */
    one(what: string, sec: number, who = -1, word = "") {
      const o = newVoice(),
        out = F(floor(sec / DT) * BL);
      if (who < 0) friendly(o);
      else person(o, 0.6, who);
      o.word = word;
      o.air = 0.8;
      say(o, what, 0.1);
      for (let p = 0; p < out.length; p += BL) {
        if (speakInto(o, tmp)) out.set(tmp, p);
      }
      return { out, fs };
    },
    /** For the tests: one person talking, one of the four rhythms. */
    talk(kind: number, sec: number) {
      const o = newVoice(),
        out = F(floor(sec / DT) * BL);
      person(o, 0.6);
      o.kind = kind;
      for (let p = 0; p < out.length; p += BL) {
        if (o.done) say(o, "talk", rr(0.15, 0.5));
        if (speakInto(o, tmp)) out.set(tmp, p);
      }
      return { out, fs };
    },
  };
}
/* eslint-enable */
