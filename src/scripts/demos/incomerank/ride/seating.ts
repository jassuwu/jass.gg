/**
 * Where everyone is. The planet is a ball 250 m from middle to grass, and figure
 * i of crowd.ts hangs exactly as many metres above it as it has dollars a day.
 * Nothing here touches that number. What is ours to choose is which bit of the
 * planet each one is over, and that is where the company comes from: people who
 * are next to each other on the curve (a table's width apart in height, because
 * the gap between them is a hundredth of a millimetre) get to share a table.
 * High up the gaps are too big for a table, and everybody is alone.
 *
 * Who they are isn't ours to choose. crowd.ts says which country figure i lives in, origins.ts what people there look like, and
 * whoever sits somewhere is somebody who could be the one sitting there. How they sit is drawn first, and knows neither.
 */
import {
  figureIncomes,
  figureCount,
  countryOf,
  below,
  whoIsAt,
  type WhoData,
} from "../lib/crowd";
import type { WorldData } from "../lib/types";
import { CHILD, armsOf, cold, type Figure } from "./cast";
import { ALONE, TOGETHER } from "./company";
import { regionOf, somebody, familiesOf, suits } from "./origins";
import { ACCENTS, WEAR } from "./wear";

export const R = 250,
  TEX_W = 1024;
/** what the seating is worked out from. It is handed over, so that a worker needn't carry a second copy of it */
export interface Facts {
  world: WorldData;
  who: WhoData;
  cast: Figure[];
}

/** where the sun went down; the way you are facing, a little off it; and the side that everybody past the crowd is on */
export const SUN: [number, number, number] = (() => {
  const v = [0.32, -0.11, 0.94],
    l = Math.hypot(...v);
  return v.map((q) => q / l) as [number, number, number];
})();
export const FACE = Math.atan2(SUN[0], SUN[2]) - 0.62,
  BEYOND = FACE + 0.35,
  ASIDE = 1.5;
export const LAST_AT: [number, number] = [
  Math.sin(BEYOND) * ASIDE,
  Math.cos(BEYOND) * ASIDE,
];

/* ── who everybody is, before they sit down ── */
/** bits that have nothing to do with each other. crowd.ts walks the countries in golden-ratio steps, and hash32 below is made of the same ratio */
const bits = (i: number, n: number) => {
    let h = Math.imul(i + 1, 0x9e3779b1) ^ Math.imul(n, 0x85ebca77);
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    return (h ^ (h >>> 16)) >>> 0;
  },
  unit = (i: number, n: number) => bits(i, n) / 4294967296;
/** what figure `i` of the curve looks like, given the country they live in. Always the same, whoever asks */
export const looksOf = (i: number, iso2: string) =>
  somebody(iso2, unit(i, 1), unit(i, 2), unit(i, 3));

/**
 * Who you wake up among. Everybody here has a real place on the curve and hangs
 * at their own height; these are only the ones who get to be over this bit of
 * grass. [to the right, ahead (metres, from the shaft), metres up, who, turned, 1 for the other way round]
 * Taken together they are spread up the curve like any other seventeen tables.
 * Who they are is whoever could sit like that at that height, and of those, the ones who make this patch of grass look most like
 * everybody at those heights and least like one place. Whoever is nearest is biggest, so it is somebody busy with something of
 * their own: a mother with a baby and nothing on her feet, right at the front of the bottom, is a poster and not a person.
 */
export const SHAFT_BACK = 2.5; // the eye starts this far behind the shaft and drifts to it
export const HERE: [
  right: number,
  ahead: number,
  h: number,
  who: string,
  turn: number,
  mirror?: 1,
][] = [
  [-1.35, 2.9, 0.42, "eating+tea+noodles", 0.35],
  [2.35, -1.6, 0.12, "baby", 0.5],
  [1.15, 3.7, 2.45, "asleep", 3.3],
  [-2.35, 0.35, 0.88, "texting", 2.35],
  [0.35, 1.95, 0.34, "homework", 3.3],
  [3.1, 3.0, 1.32, "reading", 3.9],
  [0.75, 6.2, 0.2, "guitar+dance-c+texting", 1.0],
  [-3.9, 3.6, 1.12, "stretching", 2.2],
  [1.75, 1.15, 0.04, "phone-call", 2.75, 1],
  [-1.75, -0.55, 0.03, "cooking", 1.2],
  [3.4, 7.4, 3.3, "combing+combed", 1.15],
  [4.6, 5.2, 4.6, "telly", 3.4],
  [-4.3, 6.9, 5.9, "dance-a", 2.8],
  [-2.2, 6.4, 9.5, "talking-a+talking-b", 1.3],
  [-0.4, 9.2, 14, "flute", 3.1],
  [2.3, 9.8, 24, "waiting", 3.3],
  [4.2, 2.4, 11.5, "fixing", 2],
  [-3.56, -1.87, 0.3, "hello", -1.955], // behind you, to the left. The evening ends there
];

/** the crowd as it travels between threads: numbers only */
export interface Seats {
  /** xyz as float bits, w = the light their neighbours throw on them */
  a: Uint32Array;
  b: Uint32Array;
  pos: Float32Array;
  ch: Uint8Array;
  rank: Uint32Array;
  income: Float32Array;
  /** figures that hang above TALL metres come first, lowest first, always drawn; the rest are in order of distance over the ground */
  tall: number;
  theta: Float32Array;
  count: number;
}
export interface Crowd extends Seats {
  country: (o: number) => number;
}
export const TALL = 25;
export const hash32 = (i: number) =>
  (Math.imul(i ^ 0x9e3779b9, 2654435769) ^ (Math.imul(i, 1597334677) >>> 7)) >>>
  0;

