/**
 * Where you stand. One rail runs from the flat graph down to the ground and
 * into the grass, and every picture either engine draws is taken from it. Pure
 * numbers, no graphics calls.
 *
 * World units are patches: x is the week, z the weekday (0 = Sunday at the
 * back, 6 = Saturday nearest you), y is up. The ground is flat.
 */
import { VIEWS, type View } from "../view";

export type Vec3 = [number, number, number];

/** A point to look at and where to stand around it, so moving swings the camera. */
export interface Shot {
  target: Vec3;
  distance: number;
  /** 0 = standing south of the bed looking north, a quarter turn = past the end of the year looking back down it. */
  azimuth: number;
  /** How far up you are around the target. A quarter turn is straight above, below 0 looks up. */
  elevation: number;
  /** Vertical. */
  fov: number;
  /** How much of its full height the grass stands. */
  grow: number;
  /** 1 = the flat graph, 0 = on the ground. */
  above: number;
  /** What's sharp, in patches from the lens. */
  focus: number;
  /** How wide the lens is open, in patches. See `blurAt`. */
  lens: number;
}

export interface Camera extends Shot {
  eye: Vec3;
  right: Vec3;
  up: Vec3;
  fwd: Vec3;
  /** Half the picture's width and height, one patch in front of the lens. */
  tanX: number;
  tanY: number;
}

/** What the shots have to know about the bed and the window. */
export interface Place {
  /** Columns drawn, today in the last one. */
  weeks: number;
  /** Width over height. */
  aspect: number;
  /** How tall a day stands, in patches. Absent: everything's ankle high. */
  tall?(week: number, weekday: number): number;
  /** The flat graph that's on the page already. Absent: it fills the window. */
  flat?: Flat;
}

/**
 * Where a flat graph lies in the picture, in picture heights: the corner of its
 * first column and Sunday's row, and how big a patch is.
 */
export interface Flat {
  x: number;
  y: number;
  size: number;
}

const DEG = Math.PI / 180;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number): number =>
  Math.min(hi, Math.max(lo, v));
const smooth = (t: number): number => {
  const k = clamp(t, 0, 1);
  return k * k * (3 - 2 * k);
};
const ease = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);

/** 0 = a laptop's window, 1 = a phone held up. */
export const upright = (aspect: number): number =>
  1 - smooth((aspect - 0.7) / 0.6);

/**
 * Where the shots expect the evening sun: degrees north of west, and over the
 * horizon. A phone sees a narrow slice of sky, so there it hangs closer to the
 * line of the bed.
 */
export const eveningSun = (
  aspect: number,
): { bearing: number; height: number } => ({
  bearing: mix(29.8, 9.6, upright(aspect)) * DEG,
  height: 3.4 * DEG,
});

/** The direction to something in the sky, `bearing` north of west. */
export const toward = (bearing: number, height: number): Vec3 => [
  -Math.cos(bearing) * Math.cos(height),
  Math.sin(height),
  -Math.sin(bearing) * Math.cos(height),
];

/** Narrower than this, the year runs up the screen with today nearest you. */
export const TURNS = 0.9;
/** Room left round the year from above, in patches. */
export const MARGIN = 2.5;
/**
 * Upright, the year hangs down the right hand side with the words beside it,
 * and this much of the screen under it is kept for the controls.
 */
export const FOOT = 0.17;
/** How many patches tall the whole screen is then. */
export const standing = (weeks: number): number =>
  (weeks + MARGIN * 2) / (1 - FOOT);

/** Straight down on the graph, and exactly over the page's own if there is one. */
function above({ weeks: grown, aspect, flat }: Place): Shot {
  const tall = !flat && aspect < TURNS;
  // A year that's only just begun leaves room for the rest of it.
  const weeks = Math.max(grown, 53);
  const h = flat
    ? 1 / flat.size
    : tall
      ? standing(weeks)
      : Math.max(7 + MARGIN * 2, (weeks + MARGIN * 2) / aspect);
  const fov = 9 * DEG;
  const distance = h / 2 / Math.tan(fov / 2);
  return {
    target: flat
      ? [(aspect / 2 - flat.x) * h, 0, (0.5 - flat.y) * h]
      : tall
        ? [h / 2 - MARGIN, 0, (h * aspect) / 2 - MARGIN]
        : [weeks / 2, 0, 3.5],
    distance,
    azimuth: tall ? 90 * DEG : 0,
    elevation: 90 * DEG,
    fov,
    grow: 0.2,
    above: 1,
    focus: distance,
    lens: 0,
  };
}

