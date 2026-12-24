import { isOver, type Bed, type BedDay } from "../bed";

/**
 * The garden round the grass: edging, stones, signs, the thread along the
 * longest streak, the dug plots, and the small things each season leaves.
 * Pure data with no drawing in it, so both engines stand in the same place.
 *
 * How an engine uses it:
 *
 *   const garden = layGarden(bed, { tall });       // again when `tall` flips
 *   const atlas = await paintSigns(garden.signs);  // signs.ts, upload once
 *   buffer(packBlocks(garden.blocks));             // STRIDE.block floats each
 *   buffer(packPosts(garden.posts));               // STRIDE.post
 *   buffer(packSmall(garden.small));               // STRIDE.small
 *   buffer(packSigns(garden.signs, atlas));        // STRIDE.sign
 *   texture(packPlots(garden));                    // 7 wide, a row to a week
 *   garden.thread                                  // x, y, z, along: a polyline
 *
 *   // every frame the camera moves, two floats a sign: how solid, how big
 *   shown = showSigns(garden.signs, above, see, shown);
 *
 * Units and axes are the bed's (see ../bed.ts): one patch is 1, x is weeks, z is
 * weekdays, y is up from the level of the paths' rim. Turns are radians about y,
 * anticlockwise from above. Colours are linear and are what the thing is in
 * white light; the hour and the tint are the engine's to add.
 *
 * Easy to miss:
 *
 * - From above there's only the grid, its edging (FROM_ABOVE) and the lying
 *   signs. Fade the stones, clods, posts, thread and small things out on the way
 *   up, or they're dirt on the graph.
 * - Draw the lying signs 0.3 up. The ground outside rolls, and would cut them.
 * - `small` is packed by kind with what lies first and what stands after, so
 *   it's two draws and no sorting.
 * - `loud` signs and the thread are GLOW, everything else that's lettered is
 *   CUT. If your film curve makes the two alike, push GLOW, not CUT.
 *
 * Nothing here is random between runs. A brick keeps its chips when the bed is
 * laid again, because its seed is where it stands.
 */
export interface Garden {
  weeks: number;
  /** Bricks, stones and clods: one rounded box, see `block()`. */
  blocks: Block[];
  signs: Sign[];
  /** What the thread is tied to. */
  posts: Post[];
  /** x, y, z and how far along it that is, in patches. Empty: no streak. */
  thread: Float32Array;
  /** The days that were, by week * 7 + weekday. Missing: no such day. */
  plots: Map<number, Plot>;
  /** Fallen and growing things you find when you come down. */
  small: Small[];
}

export type Rgb = [number, number, number];

export type BlockKind = "brick" | "month" | "stone" | "clod";
export interface Block {
  kind: BlockKind;
  /** Its middle. */
  x: number;
  y: number;
  z: number;
  turn: number;
  /** Lean along its own length. */
  tip: number;
  /** Half its size each way, before the turn. */
  half: [number, number, number];
  /** Radius of its corners. */
  round: number;
  colour: Rgb;
  /** 0-1. Chips, stains and moss come from this. */
  seed: number;
}

export type SignKind =
  "month" | "weekday" | "today" | "best" | "streak" | "date";
export interface Line {
  text: string;
  /** Against `Sign.em`. */
  size: number;
}
export interface Sign {
  kind: SignKind;
  /**
   * `standing`: a plate on a stake, for when you're down in the garden.
   * `above`: only its letters, lying flat round the graph, where GitHub has them.
   */
  when: "standing" | "above";
  lines: Line[];
  /** Standing: where its stake goes in. Lying: the middle of the words. */
  x: number;
  z: number;
  /** Height of its letters, in patches. The plate is `plateOf(lines)` ems. */
  em: number;
  /** Standing: ground to the bottom of the plate. */
  stake: number;
  /** Off square to you, radians, and how far it leans back. */
  turn: number;
  lean: number;
  /** Lying: which way along the ground its words run, x and z. */
  along: [number, number];
  /** The ones that say something are in the thread's orange. */
  loud: boolean;
  /** Which goes first when two want the same spot. */
  rank: number;
  seed: number;
}

export interface Post {
  x: number;
  z: number;
  height: number;
  /** Lean along x and z, as slopes. */
  leanX: number;
  leanZ: number;
  /** The first and last have a knot and a tail of thread. */
  end: boolean;
  seed: number;
}

export interface Plot {
  week: number;
  weekday: number;
  /** 0: bare. */
  growth: number;
  /** How far it's heaped over the path. Bare ones stand higher: nothing sat on them. */
  rise: number;
  /** 0 raked smooth, 1 thrown up in lumps. */
  rough: number;
  /** Which way the fork went through it. */
  rake: number;
  /** 0 just turned, 1 dried pale. */
  dry: number;
  seed: number;
}

