/**
 * THE FLOOD, volume engine: the small waves. A cell of the solver is too big to
 * carry anything shorter than a hand, so they get a sheet of their own, lying
 * on the surface: across gravity one way, from the page to the glass the other.
 * It only ever listens to the water and never pushes it, so it can't feed the
 * tank's own slosh.
 *
 * The waves travel the way real ones do, long ones faster and the very short
 * ones faster again: 1 px is 1 mm, and nothing goes slower than 104 px/s. The
 * method is iWave (Tessendorf, "Interactive Water Surfaces", 2004): each cell is
 * pulled to the level of the 168 round it, by weights fitted to those speeds.
 */

/** Room for the largest sheet, in cells. The hits it takes lie in `imp`, behind
 * those of the ripples (`rip`), a row of SKIN_X at a time. */
export const SKIN_X = 1024;
export const SKIN_Z = 64;
/** How far those weights reach, and how much wall lies round the sheet. */
const PAD = 6;
export const SHEET_X = SKIN_X + 2 * PAD;
export const SHEET_Z = SKIN_Z + 2 * PAD;

export interface SkinSize {
  /** px a cell. */
  cell: number;
  across: number;
  deep: number;
}

/** Long enough to lie across the tank however it is held, if it `turns`. */
export function skinSize(
  w: number,
  h: number,
  depth: number,
  turns: boolean,
): SkinSize {
  const long = turns ? Math.hypot(w, h) : w;
  const cell = Math.max(2, long / SKIN_X, depth / SKIN_Z);
  return {
    cell,
    across: Math.min(SKIN_X, Math.ceil(long / cell)),
    deep: Math.min(SKIN_Z, Math.ceil(depth / cell)),
  };
}

/** For the solver. `at` is what `along` says of a place. */
export const DIMPLE = /* wgsl */ `
fn dimple(at: vec2f) -> u32 {
  let c = vec2u(clamp(at / u.skin.x + vec2f(0.5 * u.skin.y, 0.0), vec2f(0.0), u.skin.yz - 1.0));
  return RX * RZ + c.x + ${SKIN_X}u * c.y;
}
`;

/** For the picture, which binds the sheet as `sheet`. x: how far the surface
 * stands above the solver's, px against gravity, and never a whole half cell,
 * or `scout` skips it. yz: how much it climbs, across and towards the glass.
 * All of it is 0 where the surface is no simple top: spray, a crown, water that
 * clings to a box. */
export const RIPPLE = /* wgsl */ `
fn ripple(at: vec2f) -> vec3f {
  return textureSampleLevel(sheet, smp, (at / u.skin.x + vec2f(0.5 * u.skin.y, 0.0)) / u.skin.yz, 0.0).xyz;
}
`;

/** [i, j, pull in 1/s²] for cells i and j away, on a sheet of 2 px. Fitted to
 * w² = 2000k + 14640k³ for waves 6 to 200 px long, and held under 1.8 rad a
 * step at 120 steps a second, where 2 would blow up. */
// prettier-ignore
const PULL = [
  [1,0,6603],[1,1,1943.9],[2,0,-890.9],[2,1,-865.8],[2,2,-124],[3,0,34.6],
  [3,1,114.4],[3,2,124.1],[3,3,-93],[4,0,80.5],[4,1,70.7],[4,2,63.3],[4,3,28.7],
  [4,4,183.7],[5,0,-95.1],[5,1,-116.8],[5,2,-71.8],[5,3,-175.2],[5,4,63.8],
  [5,5,-145.7],[6,0,2.1],[6,1,64],[6,2,38.8],[6,3,28.7],[6,4,226.4],
  [6,5,-394.7],[6,6,447.5],
];

/** Every way to lie i across and j along, or the other way round. */
const ways = (i: number, j: number): number[] => {
  const all = new Set<number>();
  for (const [p, q] of [
    [i, j],
    [j, i],
  ])
    for (const a of [p, -p]) for (const b of [q, -q]) all.add(a + SHEET_X * b);
  return [...all];
};
const pull = PULL.map(([i, j, k]) => {
  const at = ways(i, j);
  const sum = at.map((o) => `n(c + ${o}, h)`).join(" + ");
  return `  s += ${k} * (${sum});`;
}).join("\n");