/**
 * Standing at today, by window shape: the eye past the end of the year, how
 * high, how far out from Sunday, then which way it looks and how wide.
 *
 * Solved, not guessed: today's week whole along the bottom right, a year ago
 * up at the left, the sun over the field in between, and nothing much in the
 * upper right and the lower left, where the page puts its words. A phone keeps
 * its top fifth and bottom sixth clear instead.
 */
const STAND: [
  aspect: number,
  number,
  number,
  number,
  number,
  number,
  number,
][] = [
  [0.46, 14.5, 10.4, 5, 87.5, 17, 60.9],
  [0.56, 13, 9, 5.2, 86.4, 16.8, 57.5],
  [0.75, 11, 7.8, 6, 83.2, 17.1, 54.3],
  [1, 8.6, 6.6, 8.8, 70.8, 17.3, 52],
  [1.333, 6.2, 5.8, 10.8, 63.3, 17.7, 52.3],
  [1.6, 5.2, 5.1, 10.8, 63.5, 17.7, 53.2],
  [1.78, 5.2, 5, 10.9, 64.4, 17.4, 52],
  [2.2, 5.8, 4.9, 11.8, 60.3, 15.4, 45.3],
];

/**
 * An earlier week is the same picture from further down the bed, as far back as
 * there's still some year left to look at.
 */
const lastSeen = (week: number, weeks: number): number =>
  Math.max(week + 1, Math.min(weeks, 16));

function today(week: number, { weeks, aspect }: Place): Shot {
  const end = lastSeen(week, weeks);
  const last = STAND.length - 1;
  let i = STAND.findIndex(([a]) => a > aspect);
  i = clamp(i < 0 ? last : i, 1, last);
  const [a, b] = [STAND[i - 1], STAND[i]];
  const t = clamp(Math.log(aspect / a[0]) / Math.log(b[0] / a[0]), 0, 1);
  const [, x, y, z, yaw, pitch, fov] = a.map((v, k) => mix(v, b[k], t));
  return from([end + x, y, z], 13, {
    azimuth: yaw * DEG,
    elevation: pitch * DEG,
    fov: fov * DEG,
    grow: 0.95,
    above: 0,
    focus: 13,
    lens: 0.05,
  });
}

/** How high the grass stands in front of someone kneeling there, looking that way. */
function ahead(
  [x, z]: [number, number],
  azimuth: number,
  { weeks, tall }: Place,
): number {
  if (!tall) return 0.3;
  let sum = 0;
  let most = 0;
  for (const aside of [-0.35, 0, 0.35])
    for (let far = 0.8; far < 5; far += 0.7) {
      const w = Math.floor(x - Math.sin(azimuth + aside) * far);
      const d = Math.floor(z - Math.cos(azimuth + aside) * far);
      if (w < 0 || d < 0 || w >= weeks || d > 6) continue;
      sum += tall(w, d) / far;
      most += 1 / far;
    }
  return most ? sum / most : 0;
}

/** The first thing growing in front of you: how far off, which way, and whose week. */
function beyond(
  week: number,
  place: Place,
): { far: number; way: number; week: number } | null {
  const { weeks, tall } = place;
  if (!tall) return null;
  const { x, z, azimuth } = kneeling(week, place);
  let far = 16;
  let way = 0;
  let whose = 0;
  for (const aside of [0, 0.1, -0.1, 0.2, -0.2])
    for (let r = 0.8; r < far; r += 0.35) {
      const w = Math.floor(x - Math.sin(azimuth + aside) * r);
      const d = Math.floor(z - Math.cos(azimuth + aside) * r);
      if (w < 0 || d < 0 || w >= weeks || d > 6) continue;
      if (tall(w, d) > 0.1) [far, way, whose] = [r + 0.3, azimuth + aside, w];
    }
  return far < 16 ? { far, way, week: whose } : null;
}

