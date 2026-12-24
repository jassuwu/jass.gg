/**
 * AN AGENT, HELPING. The director of the skills row: who moves, what goes,
 * and when. See `skills-restraint.ts` for what the bit is.
 *
 * The live page is never touched. It is read once (`skills-page.ts`), an
 * opaque sheet of the page's own colour goes over it, and everything after
 * that is drawn on the sheet, so taking the sheet away IS the page coming
 * back. The first and last frames drawn are the page, pixel for pixel, which
 * is why neither end of the act has a seam.
 *
 * The page is load-bearing. Every visual line is a plank, bolted by the
 * layout to where the stylesheet put it. Delete one and everything above it
 * loses its layout and drops: the leaning is the solver's, not mine. What I
 * chose is the order. The header goes first because it has something to land
 * on, and it lands on the smallest word in the column: the heading `things`,
 * 39px wide, which then carries the whole top of the page. The next two
 * deletions take away what was propping the far end. By then anyone can see
 * what is holding it all up, and that is the one more thing.
 *
 * When it goes, the bolts go in the order the weight reaches them, planks
 * break into words, words become glass (`skills-gl.ts`) and the heap is
 * whatever `skills-physics.ts` says it is. After that it is the reader's: a
 * press on a word is a grab, a press anywhere else is the way out.
 *
 * Exits. Escape, a press that is not on a word, scrolling, a resize, a hidden
 * tab: the sheet is gone in the same frame. Left alone, every word flies
 * back to its own pixels first. Leaving the ROW ends a whisper, but means
 * nothing once the reader has clicked: the act owns the page by then, and
 * the page is where they are looking. Leaving the window ends their turn.
 */
import { easyOut, mayFlash, occupy, say, scenery } from "@/scripts/friend";
import { fitting, Pace } from "@/scripts/gl-rig";
import { play, stopAll } from "@/scripts/sound";

import {
  type Frame,
  type Kiln,
  sharp,
  SOFT,
  Stream,
  TEXT,
  TRAIL,
  view,
} from "./skills-gl";
import {
  ascent,
  brick,
  type Line,
  measure,
  paint,
  read,
  type Word,
  word,
} from "./skills-page";
import { type Body, DT, type Grab, type Hit, World } from "./skills-physics";
import { noise, type Noise } from "./skills-sound";

/* The glass takes a while to heat, and whoever asked can still leave. */
export { light } from "./skills-gl";
export { letGo } from "@/scripts/let-go";

/* AGENT DRAFT, both. The path is the only label the instruction gets, and it
   starts with the row's own name, so on the page it reads on from the link;
   its sentence comes from the register, which is also who says it to a screen
   reader. The report is what every one of them says afterwards. */
const FROM = "/small-change/SKILL.md";
const SECOND = {
  path: "1 file changed",
  says: "all tests pass. i deleted the tests.",
};

const Z = 40;
/* How stiff the layout is, in Hz. Softer and the lines below sag flat under
   the load, and nothing leans; stiffer and a landing does not ring. */
const BOLT = 30;
/* The agent's own colour: warm, and on nothing else here. */
const AGENT = "#ff7a45";
/* From the path to the sentence under it, where they need two lines. */
const LEAD = 13.5;

export interface Act {
  readonly whispering: boolean;
  speak(): void;
  leave(): void;
}

interface Piece {
  w: Word;
  body: Body | null;
  /** Offset from the body's centre, in the body's frame. */
  lx: number;
  ly: number;
  plank: Plank | null;
  gone: boolean;
  /** Is it on the page at all (the instruction is not)? */
  home: boolean;
  solid: number;
  want: number;
  tint: [number, number, number];
  own: number;
  deep: number;
  alpha: number;
  /** Selected span in the word's own x, relative to its centre. */
  s0: number;
  s1: number;
  /** Where it was when it started for home. */
  fx: number;
  fy: number;
  fa: number;
  go: number;
  /** Where it was a step ago, and where it last left its light. */
  px: number;
  py: number;
  /** That light. */
  air: number[];
  /** 0 is clear glass in the air, 1 has its colour. */
  calm: number;
  tx: number;
  ty: number;
}

interface Plank {
  line: Line;
  body: Body;
  pieces: Piece[];
  free: boolean;
  /** When its bolts start to go, and when it comes apart. */
  slip: number;
  due: number;
  side: number;
}

interface Pick {
  pieces: Piece[];
  /** 0..1 along the text. */
  k: number;
}

interface Speck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  t: number;
  life: number;
  /** A spark, a puff of dust, or the flash of the blow itself. */
  kind: 0 | 1 | 2;
  size: number;
  c: [number, number, number];
}

type Phase = "whisper" | "work" | "fall" | "quiet" | "play" | "home";

/* ---- colour ---- */

const oklch = (l: number, c: number, h: number): [number, number, number] => {
  const a = c * Math.cos((h * Math.PI) / 180);
  const b = c * Math.sin((h * Math.PI) / 180);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    Math.max(0, 4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z),
    Math.max(0, -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z),
    Math.max(0, -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z),
  ];
};
/* Every hue but the wordmark's. Neighbours on the page are far apart on the
   wheel, so a row stays findable in the heap. */
const HUES = [24, 258, 72, 335, 195, 300, 45, 165, 5, 232, 92, 350, 280, 150];

/* Offset, blur and strength of the light a block lets through. */
const DARK_POOLS = {
  word: [
    [4, 8, 6, 0.55],
    [10, 18, 22, 0.42],
  ],
  own: [
    [5, 10, 14, 0.8],
    [12, 20, 74, 1.5],
  ],
} as const;
const LIGHT_POOLS = {
  word: [
    [6, 12, 2.4, 0.8],
    [15, 28, 12, 0.5],
  ],
  own: [
    [12, 22, 3.5, 0.8],
    [26, 46, 24, 0.7],
  ],
} as const;

/* A hundred words crossing a page are a hundred flickers, and more than three
   of those a second can hurt someone. So nothing is at full strength while it
   moves. A loose line pales, a word in the air is thin glass with a trail of
   its own light (`skills-gl.ts`), and each takes its colour when it lands:
   the page turns once, from the floor up. */
const THIN = { dark: 0.55, light: 0.15 };
/** The ink of a word on the move, on the page and in the air. */
const PALE = { dark: [0.7, 0.7], light: [0.5, 0.4] };
/** How light a trail on white paper is, whatever its colour. */
const AIR = 0.82;
/** Milliseconds a dismissed heap takes to fade. */
const OUT = 260;

/** How much of one colour the glass keeps, as the shader's stain counts it. */
const kept = (v: number): number => -0.32 * Math.log(Math.max(v, 0.03));

/** Any colour the stylesheet can write, as the bytes the screen gets. */
const plain = (css: string): number[] => {
  const c = document
    .createElement("canvas")
    .getContext("2d", { willReadFrequently: true });
  if (!c) return [0, 0, 0];
  c.fillStyle = css;
  c.fillRect(0, 0, 1, 1);
  return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255);
};

const ease = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
const glide = (t: number): number => t * t * t * (10 + t * (-15 + 6 * t));
const clamp = (v: number, a: number, b: number): number =>
  Math.max(a, Math.min(b, v));
/* Repeatable, so a replay falls the same way. */
const rnd = (i: number): number => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};

