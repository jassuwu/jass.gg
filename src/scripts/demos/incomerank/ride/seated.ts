/**
 * The same evening as seating.ts, person for person, in a tenth of the time.
 *
 * Seating 814,181 people took a worker two seconds with the laptop to itself and nine without, and all of it went by
 * under the dusk. Most of that was a few thousand people near the way up being moved about until nobody sat in anybody's
 * lap or next to a copy of themselves. That is worked out beforehand now, by bake/seats.ts, and comes as seats.bin: who
 * changed places, who is somebody else, and where they ended up. Everybody else is still dealt here, with the same dice in
 * the same order, so nothing had to be left out: every array comes out the same as seating.ts's to the last bit, and
 * bake/seats.ts says so or doesn't write the file.
 *
 * So the words about why are over there, and here is only how. Where it looks odd, that's the order the dice fall in.
 */
import { below, figureCount, figureIncomes } from "../lib/crowd";
import { CHILD, armsOf } from "./cast";
import { ALONE, TOGETHER } from "./company";
import { FAIR, familiesOf, suits } from "./origins";
import {
  CLOSE,
  AIR,
  FACE,
  HERE,
  HOW,
  NEAR,
  LAST_AT,
  NEXT,
  R,
  SEED,
  TALL,
  TEX_W,
  companies,
  glow,
  hash32,
  type Facts,
  type Seats,
} from "./seating";
import { ACCENTS, WEAR } from "./wear";

const TAU = 6.2832,
  DIE = 0x6d2b79f5,
  GOLD = 0.6180339887498949;