export type SmallKind =
  "leaf" | "petal" | "snowdrop" | "poppy" | "clock" | "bloom";
export interface Small {
  kind: SmallKind;
  x: number;
  z: number;
  turn: number;
  /** Across a leaf or a flower. */
  size: number;
  /** 0 flat on the ground. More: it grows, and this is where its flower is. */
  tall: number;
  /** How far a leaf's edges have come up as it dried, 0-1. */
  curl: number;
  colour: Rgb;
  seed: number;
}

// --- shared measurements ---------------------------------------------------------

/** Half the width of a plot. GitHub's squares are 11 wide on a pitch of 14. */
export const HALF = 0.39;
/** The paths between plots are trodden this far under the ground outside. */
export const PATH = 0.045;
/** Where things stand on Saturday's side, z. */
const EDGE = 7.24;
const THREAD = 7.46;
const SIGNS = 7.95;

const BRICKS: [Rgb, Rgb] = [
  [0.062, 0.032, 0.024],
  [0.12, 0.056, 0.036],
];
const PALE: Rgb = [0.33, 0.3, 0.255];
const STONES: [Rgb, Rgb] = [
  [0.05, 0.055, 0.066],
  [0.15, 0.135, 0.12],
];
const CLOD: Rgb = [0.062, 0.045, 0.034];
/**
 * Seen from straight above, bricks go quiet and only say where a month starts.
 * Mix each block's colour to these; stones and clods aren't drawn at all.
 */
export const FROM_ABOVE: Record<"brick" | "month", Rgb> = {
  brick: [0.0095, 0.012, 0.0165],
  month: [0.05, 0.055, 0.065],
};
/** The thread in white light. `--color-stitch`, linear. */
export const STITCH: Rgb = [0.8, 0.39, 0.2];
/**
 * What to draw it with when the sun is low, and the loud signs' letters too.
 * STITCH is pale already, and a warm light and a film curve on top of it leave
 * the same cream as every other sign.
 */
export const GLOW: Rgb = [1.5, 0.46, 0.1];
/** Half the thread's thickness, in patches. Never thinner than a pixel. */
export const THREAD_HALF = 0.013;

export const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(
  " ",
);
export const WEEKDAYS = "sun mon tue wed thu fri sat".split(" ");

// --- small sums --------------------------------------------------------------------

const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix3 = (a: Rgb, b: Rgb, t: number): Rgb => [
  mix(a[0], b[0], t),
  mix(a[1], b[1], t),
  mix(a[2], b[2], t),
];