/** Where you kneel for a week, and which way you face. */
function kneeling(week: number, { weeks, aspect }: Place) {
  const slim = upright(aspect);
  const fov = mix(34, 47, slim) * DEG;
  // The sun hangs a third of the way in from the left.
  const third = Math.atan(0.4 * Math.tan(fov / 2) * Math.min(aspect, 1.9));
  return {
    fov,
    azimuth: 90 * DEG - eveningSun(aspect).bearing - third,
    x: clamp(week + 0.5, 2.5, weeks - 0.5) + mix(1.1, 1.5, slim),
    z: mix(7.62, 6.95, slim),
  };
}

/**
 * The nearest week to `week` with grass to get down into, and that's the grass
 * you'd see: the caption says which week you're in. Or with anything at all in
 * it, if it was that sort of year.
 */
export function somewhere(week: number, place: Place): number {
  const from = Math.round(week);
  const seen = (w: number) => {
    const there = beyond(w, place);
    return !place.tall || there?.week === w || there?.week === w + 1;
  };
  for (const [enough, sure] of [
    [0.45, true],
    [0.45, false],
    [0.1, false],
  ] as const)
    for (let off = 0; off < place.weeks; off++)
      for (const w of [from - off, from + off])
        if (w >= 0 && w < place.weeks && tallest(w, place, enough))
          if (!sure || seen(w)) return off ? w : week;
  return week;
}

/** The middle of the tallest patch in a week, if any's as tall as that. */
function tallest(
  week: number,
  { tall }: Place,
  enough = 0.1,
): [number, number] | null {
  if (!tall) return [week + 0.5, 3.5];
  let [day, most] = [-1, enough];
  for (let d = 6; d >= 0; d--)
    if (tall(week, d) > most) [day, most] = [d, tall(week, d)];
  return day < 0 ? null : [week + 0.5, day + 0.5];
}

/** How near you kneel to the one thing there is to see. */
const NEAR = 3.2;

/**
 * Where to go from [x, z] in a week with next to nothing in it, and how far
 * off what you're looking at is then. The caption says which week you're in,
 * so if that grew something you go to that, and if it didn't you stay, and
 * lean towards whatever's growing in the distance.
 */
function goTo(
  week: number,
  [x, z]: [number, number],
  azimuth: number,
  place: Place,
): { x: number; z: number; far: number } | null {
  const there = beyond(week, place);
  const own = tallest(week, place);
  const stands = (w: number, d: number) => place.tall?.(w, d) ?? 0;
  if (own && !(there && there.week >= week && there.week <= week + 1)) {
    // as far off as you'd like, unless there's another week's grass in the way
    const from = (r: number) => [
      own[0] + Math.sin(azimuth) * r,
      own[1] + Math.cos(azimuth) * r,
    ];
    const clear = (r: number) => {
      const [w, d] = from(r).map(Math.floor);
      return w === week || w >= place.weeks || d > 6 || !(stands(w, d) > 0.1);
    };
    let far = 0.9;
    while (far < NEAR && clear(far + 0.2)) far += 0.2;
    far = Math.max(1.7, far);
    return { x: from(far)[0] - x, z: from(far)[1] - z, far };
  }
  if (!there) return null;
  const go = clamp(there.far - NEAR, 0, own ? 9 : 1.2);
  return {
    x: -Math.sin(there.way) * go,
    z: -Math.cos(there.way) * go,
    far: there.far - go,
  };
}

function inside(week: number, place: Place): Shot {
  const { fov, azimuth, x, z } = kneeling(week, place);
  const step = Math.floor(x);
  const over = (what: typeof ahead) =>
    mix(
      what([step, z], azimuth, place),
      what([step + 1, z], azimuth, place),
      x - step,
    );
  const near = over(ahead);
  // Among tall blades you look out between their tips. Over a bare week you
  // lie down and look along the soil at whatever is growing beyond it.
  const up = smooth((near - 0.08) / 0.6);
  const eye: Vec3 = [x, mix(0.34, 0.84, up), z];
  let first = NEAR;
  const last = Math.floor(week);
  for (const [w, part] of [
    [last, 1 - (week - last)],
    [last + 1, week - last],
  ]) {
    const go = part && goTo(w, [x, z], azimuth, place);
    if (!go) continue;
    eye[0] += go.x * (1 - up) * part;
    eye[2] += go.z * (1 - up) * part;
    first += (go.far - NEAR) * part;
  }
  return from(eye, mix(NEAR, 2.3, up), {
    azimuth,
    elevation: mix(-1, -4, up) * DEG,
    fov,
    grow: 1.1,
    above: 0,
    focus: mix(first, 2.1, smooth(up)),
    lens: 0.05,
  });
}

