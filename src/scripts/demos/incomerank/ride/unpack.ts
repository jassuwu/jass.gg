/**
 * The reader of people.bin. bake/pack.ts writes it. Neither knows who is in the file: it holds any number of
 * surfaces, each at a few levels of detail over one set of corners, and says itself how a corner is laid out.
 *
 *   file   = how long the head is (4 bytes) · the head (json) · one run of bytes for each stream
 *   stream = numbers under 256, squeezed by how often each turns up (rANS), so it needs nothing from the browser
 *
 * The way round a surface is told one triangle at a time, each next to an edge that is already there: a new corner,
 * the one to the right, the one to the left, both, one from before, or nothing. Most triangles take about two bits.
 * A new corner is told as how far off a guess was, going round at 16 bits: from the two on the edge, or carried on past the triangle behind it.
 */

/** one number of a corner: which byte it starts at, what it is, how coarsely it is kept, and which guess is made for it */
export type Field = [
  at: number,
  kind: "i16" | "i8" | "u8",
  step: number,
  guess: "on" | "mid" | "same",
];
export interface Head {
  way: number;
  stride: number;
  fields: Field[];
  shapes: {
    who: number;
    corners: number;
    levels: { level: number; tris: number }[];
  }[];
  streams: [numbers: number, bytes: number][];
}
/** ready for the GPU: every corner, then for each surface and level which run of `index` it is. `index` counts from the start of `corners` */
export interface Unpacked {
  stride: number;
  corners: Uint8Array;
  index: Uint32Array;
  levels: { who: number; level: number; at: number; count: number }[];
}

/** what happens at an edge */
export const NEW = 0,
  RIGHT = 1,
  LEFT = 2,
  BOTH = 3,
  OLD = 4,
  NONE = 5,
  OPS = 6;
/** goes up by one whenever the way it is written changes, so that nothing older is read as rubbish */
export const WAY = 2;
export const BITS = 12,
  LOW = 1 << 23;
const WORD = 4;