/** A stream of numbers that belongs to one spot and is the same every time. */
export function rngAt(what: number, x: number, z = 0): () => number {
  let s =
    (Math.imul(what + 1, 0x9e3779b1) ^
      Math.imul(Math.round(x * 64) + 7, 0x85ebca6b) ^
      Math.imul(Math.round(z * 64) + 3, 0xc2b2ae35)) |
    0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How near a day is to a time of year, 1 at `peak` and 0 at `width` away. */
export function during(season: number, peak: number, width: number): number {
  const d = Math.abs(((season - peak + 1.5) % 1) - 0.5);
  return clamp(1 - d / width);
}
/** How white the tips are, for the engines' blades: most in the middle of January. */
export const frostAt = (season: number): number => during(season, 0.04, 0.17);

// --- laying it out -------------------------------------------------------------------

export interface Shape {
  /** An upright window: the year runs up the screen and there's no room beside it. */
  tall?: boolean;
}

export function layGarden(bed: Bed, shape: Shape = {}): Garden {
  const plots = dig(bed);
  const streak = longest(bed);
  const { posts, thread } = tie(streak);
  return {
    weeks: bed.weeks,
    blocks: bed.weeks ? [...edge(bed), ...stones(bed), ...clods(plots)] : [],
    signs: signsFor(bed, shape.tall ?? false, streak),
    posts,
    thread,
    plots,
    small: seasons(bed),
  };
}

/** Each month at the first whole week it owns, where GitHub writes its name. */
export function monthStarts(bed: Bed): { week: number; month: number }[] {
  const out: { week: number; month: number }[] = [];
  let last = "";
  for (const d of bed.days) {
    const month = d.date.slice(0, 7);
    if (month === last || (d.weekday > 0 && last)) continue;
    // the first days can be the tail of a month, with no room for its name
    if (out.length === 1 && d.week - out[0].week < 3) out.pop();
    out.push({ week: d.week, month: Number(month.slice(5)) - 1 });
    last = month;
  }
  return out;
}

/** The longest run of days, and the latest of them if two are as long. */
export function longest(bed: Bed): { from: BedDay; to: BedDay } | null {
  if (bed.longestStreak < 3) return null;
  let run = 0;
  for (let i = bed.days.length - 1; i >= 0; i--) {
    run = bed.days[i].count ? run + 1 : 0;
    if (run === bed.longestStreak)
      return { from: bed.days[i], to: bed.days[i + run - 1] };
  }
  return null;
}

/** The week with the most in it. */
export function bestWeek(bed: Bed): { week: number; count: number } | null {
  if (!bed.activeDays) return null;
  const sums = new Array<number>(bed.weeks).fill(0);
  for (const d of bed.days) sums[d.week] += d.count;
  const count = Math.max(...sums);
  return { week: sums.lastIndexOf(count), count };
}

/** One brick to a week down both sides, so weeks can be counted in a still. */
function edge(bed: Bed): Block[] {
  const starts = new Set(monthStarts(bed).map((m) => m.week));
  const lay = (x: number, z: number, turn: number, pale: boolean): Block => {
    const r = rngAt(1, x, z);
    return {
      kind: pale ? "month" : "brick",
      x: x + (r() - 0.5) * 0.03,
      y: 0.035 + (r() - 0.5) * 0.035,
      z: z + (r() - 0.5) * 0.05,
      turn: turn + (r() - 0.5) * 0.09,
      tip: (r() - 0.5) * 0.12,
      half: [0.455 + (r() - 0.5) * 0.02, 0.105, 0.15],
      round: 0.035,
      colour: pale
        ? mix3(PALE, [PALE[0] * 0.86, PALE[1] * 0.86, PALE[2] * 0.86], r())
        : mix3(BRICKS[0], BRICKS[1], r()),
      seed: r(),
    };
  };
  const out: Block[] = [];
  for (let w = 0; w < bed.weeks; w++)
    for (const z of [EDGE, 7 - EDGE])
      out.push(lay(w + 0.5, z, 0, starts.has(w)));
  for (let d = 0; d < 7; d++)
    for (const x of [bed.weeks + EDGE - 7, 7 - EDGE])
      out.push(lay(x, d + 0.5, Math.PI / 2, false));
  // the rows stop short of each other, so half a brick closes each corner
  for (const x of [-0.2, bed.weeks + 0.2])
    for (const z of [-0.2, 7.2]) {
      const brick = lay(x, z, 0, false);
      out.push({ ...brick, half: [0.185, brick.half[1], 0.18] });
    }
  return out;
}

/** Stones that came up with the digging, thrown out past the edge. */
function stones(bed: Bed): Block[] {
  const out: Block[] = [];
  const put = (x: number, z: number, r: () => number) => {
    const size = 0.025 + r() ** 3 * 0.1;
    const half: Block["half"] = [
      size * (1 + r() * 0.7),
      size * (0.5 + r() * 0.3),
      size,
    ];
    out.push({
      kind: "stone",
      x,
      y: size * 0.2,
      z,
      turn: r() * Math.PI * 2,
      tip: (r() - 0.5) * 0.3,
      half,
      round: Math.min(...half),
      colour: mix3(STONES[0], STONES[1], r() ** 2),
      seed: r(),
    });
  };
  for (let x = -5; x < bed.weeks + 8; x++) {
    const r = rngAt(2, x);
    for (const side of [0, 1])
      for (let n = r() < 0.75 ? 1 + Math.floor(r() * 2) : 0; n > 0; n--) {
        const out_ = 0.45 + r() ** 1.8 * 6;
        put(x + r(), side ? EDGE + 0.1 + out_ : 6.9 - EDGE - out_, r);
      }
  }
  // a few past today, which is where you're standing
  for (let i = 0; i < 9; i++) {
    const r = rngAt(3, i);
    put(bed.weeks + 1.3 + r() ** 1.4 * 5, i + (r() - 0.5) * 1.6, r);
  }
  return out;
}

function dig(bed: Bed): Map<number, Plot> {
  const out = new Map<number, Plot>();
  for (const d of bed.days) {
    const r = rngAt(4, d.week, d.weekday);
    const bare = d.growth <= 0;
    out.set(d.week * 7 + d.weekday, {
      week: d.week,
      weekday: d.weekday,
      growth: d.growth,
      rise: bare ? 0.058 + r() * 0.04 : 0.05 + r() * 0.015,
      rough: bare ? 0.7 + r() * 0.3 : 0.35 + r() * 0.2,
      // whoever dug it went the same way each time, near enough
      rake: 0.35 + (r() - 0.5) * 0.5 + (r() < 0.12 ? Math.PI / 2 : 0),
      dry: clamp(0.35 + (r() - 0.5) * 0.7 + during(d.season, 0.54, 0.2) * 0.35),
      seed: r(),
    });
  }
  return out;
}

/** The biggest lumps on bare plots, real enough to have a shadow. */
function clods(plots: Map<number, Plot>): Block[] {
  const bare = [...plots.values()].filter((p) => !p.growth);
  // an empty year has hundreds of bare plots: share out what there is
  const each = Math.min(1.6, 190 / Math.max(1, bare.length));
  const out: Block[] = [];
  for (const p of bare) {
    const r = rngAt(5, p.week, p.weekday);
    for (let n = Math.floor(each + r()); n > 0; n--) {
      const size = 0.03 + r() ** 2 * 0.045;
      const half: Block["half"] = [
        size * (1 + r() * 0.5),
        size * (0.6 + r() * 0.3),
        size,
      ];
      const shade = 0.7 + r() * 0.5 + p.dry * 0.3;
      out.push({
        kind: "clod",
        x: p.week + 0.5 + (r() - 0.5) * 0.6,
        y: p.rise - PATH + size * 0.25,
        z: p.weekday + 0.5 + (r() - 0.5) * 0.6,
        turn: r() * Math.PI * 2,
        tip: (r() - 0.5) * 0.6,
        half,
        round: Math.min(...half) * 0.8,
        colour: [CLOD[0] * shade, CLOD[1] * shade, CLOD[2] * shade],
        seed: r(),
      });
    }
  }
  return out;
}

/** Orange thread from peg to peg, from the streak's first day to its last. */
function tie(streak: ReturnType<typeof longest>): {
  posts: Post[];
  thread: Float32Array;
} {
  if (!streak) return { posts: [], thread: new Float32Array(0) };
  const from = streak.from.week + streak.from.weekday / 7;
  const to = streak.to.week + (streak.to.weekday + 1) / 7;
  const spans = Math.max(1, Math.round((to - from) / 3.2));
  const posts: Post[] = [];
  for (let i = 0; i <= spans; i++) {
    const x = mix(from, to, i / spans);
    const r = rngAt(6, x);
    posts.push({
      x,
      z: THREAD,
      height: 0.27 + r() * 0.04,
      leanX: (r() - 0.5) * 0.16,
      leanZ: (r() - 0.5) * 0.12,
      end: i === 0 || i === spans,
      seed: r(),
    });
  }
  const STEPS = 14;
  const points: number[] = [];
  let long = 0;
  const tied = (p: Post) => {
    const y = p.height * 0.86;
    return [p.x + p.leanX * y, y, p.z + p.leanZ * y];
  };
  for (let i = 0; i < spans; i++) {
    const a = tied(posts[i]);
    const b = tied(posts[i + 1]);
    const span = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const sag = 0.022 * span * (0.7 + posts[i].seed * 0.6);
    for (let k = i ? 1 : 0; k <= STEPS; k++) {
      const t = k / STEPS;
      points.push(
        mix(a[0], b[0], t),
        mix(a[1], b[1], t) - sag * 4 * t * (1 - t),
        mix(a[2], b[2], t),
        long + span * t,
      );
    }
    long += span;
  }
  return { posts, thread: new Float32Array(points) };
}

// --- signs ---------------------------------------------------------------------------

/** 958, 12,345, 123k: never more than six characters. */
export function short(n: number): string {
  if (n < 100_000) return n.toLocaleString("en-US");
  return n < 999_500 ? `${Math.round(n / 1000)}k` : `${(n / 1e6).toFixed(1)}m`;
}

function signsFor(
  bed: Bed,
  tall: boolean,
  streak: ReturnType<typeof longest>,
): Sign[] {
  const out: Sign[] = [];
  const last = bed.days[bed.days.length - 1];
  if (!last) return out;
  const months = monthStarts(bed);

  const stand = (
    s: Pick<Sign, "kind" | "x" | "z" | "em" | "rank"> & {
      lines: Line[];
      stake: number;
    },
  ) => {
    const r = rngAt(7, s.x, s.z);
    out.push({
      when: "standing",
      along: [1, 0],
      turn: (r() - 0.5) * 0.16,
      lean: 0.16 + r() * 0.1,
      loud: s.kind !== "month" && s.kind !== "weekday",
      seed: r(),
      ...s,
    });
  };
  for (const m of months)
    stand({
      kind: "month",
      lines: [{ text: MONTHS[m.month], size: 1 }],
      x: m.week + 0.5,
      z: SIGNS,
      em: 0.26,
      stake: 0.24,
      rank: 2,
    });
  for (let d = 0; d < 7; d++) {
    const today = d === last.weekday;
    stand({
      kind: today ? "today" : "weekday",
      lines: today
        ? [
            { text: isOver(bed) ? "31 dec" : "today", size: 1 },
            { text: WEEKDAYS[d], size: 0.72 },
          ]
        : [{ text: WEEKDAYS[d], size: 1 }],
      x: bed.weeks + 0.66,
      z: d + 0.5,
      em: 0.215,
      stake: 0.13,
      rank: today ? 6 : 3,
    });
  }

  // the two that brag stand a row further out, clear of the months and each other
  const row = tall ? SIGNS + 0.35 : SIGNS + 1.4;
  /** Weeks spoken for in that row, and how near is too near. */
  const taken: [week: number, room: number][] = [];
  // in a narrow window there's one row for them all
  if (tall) for (const m of months) taken.push([m.week + 0.5, 1.4]);
  const clear = (x: number) => taken.every(([t, r]) => Math.abs(t - x) >= r);
  /** The nearest clear spot to `x` that's between two others, if there is one. */
  const free = (x: number, from: number, to: number) => {
    for (let off = 0; off <= to - from; off += 0.25)
      for (const at of [x - off, x + off])
        if (at >= from && at <= to && clear(at)) return at;
    return null;
  };
  const best = bestWeek(bed);
  if (best && best.count >= 10 && bed.activeDays >= 14) {
    // its own week is the point of it, so it chooses first
    const own = best.week + 0.5;
    const x = free(own, 0.5, bed.weeks - 0.5) ?? own;
    // one behind the other they overlap on the picture long before they touch,
    // and sooner the further back they are, where they're drawn bigger
    taken.push([x, 4 + (bed.weeks - x) * 0.13]);
    stand({
      kind: "best",
      lines: [
        { text: short(best.count), size: 1 },
        { text: "best week", size: 0.6 },
      ],
      x,
      z: row,
      em: 0.3,
      stake: 0.24,
      rank: 4,
    });
  }
  if (streak && bed.longestStreak >= 5) {
    // by its near end, which is where you'll be looking at it from, or further
    // back along the thread. A short one can go out a row instead, or where
    // there's only the one row, a step past its ends: any further and it would
    // be talking about somebody else's weeks.
    const from = streak.from.week + 0.5;
    const end = Math.max(from, streak.to.week - 0.6);
    const along = free(end, from, end);
    const x = along ?? (tall ? free(end, from - 2, end + 2) : null) ?? end;
    stand({
      kind: "streak",
      lines: [
        { text: `${short(bed.longestStreak)} days`, size: 1 },
        { text: "in a row", size: 0.6 },
      ],
      x,
      z: along === null && !tall ? row + 2 + (bed.weeks - x) * 0.05 : row,
      em: 0.3,
      stake: 0.24,
      // where there's room for one of the two, a long one wins
      rank: bed.longestStreak >= 21 ? 5 : 3.5,
    });
  }
  // in a year with next to nothing in it, what did grow has its date beside it
  if (bed.activeDays > 0 && bed.activeDays <= 12) {
    const grew = new Set(
      bed.days.filter((d) => d.count).map((d) => d.week * 7 + d.weekday),
    );
    let before: BedDay | null = null;
    for (const d of bed.days) {
      if (!d.count) continue;
      const near = before && Date.parse(d.date) - Date.parse(before.date) < 4e8;
      before = d;
      // days close together share the first one's
      if (near) continue;
      // on whichever side is bare, so it's in front of nothing that grew. The
      // edging is on the far side of Saturday.
      const taken = grew.has(d.week * 7 + d.weekday + 1);
      const side = d.weekday === 6 || (taken && d.weekday > 0) ? -0.3 : 1.3;
      stand({
        kind: "date",
        lines: [
          {
            text: `${Number(d.date.slice(8))} ${MONTHS[Number(d.date.slice(5, 7)) - 1]}`,
            size: 1,
          },
        ],
        x: d.week + 0.9,
        z: d.weekday + side,
        // the only thing in the year is what you came to see
        em: bed.activeDays <= 3 ? 0.24 : 0.17,
        stake: 0.13,
        rank: 5,
      });
    }
  }

  // flat round the graph: months along the top and three weekdays at the left,
  // or, when the year runs up the screen, months at the left and the week below
  const lie = (kind: SignKind, text: string, x: number, z: number) =>
    out.push({
      kind,
      when: "above",
      lines: [{ text, size: 1 }],
      x,
      z,
      em: 0.62,
      stake: 0,
      turn: 0,
      lean: 0,
      along: tall ? [0, -1] : [1, 0],
      loud: false,
      rank: kind === "month" ? 2 : 3,
      seed: 0,
    });
  for (const m of months)
    if (tall) lie("month", MONTHS[m.month], m.week + 0.5, 8.15);
    else lie("month", MONTHS[m.month], m.week + 0.95, -1.05);
  for (let d = 0; d < 7; d++)
    // mon, wed and fri, the way GitHub has them
    if (d % 2 === 0) continue;
    else if (tall) lie("weekday", WEEKDAYS[d][0], bed.weeks + 1.05, d + 0.5);
    else lie("weekday", WEEKDAYS[d], -1.45, d + 0.5);
  return out;
}

/** Letters are about this wide against their height, spacing and all. */
const wideOf = (text: string) => {
  let w = 0;
  for (const c of text)
    w += "il,.' 1".includes(c) ? 0.33 : "mw".includes(c) ? 0.86 : 0.575;
  return w;
};
/** A sign's plate, in ems: as wide as its longest line and as high as them all. */
export function plateOf(lines: Line[]): { wide: number; high: number } {
  return {
    wide: Math.max(...lines.map((l) => wideOf(l.text) * l.size)) + 0.85,
    high: lines.reduce((h, l) => h + l.size, 0) + 0.32,
  };
}

/** A point seen from the camera, null when it's behind you. In CSS pixels. */
export interface Seen {
  x: number;
  y: number;
  /** Pixels to a patch at that distance. */
  scale: number;
  /** Patches away. */
  far: number;
}

/**
 * Which signs are worth showing from here, and how big: two floats each, how
 * solid it is and what to multiply its size by. Far ones are made bigger, as if
 * whoever put them in knew you'd be reading them from here. One whose letters
 * would still be too small to read goes, and so does one that would cover
 * another that matters more. Ease the first number over a fifth of a second
 * or so; use the second as it is, on the plate and on the stake under it.
 *
 * `above` is how far the camera has gone from standing (0) to looking straight
 * down (1). Pass the last answer back in as `was`, so nothing flickers when it's
 * a near thing.
 */
export function showSigns(
  signs: readonly Sign[],
  above: number,
  see: (x: number, y: number, z: number) => Seen | null,
  was?: Float32Array,
): Float32Array {
  const out = new Float32Array(signs.length * 2);
  const boxes: {
    i: number;
    rank: number;
    far: number;
    box: number[];
    room: number;
  }[] = [];
  signs.forEach((s, i) => {
    out[i * 2 + 1] = 1;
    const lying = s.when === "above";
    const on = lying ? smooth(0.72, 1, above) : smooth(0.55, 0.1, above);
    if (on <= 0) return;
    const plate = plateOf(s.lines);
    const p = see(s.x, 0, s.z);
    if (!p) return;
    const em = s.em * p.scale;
    // and all of them on a small window, as far as there's room for
    const far = lying ? 1 : clamp((p.far / 13) ** 0.8, 0.6, 2.6);
    // (a near one that was made smaller gets that back first)
    const most = Math.max(1.45 * far, lying ? 0 : 1.7);
    const grow = clamp(10.6 / Math.max(em, 0.01), far, most);
    out[i * 2 + 1] = grow;
    const held = was && was[i * 2] > 0.5 ? 1 : 0;
    const legible = smooth(7.5 - held, 9.5 - held, em * grow);
    // right in front of your nose it's only in the way
    const clear = lying ? 1 : smooth(1.5, 2.8, p.far);
    out[i * 2] = on * legible * clear;
    if (out[i * 2] <= 0) return;
    // up its stake, which grows with it
    const y = lying
      ? p.y
      : p.y - (s.stake * p.scale + (plate.high * em) / 2) * grow;
    const w = (plate.wide * em * grow) / 2;
    const h = (plate.high * em * grow) / 2;
    boxes.push({
      i,
      rank: s.rank,
      far: p.far,
      box: [p.x - w, y - h, p.x + w, y + h],
      // plates that touch read as one, so leave a third of a letter between.
      // The days are a row, and a row can stand closer than a queue
      room:
        em *
        grow *
        (s.kind === "weekday" || s.kind === "today" ? 0.12 : 0.34) *
        (held ? 0.6 : 1),
    });
  });
  boxes.sort((a, b) => b.rank - a.rank || a.far - b.far);
  const kept: number[][] = [];
  for (const { i, box, room } of boxes) {
    const over = kept.some(
      (k) =>
        box[0] - room < k[2] &&
        box[2] + room > k[0] &&
        box[1] - room < k[3] &&
        box[3] + room > k[1],
    );
    if (over) out[i * 2] = 0;
    else kept.push(box);
  }
  return out;
}

// --- the seasons ------------------------------------------------------------------------

const pick = (from: Rgb[], t: number): Rgb =>
  from[Math.min(from.length - 1, Math.floor(t * from.length))];
const LEAVES: Rgb[] = [
  [0.19, 0.05, 0.02],
  [0.26, 0.14, 0.04],
  [0.23, 0.09, 0.026],
  [0.13, 0.07, 0.036],
];
const PETALS: Rgb[] = [
  [0.62, 0.4, 0.44],
  [0.66, 0.58, 0.56],
  [0.58, 0.31, 0.37],
];
const BLOOMS: Rgb[] = [
  [0.78, 0.5, 0.55],
  [0.8, 0.72, 0.66],
  [0.72, 0.36, 0.5],
];

/**
 * What a month leaves behind. Things that lie go where the wind puts them,
 * mostly in the paths. Things that stand only grow on days that grew, so a
 * flower never makes a bare day look like a good one.
 */
function seasons(bed: Bed): Small[] {
  const out: Small[] = [];
  const flowers = bed.quiet > 0.6;
  for (const d of bed.days) {
    const r = rngAt(8, d.week, d.weekday);
    const cx = d.week + 0.5;
    const cz = d.weekday + 0.5;
    // the first and last rows have the ground outside to drop things on too
    const outer = d.weekday === 0 || d.weekday === 6;

    const drop = (kind: "leaf" | "petal", chance: number) => {
      for (let n = chance * (outer ? 2 : 1); n > r(); n--) {
        let x = cx + (r() - 0.5);
        let z = cz + (r() - 0.5);
        const away = r();
        if (outer && away < 0.55)
          z = d.weekday ? 7.45 + r() ** 2 * 2.6 : -0.45 - r() ** 2 * 2.6;
        else if (away < 0.9) {
          if (r() < 0.5) x = d.week + (r() - 0.5) * 0.2;
          else z = d.weekday + (r() - 0.5) * 0.2;
        }
        const leaf = kind === "leaf";
        out.push({
          kind,
          x,
          z,
          turn: r() * Math.PI * 2,
          size: leaf ? 0.15 + r() * 0.12 : 0.04 + r() * 0.03,
          tall: 0,
          curl: 0.25 + r() * 0.75,
          colour: pick(leaf ? LEAVES : PETALS, r()),
          seed: r(),
        });
      }
    };
    drop("leaf", during(d.season, 0.84, 0.12) * 0.45);
    drop("petal", during(d.season, 0.3, 0.075) * 1.7);

    const grow = (
      kind: SmallKind,
      size: number,
      tall: number,
      colour: Rgb,
      loose: number,
    ) =>
      out.push({
        kind,
        x: cx + (r() - 0.5) * loose,
        z: cz + (r() - 0.5) * loose,
        turn: r() * Math.PI * 2,
        size: size * (0.85 + r() * 0.3),
        tall: tall * (0.85 + r() * 0.3),
        curl: r(),
        colour,
        seed: r(),
      });
    if (d.growth <= 0) continue;
    if (flowers) {
      grow("bloom", 0.24, 0.62, pick(BLOOMS, r()), 0.16);
      continue;
    }
    const white: Rgb = [0.72, 0.74, 0.7];
    for (let n = during(d.season, 0.11, 0.07) * 0.5; n > r(); n -= 0.3)
      grow("snowdrop", 0.05, 0.15, white, 0.7);
    // tall ones need tall grass round them, or they'd be all you saw
    if (d.growth > 0.4 && during(d.season, 0.47, 0.075) * 0.22 > r())
      grow("poppy", 0.13, 0.3 + d.growth * 0.45, [0.62, 0.035, 0.018], 0.6);
    if (d.growth > 0.3 && during(d.season, 0.6, 0.1) * 0.16 > r())
      grow("clock", 0.11, 0.28 + d.growth * 0.4, [0.6, 0.57, 0.5], 0.6);
  }
  return out;
}

// --- the ground ---------------------------------------------------------------------------

/**
 * How high the dug ground is at a spot, without its crumbs. The shaders have to
 * do the same sum, or signs and leaves will hang in the air:
 *
 *   q     = |p - middle of the plot| - (HALF - 0.07)
 *   d     = length(max(q, 0)) + min(max(q.x, q.y), 0) - 0.07
 *   heap  = smoothstep(0.085, -0.075, d) * plot.rise
 *   inBed = smoothstep(0.25, -0.02, how far outside the bed p is)
 *   y     = heap - PATH * inBed
 *
 * Break the plot's edge with the crumbs' own height, `d += (h - .5) * .11`, so
 * it crumbles and doesn't look like paving.
 */
export function groundAt(g: Garden, x: number, z: number): number {
  const week = Math.floor(x);
  const day = Math.floor(z);
  const plot = day >= 0 && day < 7 ? g.plots.get(week * 7 + day) : undefined;
  let heap = 0;
  if (plot) {
    const qx = Math.abs(x - week - 0.5) - (HALF - 0.07);
    const qz = Math.abs(z - day - 0.5) - (HALF - 0.07);
    const d =
      Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) +
      Math.min(Math.max(qx, qz), 0) -
      0.07;
    heap = (1 - smooth(-0.075, 0.085, d)) * plot.rise;
  }
  const past = Math.max(-x, x - g.weeks, -z, z - 7);
  return heap - PATH * (1 - smooth(-0.02, 0.25, past));
}