/** A shot written down as where the lens is, turned into what it looks at. */
function from(
  eye: Vec3,
  distance: number,
  rest: Omit<Shot, "target" | "distance">,
): Shot {
  const back = behind(rest.azimuth, rest.elevation);
  return {
    ...rest,
    distance,
    target: eye.map((v, i) => v - back[i] * distance) as Vec3,
  };
}

const behind = (azimuth: number, elevation: number): Vec3 => [
  Math.cos(elevation) * Math.sin(azimuth),
  Math.sin(elevation),
  Math.cos(elevation) * Math.cos(azimuth),
];

function between(a: Shot, b: Shot, t: number, keep?: number): Shot {
  // Height over the bed changes by orders of magnitude, so it goes by ratio.
  const size = (s: Shot) => s.distance * Math.tan(s.fov / 2);
  const ratio = (p: number, q: number) =>
    Math.exp(mix(Math.log(p), Math.log(q), t));
  const fov = mix(a.fov, b.fov, a.above ? t * t : t);
  const wide = ratio(size(a), size(b));
  const distance = wide / Math.tan(fov / 2);
  const target = [0, 1, 2].map((i) => mix(a.target[i], b.target[i], t)) as Vec3;
  // Hung at the side of a phone, the bed would swing off it on the way in, so
  // its middle crosses the screen at the pace everything else does.
  if (keep !== undefined) {
    const off = (s: Shot) => (s.target[2] - keep) / size(s);
    target[2] = keep + mix(off(a), off(b), t) * wide;
  }
  return {
    target,
    distance,
    azimuth: mix(a.azimuth, b.azimuth, t),
    elevation: mix(a.elevation, b.elevation, t),
    fov,
    grow: mix(a.grow, b.grow, t),
    above: mix(a.above, b.above, t),
    // On the way down it stays sharp on what it's looking at.
    focus: a.above ? mix(distance, b.focus, t) : ratio(a.focus, b.focus),
    lens: mix(a.lens, b.lens, t * t),
  };
}

/** What the bed swings round on its way out of the graph, in weeks back from where you'll stand. */
const PIVOT = [14, 5] as const;

/**
 * Off a flat graph that's near an edge of the picture the bed would swing out
 * over it. So it tips up first and turns after that, and one spot in the year
 * goes from where it was to where it'll be, dipping a little on the way.
 */
function liftOff(week: number, place: Place, t: number): Shot {
  const [a, b] = [above(place), today(week, place)];
  const shot = between(a, b, t);
  shot.azimuth = mix(a.azimuth, b.azimuth, t ** 2.2);
  const end = lastSeen(week, place.weeks);
  const spot: Vec3 = [
    Math.max(0, end - mix(...PIVOT, upright(place.aspect))),
    0,
    3.5,
  ];
  const [u, v] = [a, b]
    .map((s) => project(look(s, place.aspect), spot))
    .reduce((p, q) => [mix(p[0], q[0], t), mix(p[1], q[1], t), 0]);
  const dip = 0.12 * Math.sin(Math.PI * t);
  const at = ground(look(shot, place.aspect), u, v + dip);
  if (at) {
    shot.target[0] += spot[0] - at[0];
    shot.target[2] += spot[2] - at[1];
  }
  return shot;
}

/** Anywhere on the rail: 0 above, 1 standing at `week`, 2 in the grass there. */
export function shotAt(height: number, week: number, place: Place): Shot {
  const h = clamp(height, 0, 2);
  if (h === 0) return above(place);
  if (h === 1) return today(week, place);
  if (h === 2) return inside(week, place);
  if (h < 1 && place.flat) return liftOff(week, place, h);
  return h < 1
    ? between(
        above(place),
        today(week, place),
        h,
        place.aspect < TURNS ? 3.5 : undefined,
      )
    : between(today(week, place), inside(week, place), h - 1);
}