/** a table, or somebody alone: who is there and where, how many of the crowd that makes, how readily it happens, the round piece of ground it needs (x z r) and from how high to how high it is */
interface Company {
  /** a household: they are from one place and look it */ kin: boolean;
  seats: { who: number; x: number; z: number; yaw: number; mirror: number }[];
  souls: number;
  weight: number;
  foot: number[];
  low: number;
  high: number;
}
const turned = (x: number, z: number, a: number, mirror: number) => {
  const u = mirror ? -x : x,
    c = Math.cos(a),
    s = Math.sin(a);
  return [u * c + z * s, z * c - u * s];
};
export function companies(cast: Figure[]): Company[] {
  const at = new Map(cast.map((p, i) => [p.name, i])),
    who = (n: string) => {
      const i = at.get(n);
      if (i === undefined) throw new Error("there is nobody called " + n);
      return i;
    };
  const make = (
    weight: number,
    seats: Company["seats"],
    kin = false,
  ): Company => {
    const rings = seats.map((e) => {
      const [x, z, r] = cast[e.who].foot,
        [a, b] = turned(x, z, e.yaw, e.mirror);
      return [e.x + a, e.z + b, r];
    });
    let [x, z] = [0, 1].map(
      (k) => rings.reduce((a, r) => a + r[k], 0) / rings.length,
    );
    for (let i = 1; i < 60; i++) {
      const f = rings.reduce((m, r) =>
          Math.hypot(r[0] - x, r[1] - z) + r[2] >
          Math.hypot(m[0] - x, m[1] - z) + m[2]
            ? r
            : m,
        ),
        d = Math.hypot(f[0] - x, f[1] - z),
        k = rings.length > 1 && d ? (d + f[2]) / d / (i + 2) / 2 : 0;
      x += (f[0] - x) * k;
      z += (f[1] - z) * k;
    }
    return {
      kin,
      seats,
      weight,
      souls: seats.reduce((a, e) => a + cast[e.who].souls, 0),
      foot: [
        x,
        z,
        Math.max(...rings.map((r) => Math.hypot(r[0] - x, r[1] - z) + r[2])),
      ],
      low: Math.min(...seats.map((e) => cast[e.who].tall[0])),
      high: Math.max(...seats.map((e) => cast[e.who].tall[1])),
    };
  };
  return [
    ...TOGETHER.map(([w, l, kin]) =>
      make(
        w,
        l.map(([n, x, z, yaw, m]) => ({
          who: who(n),
          x,
          z,
          yaw,
          mirror: m ?? 0,
        })),
        !!kin,
      ),
    ),
    ...ALONE.map(([w, n]) =>
      make(w, [{ who: who(n), x: 0, z: 0, yaw: 0, mirror: 0 }]),
    ),
  ];
}
/** which of them, by name: "eating+tea+noodles" */
const calledIn = (all: Company[], cast: Figure[], name: string) => {
  const k = all.findIndex(
    (c) => c.seats.map((e) => cast[e.who].name).join("+") === name,
  );
  if (k < 0) throw new Error("nobody sits like that: " + name);
  return k;
};

/** the way your feet point while you look down past them, and how far out from the way up they are. Nobody is straight under them. And how much air there is between somebody's shoes and whoever is reaching up under them */
const TOES = FACE + 0.6,
  FEET = 1.7,
  HEADROOM = 0.45;
/** Air between your eyes and anybody, clothes and lamp and all, wherever your eyes go: from where you wake up to the way up, all the way up it, and in again to where it ends. A hand's width more than anybody could mind, since they move */
export const AIR = 1.27;
/** The way in, as path.ts falls it: how much of the way across you are, and how high your eyes are by then. tests/ride-room.test.ts goes along everything the eye does, and says so if this stops being true */
const IN = [
  [0, 16.2],
  [0, 12.9],
  [0.01, 10.4],
  [0.03, 8.4],
  [0.06, 6.9],
  [0.11, 5.8],
  [0.18, 5],
  [0.25, 4.4],
  [0.32, 3.8],
  [0.4, 3.3],
  [0.49, 2.9],
  [0.57, 2.6],
  [0.65, 2.3],
  [0.73, 2.1],
  [0.8, 1.9],
  [0.87, 1.7],
  [0.94, 1.6],
  [1, 1.45],
];

/** how they can be: lying, sitting or standing */
export const HOW = ["lie", "sit", "stand"],
  /** how far up the curve somebody can be called to a table from, in places and in dollars */
  NEXT = 700,
  CLOSE = 0.12,
  /** how many tables nearest the way up are dealt by hand */
  NEAR = Math.round(60 * (500 / R) ** 2);