// --- for the graphics card --------------------------------------------------------------------

/** Floats to each thing in the packed arrays. All are whole vec4s. */
export const STRIDE = {
  block: 16,
  post: 8,
  small: 12,
  sign: 16,
  plot: 4,
} as const;

const BLOCKS: BlockKind[] = ["brick", "month", "stone", "clod"];
const SMALLS: SmallKind[] = [
  "leaf",
  "petal",
  "snowdrop",
  "poppy",
  "clock",
  "bloom",
];

/**
 * x y z turn | half x y z, round | r g b seed | tip, kind (0 brick, 1 a month's
 * first, 2 stone, 3 clod), 0, 0
 */
export const packBlocks = (
  blocks: readonly Block[],
): Float32Array<ArrayBuffer> =>
  new Float32Array(
    blocks.flatMap((b) => [
      ...[b.x, b.y, b.z, b.turn],
      ...[...b.half, b.round],
      ...[...b.colour, b.seed],
      ...[b.tip, BLOCKS.indexOf(b.kind), 0, 0],
    ]),
  );

/** x z height seed | lean x, lean z, end (0 or 1), 0 */
export const packPosts = (posts: readonly Post[]): Float32Array<ArrayBuffer> =>
  new Float32Array(
    posts.flatMap((p) => [
      ...[p.x, p.z, p.height, p.seed],
      ...[p.leanX, p.leanZ, p.end ? 1 : 0, 0],
    ]),
  );