/** How far somebody has walked round a shot, in radians. */
export interface Turn {
  yaw: number;
  pitch: number;
}

/** The highest you can climb while looking round. */
const STEEP = 78 * DEG;
/** And the lowest, unless the shot itself is lower. */
const LOW = 2.5 * DEG;

/**
 * The same shot from further round. It goes round whatever the lens is on, and
 * steps over the grass instead of through it.
 */
export function turned(shot: Shot, { yaw, pitch }: Turn, place: Place): Shot {
  if (!yaw && !pitch) return shot;
  const azimuth = shot.azimuth + yaw;
  const least = Math.min(shot.elevation, LOW);
  const elevation = clamp(shot.elevation + pitch, least, STEEP);
  const back = behind(azimuth, elevation);
  const [x, , z] = shot.target.map((v, i) => v + back[i] * shot.distance);
  // Between the middles of the four patches it's over, so it never steps.
  const [w, d] = [Math.floor(x - 0.5), Math.floor(z - 0.5)];
  const [u, v] = [x - 0.5 - w, z - 0.5 - d];
  const stands = (i: number, j: number) =>
    i < 0 || j < 0 || i >= place.weeks || j > 6
      ? 0
      : (place.tall?.(i, j) ?? 0) * shot.grow;
  const over = mix(
    mix(stands(w, d), stands(w + 1, d), u),
    mix(stands(w, d + 1), stands(w + 1, d + 1), u),
    v,
  );
  // The shot it started from was looked at, so it's allowed what it had there.
  const away = smooth(Math.hypot(yaw, pitch) / 0.35);
  const clear = Math.asin(
    clamp((over + 0.12 - shot.target[1]) / shot.distance, -1, 0.98),
  );
  return {
    ...shot,
    azimuth,
    elevation: mix(elevation, Math.max(elevation, clear), away),
  };
}

export function look(shot: Shot, aspect: number): Camera {
  const { azimuth, elevation, target, distance } = shot;
  const back = behind(azimuth, elevation);
  const tanY = Math.tan(shot.fov / 2);
  return {
    ...shot,
    eye: target.map((v, i) => v + back[i] * distance) as Vec3,
    // From the angles, not from a world up, so straight down is fine too.
    right: [Math.cos(azimuth), 0, -Math.sin(azimuth)],
    up: [
      -Math.sin(elevation) * Math.sin(azimuth),
      Math.cos(elevation),
      -Math.sin(elevation) * Math.cos(azimuth),
    ],
    fwd: back.map((v) => -v) as Vec3,
    tanX: tanY * aspect,
    tanY,
  };
}

const dot = (a: Vec3, b: Vec3): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * World to clip, column by column, with depth from -1 at the lens to 1.
 */
export function matrix(c: Camera, near: number, far: number): number[] {
  const row = (axis: Vec3, scale: number) => [
    ...axis.map((v) => v / scale),
    -dot(axis, c.eye) / scale,
  ];
  const ahead = row(c.fwd, 1);
  const depth = ahead.map(
    (v, i) =>
      (v * (far + near)) / (far - near) -
      (i === 3 ? (2 * far * near) / (far - near) : 0),
  );
  const rows = [row(c.right, c.tanX), row(c.up, c.tanY), depth, ahead];
  return [0, 1, 2, 3].flatMap((k) => rows.map((r) => r[k]));
}

/** World to 0–1 across and down the picture, plus how far in front it is. */
export function project(c: Camera, p: Vec3): [number, number, number] {
  const d = p.map((v, i) => v - c.eye[i]) as Vec3;
  const w = dot(d, c.fwd);
  return [
    0.5 + dot(d, c.right) / (w * c.tanX) / 2,
    0.5 - dot(d, c.up) / (w * c.tanY) / 2,
    w,
  ];
}

/** The same for something as far away as the sun. */
export const projectSky = (
  c: Camera,
  direction: Vec3,
): [number, number, number] =>
  project(c, c.eye.map((v, i) => v + direction[i]) as Vec3);