/** the evening everybody gets */
export const SEED = 7;
/** what bake/seats.ts writes down, half way: who sits at which table, what kind it is, over which bit of the ground, and where the ones near you moved to */
export interface Halfway {
  at: "dealt" | "settled";
  G: number;
  start: Uint32Array;
  ord: Uint32Array;
  kind: Uint8Array;
  site: Uint32Array;
  /** how many of the ones round you have moved over, and to where */
  near: number;
  JX: Float32Array;
  JZ: Float32Array;
  TN: Float32Array;
  JM: Uint8Array;
  /** where the dice are */
  s: number;
  picky: number[];
  fits: Float32Array[];
}
/** `onStep` hears how far along it is, 0 to 1. The page doesn't run this any more: it takes too long. It runs once, in bake/seats.ts, and seated.ts is the quick way to the same evening */
export function seat(
  { world, who, cast }: Facts,
  seed = SEED,
  onStep?: (done: number) => void,
  onHalf?: (h: Halfway) => void,
): Seats {
  const ARMS = armsOf(cast),
    body = (c: number) => (c < CHILD ? c : ARMS[c - CHILD]),
    all = companies(cast),
    tables = TOGETHER.length,
    face = FACE,
    lastAt = LAST_AT,
    N = figureCount(world);
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const inc = figureIncomes(world);
  /* 0. who everybody is: a country, one of its families, and so their skin and their hair. `sort` is the country and the family in one number */
  const lands = who.countries.map((c) => familiesOf(c.iso2)),
    base: number[] = [];
  let sorts = 0;
  for (const l of lands) {
    base.push(sorts);
    sorts += l.length;
  }
  const landOf = lands.flatMap((l, c) => l.map(() => c));
  const sort = new Uint16Array(N),
    tones = new Uint8Array(N),
    hairs = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const c = countryOf(who, i, inc[i]),
      l = looksOf(i, who.countries[c].iso2);
    sort[i] = base[c] + l.family;
    tones[i] = Math.round(l.tone * 28);
    hairs[i] = Math.round(l.hair * 255);
  }
  /** how well each of the cast could be one of each sort: 0 never */
  const fits = cast.map((p) =>
    Float32Array.from(landOf, (c, q) =>
      suits(p, lands[c][q - base[c]].kin, who.countries[c].iso2),
    ),
  );
  /* 1. walk up the curve seating people. Together or alone, and lying, sitting or standing, is drawn before anybody asks who it is, so it says nothing about them. Then whoever is next takes a seat they could be in, and the others at the table are the next ones up the curve who could be there: a hair's breadth higher, and nobody is left out */
  const sum = (l: Company[]) => l.reduce((a, c) => a + c.weight, 0),
    wT = sum(all.slice(0, tables)),
    wA = sum(all.slice(tables)),
    how = all.map((c) => HOW.indexOf(cast[c.seats[0].who].posture)),
    often = HOW.map(
      (_, h) =>
        all.reduce(
          (a, c, k) => a + (k >= tables && how[k] === h ? c.weight : 0),
          0,
        ) / wA,
    );
  /** for each sort and each way of sitting: who they could be, on their own, adding up */
  const alone = Array.from({ length: sorts }, (_, q) =>
    HOW.map((_, h) => {
      let a = 0;
      return all.flatMap((c, k) => {
        const w =
          k >= tables && how[k] === h ? c.weight * fits[c.seats[0].who][q] : 0;
        return w > 0 ? [{ k, one: c.souls === 1, to: (a += w), w }] : [];
      });
    }),
  );
  const single = (q: number, h: number, room: boolean) => {
    const l = alone[q][h];
    if (!l.length)
      throw new Error(
        `nobody could be ${who.countries[landOf[q]].name}, ${HOW[h]}`,
      );
    if (room) {
      const r = rnd() * l[l.length - 1].to;
      return l.find((e) => r < e.to)!.k;
    }
    let r = rnd() * l.reduce((a, e) => a + (e.one ? e.w : 0), 0);
    return l.find((e) => e.one && (r -= e.w) < 0)?.k ?? l.find((e) => e.one)!.k;
  };
  /** who is in which place on the curve. It starts out in order, and whoever is called to a table swaps with whoever was next */
  const ord = new Uint32Array(N);
  for (let i = 0; i < N; i++) ord[i] = i;
  const call = (p: number, by: number, ok: (q: number) => boolean) => {
    const h = inc[ord[by]];
    for (let q = p, end = Math.min(N, p + NEXT); q < end; q++) {
      const i = ord[q];
      if (Math.abs(inc[i] - h) > CLOSE) return false;
      if (ok(sort[i])) {
        ord[q] = ord[p];
        ord[p] = i;
        return true;
      }
    }
    return false;
  };
  /** the children of whoever carries one: from the same family if there is one about, and somebody's anyway if not */
  const child = (p: number, by: number) => {
    const q = sort[ord[by]];
    if (!call(p, by, (o) => o === q))
      call(p, by, (o) => landOf[o] === landOf[q]);
  };
  /* a seat that only some people could be in is for whoever is next up the curve, never for somebody who is called: or the few countries they could be from would all be sent for, and nobody there would have anything else on */
  const people = new Float64Array(sorts);
  for (const q of sort) people[q]++;
  const picky = all.slice(0, tables).map((c) => {
    const n = c.seats.map((e) =>
      people.reduce((a, w, q) => a + w * fits[e.who][q], 0),
    );
    return n.indexOf(Math.min(...n));
  });
  const each = all
    .slice(0, tables)
    .map((c, k) =>
      Float32Array.from(landOf, (_, q) =>
        c.kin
          ? Math.min(...c.seats.map((e) => fits[e.who][q]))
          : fits[c.seats[picky[k]].who][q],
      ),
    );
  const table = (p: number, k: number): boolean => {
    const q = sort[ord[p]],
      { seats, souls, kin } = all[k];
    if (p + souls > N || rnd() >= each[k][q]) return false;
    let at = p + 1;
    // whoever is next takes that seat, and the rest are called, each to their own
    const mine = kin ? 0 : picky[k];
    if (
      !seats.every(
        (e, j) =>
          j === mine ||
          call(at++, p, kin ? (o) => o === q : (o) => rnd() < fits[e.who][o]),
      )
    )
      return false;
    for (; at < p + souls; at++) child(at, p);
    const me = ord[p];
    for (let j = 0; j < mine; j++) ord[p + j] = ord[p + j + 1];
    ord[p + mine] = me;
    return true;
  };
  const start = new Uint32Array(N),
    kind = new Uint8Array(N),
    owed: number[] = [];
  let G = 0;
  for (let p = 0; p < N;) {
    const room = (n: number) =>
      p + n <= N && Math.abs(inc[ord[p + n - 1]] - inc[ord[p]]) <= CLOSE;
    let k = -1;
    // where there is no table for them, or no room for one, as many people sit, stand or lie by themselves the way they would have there
    if (!owed.length && rnd() < 0.42) {
      let r = rnd() * wT,
        t = 0;
      while (t < tables - 1 && (r -= all[t].weight) > 0) t++;
      if (room(2) && table(p, t)) k = t;
      else
        for (const e of all[t].seats)
          owed.push(HOW.indexOf(cast[e.who].posture));
    }
    if (k < 0) {
      let h = 0,
        r = rnd();
      if (owed.length) h = owed.pop()!;
      else while (h < 2 && (r -= often[h]) > 0) h++;
      k = single(sort[ord[p]], h, room(2));
      if (all[k].souls > 1) child(p + 1, p);
    }
    start[G] = p;
    kind[G++] = k;
    p += all[k].souls;
  }
  /** whoever sits in the first seat, and how high that is */
  const lead = (g: number) => ord[start[g]],
    high = (g: number) => inc[lead(g)];
  /** could these people be sitting like that instead, and who would be where? How well, and in which order */
  const orders = (n: number): number[][] =>
      n < 2
        ? [[0]]
        : orders(n - 1).flatMap((o) =>
            Array.from({ length: n }, (_, i) => [
              ...o.slice(0, i),
              n - 1,
              ...o.slice(i),
            ]),
          ),
    ways = [1, 2, 3, 4].map(orders);
  const instead = (g: number, k: number): { fit: number; order: number[] } => {
    const { seats, kin } = all[k],
      p = start[g],
      n = seats.length,
      q = (j: number) => sort[ord[p + j]];
    let fit = 0,
      order: number[] = [];
    if (kin)
      for (let j = 1; j < n; j++) if (q(j) !== q(0)) return { fit, order };
    if (n === 1) return { fit: fits[seats[0].who][q(0)], order: [0] };
    for (const o of ways[n - 1]) {
      let f = 1;
      for (let j = 0; j < n && f; j++) f *= fits[seats[j].who][q(o[j])];
      if (f > fit) {
        fit = f;
        order = o;
      }
      if (kin) break;
    }
    return { fit, order };
  };
  const reseat = (g: number, k: number, order: number[]) => {
    const p = start[g],
      l = order.map((j) => ord[p + j]);
    l.forEach((i, j) => {
      ord[p + j] = i;
    });
    kind[g] = k;
  };
  onStep?.(0.12);
  /* 2. deal the tables out over the planet */
  const site = new Uint32Array(G);
  for (let i = 0; i < G; i++) site[i] = i;
  for (let i = G - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0,
      t = site[i];
    site[i] = site[j];
    site[j] = t;
  }
  const none = new Float32Array(0),
    half = (o: Partial<Halfway> & Pick<Halfway, "at">) =>
      onHalf?.({
        G,
        start,
        ord,
        kind,
        site,
        near: 0,
        JX: none,
        JZ: none,
        TN: none,
        JM: new Uint8Array(0),
        s,
        picky,
        fits,
        ...o,
      });
  half({ at: "dealt" });
  /* and deal the ones nearest you by hand: some for company, the others so that, together, they are spread up the curve exactly like the world is */
  const by = new Map<number, [number, number, number, number]>(),
    fx = Math.sin(face),
    fz = Math.cos(face),
    ga = Math.PI * (3 - Math.sqrt(5)),
    used = new Set<number>(),
    full = new Set<number>();
  const find = (f: number) => {
    let lo = 0,
      hi = G;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (start[m] < f) lo = m + 1;
      else hi = m;
    }
    return Math.min(G - 1, lo);
  };
  const siteOf = new Uint32Array(G);
  for (let k = 0; k < G; k++) siteOf[site[k]] = k;
  const sit = (g: number, k: number) => {
    const o = site[k],
      from = siteOf[g];
    site[k] = g;
    site[from] = o;
    siteOf[g] = k;
    siteOf[o] = from;
    used.add(g);
    full.add(k);
  };
  const share = Array.from({ length: NEAR }, (_, j) => (j + 0.5) / NEAR);
  /* the ones you wake up among: who could be sitting there at that height, and of those the ones who keep it like everybody at these heights */
  const regions = new Map<string, number>(),
    had = new Map<number, number>(),
    add = (r: string, n: number) => regions.set(r, (regions.get(r) ?? 0) + n);
  for (const [right, ahead, h, name, turn, m] of HERE) {
    const k = calledIn(all, cast, name),
      f = below(world.cdfNom, h),
      once = !all[k].weight;
    let g = -1,
      least = 1e9;
    for (const w of whoIsAt(who, h, 200))
      add(regionOf(w.iso2), -w.share * all[k].souls);
    for (
      let q = find(f * N), n = 0;
      q < G && n < 40 && (n < 3 || high(q) < h * 1.06 + 0.02);
      q++
    ) {
      if (
        used.has(q) ||
        (once
          ? all[kind[q]].souls !== all[k].souls ||
            kind[q] < tables ||
            instead(q, k).fit < 0.5
          : kind[q] !== k)
      )
        continue;
      n++;
      const l = Array.from(
        { length: all[k].souls },
        (_, j) => landOf[sort[ord[start[q] + j]]],
      );
      for (const c of l) add(regionOf(who.countries[c].iso2), 1);
      let off = 0;
      for (const v of regions.values()) off += v * v;
      for (const c of new Set(l)) off += 1.5 * (had.get(c) ?? 0) ** 2;
      for (const c of l) add(regionOf(who.countries[c].iso2), -1);
      if (off < least - 1e-9) {
        least = off;
        g = q;
      }
    }
    if (g < 0) throw new Error("nobody up there could be " + name);
    kind[g] = k;
    for (let j = 0; j < all[k].souls; j++) {
      const c = landOf[sort[ord[start[g] + j]]];
      add(regionOf(who.countries[c].iso2), 1);
      had.set(c, (had.get(c) ?? 0) + 1);
    }
    const x = fx * ahead - fz * right,
      z = fz * ahead + fx * right;
    let best = 0,
      bd = 1e9,
      q = 0;
    for (let c = 0; c < NEAR; c++) {
      if (full.has(c)) continue;
      const r = Math.sqrt((4 * (c + 0.5)) / G) * R,
        a = c * ga,
        d = (Math.cos(a) * r - x) ** 2 + (Math.sin(a) * r - z) ** 2;
      if (d < bd) {
        bd = d;
        best = c;
      }
    }
    share.forEach((v, j) => {
      if (Math.abs(v - f) < Math.abs(share[q] - f)) q = j;
    });
    share.splice(q, 1);
    sit(g, best);
    by.set(best, [x, z, turn + face, m ?? 0]);
  }
  for (let c = 0; c < NEAR; c++)
    if (!full.has(c)) {
      const [f] = share.splice((rnd() * share.length) | 0, 1);
      let g = find(f * N);
      while (used.has(g)) g++;
      sit(g, c);
    }
  const px = new Float32Array(N),
    py = new Float32Array(N),
    pz = new Float32Array(N),
    char = new Uint8Array(N),
    yaw = new Float32Array(N),
    mir = new Uint8Array(N),
    rank = new Uint32Array(N),
    th = new Float32Array(N);
  /* over TALL metres there are few enough to be a sky, and which bit of the ground they are over is ours to pick. Six in ten are on the side you end up facing, and every couple of metres somebody is near enough to the way up to be seen for who they are */
  const side = FACE + 0.64,
    over = new Map<number, [number, number, number]>();
  let beside = TALL;
  for (let g = find(below(world.cdfNom, TALL) * N); g < G; g++) {
    const h = high(g);
    let az = rnd() * 6.2832,
      y = 1 - 2 * rnd();
    if (rnd() < 0.6) {
      az = side + (rnd() + rnd() + rnd() - 1.5) * 1.5;
      y = 1 - 1.7 * rnd();
    }
    if (h >= beside + 1.1 + rnd() * 1.6) {
      beside = h;
      az = side + (rnd() < 0.22 ? Math.PI : 0) + (rnd() - 0.5) * 1.7;
      y = Math.cos((5 + 11 * rnd()) / (R + h));
    }
    const s2 = Math.sqrt(Math.max(0, 1 - y * y));
    over.set(g, [s2 * Math.sin(az), y, s2 * Math.cos(az)]);
  }
  const GA = Math.PI * (3 - Math.sqrt(5)),
    space = Math.sqrt((4 * Math.PI * R * R) / G),
    near1 = Math.ceil((G * (1 - Math.cos(46 / R))) / 2);
  /* Nobody near enough to be seen as a body hangs within sight of themselves. Whoever would is one of the others they could be. Tables keep their size, so nobody's height changes */
  const spot = (k: number) => {
    const m = by.get(k),
      g = site[k],
      o = over.get(g);
    if (m) return [m[0], high(g), m[1]];
    if (o) {
      const h = R + high(g);
      return [o[0] * h, o[1] * h - R, o[2] * h];
    }
    const r = Math.sqrt((4 * (k + 0.5)) / G) * R;
    return [Math.cos(k * GA) * r, high(g), Math.sin(k * GA) * r];
  };
  const seen: number[][][] = cast.map(() => []),
    sat = (k: number, p: number[]) => {
      for (const e of all[kind[site[k]]].seats) seen[e.who].push(p);
    };
  for (const k of by.keys()) sat(k, spot(k));
  /** how far it is from there to the nearest of these who is already about */
  const off = (c: Company, p: number[], most: number) => {
    let d2 = most * most;
    for (const e of c.seats)
      for (const o of seen[e.who]) {
        const x = o[0] - p[0],
          y = o[1] - p[1],
          z = o[2] - p[2],
          d = x * x + y * y + z * z;
        if (d < d2) d2 = d;
      }
    return Math.sqrt(d2);
  };
  const recast = (k: number, apart: number) => {
    const g = site[k];
    if (by.has(k)) return;
    const p = spot(k),
      n = all[kind[g]].souls,
      was = kind[g] < tables,
      q0 = sort[lead(g)],
      total = was
        ? []
        : alone[q0].map((l) =>
            l.reduce((a, e) => a + (n > 1 === !e.one ? e.w : 0), 0),
          ),
      order: number[][] = [];
    const chance = all.map((c, q) => {
      if (!c.weight || c.souls !== n || q < tables !== was) return 0;
      const { fit, order: o } = instead(g, q);
      if (!fit) return 0;
      order[q] = o;
      const w = was
        ? c.weight * fit
        : ((c.weight * fit) / total[how[q]]) * often[how[q]];
      return w * (off(c, p, apart) / apart) ** 10;
    });
    const some = chance.reduce((a, w) => a + w, 0);
    if (some > 0) {
      let r = rnd() * some,
        q = 0;
      while (q < all.length - 1 && (r -= chance[q]) > 0) q++;
      if (chance[q]) reseat(g, q, order[q]);
    }
    // whoever is still near a copy of themselves changes places with whoever at the same height is furthest from one, to within about a thousand places, who are out of sight, and as many of them: or tables would go and it would be thinner round you than anywhere else. Heights stay, only which bit of the ground
    let far = k < near1 ? off(all[kind[g]], p, apart) : 9,
      to = -1;
    for (let j = 1, asked = 0; far < 9 && j < 2400 && asked < 80; j++) {
      const o = g + (j & 1 ? 1 : -1) * ((j + 1) >> 1);
      if (
        o < 0 ||
        o >= G ||
        siteOf[o] < near1 ||
        all[kind[o]].souls !== n ||
        used.has(o) ||
        over.has(o)
      )
        continue;
      asked++;
      const d = off(all[kind[o]], p, apart);
      if (d > far + 0.3) {
        far = d;
        to = o;
      }
    }
    if (to >= 0) {
      const t = siteOf[to];
      site[k] = to;
      site[t] = g;
      siteOf[to] = k;
      siteOf[g] = t;
    }
    sat(k, p);
  };
  for (let k = 0; k < near1; k++) if (!over.has(site[k])) recast(k, 16);
  for (const [g, [x, y, z]] of over)
    if (y > 0 && Math.hypot(x, z) * (R + high(g)) < 60) recast(siteOf[g], 24);
  let q = 0;
  const put = (
    i: number,
    c: number,
    sx: number,
    cy: number,
    sz: number,
    ex: number,
    ey: number,
    ez: number,
    nx: number,
    ny: number,
    nz: number,
    dx: number,
    dz: number,
    w: number,
    m: number,
  ) => {
    let x = sx + (ex * dx + nx * dz) / R,
      y = cy + (ey * dx + ny * dz) / R,
      z = sz + (ez * dx + nz * dz) / R;
    const l = Math.sqrt(x * x + y * y + z * z),
      h = R + inc[i];
    x /= l;
    y /= l;
    z /= l;
    // the shaft you go up through is kept clear of the high ones too, by standing them a step to the side
    if (y > 0.9999 && inc[i] > TALL) {
      let a = x * h,
        b = z * h;
      const d = Math.sqrt(a * a + b * b),
        [ox, oz, wide] = cast[body(c)].foot,
        keep = Math.max(2, AIR + Math.hypot(ox, oz) + wide);
      if (d < keep) {
        const f = (keep + d * 0.25) / Math.max(d, 1e-3);
        a *= f;
        b *= f;
        x = a / h;
        z = b / h;
        y = Math.sqrt(1 - x * x - z * z);
      }
    }
    if (i === N - 1) {
      x = lastAt[0] / h;
      z = lastAt[1] / h;
      y = Math.sqrt(1 - x * x - z * z);
    } // where the last of them is over the ground is ours to pick, so it is over you
    px[q] = x * h;
    py[q] = y * h;
    pz[q] = z * h;
    char[q] = c;
    yaw[q] = w;
    mir[q] = m;
    rank[q] = i;
    th[q] = Math.acos(Math.max(-1, Math.min(1, y)));
    q++;
  };
  onStep?.(0.2);
  /* 3. near you, nobody sits in anybody else's lap: whoever is as high as somebody else moves over a little, sideways, until there is room for both. There is clear air between you and the ones you wake up among, and nobody is straight under your feet on the way up */
  const JX = new Float32Array(near1),
    JZ = new Float32Array(near1),
    TN = new Float32Array(near1),
    HT = new Float32Array(near1),
    JM = new Uint8Array(near1),
    still = new Uint8Array(near1),
    FX = new Float32Array(near1),
    FZ = new Float32Array(near1),
    CO = Array.from({ length: near1 }, (_, k) => all[kind[site[k]]]);
  for (let k = 0; k < near1; k++) {
    const g = site[k],
      y = 1 - (2 * (k + 0.5)) / G,
      r = Math.sqrt(Math.max(0, 1 - y * y)) * R,
      mine = by.get(k);
    still[k] = mine || over.has(g) ? 1 : 0;
    HT[k] = over.has(g) ? 1e6 : high(g);
    JX[k] = mine
      ? mine[0]
      : Math.cos(k * GA) * r + (rnd() - 0.5) * space * 0.62;
    JZ[k] = mine
      ? mine[1]
      : Math.sin(k * GA) * r + (rnd() - 0.5) * space * 0.62;
    TN[k] = mine ? mine[2] : rnd() * 6.2832;
    JM[k] = mine ? mine[3] : kind[g] >= tables && rnd() < 0.5 ? 1 : 0;
    [FX[k], FZ[k]] = turned(CO[k].foot[0], CO[k].foot[1], TN[k], JM[k]);
  }
  /* nor in the way of the last one you meet: where you come down to, the way there from the shaft, and the way you look from there */
  const last = [...by].find(
      ([k]) => cast[all[kind[site[k]]].seats[0].who].yours,
    ),
    paths: number[][] = [],
    eyes = [[0, 0, 1, TALL + 3]];
  for (let b = SHAFT_BACK; b > 0; b -= 0.25)
    eyes.push([-fx * b, -fz * b, 1.4, 1.6]);
  if (last) {
    const [, [x, z, turn]] = last,
      y = cast[all[kind[site[last[0]]]].seats[0].who].yours!,
      [a, b] = turned(y[0], y[2], turn, 0);
    paths.push([x + a, z + b, x, z, 0.72]);
    for (const [o, h] of IN) eyes.push([(x + a) * o, (z + b) * o, h, h]);
  }
  const clear = (k: number) => {
    if (still[k]) return;
    if (HT[k] <= 3.4)
      for (const [ax, az, bx, bz, keep] of paths) {
        const x = JX[k] + FX[k] - ax,
          z = JZ[k] + FZ[k] - az,
          ex = bx - ax,
          ez = bz - az,
          t = Math.max(0, Math.min(1, (x * ex + z * ez) / (ex * ex + ez * ez))),
          dx = x - ex * t,
          dz = z - ez * t,
          d = Math.hypot(dx, dz) || 0.01,
          want = keep + CO[k].foot[2];
        if (d < want) {
          JX[k] += (dx / d) * (want - d);
          JZ[k] += (dz / d) * (want - d);
        }
      }
    const x = JX[k] + FX[k],
      z = JZ[k] + FZ[k],
      r = CO[k].foot[2];
    if (HT[k] <= 3.4) {
      const a = x * fx + z * fz + SHAFT_BACK,
        b = z * fx - x * fz;
      if (a > 0.2 && a < 9.2 && Math.abs(b) < 0.4 + r + a * 0.68) {
        const f = (9.2 + a * 0.14) / Math.max(a, 1.5) - 1;
        JX[k] += fx * a * f - fz * b * f;
        JZ[k] += fz * a * f + fx * b * f;
        return;
      }
    }
    const tx = Math.sin(TOES),
      tz = Math.cos(TOES),
      t = Math.max(
        HT[k] < 3 ? -SHAFT_BACK : 0,
        Math.min(FEET, x * tx + z * tz),
      ),
      dx = x - tx * t,
      dz = z - tz * t,
      d = Math.hypot(dx, dz) || 0.01,
      keep = 0.72 + r;
    if (d < keep) {
      JX[k] += (dx / d) * (keep - d);
      JZ[k] += (dz / d) * (keep - d);
    }
    // and out of the way of your eyes, of whichever place they are most in the way of first
    for (let go = 0; go < 6; go++) {
      let most = 1e-3,
        ax = 0,
        az = 0;
      for (const [ex, ez, from, to] of eyes) {
        const up = Math.max(
          0,
          HT[k] + CO[k].low - to,
          from - HT[k] - CO[k].high,
        );
        if (up >= AIR) continue;
        const dx = JX[k] + FX[k] - ex,
          dz = JZ[k] + FZ[k] - ez,
          d = Math.hypot(dx, dz) || 0.01,
          in_ = Math.sqrt(AIR * AIR - up * up) + r - d;
        if (in_ > most) {
          most = in_;
          ax = dx / d;
          az = dz / d;
        }
      }
      if (most === 1e-3) break;
      JX[k] += ax * most;
      JZ[k] += az * most;
    }
  };
  const CELL = 3.8,
    low = Array.from({ length: near1 }, (_, k) => k).filter(
      (k) => HT[k] <= TALL,
    );
  for (let go = 0; go < 30; go++) {
    const cells = new Map<number, number[]>(),
      id = (x: number, z: number) =>
        Math.floor(x / CELL) + 512 + 1024 * (Math.floor(z / CELL) + 512);
    let moved = 0;
    for (const k of low) {
      clear(k);
      const c = id(JX[k] + FX[k], JZ[k] + FZ[k]),
        l = cells.get(c);
      if (l) l.push(k);
      else cells.set(c, [k]);
    }
    for (const k of low)
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++)
          for (const o of cells.get(
            id(JX[k] + FX[k] + i * CELL, JZ[k] + FZ[k] + j * CELL),
          ) ?? []) {
            if (
              o <= k ||
              HT[o] + CO[o].low > HT[k] + CO[k].high + HEADROOM ||
              HT[k] + CO[k].low > HT[o] + CO[o].high + HEADROOM ||
              (still[o] && still[k])
            )
              continue;
            const dx = JX[o] + FX[o] - JX[k] - FX[k],
              dz = JZ[o] + FZ[o] - JZ[k] - FZ[k],
              d = Math.hypot(dx, dz) || 0.01,
              want = CO[o].foot[2] + CO[k].foot[2] + 0.04;
            if (d >= want) continue;
            const p = ((want - d) / d) * (still[o] || still[k] ? 1 : 0.55);
            moved++;
            if (!still[o]) {
              JX[o] += dx * p;
              JZ[o] += dz * p;
            }
            if (!still[k]) {
              JX[k] -= dx * p;
              JZ[k] -= dz * p;
            }
          }
    if (!moved) break;
  }
  /* moving over may have put somebody next to a copy of themselves. Then one of the two is somebody else, who takes up no more room */
  const both = all.map((a) =>
      all.map((b) => a.seats.some((e) => b.seats.some((f) => f.who === e.who))),
    ),
    SAME = 7,
    about = low.filter((k) => Math.hypot(JX[k], JZ[k]) < 26),
    middle = (k: number) => [JX[k] + FX[k], HT[k], JZ[k] + FZ[k]];
  const copy = (k: number, q: number, least: number) => {
    const [x, y, z] = middle(k),
      r = CO[k].foot[2];
    for (const o of about) {
      if (o === k || !both[q][kind[site[o]]]) continue;
      const m = middle(o),
        d =
          Math.hypot(m[0] - x, m[1] - y, m[2] - z) -
          (all[q].seats.length > 1 ? r * 0.6 : 0) -
          (CO[o].seats.length > 1 ? CO[o].foot[2] * 0.6 : 0);
      if (d < least) least = d;
    }
    return least;
  };
  /* and nobody squats over a basin right above your eyes, where you stand at the beginning and where you come down to */
  const SQUAT = all.map((a) =>
      a.seats.some((e) => cast[e.who].name === "washing-up"),
    ),
    stood = [[0, 0], ...paths.map(([x, z]) => [x, z])],
    over_ = (k: number) =>
      HT[k] > 2.2 &&
      stood.some(([x, z]) => Math.hypot(JX[k] - x, JZ[k] - z) < 9 + HT[k]);
  for (const k of about) {
    const g = site[k],
      was = kind[g],
      squat = SQUAT[was] && over_(k);
    if (still[k] || (!squat && copy(k, was, SAME) >= SAME)) continue;
    let best = was,
      most = squat ? -1 : copy(k, was, SAME);
    const first = squat
      ? hash32(k) % all.length
      : Math.floor(rnd() * all.length);
    for (let n = 0; n < all.length; n++) {
      const q = (first + n) % all.length,
        c = all[q];
      if (
        !c.weight ||
        (SQUAT[q] && over_(k)) ||
        c.souls !== all[was].souls ||
        q < tables !== was < tables ||
        c.foot[2] > CO[k].foot[2] + 0.03 ||
        c.high > CO[k].high + 0.1 ||
        c.low < CO[k].low - 0.1 ||
        instead(g, q).fit < 0.04
      )
        continue;
      const d = copy(k, q, SAME);
      if (d > most + 0.01) {
        most = d;
        best = q;
      }
    }
    if (best === was) continue;
    reseat(g, best, instead(g, best).order);
    const c = all[best],
      [x, z] = turned(c.foot[0], c.foot[1], TN[k], JM[k]);
    JX[k] += FX[k] - x;
    JZ[k] += FZ[k] - z;
    FX[k] = x;
    FZ[k] = z;
    CO[k] = c;
  }
  half({ at: "settled", near: near1, JX, JZ, TN, JM });
  onStep?.(0.3);
  for (let k = 0; k < G; k++) {
    // k runs outward from under your feet
    const g = site[k],
      sky = over.get(g),
      y = sky ? sky[1] : 1 - (2 * (k + 0.5)) / G,
      r = Math.sqrt(Math.max(0, 1 - y * y)),
      a = sky ? Math.atan2(sky[2], sky[0]) : k * GA,
      ca = Math.cos(a),
      sa = Math.sin(a);
    // the same two directions the shader turns people by: t = up x z, f = t x up
    const ux = r * ca,
      uz = r * sa,
      tl = Math.hypot(y, ux) || 1,
      ex = y / tl,
      ey = -ux / tl,
      nx = ey * uz,
      ny = -ex * uz,
      nz = ex * y - ey * ux;
    const close = k < near1 && !sky,
      jx = close ? JX[k] - ux * R : (rnd() - 0.5) * space * 0.62,
      jz = close ? JZ[k] - uz * R : (rnd() - 0.5) * space * 0.62,
      turn = close ? TN[k] : rnd() * 6.2832,
      c = all[kind[g]],
      m = kind[g] < tables ? 0 : close ? JM[k] : rnd() < 0.5 ? 1 : 0;
    // whoever is carrying somebody: the child comes next up the curve, a light of their own in the same arms
    let i = start[g];
    const kids: (() => void)[] = [];
    for (const e of c.seats) {
      const [x, z] = turned(e.x, e.z, turn, 0),
        at = (n: number, ch: number) =>
          put(
            n,
            ch,
            r * ca,
            y,
            r * sa,
            ex,
            ey,
            0,
            nx,
            ny,
            nz,
            jx + x,
            jz + z,
            e.yaw + turn,
            e.mirror || m,
          );
      at(ord[i++], e.who);
      if (cast[e.who].souls > 1)
        kids.push(() => at(ord[i++], CHILD + ARMS.indexOf(e.who)));
    }
    for (const f of kids) f();
  }
  onStep?.(0.5);
  /* 4. the few who hang high come first, in order of height; the rest stay in order of distance */
  const order = new Uint32Array(N);
  let tall = 0;
  for (let i = 0; i < N; i++) if (inc[rank[i]] > TALL) order[tall++] = i;
  order.subarray(0, tall).sort((a, b) => rank[a] - rank[b]);
  let e = tall;
  for (let i = 0; i < N; i++) if (inc[rank[i]] <= TALL) order[e++] = i;
  const H = Math.ceil(N / TEX_W) * TEX_W,
    A = new Uint32Array(H * 4),
    Af = new Float32Array(A.buffer),
    B = new Uint32Array(H * 4);
  const wears = cast.map((p) =>
      (WEAR[p.wear] ?? WEAR.plain).map((row) => {
        const w = row.split(" ");
        return [
          parseInt(w[0], 16),
          parseInt(w[1], 16),
          parseInt(w[2], 16),
          ACCENTS.indexOf(w[3]),
        ];
      }),
    ),
    worn = new Uint32Array(cast.length);
  const pos = new Float32Array(N * 3),
    chO = new Uint8Array(N),
    rk = new Uint32Array(N),
    theta = new Float32Array(N),
    income = new Float32Array(N);
  for (let o = 0; o < N; o++) {
    const i = order[o],
      h = hash32(o + 11),
      h2 = hash32(o * 7 + 3);
    pos[o * 3] = Af[o * 4] = px[i];
    pos[o * 3 + 1] = Af[o * 4 + 1] = py[i];
    pos[o * 3 + 2] = Af[o * 4 + 2] = pz[i];
    chO[o] = char[i];
    rk[o] = rank[i];
    theta[o] = th[i];
    income[o] = inc[rank[i]];
    const y =
      Math.round(((((yaw[i] % 6.2832) + 6.2832) % 6.2832) / 6.2832) * 4095) &
      4095;
    B[o * 4] =
      (char[i] & 63) |
      (mir[i] << 6) |
      (((h >>> 6) & 15) << 7) |
      (y << 11) |
      (((h >>> 11) & 127) << 23);
    // a row of clothes that go together. Near you, whoever looks like somebody else has something else on
    const rows = wears[body(char[i])],
      w =
        rows[
          (o < tall || o < tall + 20000 ? worn[body(char[i])]++ : h >>> 5) %
            rows.length
        ],
      dye = (c: number, n: number) => {
        const f = 0.9 + (0.2 * ((h2 >>> n) & 15)) / 15;
        return (
          (Math.min(255, (c >> 16) * f) << 24) |
          (Math.min(255, ((c >> 8) & 255) * f) << 16) |
          (Math.min(255, (c & 255) * f) << 8)
        );
      };
    B[o * 4 + 1] = dye(w[0], 2) | tones[rank[i]];
    B[o * 4 + 2] = dye(w[1], 9) | hairs[rank[i]];
    B[o * 4 + 3] = dye(w[2], 15) | w[3];
  }
  onStep?.(0.75);
  const seats: Seats = {
    a: A,
    b: B,
    pos,
    ch: chO,
    rank: rk,
    income,
    tall,
    theta,
    count: N,
  };
  glow(seats, cast);
  return seats;
}
/** the light their neighbours throw on them, for everyone near enough to be seen as a body */
export function glow(
  { a: A, b: B, pos, ch, theta, income, tall, count: N }: Seats,
  cast: Figure[],
): void {
  const ARMS = armsOf(cast),
    body = (c: number) => (c < CHILD ? c : ARMS[c - CHILD]);
  const cell = 3,
    reach = 100,
    span = reach * (1 + 60 / R),
    W = Math.ceil((2 * span) / cell) + 2,
    near = new Uint32Array(N);
  let M = 0;
  for (let o = 0; o < N; o++) {
    if (o >= tall && theta[o] > reach / R) break;
    if (theta[o] * R < reach && income[o] <= 60) near[M++] = o;
  }
  /* whoever shares a square of the ground sits together in one list, with where their lamp is */
  const sq = new Int32Array(M),
    from = new Int32Array(W * W + 1),
    lx = new Float32Array(M),
    ly = new Float32Array(M),
    lz = new Float32Array(M),
    lw = new Float32Array(M),
    whose = new Int32Array(M);
  for (let k = 0; k < M; k++) {
    const o = near[k];
    sq[k] =
      Math.floor((pos[o * 3] + span) / cell) +
      1 +
      W * (Math.floor((pos[o * 3 + 2] + span) / cell) + 1);
    from[sq[k] + 1]++;
  }
  for (let k = 0; k < W * W; k++) from[k + 1] += from[k];
  const next = from.slice();
  for (let k = 0; k < M; k++) {
    const o = near[k],
      e = next[sq[k]]++,
      L = cast[body(ch[o])].light,
      v = (((B[o * 4] >>> 11) & 4095) / 4095) * 6.2832,
      x = (B[o * 4] & 64 ? -1 : 1) * L.at[0],
      c = Math.cos(v),
      n = Math.sin(v);
    whose[e] = o;
    lw[e] = cold(L.kind) ? 0 : 1;
    lx[e] = pos[o * 3] + c * x + n * L.at[2];
    ly[e] = pos[o * 3 + 1] + L.at[1];
    lz[e] = pos[o * 3 + 2] - n * x + c * L.at[2];
  }
  for (let k = 0; k < M; k++) {
    const o = near[k],
      x = pos[o * 3],
      y = pos[o * 3 + 1] + 0.7,
      z = pos[o * 3 + 2];
    let dx = 0,
      dy = 0,
      dz = 0,
      sum = 0,
      warm = 0;
    for (let row = sq[k] - W; row <= sq[k] + W; row += W)
      for (let e = from[row - 1], end = from[row + 2]; e < end; e++) {
        if (whose[e] === o) continue;
        const a = lx[e] - x,
          b = ly[e] - y,
          c = lz[e] - z,
          d2 = a * a + b * b + c * c + 0.25,
          w = 1 / d2,
          f = w / Math.sqrt(d2);
        dx += a * f;
        dy += b * f;
        dz += c * f;
        sum += w;
        warm += w * lw[e];
      }
    const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1,
      nx = dx / l,
      ny = dy / l,
      nz = dz / l,
      m = Math.abs(nx) + Math.abs(ny) + Math.abs(nz) || 1;
    let u = nx / m,
      v = nz / m;
    if (ny < 0) {
      const a = u;
      u = (1 - Math.abs(v)) * (a < 0 ? -1 : 1);
      v = (1 - Math.abs(a)) * (v < 0 ? -1 : 1);
    }
    A[o * 4 + 3] =
      Math.round((u * 0.5 + 0.5) * 255) |
      (Math.round((v * 0.5 + 0.5) * 255) << 8) |
      (Math.round(Math.min(1, Math.sqrt(sum / 6)) * 255) << 16) |
      ((Math.round((sum ? warm / sum : 1) * 15) |
        (Math.round((l / (sum || 1)) * 15) << 4)) <<
        24);
  }
}