/**
 * x z turn size | r g b seed | tall, curl, kind (0 leaf, 1 petal, 2 snowdrop,
 * 3 poppy, 4 dandelion clock, 5 bloom), 0. Sorted by kind.
 */
export const packSmall = (small: readonly Small[]): Float32Array<ArrayBuffer> =>
  new Float32Array(
    [...small]
      .sort((a, b) => SMALLS.indexOf(a.kind) - SMALLS.indexOf(b.kind))
      .flatMap((s) => [
        ...[s.x, s.z, s.turn, s.size],
        ...[...s.colour, s.seed],
        ...[s.tall, s.curl, SMALLS.indexOf(s.kind), 0],
      ]),
  );

/**
 * x z, plate wide and high in patches | its cell in the atlas: u v wide high |
 * stake, turn, lean, seed | along x z, loud (0 or 1), above (0 or 1)
 */
export const packSigns = (
  signs: readonly Sign[],
  atlas: { cells: ArrayLike<number> },
): Float32Array<ArrayBuffer> =>
  new Float32Array(
    signs.flatMap((s, i) => {
      const plate = plateOf(s.lines);
      return [
        ...[s.x, s.z, plate.wide * s.em, plate.high * s.em],
        ...[0, 1, 2, 3].map((k) => atlas.cells[i * 4 + k]),
        ...[s.stake, s.turn, s.lean, s.seed],
        ...[...s.along, s.loud ? 1 : 0, s.when === "above" ? 1 : 0],
      ];
    }),
  );