/** one stream back into numbers */
export function read(d: Uint8Array, n: number): Uint8Array {
  const out = new Uint8Array(n);
  if (!n) return out;
  let o = 0;
  const kinds = d[o++] + 1,
    often = new Uint32Array(256),
    start = new Uint32Array(256),
    slot = new Uint8Array(1 << BITS);
  let sym = -1,
    sum = 0;
  for (let i = 0; i < kinds; i++) {
    sym += d[o++] + 1;
    let f = d[o++];
    if (f & 128) f = (f & 127) | (d[o++] << 7);
    f++;
    often[sym] = f;
    start[sym] = sum;
    slot.fill(sym, sum, sum + f);
    sum += f;
  }
  let x = (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
  o += WORD;
  const mask = (1 << BITS) - 1;
  for (let i = 0; i < n; i++) {
    const r = x & mask,
      s = slot[r];
    out[i] = s;
    x = often[s] * (x >>> BITS) + r - start[s];
    while (x < LOW) x = ((x << 8) | d[o++]) >>> 0;
  }
  return out;
}

export function headOf(file: ArrayBuffer): { head: Head; at: number } {
  const n = new DataView(file).getUint32(0, true);
  return {
    head: JSON.parse(new TextDecoder().decode(new Uint8Array(file, 4, n))),
    at: 4 + n,
  };
}

export function unpack(file: ArrayBuffer): Unpacked {
  const { head, at } = headOf(file),
    { stride, fields, shapes } = head,
    bytes = new Uint8Array(file);
  let o = at;
  if (head.way !== WAY) throw new Error("packed another way: bake it again");
  const streams = head.streams.map(([n, size]) => {
    const s = read(bytes.subarray(o, o + size), n);
    o += size;
    return s;
  });
  // the streams, in order: what happens after each kind of thing that happened, how far an old corner is from the old one before it (low, high), and for every field how far off (low, high)
  const ops = streams.slice(0, OPS + 1),
    opAt = new Uint32Array(OPS + 1),
    [backLo, backHi] = streams.slice(OPS + 1, OPS + 3),
    off = streams.slice(OPS + 3);
  let backAt = 0,
    was = 0;
  const F = fields.length,
    corners = shapes.reduce((a, s) => a + s.corners, 0),
    tris = shapes.reduce(
      (a, s) => a + s.levels.reduce((b, l) => b + l.tris, 0),
      0,
    );
  const V = new Int32Array(corners * F),
    index = new Uint32Array(tris * 3),
    levels: Unpacked["levels"] = [],
    leaves = new Int32Array(corners);
  let v = 0,
    t = 0,
    last = OPS;
  const op = () => {
      const q = ops[last][opAt[last]++];
      return (last = q);
    },
    back = () => {
      const z = backLo[backAt] | (backHi[backAt] << 8);
      backAt++;
      return (was += z & 1 ? -((z + 1) >> 1) : z >> 1);
    },
    guess = fields.map((f) => f[3]);
  /** a corner nobody has seen yet: guessed from a and b, and c behind them */
  const fresh = (first: number, a: number, b: number, c: number) => {
    for (let k = 0; k < F; k++) {
      const z = off[k * 2][v] | (off[k * 2 + 1][v] << 8),
        d = z & 1 ? -((z + 1) >> 1) : z >> 1,
        g = guess[k];
      V[v * F + k] =
        ((d +
          (a < 0
            ? v > first
              ? V[(v - 1) * F + k]
              : 0
            : g === "same"
              ? V[a * F + k]
              : g === "on" && c >= 0
                ? V[a * F + k] + V[b * F + k] - V[c * F + k]
                : (V[a * F + k] + V[b * F + k]) >> 1)) <<
          16) >>
        16;
    }
    return v++;
  };
  for (const s of shapes) {
    const first = v;
    for (const l of s.levels) {
      const from = t * 3,
        end = t + l.tris;
      levels.push({ who: s.who, level: l.level, at: from, count: l.tris * 3 });
      // the edges that still want an answer: from, to, the corner behind; and who is before and after each along the rim
      const E = l.tris * 3 + 3,
        A = new Int32Array(E),
        B = new Int32Array(E),
        C = new Int32Array(E),
        P = new Int32Array(E),
        N = new Int32Array(E),
        gone = new Uint8Array(E),
        todo: number[] = [];
      let e = 0;
      leaves.fill(-1, first, first + s.corners);
      const tri = (a: number, b: number, c: number) => {
        index[t * 3] = a;
        index[t * 3 + 1] = b;
        index[t * 3 + 2] = c;
        t++;
      };
      const edge = (a: number, b: number, c: number) => {
        A[e] = a;
        B[e] = b;
        C[e] = c;
        P[e] = N[e] = -1;
        leaves[a] = e;
        return e++;
      };
      const link = (p: number, n: number) => {
        if (p >= 0) N[p] = n;
        if (n >= 0) P[n] = p;
      };
      /** an old corner that is still on a rim: that rim is cut there and joined up with this one the other way round, or everything after it would miss its neighbour */
      const across = (c: number, h: number) => {
        const q = leaves[c];
        return q >= 0 && q !== h && !gone[q] && P[q] >= 0 ? q : -1;
      };
      while (t < end) {
        let g = todo.length ? todo.pop()! : -1;
        if (g >= 0 && gone[g]) continue;
        if (g < 0) {
          // nothing to carry on from: a triangle out of nowhere
          const q = [0, 0, 0];
          for (let k = 0; k < 3; k++) {
            last = OPS;
            q[k] =
              op() === NEW
                ? fresh(first, k ? q[k - 1] : -1, k ? q[k - 1] : -1, -1)
                : back();
          }
          tri(q[0], q[1], q[2]);
          const x = edge(q[0], q[1], q[2]),
            y = edge(q[1], q[2], q[0]),
            z = edge(q[2], q[0], q[1]);
          link(x, y);
          link(y, z);
          link(z, x);
          todo.push(z, y, x);
          last = OPS;
          continue;
        }
        const a = A[g],
          b = B[g],
          p = P[g],
          n = N[g],
          what = op();
        gone[g] = 1;
        if (what === NONE) {
          link(p, n);
          continue;
        }
        if (what === BOTH) {
          tri(b, a, B[n]);
          gone[n] = gone[p] = 1;
          link(P[p], N[n]);
          continue;
        }
        if (what === RIGHT) {
          const c = B[n];
          tri(b, a, c);
          gone[n] = 1;
          const h = edge(a, c, b),
            m = N[n];
          link(p, h);
          link(h, m);
          todo.push(h);
          continue;
        }
        if (what === LEFT) {
          const c = A[p];
          tri(b, a, c);
          gone[p] = 1;
          const h = edge(c, b, a),
            m = P[p];
          link(m, h);
          link(h, n);
          todo.push(h);
          continue;
        }
        const c = what === NEW ? fresh(first, a, b, C[g]) : back();
        tri(b, a, c);
        const h = edge(a, c, b),
          q = what === OLD ? across(c, h) : -1,
          i = edge(c, b, a);
        link(p, h);
        link(i, n);
        if (q >= 0) {
          link(P[q], i);
          link(h, q);
        } else link(h, i);
        todo.push(h, i);
      }
    }
  }
  const out = new DataView(new ArrayBuffer(corners * stride));
  fields.forEach(([where, kind, step], k) => {
    for (let i = 0; i < corners; i++) {
      const x = V[i * F + k] * step,
        p = i * stride + where;
      if (kind === "i16") out.setInt16(p, x, true);
      else if (kind === "i8") out.setInt8(p, x);
      else out.setUint8(p, x);
    }
  });
  return { stride, corners: new Uint8Array(out.buffer), index, levels };
}