/* ── seats.bin ── */
/** where somebody is different from how the dice had them: which one, and what it is now */
export type Change = [at: Uint32Array, to: Uint32Array];
export interface Baked {
  /** so that a file of another evening is told from this one's */
  tables: number;
  /** where the dice are when the last of them is dealt with */
  dice: number;
  site: Change;
  kind: Change;
  ord: Change;
  x: Float32Array;
  z: Float32Array;
  turn: Float32Array;
  mirror: Uint8Array;
}
/** numbers that only go up, and what goes with them, seven bits to a byte. Then the ones near you as they are */
export function write(b: Baked): Uint8Array {
  const out: number[] = [],
    num = (n: number) => {
      for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) | 128);
      out.push(n);
    };
  num(b.tables);
  num(b.dice);
  num(b.x.length);
  for (const [at, to] of [b.site, b.kind, b.ord]) {
    num(at.length);
    at.forEach((a, i) => num(a - (i ? at[i - 1] : 0)));
    to.forEach(num);
  }
  while (out.length % 4) out.push(0);
  const n = b.x.length,
    all = new Uint8Array(out.length + n * 13);
  all.set(out);
  [b.x, b.z, b.turn].forEach((v, i) =>
    all.set(
      new Uint8Array(v.buffer, v.byteOffset, n * 4),
      out.length + i * n * 4,
    ),
  );
  all.set(b.mirror, out.length + n * 12);
  return all;
}
export function readSeats(file: ArrayBuffer): Baked {
  const d = new Uint8Array(file);
  let o = 0;
  const num = () => {
      let n = 0,
        k = 1,
        b: number;
      do {
        b = d[o++];
        n += (b & 127) * k;
        k *= 128;
      } while (b & 128);
      return n;
    },
    change = (): Change => {
      const n = num(),
        at = new Uint32Array(n),
        to = new Uint32Array(n);
      for (let i = 0, a = 0; i < n; i++) at[i] = a += num();
      for (let i = 0; i < n; i++) to[i] = num();
      return [at, to];
    };
  const tables = num(),
    dice = num(),
    n = num(),
    site = change(),
    kind = change(),
    ord = change();
  o = (o + 3) & ~3;
  const run = (k: number) => new Float32Array(file, o + k * n * 4, n);
  return {
    tables,
    dice,
    site,
    kind,
    ord,
    x: run(0),
    z: run(1),
    turn: run(2),
    mirror: new Uint8Array(file, o + n * 12, n),
  };
}
/** what the dice show when they are at `s`. Every throw moves them on by DIE */
const show = (s: number): number => {
  let t = Math.imul(s ^ (s >>> 15), s | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const put = (into: Uint32Array | Uint8Array, [at, to]: Change) => {
  for (let i = 0; i < at.length; i++) into[at[i]] = to[i];
};

/** the families of every country, one after another, and which of them everybody is */
interface Families {
  share: Float64Array;
  mid: Float64Array;
  wide: Float64Array;
  lo: Float64Array;
  hi: Float64Array;
  /** where each country's are */
  begins: Uint16Array;
  ends: Uint16Array;
  people: Float64Array;
  sort: Uint16Array;
  tones: Uint8Array;
  hairs: Uint8Array;
}
/** Each long run is a function of its own and holds nothing but numbers, so that the browser is through compiling it before it is over */
function faces(
  from: number,
  to: number,
  sum: number,
  upTo: Float64Array,
  land: Uint16Array,
  f: Families,
): void {
  const { share, mid, wide, lo, hi, begins, ends, people, sort, tones, hairs } =
      f,
    n = land.length;
  for (let i = from; i < to; i++) {
    const g = i * GOLD,
      r = (g - Math.floor(g)) * sum;
    let k = 0;
    while (k < n - 1 && r >= upTo[k]) k++;
    const c = land[k],
      i1 = Math.imul(i + 1, 0x9e3779b1);
    // bits() in seating.ts, three times over
    let h = i1 ^ 0x85ebca77;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    let q = begins[c],
      r2 = ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    while (q < ends[c] && (r2 -= share[q]) >= 0) q++;
    h = i1 ^ 0x0bd794ee;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    const u = Math.max(
        1e-3,
        Math.min(1 - 1e-3, ((h ^ (h >>> 16)) >>> 0) / 4294967296),
      ),
      bell = Math.log(u / (1 - u)) / 1.7;
    h = i1 ^ 0x91c35f65;
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
    sort[i] = q;
    people[q]++;
    tones[i] = Math.round(
      Math.max(
        0.2,
        Math.min(8.95, mid[q] + Math.max(-2.2, Math.min(2.2, bell)) * wide[q]),
      ) * 28,
    );
    hairs[i] = Math.round(
      (lo[q] + (hi[q] - lo[q]) * (((h ^ (h >>> 16)) >>> 0) / 4294967296)) * 255,
    );
  }
}

export function seated(
  { world, who, cast }: Facts,
  file: ArrayBuffer,
  onStep?: (done: number) => void,
): Seats {
  const baked = readSeats(file),
    ARMS = armsOf(cast),
    all = companies(cast),
    tables = TOGETHER.length,
    N = figureCount(world),
    inc = figureIncomes(world);
  let s = SEED | 0;
  const rnd = () => show((s = (s + DIE) | 0));

  /* 0. who everybody is. Everybody at one height asks the same row of the table, and they are in order, so it is looked up once a row and not once a person */
  const lands = who.countries.map((c) => familiesOf(c.iso2)),
    base: number[] = [];
  let sorts = 0;
  for (const l of lands) {
    base.push(sorts);
    sorts += l.length;
  }
  const landOf = Uint16Array.from(lands.flatMap((l, c) => l.map(() => c))),
    f: Families = {
      share: new Float64Array(sorts),
      mid: new Float64Array(sorts),
      wide: new Float64Array(sorts),
      lo: new Float64Array(sorts),
      hi: new Float64Array(sorts),
      begins: Uint16Array.from(base),
      ends: Uint16Array.from(lands, (l, c) => base[c] + l.length - 1),
      people: new Float64Array(sorts),
      sort: new Uint16Array(N),
      tones: new Uint8Array(N),
      hairs: new Uint8Array(N),
    },
    { sort, tones, hairs, people } = f;
  lands.forEach((l, c) =>
    l.forEach(({ kin, share, skin }, k) => {
      const q = base[c] + k;
      f.share[q] = share;
      [f.mid[q], f.wide[q]] = skin;
      [f.lo[q], f.hi[q]] = FAIR[kin];
    }),
  );
  const span = Math.log(who.max / who.min),
    binOf = (daily: number) =>
      Math.max(
        0,
        Math.min(
          who.bins - 1,
          Math.floor((Math.log(daily / who.min) / span) * who.bins),
        ),
      );
  for (let from = 0; from < N;) {
    // as far as this row goes
    const bin = binOf(inc[from]);
    let a = from,
      b = N;
    if (binOf(inc[N - 1]) !== bin)
      while (b - a > 1) {
        const m = (a + b) >> 1;
        if (binOf(inc[m]) === bin) a = m;
        else b = m;
      }
    const row = who.shares[bin],
      n = row.length >> 1,
      upTo = new Float64Array(n),
      land = new Uint16Array(n);
    let sum = 0;
    for (let k = 0; k < n; k++) {
      land[k] = row[k * 2];
      upTo[k] = sum += row[k * 2 + 1];
    }
    faces(from, b, sum, upTo, land, f);
    from = b;
  }
  onStep?.(0.2);

  /* 1. up the curve, seating them */
  const fits = cast.map((p) =>
      Float32Array.from(landOf, (c, q) =>
        suits(p, lands[c][q - base[c]].kin, who.countries[c].iso2),
      ),
    ),
    wT = TOGETHER.reduce((a, _, k) => a + all[k].weight, 0),
    wA = ALONE.reduce((a, _, k) => a + all[tables + k].weight, 0),
    how = all.map((c) => HOW.indexOf(cast[c.seats[0].who].posture)),
    often = HOW.map(
      (_, h) =>
        all.reduce(
          (a, c, k) => a + (k >= tables && how[k] === h ? c.weight : 0),
          0,
        ) / wA,
    ),
    souls = Uint8Array.from(all, (c) => c.souls);
  /** who somebody could be, on their own: which, and adding up; and the same for whoever has no room for a child */
  const alone = Array.from({ length: sorts * 3 }, (_, e) => {
    const q = (e / 3) | 0,
      h = e % 3,
      k: number[] = [],
      to: number[] = [],
      k1: number[] = [],
      w1: number[] = [];
    let a = 0,
      one = 0;
    all.forEach((c, j) => {
      const w =
        j >= tables && how[j] === h ? c.weight * fits[c.seats[0].who][q] : 0;
      if (w <= 0) return;
      k.push(j);
      to.push((a += w));
      if (c.souls > 1) return;
      k1.push(j);
      w1.push(w);
      one += w;
    });
    return { k, to, k1, w1, one };
  });
  const single = (q: number, h: number, room: boolean): number => {
    const l = alone[q * 3 + h];
    if (room) {
      const r = rnd() * l.to[l.to.length - 1];
      let i = 0;
      while (r >= l.to[i]) i++;
      return l.k[i];
    }
    let r = rnd() * l.one;
    for (let i = 0; i < l.k1.length; i++)
      if ((r -= l.w1[i]) < 0) return l.k1[i];
    return l.k1[0];
  };
  const picky = all.slice(0, tables).map((c) => {
      const n = c.seats.map((e) =>
        people.reduce((a, w, q) => a + w * fits[e.who][q], 0),
      );
      return n.indexOf(Math.min(...n));
    }),
    each = all
      .slice(0, tables)
      .map((c, k) =>
        c.kin
          ? Float32Array.from(landOf, (_, q) =>
              Math.min(...c.seats.map((e) => fits[e.who][q])),
            )
          : fits[c.seats[picky[k]].who],
      ),
    ord = new Uint32Array(N);
  for (let i = 0; i < N; i++) ord[i] = i;
  const swap = (p: number, q: number) => {
    const i = ord[q];
    ord[q] = ord[p];
    ord[p] = i;
  };
  /** whoever is next and could be this one */
  const could = (p: number, by: number, fit: Float32Array): boolean => {
    const h = inc[ord[by]];
    for (let q = p, end = Math.min(N, p + NEXT); q < end; q++) {
      const i = ord[q];
      if (Math.abs(inc[i] - h) > CLOSE) return false;
      if (rnd() < fit[sort[i]]) {
        swap(p, q);
        return true;
      }
    }
    return false;
  };
  /** whoever is next out of the same family, or only out of the same country */
  const kin = (p: number, by: number, family: boolean): boolean => {
    const h = inc[ord[by]],
      me = sort[ord[by]],
      land = landOf[me];
    for (let q = p, end = Math.min(N, p + NEXT); q < end; q++) {
      const i = ord[q];
      if (Math.abs(inc[i] - h) > CLOSE) return false;
      if (family ? sort[i] === me : landOf[sort[i]] === land) {
        swap(p, q);
        return true;
      }
    }
    return false;
  };
  const child = (p: number, by: number) => {
    if (!kin(p, by, true)) kin(p, by, false);
  };
  const table = (p: number, k: number): boolean => {
    const c = all[k];
    if (p + c.souls > N || rnd() >= each[k][sort[ord[p]]]) return false;
    let at = p + 1;
    const mine = c.kin ? 0 : picky[k];
    for (let j = 0; j < c.seats.length; j++)
      if (
        j !== mine &&
        !(c.kin ? kin(at++, p, true) : could(at++, p, fits[c.seats[j].who]))
      )
        return false;
    for (; at < p + c.souls; at++) child(at, p);
    const me = ord[p];
    for (let j = 0; j < mine; j++) ord[p + j] = ord[p + j + 1];
    ord[p + mine] = me;
    return true;
  };
  const start = new Uint32Array(N),
    kind = new Uint8Array(N),
    owed: number[] = [],
    room = (p: number) =>
      p + 2 <= N && Math.abs(inc[ord[p + 1]] - inc[ord[p]]) <= CLOSE;
  let G = 0;
  for (let p = 0; p < N;) {
    let k = -1;
    if (!owed.length && rnd() < 0.42) {
      let r = rnd() * wT,
        t = 0;
      while (t < tables - 1 && (r -= all[t].weight) > 0) t++;
      if (room(p) && table(p, t)) k = t;
      else
        for (const e of all[t].seats)
          owed.push(HOW.indexOf(cast[e.who].posture));
    }
    if (k < 0) {
      let h = 0,
        r = rnd();
      if (owed.length) h = owed.pop()!;
      else while (h < 2 && (r -= often[h]) > 0) h++;
      k = single(sort[ord[p]], h, room(p));
      if (souls[k] > 1) child(p + 1, p);
    }
    start[G] = p;
    kind[G++] = k;
    p += souls[k];
  }
  if (G !== baked.tables) throw new Error("seats.bin is another evening's");
  onStep?.(0.4);

  /* 2. over the planet */
  const site = new Uint32Array(G);
  for (let i = 0; i < G; i++) site[i] = i;
  for (let i = G - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0,
      t = site[i];
    site[i] = site[j];
    site[j] = t;
  }
  // a throw for each of the ones near you that wasn't dealt by hand
  s = (s + Math.imul(NEAR - HERE.length, DIE)) | 0;
  let sky0 = 0;
  for (let hi = G, f = below(world.cdfNom, TALL) * N; sky0 < hi;) {
    const m = (sky0 + hi) >> 1;
    if (start[m] < f) sky0 = m + 1;
    else hi = m;
  }
  /** the ones who are a sky: which way they are from the middle of the planet */
  const sky = new Float64Array((G - sky0) * 3),
    side = FACE + 0.64;
  let beside = TALL;
  for (let g = sky0, o = 0; g < G; g++) {
    const h = inc[ord[start[g]]];
    let az = rnd() * TAU,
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
    sky[o++] = s2 * Math.sin(az);
    sky[o++] = y;
    sky[o++] = s2 * Math.cos(az);
  }
  put(site, baked.site);
  put(kind, baked.kind);
  put(ord, baked.ord);
  s = baked.dice | 0;
  onStep?.(0.5);

  /* 3. where each of them is, what they have on, and in which order: the high ones by height, the rest by how far off they are. Whoever is higher is later in the curve, so where the high ones go is known already */
  let high0 = N;
  while (high0 && inc[high0 - 1] > TALL) high0--;
  const tall = N - high0,
    H = Math.ceil(N / TEX_W) * TEX_W,
    A = new Uint32Array(H * 4),
    B = new Uint32Array(H * 4),
    pos = new Float32Array(N * 3),
    chO = new Uint8Array(N),
    rk = new Uint32Array(N),
    theta = new Float32Array(N),
    income = new Float32Array(N),
    bodyOf = Uint8Array.from({ length: CHILD + ARMS.length }, (_, c) =>
      c < CHILD ? Math.min(c, cast.length - 1) : ARMS[c - CHILD],
    ),
    keeps = Float64Array.from(bodyOf, (b) => {
      const [ox, oz, w] = cast[b].foot;
      return Math.max(2, AIR + Math.hypot(ox, oz) + w);
    });
  /* every row of clothes in each of the sixteen shades it is dyed */
  const rows = cast.map((p) =>
      (WEAR[p.wear] ?? WEAR.plain).map((r) => r.split(" ")),
    ),
    rowAt = new Uint16Array(cast.length),
    rowN = new Uint8Array(cast.length);
  let many = 0;
  rows.forEach((r, i) => {
    rowAt[i] = many;
    rowN[i] = r.length;
    many += r.length;
  });
  const dyed = new Uint32Array(many * 48),
    trim = new Uint8Array(many);
  rows.flat().forEach((w, r) => {
    trim[r] = ACCENTS.indexOf(w[3]);
    for (let k = 0; k < 3; k++) {
      const c = parseInt(w[k], 16);
      for (let n = 0; n < 16; n++) {
        const f = 0.9 + (0.2 * n) / 15;
        dyed[r * 48 + k * 16 + n] =
          (Math.min(255, (c >> 16) * f) << 24) |
          (Math.min(255, ((c >> 8) & 255) * f) << 16) |
          (Math.min(255, (c & 255) * f) << 8);
      }
    }
  });
  /** the seats of each table, flat, in the order they are filled: whoever carries somebody first, then the children */
  const seatAt = new Uint16Array(all.length + 1);
  all.forEach((c, k) => (seatAt[k + 1] = seatAt[k] + c.souls));
  const seats = seatAt[all.length],
    sWho = new Uint8Array(seats),
    sX = new Float64Array(seats),
    sZ = new Float64Array(seats),
    sYaw = new Float64Array(seats),
    sMir = new Uint8Array(seats);
  all.forEach((c, k) => {
    let e = seatAt[k];
    const fill = (t: (typeof c.seats)[number], w: number) => {
      sWho[e] = w;
      sX[e] = t.x;
      sZ[e] = t.z;
      sYaw[e] = t.yaw;
      sMir[e++] = t.mirror;
    };
    for (const t of c.seats) fill(t, t.who);
    for (const t of c.seats)
      if (cast[t.who].souls > 1) fill(t, CHILD + ARMS.indexOf(t.who));
  });
  const early = tall + 20000,
    out: Seats = {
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
  place(s, baked, out, {
    G,
    N,
    sky0,
    sky,
    site,
    kind,
    start,
    ord,
    inc,
    seatAt,
    sWho,
    sX,
    sZ,
    sYaw,
    sMir,
    keeps,
    high0,
    tables,
  });
  /* near you, and up there, everybody who looks like somebody else has the next thing out of the cupboard on */
  const worn = new Uint32Array(cast.length);
  for (let o = 0; o < N; o++) {
    const b = bodyOf[chO[o]],
      i = rk[o],
      e = o * 4,
      r = rowAt[b] + ((o < early ? worn[b]++ : hash32(o + 11) >>> 5) % rowN[b]),
      h = hash32(o * 7 + 3);
    B[e + 1] = dyed[r * 48 + ((h >>> 2) & 15)] | tones[i];
    B[e + 2] = dyed[r * 48 + 16 + ((h >>> 9) & 15)] | hairs[i];
    B[e + 3] = dyed[r * 48 + 32 + ((h >>> 15) & 15)] | trim[r];
  }
  onStep?.(0.85);
  glow(out, cast);
  return out;
}

/** everybody at their table, and where that is */
interface Hall {
  G: number;
  N: number;
  sky0: number;
  sky: Float64Array;
  site: Uint32Array;
  kind: Uint8Array;
  start: Uint32Array;
  ord: Uint32Array;
  inc: Float32Array;
  seatAt: Uint16Array;
  sWho: Uint8Array;
  sX: Float64Array;
  sZ: Float64Array;
  sYaw: Float64Array;
  sMir: Uint8Array;
  keeps: Float64Array;
  high0: number;
  tables: number;
}
/** round, the way % goes, for numbers that are hardly ever more than once round */
const once = (a: number): number =>
  a > -TAU && a < TAU ? a : a >= TAU && a < 2 * TAU ? a - TAU : a % TAU;
/** Math.hypot for two, as Chrome does it, which is slow only because it takes any number of them */
const hypot = (a: number, b: number): number => {
  const p = Math.abs(a),
    q = Math.abs(b),
    m = p > q ? p : q;
  if (m === 0) return 0;
  const u = p / m,
    v = q / m;
  return Math.sqrt(u * u + v * v) * m;
};
/** what a times b leaves out of the double nearest to it */
const SPLIT = 134217729;
const lost = (a: number, b: number, p: number): number => {
  const c = SPLIT * a,
    a1 = c - (c - a),
    a2 = a - a1,
    d = SPLIT * b,
    b1 = d - (d - b),
    b2 = b - b1;
  return a1 * b1 - p + a1 * b2 + a2 * b1 + a2 * b2;
};

function place(
  s: number,
  { x: nearX, z: nearZ, turn: nearTurn, mirror: nearMirror }: Baked,
  { a, b: B, pos, ch, rank, theta, income, tall }: Seats,
  h: Hall,
): void {
  const { G, N, sky0, sky, site, kind, start, ord, inc, high0, tables } = h,
    { seatAt, sWho, sX, sZ, sYaw, sMir, keeps } = h,
    A = new Float32Array(a.buffer),
    GA = Math.PI * (3 - Math.sqrt(5)),
    space = Math.sqrt((4 * Math.PI * R * R) / G),
    near1 = nearX.length,
    [lastX, lastZ] = LAST_AT;
  /* The sine of k times the golden angle, for every k. That far round, asking for one takes the browser as long as all the rest of it, so they are put together out of two short lists, with what the rounding of k * GA leaves out */
  const FEW = 1024,
    many = Math.ceil(G / FEW),
    c0 = new Float64Array(FEW),
    s0 = new Float64Array(FEW),
    c1 = new Float64Array(many),
    s1 = new Float64Array(many);
  for (let i = 0; i < FEW; i++) {
    const p = i * GA,
      e = lost(i, GA, p);
    c0[i] = Math.cos(p) - Math.sin(p) * e;
    s0[i] = Math.sin(p) + Math.cos(p) * e;
  }
  for (let i = 0; i < many; i++) {
    const p = i * FEW * GA,
      e = lost(i * FEW, GA, p);
    c1[i] = Math.cos(p) - Math.sin(p) * e;
    s1[i] = Math.sin(p) + Math.cos(p) * e;
  }
  let next = tall;
  for (let k = 0; k < G; k++) {
    const g = site[k],
      up = g >= sky0 ? (g - sky0) * 3 : -1,
      cy = up >= 0 ? sky[up + 1] : 1 - (2 * (k + 0.5)) / G,
      r = Math.sqrt(Math.max(0, 1 - cy * cy));
    let ca = 0,
      sa = 0;
    if (up >= 0) {
      const at = Math.atan2(sky[up + 2], sky[up]);
      ca = Math.cos(at);
      sa = Math.sin(at);
    } else {
      const i = k & (FEW - 1),
        j = k >> 10,
        c = c1[j] * c0[i] - s1[j] * s0[i],
        n = s1[j] * c0[i] + c1[j] * s0[i],
        e = lost(k, GA, k * GA);
      ca = c + n * e;
      sa = n - c * e;
    }
    const ux = r * ca,
      uz = r * sa,
      tl = hypot(cy, ux) || 1,
      ex = cy / tl,
      ey = -ux / tl,
      nx = ey * uz,
      ny = -ex * uz,
      nz = ex * cy - ey * ux,
      kd = kind[g];
    let jx = 0,
      jz = 0,
      turn = 0,
      m = 0;
    if (k < near1 && up < 0) {
      jx = nearX[k] - ux * R;
      jz = nearZ[k] - uz * R;
      turn = nearTurn[k];
      m = kd < tables ? 0 : nearMirror[k];
    } else {
      jx = (show((s + DIE) | 0) - 0.5) * space * 0.62;
      jz = (show((s + DIE * 2) | 0) - 0.5) * space * 0.62;
      turn = show((s + DIE * 3) | 0) * TAU;
      s = (s + DIE * 3) | 0;
      if (kd >= tables) m = show((s = (s + DIE) | 0)) < 0.5 ? 1 : 0;
    }
    const ct = Math.cos(turn),
      st = Math.sin(turn);
    for (let e = seatAt[kd], end = seatAt[kd + 1], p = start[g]; e < end; e++) {
      const i = ord[p++],
        c = sWho[e],
        dx = jx + (sX[e] * ct + sZ[e] * st),
        dz = jz + (sZ[e] * ct - sX[e] * st);
      let x = ux + (ex * dx + nx * dz) / R,
        y = cy + (ey * dx + ny * dz) / R,
        z = uz + (nz * dz) / R;
      const l = Math.sqrt(x * x + y * y + z * z),
        h = R + inc[i];
      x /= l;
      y /= l;
      z /= l;
      if (y > 0.9999 && i >= high0) {
        const a = x * h,
          b = z * h,
          d = Math.sqrt(a * a + b * b),
          keep = keeps[c];
        if (d < keep) {
          const f = (keep + d * 0.25) / Math.max(d, 1e-3);
          x = (a * f) / h;
          z = (b * f) / h;
          y = Math.sqrt(1 - x * x - z * z);
        }
      }
      if (i === N - 1) {
        x = lastX / h;
        z = lastZ / h;
        y = Math.sqrt(1 - x * x - z * z);
      }
      const o = i >= high0 ? i - high0 : next++,
        o3 = o * 3,
        o4 = o * 4,
        hash = hash32(o + 11),
        way =
          Math.round(
            (once(once(Math.fround(sYaw[e] + turn)) + TAU) / TAU) * 4095,
          ) & 4095;
      pos[o3] = A[o4] = x * h;
      pos[o3 + 1] = A[o4 + 1] = y * h;
      pos[o3 + 2] = A[o4 + 2] = z * h;
      ch[o] = c;
      rank[o] = i;
      income[o] = inc[i];
      theta[o] = Math.acos(Math.max(-1, Math.min(1, y)));
      B[o4] =
        (c & 63) |
        ((sMir[e] || m) << 6) |
        (((hash >>> 6) & 15) << 7) |
        (way << 11) |
        (((hash >>> 11) & 127) << 23);
    }
  }
}