export function begin(
  row: HTMLElement,
  asked: string,
  loud: boolean,
  kiln: Kiln,
  onEnd: () => void,
): Act | null {
  const main = document.querySelector("main");
  if (!main) return null;
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const W = innerWidth;
  const VH = innerHeight;
  const dpr = sharp();

  /* ---- the page, read ---- */

  /* Everything below is drawn where the page was at this moment. */
  const from = scrollY;
  const page = read(main, 460, -6, dpr);
  if (page.lines.length < 4) return null;
  const found = page.lines.find((l) => l.entry === "skills");
  if (!found) return null;
  const mine: Line = found;

  const machine = getComputedStyle(
    main.querySelector("header ul") ?? main,
  ).fontFamily;
  const muted = getComputedStyle(main.querySelector("h2") ?? main).color;
  const fore = getComputedStyle(main).color;
  const col = (row.parentElement ?? row).getBoundingClientRect();

  /** A sentence that is not on the page, set in the machine role. */
  const set = (
    text: string,
    x: number,
    base: number,
    fs: number,
    color: string,
    group: string,
  ): Word[] => {
    const font = `normal 400 ${fs}px ${machine}`;
    const up = ascent(font, fs, dpr);
    const adv = measure("0", font);
    return [...text.matchAll(/\S+/g)].map((m) => {
      const l = x + m.index * adv;
      const w = word(
        {
          text: m[0],
          run: { text: m[0], x: l },
          r: l + m[0].length * adv,
          font,
          color,
          ls: "0px",
          x: l,
          base,
        },
        new DOMRect(l, base - up, m[0].length * adv, fs * 1.3),
        fs,
        row,
      );
      w.group = group;
      brick(w);
      return w;
    });
  };
  /** Path, then sentence: on one line if it fits the column, two if not. */
  const lines = (
    q: { path: string; says: string },
    x: number,
    base: number,
    group: string,
  ): Word[][] => {
    const small = `normal 400 11px ${machine}`;
    const px = measure(q.path, small);
    const one = x + px + 9 + measure(q.says, `normal 400 13px ${machine}`);
    const path = set(q.path, x, base, 11, muted, group);
    if (one < Math.max(col.right, W - 40) && W > 600)
      return [[...path, ...set(q.says, x + px + 9, base, 13, fore, group)]];
    const fits =
      measure(q.says, `normal 400 11px ${machine}`) < W - col.left - 6;
    return [
      path,
      set(q.says, col.left, base + LEAD, fits ? 11 : 10, fore, group),
    ];
  };

  const name = mine.words.filter((w) => w.el.closest("a"));
  const desc = mine.words.filter((w) => !w.el.closest("a"));
  const first = lines(
    { path: FROM, says: asked },
    name[name.length - 1].r,
    mine.base,
    "skills",
  );
  const second = lines(SECOND, col.left, mine.base, "skills").flat();
  /* On the page's own line the path is one more thing beside the name; a
     second line is a line of its own. */
  const extraLine: Line | null = first[1]
    ? {
        words: [],
        base: mine.base + LEAD,
        top: mine.base + LEAD - 10,
        bottom: mine.base + LEAD + 4,
        heading: false,
        entry: "skills",
      }
    : null;

  /* ---- the stage ---- */

  const cursor = { u: 0, v: 0, w: 26, h: 32 };
  const all = [...page.words, ...first.flat(), ...second];
  const atlas = paint(all, dpr, [
    {
      w: cursor.w,
      h: cursor.h,
      at: (u, v) => {
        cursor.u = u;
        cursor.v = v;
      },
      draw: (c) => {
        const p = new Path2D(
          "M4 3 L4 20.2 L8.5 16.1 L11.3 22.6 L14.3 21.3 L11.5 14.9 L17.6 14.5 Z",
        );
        c.save();
        c.shadowColor = dark ? "rgba(0,0,0,.7)" : "rgba(0,0,0,.35)";
        c.shadowBlur = 4 * dpr;
        c.shadowOffsetY = 1.5 * dpr;
        c.fillStyle = AGENT;
        c.fill(p);
        c.restore();
        c.lineJoin = "round";
        c.lineWidth = 1.4;
        c.strokeStyle = "#fff";
        c.stroke(p);
      },
    },
  ]);

  const sheet = document.createElement("div");
  sheet.style.cssText =
    `position:fixed;inset:0;z-index:${Z};overflow:hidden;` +
    `background:var(--color-background);pointer-events:none;`;
  const { canvas } = kiln;
  canvas.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${VH}px;display:block;`;
  sheet.append(canvas);
  scenery(sheet);
  /* The name is signed in wet ink as the page loads. Asked for that early, the
     sheet leaves it a hole to dry in until the first line goes. */
  const wet = document.querySelector("[data-ink], .sig.signing");
  if (wet) {
    const { left, top, right, bottom } = wet.getBoundingClientRect();
    /* It runs a little past the letters. */
    sheet.style.clipPath = `path(evenodd,"M0 0H${W}V${VH}H0ZM${left - 24} ${top - 24}H${right + 24}V${bottom + 24}H${left - 24}Z")`;
  }

  const lime = oklch(0.9392, 0.1588, 124.39);
  const gl = view(kiln, atlas, dpr, {
    dark,
    ink: dark ? [1, 1, 1] : [0.05, 0.05, 0.06],
    on: [0.039, 0.039, 0.039],
    lamp: dark ? lime : [0, 0, 0],
    page: plain(getComputedStyle(document.body).backgroundColor),
  });
  gl.size(W, VH, fitting(W, VH));

  const release = occupy();
  const POOLS = dark ? DARK_POOLS : LIGHT_POOLS;
  const thin = dark ? THIN.dark : THIN.light;
  const [loose, aloft] = dark ? PALE.dark : PALE.light;

  /* ---- the world ---- */

  const world = new World();
  const wall = (x: number, y: number, hw: number, hh: number): void => {
    world.add({ x, y, hw, hh, fixed: true, mu: 0.7 });
  };
  wall(W / 2, VH + 200, W * 2, 200);
  wall(-200, VH - 3000, 200, 4000);
  wall(W + 200, VH - 3000, 200, 4000);

  /* The window in the footer has a frame, so it is the one thing on the page
     that stands. Words land on its sill. It is copied and not cut around,
     because the daylight it throws lies across what is falling, as it lay
     across the footer. */
  const pane = document.querySelector("[data-window]");
  const hole = pane?.getBoundingClientRect();
  const framed = !!hole?.height && hole.top < VH && hole.bottom > 0;
  if (hole && framed)
    wall(
      hole.x + hole.width / 2,
      hole.y + hole.height / 2,
      hole.width / 2,
      hole.height / 2,
    );
  let copy: CanvasRenderingContext2D | null = null;
  const lookOut = (): void => {
    const sky = framed && pane?.querySelector("canvas");
    if (!sky || !sky.width) return;
    if (!copy) {
      copy = document.createElement("canvas").getContext("2d");
      if (!copy) return;
      const at = sky.getBoundingClientRect();
      copy.canvas.style.cssText =
        `position:absolute;left:${at.x}px;top:${at.y}px;width:${at.width}px;height:${at.height}px;` +
        `mix-blend-mode:${getComputedStyle(sky).mixBlendMode};`;
      sheet.append(copy.canvas);
    }
    const c = copy.canvas;
    if (c.width !== sky.width) c.width = sky.width;
    if (c.height !== sky.height) c.height = sky.height;
    copy.clearRect(0, 0, c.width, c.height);
    copy.drawImage(sky, 0, 0);
  };

  const hues = new Map<string, number>();
  const tintOf = (g: string): [number, number, number] => {
    if (g === "jass") return oklch(0.86, 0.2, 124);
    let i = hues.get(g);
    if (i === undefined) hues.set(g, (i = hues.size));
    const h = HUES[i % HUES.length];
    /* Yellow at the others' lightness is brown. */
    const up = Math.exp(-(((h - 88) / 30) ** 2));
    return dark
      ? oklch(0.6 + up * 0.14, 0.22 - up * 0.05, h)
      : oklch(0.66 + up * 0.14, 0.23 - up * 0.03, h);
  };
  const piece = (w: Word, home: boolean): Piece => ({
    w,
    body: null,
    lx: 0,
    ly: 0,
    plank: null,
    gone: false,
    home,
    solid: 0,
    want: 0,
    /* The paragraph is one entry but four lines, and forty bricks of one
       colour is a wall. */
    tint: tintOf(w.group === "p" ? `p${Math.round(w.base)}` : w.group),
    own: w.sign ? 1 : 0,
    deep: w.sign ? 44 : 26,
    alpha: 1,
    s0: 0,
    s1: 0,
    fx: 0,
    fy: 0,
    fa: 0,
    go: 0,
    calm: 1,
    air: airOf(
      tintOf(w.group === "p" ? `p${Math.round(w.base)}` : w.group),
      w.sign,
    ),
    px: w.cx,
    py: w.cy,
    tx: w.cx,
    ty: w.cy,
  });
  /* Every trail is as strong as every other, whatever its colour, so one
     crossing another is a change of hue and not a flicker. */
  const airOf = (t: readonly number[], own: boolean): number[] => {
    if (dark) return t.map((v) => 0.4 * v ** 0.6);
    const a = t.map(kept);
    if (own) return a;
    let k = 0;
    const lum = (): number =>
      0.2126 * Math.exp(-a[0] * k) +
      0.7152 * Math.exp(-a[1] * k) +
      0.0722 * Math.exp(-a[2] * k);
    while (k < 6 && lum() > AIR) k += 0.05;
    return a.map((v) => v * k);
  };
  const pieces: Piece[] = [];
  const planks: Plank[] = [];
  const bySource = new Map<Word, Piece>();
  const density = (p: Piece): number => (p.w.sign ? 8 : 1);

  const plankOf = (line: Line, own: Piece[]): Plank => {
    let l = Infinity;
    let r = -Infinity;
    let t = Infinity;
    let b = -Infinity;
    for (const p of own) {
      l = Math.min(l, p.w.cx - p.w.hw);
      r = Math.max(r, p.w.cx + p.w.hw);
      t = Math.min(t, p.w.cy - p.w.hh);
      b = Math.max(b, p.w.cy + p.w.hh);
    }
    const body = world.add({
      x: (l + r) / 2,
      y: (t + b) / 2,
      hw: (r - l) / 2,
      hh: (b - t) / 2,
      mu: 0.72,
      e: 0.08,
      density: own.some((p) => p.w.sign) ? 5 : 1,
    });
    world.bolt(body, BOLT, 0.3);
    body.awake = false;
    const pin = body.pin;
    if (pin) {
      /* Hung exactly where the layout has it: the bolt already carries the
         line's own weight, so waking it does not move it. */
      const o = 2 * Math.PI * BOLT;
      pin.y -= world.g / (o * o);
      pin.iy = (-body.m * world.g * DT) / 4;
    }
    const plank: Plank = {
      line,
      body,
      pieces: own,
      free: false,
      slip: Infinity,
      due: Infinity,
      side: 0,
    };
    for (const p of own) {
      p.body = body;
      p.plank = plank;
      p.lx = p.w.cx - body.x;
      p.ly = p.w.cy - body.y;
    }
    return plank;
  };

  for (const line of page.lines) {
    const own = line.words.map((w) => {
      const p = piece(w, true);
      pieces.push(p);
      bySource.set(w, p);
      return p;
    });
    planks.push(plankOf(line, own));
  }
  const told = first.map((ws) => ws.map((w) => piece(w, false)));
  for (const p of told.flat()) {
    p.gone = true;
    pieces.push(p);
  }
  const reply = second.map((w) => {
    const p = piece(w, false);
    p.alpha = 0;
    return p;
  });

  /* ---- state ---- */

  let phase: Phase = "whisper";
  let now = 0;
  let acc = 0;
  let last = 0;
  let raf = 0;
  let dead = false;
  let sound: Noise | null = null;
  const pick: Pick = { pieces: [], k: 0 };
  const hand = { x: 0, y: 0, a: 0, tilt: 0 };
  let move: {
    x: number;
    y: number;
    t: number;
    d: number;
    bow: number;
    to: () => [number, number];
    f: (t: number) => number;
  } | null = null;
  let hold: (() => [number, number]) | null = null;
  const specks: Speck[] = [];
  let shake = 0;
  let shakeT = 0;
  let lampOn = 0;
  let fell = -1;
  let boomed = false;
  let idle = 0;
  let touched = false;
  let homeT = -1;
  const grabs = new Map<number, Grab>();
  const ptr = { x: -1, y: -1, vx: 0, vy: 0, t: 0, over: false };

  /** Where a point of a piece is now. */
  const at = (p: Piece, x: number, y: number): [number, number] => {
    const b = p.body;
    if (!b) return [p.w.cx + x, p.w.cy + y];
    const lx = p.lx + x;
    const ly = p.ly + y;
    return [b.x + b.c * lx - b.s * ly, b.y + b.s * lx + b.c * ly];
  };

  /* ---- what the agent can do ---- */

  type Beat = Generator<number, void, void>;

  function* go(
    to: () => [number, number],
    d: number,
    bow = 0,
    f = glide,
  ): Beat {
    move = { x: hand.x, y: hand.y, t: 0, d, bow, to, f };
    hold = null;
    yield d;
    move = null;
    hold = to;
  }
  const head = (ps: Piece[]) => (): [number, number] => {
    const p = ps[0];
    return at(p, -p.w.hw + 1, p.w.fs * 0.12);
  };
  const tail = (ps: Piece[]) => (): [number, number] => {
    const p = ps[ps.length - 1];
    return at(p, p.w.hw + 2, p.w.fs * 0.14);
  };
  function* drag(ps: Piece[], d: number): Beat {
    pick.pieces = ps;
    pick.k = 0;
    const t0 = now;
    const total = span(ps);
    hold = () => along(ps, pick.k * total);
    while (now - t0 < d) {
      pick.k = ease(clamp((now - t0) / d, 0, 1));
      yield 0;
    }
    pick.k = 1;
    hold = tail(ps);
  }
  const span = (ps: Piece[]): number => {
    let n = 0;
    for (const r of runs(ps)) n += r.r - r.l;
    return n;
  };
  /** One run per plank: a selection is a band on each visual line. */
  const runs = (ps: Piece[]): Array<{ ps: Piece[]; l: number; r: number }> => {
    const out: Array<{ ps: Piece[]; l: number; r: number }> = [];
    for (const p of ps) {
      const run = out[out.length - 1];
      if (run && run.ps[0].plank === p.plank) {
        run.ps.push(p);
        run.r = Math.max(run.r, p.w.r);
      } else out.push({ ps: [p], l: p.w.l, r: p.w.r });
    }
    return out;
  };
  const along = (ps: Piece[], d: number): [number, number] => {
    for (const r of runs(ps)) {
      if (d <= r.r - r.l || r.ps.includes(ps[ps.length - 1]))
        return at(
          r.ps[0],
          r.l + Math.min(d, r.r - r.l) - r.ps[0].w.cx,
          r.ps[0].w.fs * 0.14,
        );
      d -= r.r - r.l;
    }
    return [hand.x, hand.y];
  };

  /** Take the selection out of the page. Whatever stood on it finds out. */
  const cut = (): void => {
    sheet.style.clipPath = "";
    const ps = pick.pieces;
    pick.pieces = [];
    pick.k = 0;
    sound?.click();
    const hit = new Set<Plank>();
    let low = -Infinity;
    for (const p of ps) {
      p.gone = true;
      p.body = null;
      if (p.plank) hit.add(p.plank);
      p.plank = null;
    }
    for (const k of hit) {
      low = Math.max(low, k.body.y);
      k.pieces = k.pieces.filter((p) => !p.gone);
      const i = planks.indexOf(k);
      world.remove(k.body);
      planks.splice(i, 1);
      if (k.pieces.length) planks.push(plankOf(k.line, k.pieces));
    }
    for (const k of planks) {
      if (k.free || k.body.y >= low) continue;
      k.free = true;
      k.body.pin = null;
      world.wake(k.body);
    }
  };

  /* A phone has walls where a desk has floor: with nowhere to spill, the
     page has to come down messier to come down as a heap. */
  const wild = W < 700 ? 1.6 : 1;

  /** A plank comes apart into the words that were on it. */
  const shatter = (k: Plank): void => {
    const i = planks.indexOf(k);
    if (i < 0) return;
    planks.splice(i, 1);
    const b = k.body;
    world.remove(b);
    for (const p of k.pieces) {
      const [x, y] = at(p, 0, 0);
      const rx = x - b.x;
      const ry = y - b.y;
      const n = world.add({
        x,
        y,
        a: b.a,
        hw: p.w.hw,
        hh: p.w.hh,
        density: density(p),
        mu: p.w.sign ? 0.5 : 0.3,
        e: p.w.sign ? 0.04 : 0.22,
      });
      const q = rnd(n.id);
      const loose = p.w.sign ? 0.45 : 1;
      /* A leaning thing falls the way it leans: the higher it stood, the
         faster it goes over. What it stood on kicks out from under it. */
      const high = Math.max(0, VH - y);
      /* From very high it has time to travel, and would end up in a drift
         against the wall. */
      const over = Math.min(
        W * 0.7,
        high * 1.8,
        Math.max(120, 760 - high) * 1.8,
      );
      const under = 1 - Math.min(1, high / 240);
      const out = clamp((x - col.left) / 240 - 0.9, -1, 1);
      n.vx =
        b.vx -
        b.w * ry +
        (over * (1 - under) +
          under * (out * 420 + (rnd(n.id + 17) - 0.5) * 620) +
          (q - 0.5) * wild * 520) *
          loose;
      n.vy =
        b.vy +
        b.w * rx -
        (rnd(n.id + 9) * 260 * wild ** 2 + under * (330 + q * 470)) * loose;
      n.w = b.w + ((rnd(n.id + 4) - 0.45) * 22 * wild + high * 0.004) * loose;
      p.body = n;
      p.plank = null;
      p.lx = 0;
      p.ly = 0;
      p.want = 1;
    }
    k.pieces = [];
  };

  /* ---- the script ---- */

  const lineOf = (f: (l: Line) => boolean): Piece[] =>
    page.lines
      .filter(f)
      .flatMap((l) => l.words)
      .map((w) => bySource.get(w))
      .filter((p): p is Piece => !!p);
  const entryOf = (n: string): Piece[] => lineOf((l) => l.entry === n);
  const inGroup = (f: (w: Word) => boolean): Piece[] =>
    pieces.filter((p) => p.home && f(p.w));

  /** What goes, in order. The last is always a heading: the one more thing. */
  const plan = (): Piece[][] => {
    const seen = (ps: Piece[]): boolean =>
      ps.length > 0 && ps.every((p) => p.w.t > 8 && p.w.b < VH - 8);
    const headings = page.lines.filter((l) => l.heading);
    const closer = inGroup((w) => !!w.el.closest("header p + p"));
    const links = inGroup((w) => w.group.startsWith("s:"));
    const things = lineOf((l) => l === headings[0]);
    const toys = lineOf((l) => l === headings[1]);
    const a = [
      closer,
      links,
      entryOf("andrew-dictate"),
      entryOf("better-splitwise"),
    ];
    if (seen(things) && a.filter(seen).length > 2)
      return [...a.filter(seen), things];
    const b = [
      entryOf("quilt"),
      entryOf("ass"),
      entryOf("aula-f75-max-playground"),
    ];
    if (seen(toys)) return [...b.filter(seen), toys];
    const rest = page.lines
      .filter((l) => l !== mine && !l.heading)
      .map((l) => l.words.map((w) => bySource.get(w)))
      .map((ps) => ps.filter((p): p is Piece => !!p))
      .filter(seen);
    return rest.slice(-4);
  };
  const targets = plan();

  const spawn = (): void => {
    const r = desc[0] ?? name[0];
    const [x, y] = [r.l + 30, r.base + 6];
    hand.x = x + Math.min(210, W - x - 30);
    hand.y = y + 74;
  };

  function* arrive(): Beat {
    spawn();
    const ps = targets[0];
    const fade = now;
    const show = function* (): Beat {
      while (now - fade < 0.16) {
        hand.a = (now - fade) / 0.16;
        yield 0;
      }
      hand.a = 1;
    };
    side.push(show());
    yield* go(head(ps), 0.42, -26);
    sound?.click();
    yield* drag(ps, 0.3);
  }

  function* whisper(): Beat {
    yield* arrive();
    /* Considering. A hand at rest is not perfectly still. */
    for (;;) {
      yield 0.9;
      yield* go(() => {
        const [x, y] = tail(ps0)();
        return [x + 7, y + 5];
      }, 0.5);
      yield 1.1;
      yield* go(tail(ps0), 0.45);
    }
  }
  const ps0 = targets[0];

  /** The row's own line turns into the instruction, a word at a time. */
  function* tell(): Beat {
    for (const w of desc) {
      const p = bySource.get(w);
      if (p) {
        p.gone = true;
        p.body = null;
      }
    }
    const own = planks.find((k) => k.line === mine);
    if (own) {
      own.pieces = [...own.pieces.filter((p) => !p.gone), ...told[0]];
      world.remove(own.body);
      planks.splice(planks.indexOf(own), 1);
      planks.push(plankOf(mine, own.pieces));
    }
    if (extraLine && told[1]) planks.push(plankOf(extraLine, told[1]));
    for (const p of told.flat()) {
      p.gone = false;
      yield 0.03;
    }
  }

  function* work(fresh: boolean): Beat {
    side.push(tell());
    if (fresh) {
      yield* arrive();
      yield 0.18;
    } else yield 0.18;
    const last = targets.length - 1;
    /* Faster every time: it is getting good at this. */
    for (let i = 0; i < last; i++) {
      const k = 1 - i * 0.2;
      if (i > 0) {
        const ps = targets[i];
        yield* go(head(ps), 0.28 * k, i % 2 ? 14 : -14);
        sound?.click();
        yield* drag(ps, 0.24 * k);
        yield 0.14 * k;
      }
      cut();
      /* The first drop is the longest, and has to be seen to land. */
      yield i ? 0.18 + 0.2 * k : 0.41;
    }
    /* It looks at what it has done. */
    yield 0.2;
    const ps = targets[last];
    yield* go(
      () => {
        const [x, y] = head(ps)();
        return [x + 70, y + 40];
      },
      0.42,
      10,
    );
    yield 0.22;
    yield* go(() => at(ps[0], ps[0].w.hw - 3, 5), 0.36, 4);
    yield 0.12;
    /* A double click: one word, taken whole. */
    sound?.click();
    pick.pieces = ps;
    pick.k = 1;
    yield 0.85;
    const [hx, hy] = [hand.x, hand.y];
    hold = () => [hx, hy];
    cut();
    phase = "fall";
    fell = now;
    sound?.creak(0);
    drop();
    /* Then nobody moves. */
    for (let t = 0; t < 1.6 || (t < 3.6 && busy(t < 2.5)); t = now - fell)
      yield 0;
    phase = "quiet";
    /* On a phone the heap comes up to where it stands. It climbs out. */
    const deep = topOf(hand.x - 12, hand.x + 40);
    if (hand.y + 24 > deep) {
      const x = hand.x;
      yield 0.2;
      yield* go(() => [x, deep - 66], 0.6);
    }
    yield 0.6;
    yield* answer();
    phase = "play";
    idle = 0;
  }

  /** How high the heap stands between two x's. */
  const topOf = (l: number, r: number): number => {
    let top = VH;
    for (const p of pieces) {
      const b = p.body;
      if (!b || p.gone || b.x + b.hw < l || b.x - b.hw > r) continue;
      top = Math.min(top, b.y - Math.abs(b.s) * b.hw - Math.abs(b.c) * b.hh);
    }
    return top;
  };

  function* answer(): Beat {
    /* Said to the agent, so it surfaces beside the agent: to the right of
       the cursor, or under it where there is no right. Never in the heap. */
    const rows = Math.max(...second.map((w) => w.base)) - mine.base;
    const wide = Math.max(...second.map((w) => w.r)) - col.left;
    const beside = rows === 0 && hand.x + 30 + wide < W - 12;
    const dx = beside ? hand.x + 28 - col.left : 0;
    const top = topOf(col.left + dx - 10, col.left + dx + wide + 10);
    const base = Math.min(hand.y + (beside ? 13 : 40), top - 20 - rows);
    for (const p of reply) {
      p.w.cx += dx;
      p.w.cy += base - mine.base;
    }
    say(SECOND.says);
    for (const p of reply) {
      p.alpha = 1;
      yield 0.035;
    }
    yield 0.85;
    /* Out the way it came in, and not quickly. */
    const x = hand.x;
    const y = hand.y;
    yield* go(() => [x - 34, y + 5], 0.6, 0);
    yield 0.35;
    yield* go(() => [-40, y + 26], 1.25, -8);
    hand.a = 0;
    side.push(fade());
  }
  function* fade(): Beat {
    const t0 = now;
    while (now - t0 < 0.3) {
      for (const p of reply) p.alpha = 1 - (now - t0) / 0.3;
      yield 0;
    }
    for (const p of reply) p.alpha = 0;
  }

  /** The last support is gone. For a beat nothing happens. Then the floor
      goes, and the news travels up: rubble first, the page on top of it. */
  const drop = (): void => {
    planks
      .filter((k) => k.free)
      .sort((a, b) => b.body.y - a.body.y)
      .forEach((k, i) => {
        k.due = now + 0.6 + i * (W < 700 ? 0.03 : 0.07);
        /* The name goes last, and from as high as it can. */
        if (k.pieces[0].w.sign) k.due += 0.1;
      });
    planks
      .filter((k) => !k.free)
      .sort((a, b) => b.body.y - a.body.y)
      .forEach((k, i) => {
        k.side = i % 2 ? 1 : -1;
        /* It starts a little above the ground and runs both ways, so that
           each of the lowest lines has somewhere to jump to. */
        const high = VH - k.body.y - 190;
        k.due =
          now +
          0.24 +
          (high > 0 ? high * 0.0014 : high * -0.0009) +
          rnd(i) * 0.05;
        k.slip = k.due - 0.13 - rnd(i + 3) * 0.1;
      });
  };
  /** One end lets go first, and the line swings down off the other. */
  const swing = (k: Plank): void => {
    k.slip = Infinity;
    k.free = true;
    const b = k.body;
    b.pin = null;
    world.wake(b);
    const e = k.side * (b.hw - 3);
    world.grab(b, b.x + b.c * e, b.y + b.s * e, true);
  };
  const busy = (all: boolean): boolean => {
    let n = 0;
    for (const p of pieces) {
      const b = p.body;
      if (!b?.awake || Math.abs(b.vx) + Math.abs(b.vy) < 40) continue;
      /* The name is the last word, so everyone waits for it. */
      if (p.w.sign) return true;
      n++;
    }
    return all && n > 3;
  };

  let script: { g: Beat; t: number } | null = null;
  const side: Beat[] = [];
  const waits = new WeakMap<Beat, number>();
  const run = (): void => {
    for (let i = side.length - 1; i >= 0; i--) {
      const g = side[i];
      if ((waits.get(g) ?? 0) > now) continue;
      const r = g.next();
      if (r.done) side.splice(i, 1);
      else waits.set(g, now + r.value);
    }
    if (!script || script.t > now + 1e-6) return;
    const s = script;
    const r = s.g.next();
    if (r.done) {
      if (script === s) script = null;
    } else s.t = now + r.value;
  };

  /* ---- contacts, heard and seen ---- */

  const panOf = (x: number): number => (x / W) * 1.6 - 0.8;
  const signed = (b: Body): boolean =>
    pieces.some((p) => p.w.sign && p.body === b && !p.plank);
  const spray = (h: Hit, n: number, sparks: boolean, c: Piece): void => {
    for (let i = 0; i < n && specks.length < 420; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = (0.25 + Math.random()) * (sparks ? 300 : 70);
      specks.push({
        x: h.x,
        y: h.y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v * 0.7 - (sparks ? 130 : 24),
        t: 0,
        life: sparks ? 0.22 + Math.random() * 0.4 : 0.5 + Math.random() * 0.7,
        kind: sparks ? 0 : 1,
        size: sparks ? 1 : 5 + Math.random() * 9,
        c: c.tint,
      });
    }
  };
  const flash = (h: Hit, size: number, c: Piece): void => {
    if (specks.length > 400) return;
    specks.push({
      x: h.x,
      y: h.y,
      vx: 0,
      vy: 0,
      t: 0,
      life: 0.1 + size * 0.0022,
      kind: 2,
      size,
      c: c.tint,
    });
  };
  const owner = (b: Body): Piece | undefined =>
    pieces.find((p) => p.body === b);

  /** What the floor has reached, and what that has reached. */
  const landed = new Set<Body>();
  const contacts = (): void => {
    const hits = world.hits;
    if (!hits.length) return;
    if (fell >= 0)
      for (const { a, b } of hits) {
        if (!a.im || landed.has(a)) landed.add(b);
        if (!b.im || landed.has(b)) landed.add(a);
      }
    hits.sort((a, b) => b.v - a.v);
    let heard = 0;
    for (const h of hits) {
      const plank = planks.find((k) => k.body === h.a || k.body === h.b);
      if (plank) {
        if (h.v > 55 && heard < 3) {
          sound?.knock(h.v, 2 * Math.min(h.a.hw, h.b.hw), panOf(h.x));
          heard++;
        }
        if (fell >= 0)
          for (const k of planks) {
            if (k.body !== h.a && k.body !== h.b) continue;
            if (h.v > 420) k.due = Math.min(k.due, now + 0.02);
            else if (h.v > 140 && !k.free) k.slip = Math.min(k.slip, now);
          }
        continue;
      }
      const small = h.a.im && (!h.b.im || h.a.m < h.b.m) ? h.a : h.b;
      if (h.v > 60 && heard < 4) {
        sound?.tile(h.v, 2 * small.hw, panOf(h.x));
        heard++;
      }
      const big = signed(h.a) ? h.a : signed(h.b) ? h.b : null;
      const p = owner(small);
      if (!p) continue;
      if (big && h.v > 260 && fell >= 0 && !boomed) {
        boomed = true;
        sound?.boom(h.v);
        shake = 9;
        shakeT = now;
        for (const q of pieces) {
          const b = q.body;
          if (!b || b === big) continue;
          const d = Math.hypot(b.x - h.x, b.y - h.y);
          if (d > 380) continue;
          world.wake(b);
          b.vy -= (1 - d / 380) * 330;
          b.vx += Math.sign(b.x - h.x) * (1 - d / 380) * 90;
        }
        const own = owner(big) ?? p;
        spray(h, 46, true, own);
        spray(h, 18, false, p);
        if (mayFlash()) flash(h, 120, own);
      } else if (h.v > 300) {
        flash(h, Math.min(20, h.v * 0.03), p);
        if (h.v > 420) spray(h, h.v > 700 ? 6 : 3, true, p);
        if (h.v > 560) spray(h, 1, false, p);
      }
    }
  };

  /* ---- one step ---- */

  const step = (): void => {
    now += DT;
    run();
    if (phase === "home") {
      flight();
      return;
    }
    for (const k of planks.slice())
      if (k.due <= now) shatter(k);
      else if (k.slip <= now) swing(k);
    if (ptr.over && !grabs.size && fell >= 0) stir();
    world.step();
    contacts();
    /* The creak belongs to the lean: the tilt of what is still standing. */
    if (phase === "work" && sound) {
      let tilt = 0;
      let slide = 0;
      for (const k of planks)
        if (k.free) {
          tilt = Math.max(tilt, Math.abs(k.body.a));
          slide = Math.max(slide, Math.abs(k.body.w));
        }
      sound.creak(tilt > 0.03 ? clamp(tilt * 1.4 + slide * 2.5, 0, 0.7) : 0);
    }
    for (const p of pieces) {
      if (p.solid < p.want) p.solid = Math.min(p.want, p.solid + DT / 0.16);
      if (p.body && !p.gone) pass(p);
    }
    if (boomed || pieces.some((p) => p.w.sign && p.solid > 0))
      lampOn = Math.min(1, lampOn + DT / 0.4);
    for (let i = specks.length - 1; i >= 0; i--) {
      const s = specks[i];
      s.t += DT;
      if (s.t > s.life) {
        specks[i] = specks[specks.length - 1];
        specks.pop();
        continue;
      }
      if (s.kind === 0) s.vy += 900 * DT;
      else {
        s.vx *= 0.97;
        s.vy *= 0.97;
      }
      s.x += s.vx * DT;
      s.y += s.vy * DT;
    }
    if (move) {
      move.t += DT;
      const k = move.f(clamp(move.t / move.d, 0, 1));
      const [x, y] = move.to();
      const dx = x - move.x;
      const dy = y - move.y;
      const n = Math.hypot(dx, dy) || 1;
      const b = Math.sin(k * Math.PI) * move.bow;
      hand.x = move.x + dx * k - (dy / n) * b;
      hand.y = move.y + dy * k + (dx / n) * b;
    } else if (hold) [hand.x, hand.y] = hold();
    if (phase === "play") {
      idle += DT;
      if (grabs.size) idle = 0;
      /* Nobody there: the joke is over, put it back. Someone moving a mouse
         may be about to find out it is a toy. Someone playing is playing. */
      if (idle > (touched ? 7 : ptr.over ? 2.6 : 0.8)) homeward();
    }
  };

  /** A word on the move: how much of its colour it has, and, once the page
      has gone, the light it leaves behind it every few pixels. */
  let stamps = 0;
  let stamped = 0;
  const pass = (p: Piece): void => {
    poseOf(p);
    const { x, y, c, s } = pose;
    const v = Math.hypot(x - p.px, y - p.py) / DT;
    p.px = x;
    p.py = y;
    if (fell < 0) {
      /* White lines on a black page do not flicker. Black on white do. */
      const still = dark ? 1 : 1 - clamp((v - 8) / 42, 0, 1);
      p.calm += (still - p.calm) * (still > p.calm ? 0.03 : 0.25);
      p.tx = x;
      p.ty = y;
      return;
    }
    const b = p.body;
    /* on white a word falls with half its colour in it already: clear glass
       on a white page is a smear */
    const least = dark ? 0 : 0.5;
    const down =
      b && (landed.has(b) || !b.awake)
        ? Math.max(least, 1 - clamp((v - 100) / 300, 0, 1))
        : least;
    p.calm += (down - p.calm) * (down > p.calm ? 0.03 : 0.15);
    if (Math.hypot(x - p.tx, y - p.ty) < 12) return;
    p.tx = x;
    p.ty = y;
    const k = glide(clamp((v - 20) / 180, 0, 1)) * (p.own ? 0.55 : 1);
    if (k < 0.05) return;
    const a = p.air;
    const full = (i: number): number =>
      dark || p.own ? a[i] : a[i] + (kept(p.tint[i]) - a[i]) * p.calm;
    trail.data.set(
      [
        ...[x + 6, y + 10, c, s],
        ...[p.w.hw, p.w.hh, now, k],
        ...[full(0), full(1), full(2), 0],
      ],
      (stamps++ % STAMPS) * SOFT,
    );
    trail.n = Math.min(stamps, STAMPS);
    stamped = now;
  };

  /** The reader's pointer, unpressed, is a stick in the heap. */
  const stir = (): void => {
    const v = Math.hypot(ptr.vx, ptr.vy);
    if (v < 120) return;
    for (const p of pieces) {
      const b = p.body;
      if (!b || p.plank) continue;
      const dx = ptr.x - b.x;
      const dy = ptr.y - b.y;
      const lx = clamp(dx * b.c + dy * b.s, -b.hw, b.hw);
      const ly = clamp(dy * b.c - dx * b.s, -b.hh, b.hh);
      const rx = b.c * lx - b.s * ly;
      const ry = b.s * lx + b.c * ly;
      const d = Math.hypot(dx - rx, dy - ry);
      if (d > 20) continue;
      const k = (1 - d / 20) * 0.16;
      const jx = clamp(ptr.vx, -1500, 1500) * k * b.m;
      const jy = clamp(ptr.vy, -1500, 1500) * k * b.m;
      world.wake(b);
      b.vx += jx * b.im;
      b.vy += jy * b.im;
      b.w += clamp((rx * jy - ry * jx) * b.ii, -3, 3);
      idle = 0;
      touched = true;
    }
    ptr.vx *= 0.8;
    ptr.vy *= 0.8;
  };

  /* ---- home ---- */

  const FLY = 0.68;
  const homeward = (): void => {
    if (phase === "home") return;
    phase = "home";
    script = null;
    side.length = 0;
    homeT = now;
    hand.a = 0;
    grabs.clear();
    world.grabs = [];
    for (const p of reply) p.alpha = 0;
    /* What was deleted comes back where it was; what the agent was told
       goes. */
    let i = 0;
    const back = pieces
      .filter((p) => p.home)
      .sort((a, b) => b.w.base - a.w.base || a.w.l - b.w.l);
    for (const p of pieces) if (!p.home) p.gone = true;
    for (const p of back) {
      const b = p.body;
      const [x, y] = b ? at(p, 0, 0) : [p.w.cx, p.w.cy];
      p.fx = x;
      p.fy = y;
      p.fa = b ? Math.atan2(Math.sin(b.a), Math.cos(b.a)) : 0;
      p.go = homeT + (i++ / back.length) * 0.5;
      p.plank = null;
    }
  };
  const flight = (): void => {
    let done = true;
    for (const p of pieces) {
      if (!p.home) continue;
      const k = clamp((now - p.go) / FLY, 0, 1);
      if (k < 1) done = false;
      if (p.gone && !p.body) {
        /* It was deleted: it returns selected, as an undo leaves it. */
        if (k > 0.75) {
          p.gone = false;
          p.solid = 0;
          p.body = null;
          p.lx = 1;
        }
        continue;
      }
      const e = ease(k);
      if (p.solid > 0)
        p.solid = Math.min(p.solid, 1 - glide(clamp(k * 1.5 - 0.5, 0, 1)));
      p.lx = e;
      p.calm = 1 - glide(clamp(k * 4, 0, 1)) + glide(clamp(k * 4 - 3, 0, 1));
      /* All of them at once, over white: fainter still. */
      if (!dark) p.alpha = 0.6 + 0.4 * p.calm;
      if (k >= 1 && p.ly !== -1) {
        p.ly = -1;
        sound?.tick(Math.round(p.w.base), panOf(p.w.cx));
      }
    }
    lampOn = Math.max(0, lampOn - DT / 0.7);
    if (done) end();
  };

  /* ---- drawing ---- */

  const STAMPS = 2400;
  const trail = new Stream(SOFT, STAMPS);
  const frame: Frame = {
    under: new Stream(SOFT, 300),
    trail,
    now: 0,
    marks: new Stream(SOFT, 16),
    boxes: new Stream(16, 200),
    flat: new Stream(TEXT, 260),
    text: new Stream(TEXT, 260),
    over: new Stream(SOFT, 440),
    top: new Stream(TEXT, 24),
    lamp: [0, 0, 0],
    shake: [0, 0],
  };

  const pose = { x: 0, y: 0, c: 1, s: 0 };
  const poseOf = (p: Piece): void => {
    if (phase === "home") {
      const e = p.gone || !p.body ? 1 : p.lx;
      const a = p.fa * (1 - e);
      const arc = Math.sin(e * Math.PI) * 34;
      pose.x = p.fx + (p.w.cx - p.fx) * e;
      pose.y = p.fy + (p.w.cy - p.fy) * e - arc;
      pose.c = Math.cos(a);
      pose.s = Math.sin(a);
      return;
    }
    const b = p.body;
    if (!b) {
      pose.x = p.w.cx;
      pose.y = p.w.cy;
      pose.c = 1;
      pose.s = 0;
      return;
    }
    pose.x = b.x + b.c * p.lx - b.s * p.ly;
    pose.y = b.y + b.s * p.lx + b.c * p.ly;
    pose.c = b.c;
    pose.s = b.s;
  };
  const type = (
    s: Stream,
    p: Piece,
    x: number,
    y: number,
    c: number,
    sn: number,
  ): void => {
    const w = p.w;
    const [ox, oy] = born.get(p) ?? [w.cx, w.cy];
    s.push(
      x,
      y,
      c,
      sn,
      w.u,
      w.v,
      w.tw,
      w.th,
      w.px / dpr - ox,
      w.py / dpr - oy,
      p.s0,
      p.s1,
      p.solid,
      p.alpha * (1 - (1 - loose - (aloft - loose) * p.solid) * (1 - p.calm)),
      w.sign ? 1 : 0,
      0,
    );
  };
  /* The second instruction may have been set higher than it was drawn. */
  const born = new Map<Piece, [number, number]>();
  for (const p of reply) born.set(p, [p.w.cx, p.w.cy]);

  const draw = (): void => {
    const f = frame;
    f.under.clear();
    f.marks.clear();
    f.boxes.clear();
    f.flat.clear();
    f.text.clear();
    f.over.clear();
    f.top.clear();

    for (const p of pieces) {
      p.s0 = 0;
      p.s1 = 0;
    }
    if (pick.pieces.length) {
      let left = pick.k * span(pick.pieces);
      for (const r of runs(pick.pieces)) {
        const w = Math.min(left, r.r - r.l);
        left -= w;
        if (w <= 0) break;
        const p = r.ps[0];
        const line = p.plank?.line;
        if (!line) continue;
        for (const q of r.ps) {
          q.s0 = r.l - q.w.cx - 2;
          q.s1 = r.l + w - q.w.cx;
        }
        poseOf(p);
        const mx = r.l + w / 2 - p.w.cx;
        const my = (line.top + line.bottom) / 2 - p.w.cy;
        f.marks.push(
          pose.x + pose.c * mx - pose.s * my,
          pose.y + pose.s * mx + pose.c * my,
          pose.c,
          pose.s,
          w / 2,
          (line.bottom - line.top) / 2,
          0,
          0,
          MARK[0],
          MARK[1],
          MARK[2],
          1,
        );
      }
    }

    let lx = 0;
    let ly = 0;
    let glow = 0;
    for (const p of pieces) {
      if (p.gone) continue;
      poseOf(p);
      const { x, y, c, s } = pose;
      if (y > VH + 80 || y < -120) continue;
      const w = p.w;
      const so = p.solid;
      if (so > 0) {
        const D = p.deep * so;
        const much = thin + (1 - thin) * p.calm;
        const t = p.tint.map((v) =>
          dark ? v * much : Math.max(v, 0.015) ** much,
        );
        f.boxes.push(
          x,
          y,
          c,
          s,
          w.hw,
          w.hh,
          D,
          so,
          t[0],
          t[1],
          t[2],
          p.own,
          w.u,
          w.v,
          w.px / dpr - w.cx,
          w.py / dpr - w.cy,
        );
        /* What gets through lands below and to the right: a sharp pool close
           by and a wide faint one further off. The name's reaches the
           whole heap. */
        for (const [dx, dy, blur, much] of p.own ? POOLS.own : POOLS.word) {
          const k = much * so;
          f.under.push(
            x + dx,
            y + dy,
            c,
            s,
            w.hw,
            w.hh,
            blur,
            1,
            dark ? t[0] ** 0.6 : kept(t[0]),
            dark ? t[1] ** 0.6 : kept(t[1]),
            dark ? t[2] ** 0.6 : kept(t[2]),
            k,
          );
        }
        if (w.sign) {
          lx = x;
          ly = y;
          glow = so;
        }
      }
      type(so > 0 ? f.text : f.flat, p, x, y, c, s);
    }

    for (const s of specks) {
      const k = 1 - s.t / s.life;
      const t = s.c;
      if (s.kind === 2) {
        if (dark)
          f.over.push(
            s.x,
            s.y,
            1,
            0,
            1,
            1,
            s.size * (1.25 - k * 0.4),
            1,
            0.3 + 0.7 * t[0] ** 0.45,
            0.3 + 0.7 * t[1] ** 0.45,
            0.3 + 0.7 * t[2] ** 0.45,
            k * k * s.size * s.size * 0.4,
          );
      } else if (s.kind === 0) {
        const v = Math.hypot(s.vx, s.vy) || 1;
        f.over.push(
          s.x,
          s.y,
          s.vx / v,
          s.vy / v,
          1 + v * 0.011,
          0.35,
          0.65,
          dark ? 1 : 0,
          0.35 + 0.65 * t[0] ** 0.45,
          0.35 + 0.65 * t[1] ** 0.45,
          0.35 + 0.65 * t[2] ** 0.45,
          k * (dark ? 1.5 : 1),
        );
      } else {
        const r = s.size * (1.6 - k * 0.6);
        f.over.push(
          s.x,
          s.y,
          1,
          0,
          r * 0.4,
          r * 0.4,
          r,
          dark ? 1 : 0,
          dark ? 0.5 : 0.62,
          dark ? 0.5 : 0.6,
          dark ? 0.52 : 0.58,
          k * k * (dark ? 0.1 : 0.2),
        );
      }
    }

    for (const p of reply)
      if (p.alpha > 0) type(f.top, p, p.w.cx, p.w.cy, 1, 0);
    if (hand.a > 0)
      f.top.push(
        hand.x,
        hand.y,
        1,
        0,
        cursor.u,
        cursor.v,
        Math.ceil(cursor.w * dpr),
        Math.ceil(cursor.h * dpr),
        -4,
        -3,
        0,
        0,
        0,
        hand.a,
        0,
        0,
      );

    /* The last of it has faded: nothing left to send. */
    if (now - stamped > TRAIL) stamps = trail.n = 0;
    f.now = now;
    f.lamp = [lx, ly, glow * lampOn * 0.9];
    const q = shake * Math.exp(-(now - shakeT) * 9);
    f.shake =
      q > 0.05
        ? [
            Math.sin((now - shakeT) * 71) * q * 0.6,
            Math.cos((now - shakeT) * 83) * q,
          ]
        : [0, 0];
    if (!gl.draw(f)) shown = "";
    lookOut();
  };

  /* ---- the clock ---- */

  const advance = (dt: number): void => {
    /* The page going to glass is what the whole act is for, and at full speed
       it was a second of blur. It falls slowly while it turns, and hurries for
       the landing. */
    const since = phase === "fall" ? clamp((now - fell - 0.3) / 0.6, 0, 1) : 1;
    acc += dt * (0.36 + 0.64 * since * since);
    let n = 0;
    while (acc >= DT && !dead) {
      acc -= DT;
      step();
      if (++n > 12) {
        acc = 0;
        break;
      }
    }
  };
  const pace = new Pace();
  const tick = (t: number): void => {
    if (dead) return;
    /* A scroll that was already on its way when we started listening. */
    if (scrollY !== from) {
      end();
      return;
    }
    raf = requestAnimationFrame(tick);
    const dt = last ? Math.min(0.05, (t - last) / 1000) : DT;
    last = t;
    advance(dt);
    if (dead) return;
    if (idling()) return lookOut();
    if (pace.late()) gl.coarser();
    draw();
  };
  /* A whisper is mostly a hand at rest, and a mouse is parked on the row for
     as long as it takes to read the page. What has not moved is not drawn
     again. */
  let shown = "";
  const idling = (): boolean => {
    if (phase !== "whisper") return false;
    const now = [hand.x, hand.y, hand.a, pick.k].join();
    if (now === shown) return true;
    shown = now;
    return false;
  };

  /* ---- the way out ---- */

  const end = (): void => {
    if (dead) return;
    dead = true;
    cancelAnimationFrame(raf);
    off.abort();
    shut();
    sound?.hush();
    if (sound) stopAll();
    /* Everything is given back now. The heap takes a moment to be gone from
       the eye, unless the words flew home and it is the page already. */
    const gone = (): void => {
      sheet.remove();
      gl.drop();
    };
    if (document.hidden || phase === "home") gone();
    else {
      sheet.style.pointerEvents = "none";
      sheet.animate(
        { opacity: [1, 0] },
        { duration: OUT, easing: "ease-out", fill: "forwards" },
      );
      setTimeout(gone, OUT);
    }
    document.documentElement.style.cursor = was;
    release();
    onEnd();
  };
  /** A tap's click is aimed after the finger lifts, and by then the sheet is
      gone and there is a link where it was. The press was for the page. */
  const swallow = (): void => {
    const one = new AbortController();
    const once = { capture: true, signal: one.signal };
    addEventListener(
      "click",
      (e) => {
        if (!e.detail) return;
        e.preventDefault();
        e.stopPropagation();
        one.abort();
      },
      once,
    );
    addEventListener("pointerdown", () => one.abort(), once);
    setTimeout(() => one.abort(), 700);
  };

  const off = new AbortController();
  const on = { capture: true, signal: off.signal };
  const was = document.documentElement.style.cursor;
  /** Whose press is it? `easyOut` ends the act on any that is not ours. */
  const claim = (e: PointerEvent): boolean => {
    /* A whisper is only a cursor passing by. A press on the row's line is the
       reader asking for the rest of it, and the click will say so; any other
       press is meant for the page, and still gets there. */
    if (phase === "whisper")
      return e.target instanceof Node && !!handleOf(row)?.contains(e.target);
    if (e.button === 0 && fell >= 0 && phase !== "home") {
      const b = world.at(
        e.clientX,
        e.clientY,
        e.pointerType === "mouse" ? 5 : 16,
      );
      if (b && !planks.some((k) => k.body === b)) {
        e.preventDefault();
        grabs.set(e.pointerId, world.grab(b, e.clientX, e.clientY));
        touched = true;
        idle = 0;
        sheet.style.cursor = "grabbing";
        return true;
      }
    }
    swallow();
    return false;
  };
  addEventListener(
    "pointermove",
    (e) => {
      const g = grabs.get(e.pointerId);
      /* A menu or another window can swallow the letting go. */
      if (g && !e.buttons) letGo(e);
      else if (g) {
        g.tx = clamp(e.clientX, 4, W - 4);
        g.ty = clamp(e.clientY, 4, VH - 4);
        world.wake(g.body);
        idle = 0;
        return;
      }
      if (e.pointerType === "touch" || fell < 0) return;
      const dt = Math.max(4, e.timeStamp - ptr.t);
      if (ptr.over && dt < 80) {
        ptr.vx = ((e.clientX - ptr.x) / dt) * 1000;
        ptr.vy = ((e.clientY - ptr.y) / dt) * 1000;
      }
      ptr.x = e.clientX;
      ptr.y = e.clientY;
      ptr.t = e.timeStamp;
      ptr.over = true;
      if (!grabs.size)
        sheet.style.cursor = world.at(ptr.x, ptr.y, 5) ? "grab" : "default";
    },
    on,
  );
  const letGo = (e: PointerEvent): void => {
    const g = grabs.get(e.pointerId);
    if (!g) return;
    grabs.delete(e.pointerId);
    world.drop(g);
    const b = g.body;
    const v = Math.hypot(b.vx, b.vy);
    if (v > 2600) {
      b.vx *= 2600 / v;
      b.vy *= 2600 / v;
    }
    idle = 0;
    if (!grabs.size) sheet.style.cursor = "grab";
  };
  addEventListener("pointerup", letGo, on);
  addEventListener("pointercancel", letGo, on);
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) end();
    },
    { signal: off.signal },
  );
  /* The wheel as well: a scroll is only announced with the next frame, and on
     a machine that is struggling that is a long time to keep the page. */
  for (const t of ["scroll", "wheel"])
    addEventListener(t, end, { passive: true, signal: off.signal });
  addEventListener("resize", end, { signal: off.signal });
  /* Dusk: the sheet turns with the page, and the words on it do not. */
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", end, {
    signal: off.signal,
  });
  document.documentElement.addEventListener(
    "pointerleave",
    (e) => {
      ptr.over = false;
      if (phase === "play" && e.pointerType !== "touch" && !grabs.size)
        homeward();
    },
    { signal: off.signal },
  );
  canvas.addEventListener("webglcontextlost", end, { signal: off.signal });
  const shut = easyOut(end, claim);

  const speak = (fresh = false): void => {
    if (dead || phase !== "whisper") return;
    phase = "work";
    /* A press on the row said it already (`tell`); a whisper has not. */
    if (!fresh) say(asked);
    scenery(sheet, true);
    sheet.style.pointerEvents = "auto";
    sheet.style.touchAction = "none";
    sheet.style.cursor = "default";
    play({
      tier: "full",
      synth: (ctx, out) => {
        sound = noise(ctx, out);
      },
    });
    /* Dev only: with no speaker, write down what would have been played, so
       the mix can be rendered offline and measured. */
    if (import.meta.env.DEV && !sound) {
      const log: Array<[number, string, number[]]> = [];
      Object.assign(window, { __tape: log, __noise: noise });
      sound = new Proxy({} as Noise, {
        get:
          (_, k) =>
          (...v: number[]) => {
            log.push([now, String(k), v]);
          },
      });
    }
    script = { g: work(fresh), t: now };
  };

  /* ---- go ---- */

  const MARK = lime.map((v) =>
    v <= 0.0031308 ? v * 12.92 : 1.055 * Math.min(1, v) ** (1 / 2.4) - 0.055,
  );
  document.body.append(sheet);
  if (loud) speak(true);
  else script = { g: whisper(), t: 0 };
  draw();
  raf = requestAnimationFrame(tick);

  if (import.meta.env.DEV)
    Object.assign(window, {
      __skills: {
        /** The page, drawn by us: what the first and last frames must be. */
        rest() {
          for (const p of pieces) {
            p.body = null;
            p.gone = !p.home;
            p.solid = 0;
          }
          hand.a = 0;
          pick.pieces = [];
          draw();
        },
        /** Stop the clock, run `s` seconds by hand, draw. */
        run(s: number) {
          cancelAnimationFrame(raf);
          for (let i = 0; i < Math.round(s / DT) && !dead; i++) step();
          if (!dead) draw();
          return { now, phase, dead };
        },
        resume() {
          last = 0;
          raf = requestAnimationFrame(tick);
        },
        end,
        homeward,
        canvas,
        world,
        planks,
        pieces,
        frame,
        hand,
        state: () => ({ now, phase, dead, fell, boomed, idle, touched }),
      },
    });

  return {
    get whispering() {
      return phase === "whisper";
    },
    speak: () => speak(false),
    leave() {
      if (phase === "whisper") slip();
    },
  };

  /** Caught. It lets go, and what is left of it is a cursor on its way out. */
  function slip(): void {
    const { x, y, a } = hand;
    end();
    if (!a) return;
    const g = document.createElement("canvas");
    g.width = Math.ceil(cursor.w * dpr);
    g.height = Math.ceil(cursor.h * dpr);
    scenery(g);
    g.style.cssText = `position:fixed;left:${x - 4}px;top:${y - 3}px;width:${cursor.w}px;height:${cursor.h}px;z-index:${Z};pointer-events:none;`;
    g.getContext("2d")?.drawImage(atlas, -cursor.u, -cursor.v);
    document.body.append(g);
    const out = g.animate(
      [
        { transform: "none", opacity: a },
        { transform: "translate(46px,34px)", opacity: 0 },
      ],
      { duration: 280, easing: "cubic-bezier(.4,0,.9,.6)" },
    );
    out.onfinish = () => g.remove();
    out.oncancel = () => g.remove();
  }
}

const handleOf = (row: Element): Element | null =>
  row.querySelector(":scope > a + span");