/** A dent with a rim round it that holds as much as the dent, so a drop adds
 * waves and no water. 4.4 px from the middle to where it turns. */
const dent = (): string => {
  const all: [number, number, number][] = [];
  for (let j = -3; j <= 3; j++)
    for (let i = -3; i <= 3; i++) {
      const r = (i * i + j * j) / 2.2 ** 2;
      if (i * i + j * j < 13) all.push([i, j, (1 - r) * Math.exp(-r)]);
    }
  const off = all.reduce((a, b) => a + b[2], 0) / all.length;
  return all
    .map(([i, j, k]) => `${(k - off).toFixed(4)} * hit(x + ${i}, z + ${j})`)
    .join(" + ");
};

/** The passes, in the solver's module. */
export const SHEET = /* wgsl */ `
/** For every half cell across gravity and into the tank: the height of the
 * water, px from the middle of the tank against gravity; how much of a simple
 * top it is, or -1 where there is no top: a wall, dry floor, a full tank; how
 * fast it climbs and how fast it runs across, px/s. */
@group(0) @binding(31) var<storage, read_write> crest: array<vec4f>;
/** Height, px. SHUT where a wall or a box stands. */
@group(0) @binding(32) var<storage, read_write> skH: array<f32>;
/** Its speed, px/s, and what friction takes off it this step. */
@group(0) @binding(33) var<storage, read_write> skV: array<vec2f>;
@group(0) @binding(34) var skOut: texture_storage_2d<rgba16float, write>;

const SHUT = 1e9;
fn crests() -> u32 { return u32(ceil(u.skin.x * u.skin.y / (0.5 * u.size.z))); }

fn field(p: vec3f) -> vec4f {
  return textureSampleLevel(vin, smp, p / (vec3f(u.vdim.xyz) * u.size.z * 0.5), 0.0);
}

@compute @workgroup_size(8, 8)
fn top(@builtin(global_invocation_id) id: vec3u) {
  let n = crests();
  if (id.x >= n || id.y >= u.vdim.z) { return; }
  let e = 0.5 * u.size.z;
  let c = id.x + n * id.y;
  let was = crest[c];
  let up = u.up.xy;
  let side = vec2f(up.y, -up.x);
  let a = (f32(id.x) + 0.5) * e - 0.5 * u.skin.x * u.skin.y;
  let z = (f32(id.y) + 0.5) * e;
  /* the stretch of this column that lies in the tank, px, y up */
  let o = 0.5 * u.size.xy + a * side;
  let k = select(up, vec2f(1e-5), abs(up) < vec2f(1e-5));
  let t0 = -o / k; let t1 = (u.size.xy - o) / k;
  let lo = max(min(t0.x, t1.x), min(t0.y, t1.y));
  let hi = min(max(t0.x, t1.x), max(t0.y, t1.y));
  crest[c] = vec4f(was.x, -1.0, 0.0, 0.0);
  if (hi - lo < e) { return; }
  var t = hi - 0.5 * e;
  var before = field(vec3f(o + up * t, z)).x;
  if (before > ISO) { return; }
  var first = -1e9;
  for (var i = 0; i < 260; i++) {
    t -= e;
    if (t < lo) { return; }
    let r = field(vec3f(o + up * t, z)).x;
    if (first < lo && r > 0.2) { first = t; }
    if (before <= ISO && r > ISO) {
      let under = max(t - 2.0 * e, lo + 0.5 * e);
      let v = field(vec3f(o + up * under, z));
      /* a lump on its way through the air is not it */
      if (min(v.x, field(vec3f(o + up * max(t - 4.0 * e, lo + 0.5 * e), z)).x) > 0.7) {
        let y = t + e * (r - ISO) / max(r - before, 1e-3);
        /* anything over it, and it is a crown or a film up the side of a box */
        let plain = (1.0 - smoothstep(1.5, 4.0, (first - y) / e)) * smoothstep(3.0, 22.0, y - lo) * (1.0 - u.tilt.w);
        crest[c] = vec4f(y, mix(max(was.y, 0.0), plain, 1.0 - exp(-u.up.w * 9.0)),
          select(0.0, clamp((y - was.x) / max(u.up.w, 1e-3), -300.0, 300.0), was.y > 0.0), dot(v.yz, side));
        return;
      }
    }
    before = r;
  }
}
fn crestAt(at: vec2f) -> vec4f {
  let n = crests();
  let x = clamp((at + vec2f(0.5 * u.skin.x * u.skin.y, 0.0)) / (0.5 * u.size.z) - 0.5, vec2f(0.0), vec2f(f32(n), f32(u.vdim.z)) - 1.001);
  let b = vec2u(x); let f = fract(x);
  let c = b.x + n * b.y;
  let w = vec4f((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  let p = array<vec4f, 4>(crest[c], crest[c + 1u], crest[c + n], crest[c + n + 1u]);
  /* where there is no top there is no height either: leave those out */
  var s = vec4f(0.0); var ww = 0.0; var shut = 0.0;
  for (var i = 0; i < 4; i++) {
    if (p[i].y < 0.0) { shut += w[i]; continue; }
    s += p[i] * w[i]; ww += w[i];
  }
  if (shut > 0.5) { return vec4f(0.0, -1.0, 0.0, 0.0); }
  s /= max(ww, 1e-4);
  return vec4f(s.x, s.y * (1.0 - shut), s.zw);
}

fn hit(x: i32, z: i32) -> f32 {
  if (x < 0 || z < 0 || x >= i32(u.skin.y) || z >= i32(u.skin.z)) { return 0.0; }
  return f32(atomicLoad(&imp[RX * RZ + u32(x) + ${SKIN_X}u * u32(z)]));
}

/** Once a frame: where the walls and the boxes stand now, and all that makes
 * waves. Drops and splashes dent the surface, a box pushes it, and a hand drags
 * a bow wave along. */
@compute @workgroup_size(8, 8)
fn shore(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x) - ${PAD}; let z = i32(id.y) - ${PAD};
  if (x >= i32(u.skin.y) + ${PAD} || z >= i32(u.skin.z) + ${PAD}) { return; }
  let c = id.x + ${SHEET_X}u * id.y;
  let at = vec2f(f32(x) + 0.5 - 0.5 * u.skin.y, f32(z) + 0.5) * u.skin.x;
  let k = crestAt(at);
  if (x < 0 || z < 0 || x >= i32(u.skin.y) || z >= i32(u.skin.z) || k.y < 0.0) {
    skH[c] = SHUT;
    skV[c] = vec2f(0.0);
    return;
  }
  let dt = u.up.w;
  let up = u.up.xy;
  let side = vec2f(up.y, -up.x);
  /* px from the floor, a little above the waterline: a box that floats is there */
  let p = 0.5 * u.size.xy + at.x * side + up * k.x;
  let g = (p + up * 0.4 * u.size.z) / u.size.z + 1.0;
  /* What the solver's own surface does is too short for it to keep up: a lump
     there sinks and is gone. Here it goes on as waves */
  let off = u.size.z;
  var rise = k.z;
  for (var i = 0; i < 4; i++) {
    let a = 1.5708 * f32(i);
    rise -= 0.25 * crestAt(at + off * vec2f(cos(a), sin(a))).z;
  }
  rise *= 0.4 * k.y;
  if (at.y < f32(u.dim.w) * u.size.z) {
    let ci = vec2u(clamp(g, vec2f(0.0), vec2f(u.dim.xy) - 1.0));
    var mask = solid[ci.x + u.dim.x * ci.y].mask;
    while (mask != 0u) {
      let b = u.bod[firstTrailingBit(mask)];
      mask &= mask - 1u;
      let d = sd(b, g) * u.size.z;
      if (d < 0.0) {
        skH[c] = SHUT;
        skV[c] = vec2f(0.0);
        return;
      }
      if (d > 24.0) { continue; }
      let q = 0.1;
      let nn = vec2f(sd(b, g + vec2f(q, 0.0)) - sd(b, g - vec2f(q, 0.0)), sd(b, g + vec2f(0.0, q)) - sd(b, g - vec2f(0.0, q)));
      let v = bv(b, g) * u.size.z;
      /* it shoves water ahead of it, and dips it as it bobs */
      rise += clamp(1.1 * dot(v, nn / max(length(nn), 1e-4)) - 0.5 * dot(v, up), -160.0, 160.0) * exp(-d / 7.0);
    }
  }
  var kick = 0.0;
  for (var i = 0u; i < u.cnt.y; i++) {
    let s = u.sti[i];
    let ab = s.a.zw - s.a.xy;
    let t = clamp(dot(g - s.a.xy, ab) / max(dot(ab, ab), 1e-4), 0.0, 1.0);
    let o = (g - s.a.xy - ab * t) * u.size.z;
    let l = vec3f(dot(o, side), (at.y - 0.5 * u.size.w) * 0.7, dot(o, up) * 0.6);
    if (s.b.w > 0.0) {
      let r = dot(l, l) / 900.0;
      kick -= (1.0 - r) * exp(-r) * 70.0;
    } else {
      let v = clamp(dot(s.b.yz, side) * u.size.z, -700.0, 700.0);
      rise += v * 0.09 * l.x * exp(-dot(l, l) / 196.0);
    }
  }
  kick -= clamp((${dent()}) / 64.0, -90.0, 90.0);
  let h = select(skH[c], 0.0, skH[c] > 1e6);
  skH[c] = clamp(h + clamp(rise * dt, -2.5, 2.5), -14.0, 14.0);
  skV[c] = vec2f(skV[c].x + kick, 0.0);
}

/** A wall is not there to pull: what runs into it runs back. */
fn n(at: i32, h: f32) -> f32 {
  let v = skH[at];
  return select(h - v, 0.0, v > 1e6);
}
@compute @workgroup_size(8, 8)
fn waveA(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.skin.y) || id.y >= u32(u.skin.z)) { return; }
  let c = i32(id.x) + ${PAD} + ${SHEET_X} * (i32(id.y) + ${PAD});
  let h = skH[c];
  if (h > 1e6) { return; }
  let dt = 1.0 / 120.0;
  /* and a little by itself, or the whole sheet could float off its water */
  var s = 40.0 * h;
${pull}
  s *= u.skin.w * 2.0 / u.skin.x;
  let v = skV[c].x * (1.0 - dt * (0.5 + 0.4 * max(0.0, -u.drain.z))) - dt * s;
  /* the shorter the wave, the sooner it is gone */
  skV[c] = vec2f(clamp(v, -900.0, 900.0), -dt * 7e-4 * s);
}
@compute @workgroup_size(8, 8)
fn waveB(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.skin.y) || id.y >= u32(u.skin.z)) { return; }
  let c = id.x + ${PAD}u + ${SHEET_X}u * (id.y + ${PAD}u);
  if (skH[c] > 1e6) { return; }
  skH[c] = clamp(skH[c] + skV[c].x / 120.0 + skV[c].y, -14.0, 14.0);
}

/** What is drawn: never as high as half a cell, never steeper than 1 in 2. */
fn shown(c: u32, or_: f32) -> f32 {
  let h = select(skH[c], or_, skH[c] > 1e6);
  let most = min(6.0, 0.45 * u.size.z);
  return most * tanh(h / most);
}
@compute @workgroup_size(8, 8)
fn waveC(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(u.skin.y) || id.y >= u32(u.skin.z)) { return; }
  atomicStore(&imp[RX * RZ + id.x + ${SKIN_X}u * id.y], 0);
  let c = id.x + ${PAD}u + ${SHEET_X}u * (id.y + ${PAD}u);
  let own = skH[c];
  if (own > 1e6) { textureStore(skOut, vec2i(id.xy), vec4f(0.0)); return; }
  let at = vec2f(f32(id.x) + 0.5 - 0.5 * u.skin.y, f32(id.y) + 0.5) * u.skin.x;
  let k = clamp(crestAt(at).y, 0.0, 1.0);
  var g = vec2f(shown(c + 1u, own) - shown(c - 1u, own), shown(c + ${SHEET_X}u, own) - shown(c - ${SHEET_X}u, own)) / (2.0 * u.skin.x);
  g /= sqrt(1.0 + 4.0 * dot(g, g));
  textureStore(skOut, vec2i(id.xy), vec4f(vec3f(shown(c, 0.0), g) * k, abs(skV[c].x)));
}
`;