/** The box a patch fills on the picture, 0–1, with `tall` patches of grass on it. */
export function patchBox(
  c: Camera,
  week: number,
  weekday: number,
  tall = 0,
): { x: number; y: number; width: number; height: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const x of [week, week + 1])
    for (const z of [weekday, weekday + 1])
      for (const y of [0, tall * c.grow]) {
        const [u, v, w] = project(c, [x, y, z]);
        if (w <= 0.05) continue;
        xs.push(u);
        ys.push(v);
      }
  if (!xs.length) return { x: -1, y: -1, width: 0, height: 0 };
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return {
    x,
    y,
    width: Math.max(...xs) - x,
    height: Math.max(...ys) - y,
  };
}

/** The way a spot on the picture looks, one patch deep. */
export const ray = (c: Camera, u: number, v: number): Vec3 =>
  c.fwd.map(
    (f, i) =>
      f + c.right[i] * (u * 2 - 1) * c.tanX + c.up[i] * (1 - v * 2) * c.tanY,
  ) as Vec3;

/** Where a spot on the picture meets the ground, or the plane at `y`. */
export function ground(
  c: Camera,
  u: number,
  v: number,
  y = 0,
): [number, number] | null {
  const d = ray(c, u, v);
  const t = (y - c.eye[1]) / d[1];
  if (!(t > 0) || t > 2000) return null;
  return [c.eye[0] + d[0] * t, c.eye[2] + d[2] * t];
}

/**
 * The patch a spot on the picture shows: the first grass a line from the lens
 * runs into, or the soil behind it. Walks the patches one by one.
 */
export function pick(
  c: Camera,
  u: number,
  v: number,
  { weeks, tall }: Place,
): [number, number] | null {
  const d = ray(c, u, v);
  const [x0, y0, z0] = c.eye;
  // Where the line enters and leaves the bed.
  let enter = 0;
  let leave = d[1] < 0 ? -y0 / d[1] : 2000;
  for (const [p, q, size] of [
    [x0, d[0], weeks],
    [z0, d[2], 7],
  ]) {
    if (Math.abs(q) < 1e-9) {
      if (p < 0 || p >= size) return null;
      continue;
    }
    const [a, b] = [-p / q, (size - p) / q];
    enter = Math.max(enter, Math.min(a, b));
    leave = Math.min(leave, Math.max(a, b));
  }
  let t = enter;
  while (t <= leave) {
    // a hair further on, so it's inside the next patch and not on the line
    const at = t + 1e-5 * Math.max(1, t);
    const week = Math.floor(x0 + d[0] * at);
    const row = Math.floor(z0 + d[2] * at);
    if (week < 0 || row < 0 || week >= weeks || row > 6) return null;
    const next = (p: number, q: number, cell: number) =>
      q > 1e-9 ? (cell + 1 - p) / q : q < -1e-9 ? (cell - p) / q : Infinity;
    const out = Math.min(next(x0, d[0], week), next(z0, d[2], row));
    const low = y0 + d[1] * (d[1] < 0 ? Math.min(out, leave) : at);
    if (low <= Math.max(0.01, (tall?.(week, row) ?? 0) * c.grow * 0.8))
      return [week, row];
    t = Math.max(out, at);
  }
  return null;
}

/**
 * Where a hand held out at a spot on the picture would touch: the first grass
 * on the way there, near its top, or the ground. A little above the grass it
 * still brushes the heads. Null is sky.
 */
export function reach(
  c: Camera,
  u: number,
  v: number,
  { weeks, tall }: Place,
): [number, number] | null {
  const d = ray(c, u, v);
  const [x0, y0, z0] = c.eye;
  const at = (t: number): [number, number] => [x0 + d[0] * t, z0 + d[2] * t];
  const step = 0.12;
  // nothing's taller than this, so there's nothing to feel for before it
  const first = y0 > 1.6 && d[1] < 0 ? (1.6 - y0) / d[1] : 0;
  let near = 0.3;
  let brushed: [number, number] | null = null;
  for (let t = Math.max(1, first); t < first + 90; t += step) {
    const [x, z] = at(t);
    const y = y0 + d[1] * t;
    if (y <= 0) return at(-y0 / d[1]);
    if (y > 1.6 && d[1] >= 0) break;
    if (x < 0 || z < 0 || x >= weeks || z >= 7) continue;
    const over = y - (tall?.(Math.floor(x), Math.floor(z)) ?? 0) * c.grow * 0.9;
    if (over <= 0) return [x, z];
    if (over < near) [near, brushed] = [over, [x, z]];
  }
  return brushed ?? ground(c, u, v);
}