/**
 * RGBA, 7 wide and a row to a week: rise (-1: no such day), rough, rake, dry.
 * Row by row, so index it week * 7 + weekday.
 */
export function packPlots(g: Garden): Float32Array<ArrayBuffer> {
  const out = new Float32Array(Math.max(1, g.weeks) * 7 * STRIDE.plot);
  for (let i = 0; i < out.length; i += 4) out[i] = -1;
  for (const [i, p] of g.plots)
    out.set([p.rise, p.rough, p.rake, p.dry], i * STRIDE.plot);
  return out;
}

/**
 * The box every block is made from, five sides of it, -1 to 1, with most of its
 * points where the corners are. In the vertex shader:
 *
 *   p    = point * half
 *   core = clamp(p, -(half - round), half - round)
 *   n    = normalize(p - core)
 *   p    = core + n * (round + chips from the seed)
 *
 * then tip it (`p.y += p.x * tip`), turn it, and move it into place.
 */
export function block(cuts = 6): { points: Float32Array; index: Uint16Array } {
  const points: number[] = [];
  const index: number[] = [];
  // each side: the way it faces, and its two edges, wound to face out
  const sides: [Rgb, Rgb, Rgb][] = [
    [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ],
    [
      [-1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
    ],
    [
      [0, 1, 0],
      [0, 0, 1],
      [1, 0, 0],
    ],
    [
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
    ],
    [
      [0, 0, -1],
      [0, 1, 0],
      [1, 0, 0],
    ],
  ];
  const at = (i: number) => {
    const t = (i / cuts) * 2 - 1;
    return Math.sign(t) * Math.abs(t) ** 0.45;
  };
  for (const [o, u, v] of sides) {
    const base = points.length / 3;
    for (let j = 0; j <= cuts; j++)
      for (let i = 0; i <= cuts; i++)
        for (let k = 0; k < 3; k++)
          points.push(o[k] + u[k] * at(i) + v[k] * at(j));
    for (let j = 0; j < cuts; j++)
      for (let i = 0; i < cuts; i++) {
        const a = base + j * (cuts + 1) + i;
        index.push(a, a + 1, a + cuts + 1);
        index.push(a + 1, a + cuts + 2, a + cuts + 1);
      }
  }
  return { points: new Float32Array(points), index: new Uint16Array(index) };
}