/**
 * How wide something `distance` patches away smears, as a share of the
 * picture's height. A real lens: nothing at the focus, a limit far behind it.
 */
export const blurAt = (c: Camera, distance: number): number =>
  (c.lens * Math.abs(1 / c.focus - 1 / Math.max(0.05, distance))) /
  (2 * c.tanY);

const TRAVEL = 3.4;
/** Out of the flat graph and back into it: a switch, not a journey. */
export const SWITCH = { on: 1.7, off: 0.8 };

/**
 * The two things there are to move: how high you are and which week you're at.
 * Scrolling slides along, and it stays where you leave it.
 */
export class Rail {
  height: number;
  week: number;
  private aimHeight: number;
  private aimWeek: number;
  private trip: {
    height: number;
    week: number;
    t: number;
    seconds: number;
    /** It's a switch: most of the way there at once, and then it settles. */
    quick: boolean;
  } | null = null;

  /** `calm` cuts from one place to the next instead of travelling. */
  constructor(
    view: View,
    week: number,
    private readonly weeks: number,
    private readonly calm = false,
  ) {
    this.height = this.aimHeight = VIEWS.indexOf(view);
    this.week = this.aimWeek = clamp(week, 0, weeks - 1);
  }

  /** The view it's at, or on its way to. */
  get view(): View {
    return VIEWS[Math.round(this.aimHeight)];
  }
  /** The week it's at, or on its way to. */
  get heading(): number {
    return Math.round(this.aimWeek);
  }
  get moving(): boolean {
    return (
      this.trip !== null ||
      Math.abs(this.height - this.aimHeight) > 1e-4 ||
      Math.abs(this.week - this.aimWeek) > 1e-3
    );
  }

  /** From the flat graph down into it. */
  open(): void {
    this.height = this.aimHeight = 0;
    this.go("today", this.aimWeek, SWITCH.on);
  }

  /** And back up out of it, from wherever. */
  close(): void {
    this.go("above", this.aimWeek, SWITCH.off);
  }

  go(view: View, week = this.aimWeek, seconds?: number): void {
    this.aimHeight = VIEWS.indexOf(view);
    this.aimWeek = clamp(week, 0, this.weeks - 1);
    if (this.calm) {
      this.height = this.aimHeight;
      this.week = this.aimWeek;
      this.trip = null;
      return;
    }
    const far = Math.abs(this.aimHeight - this.height);
    this.trip = {
      height: this.height,
      week: this.week,
      t: 0,
      quick: !!seconds && view !== "above",
      seconds: seconds ?? (far > 0.5 ? TRAVEL * Math.sqrt(far) : 1.6),
    };
  }

  /** Where a wheel or a finger has got to with it. */
  get reached(): number {
    return this.aimHeight;
  }

  /** A nudge from a wheel or a finger, in heights and weeks. It stays there. */
  slide(height: number, week: number): void {
    this.trip = null;
    // the flat graph is only for coming and going
    this.aimHeight = clamp(this.aimHeight + height, 1, 2);
    this.aimWeek = clamp(this.aimWeek + week, 0, this.weeks - 1);
  }

  step(dt: number): void {
    if (this.trip) {
      const { trip } = this;
      trip.t = Math.min(1, trip.t + dt / trip.seconds);
      const k = ease(trip.quick ? trip.t ** 0.62 : trip.t);
      this.height = mix(trip.height, this.aimHeight, k);
      this.week = mix(trip.week, this.aimWeek, k);
      if (trip.t >= 1) this.trip = null;
      return;
    }
    const k = this.calm ? 1 : 1 - Math.exp(-dt * 6);
    this.height = mix(this.height, this.aimHeight, k);
    this.week = mix(this.week, this.aimWeek, k);
  }
}
