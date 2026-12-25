/**
 * THE LOOSE THINGS. The page is in the tank: the monitor floats when the water
 * can carry it, the 404 loses its screws one figure at a time, and the links
 * and words lift off once they are soaked. Each is a real rigid body
 * (`bodies-solver.ts`) in real water (`bodies-water.ts`), and its pose goes
 * onto the real page (`bodies-page.ts`), so a floating link is still a link.
 */
import {
  createLoose,
  findPieces,
  measureSpot,
  shapeOf,
  type Found,
  type Kind,
  type Spot,
} from "./bodies-page";
import {
  createSolver,
  H,
  makeRigid,
  setShape,
  type Pull,
  type Rigid,
  type Wall,
} from "./bodies-solver";
import { createWater } from "./bodies-water";
import { EMOJI, type Painter } from "./stage";
import type { Body, FluidView, Quarter } from "./types";

export interface BodiesEnv {
  w: number;
  h: number;
  /** Gravity, shaking and all, px/s²: z is towards the reader. */
  gx: number;
  gy: number;
  gz: number;
  /** A throw: px/s everything gains this frame. */
  kick: { readonly x: number; readonly y: number };
  /** How hard it is being shaken, m/s². */
  rough: number;
  view: FluidView;
  /** The ring on the plug, while it can be pressed. */
  ring: readonly [number, number] | null;
}

export interface Bodies extends Painter {
  readonly list: readonly Body[];
  /** True while the reader is holding something. */
  readonly held: boolean;
  /** True when everything is in its place and nothing is moving. */
  readonly home: boolean;
  /** Integrates, collides, floats, and writes every pose onto the DOM. */
  step(dt: number, env: BodiesEnv): void;
  /** The layout changed under us. With a `quarter` because the page turned
   * itself: what is loose stays where it was in the world. */
  measure(quarter?: Quarter): void;
  /** Everything eases back to its place and is page again. For a drained
   * tank; `destroy` is the instant way out. */
  settle(): void;
  destroy(): void;
}

/** How each kind of thing takes to water. Densities are against water's 1. */
interface Stuff {
  density: number;
  bounce: number;
  grip: number;
  /** Drag per unit of displaced water: along, and turning. 1/s. */
  thick: number;
  spin: number;
  /** Share of the water's own righting torque it feels. */
  trim: number;
  /** Ballast: how hard it turns readable side up, 1/s². */
  keel: number;
}

const STUFF: Record<Kind, Stuff> = {
  monitor: {
    density: 0.52,
    bounce: 0.22,
    grip: 0.35,
    thick: 1.3,
    spin: 1.7,
    trim: 1,
    keel: 2,
  },
  digit: {
    density: 0.5,
    bounce: 0.42,
    grip: 0.3,
    thick: 3,
    spin: 3.5,
    trim: 0.2,
    keel: 60,
  },
  link: {
    density: 0.42,
    bounce: 0.15,
    grip: 0.12,
    thick: 5,
    spin: 7,
    trim: 0.7,
    keel: 75,
  },
  word: {
    density: 0.46,
    bounce: 0.15,
    grip: 0.12,
    thick: 5,
    spin: 7,
    trim: 0.7,
    keel: 60,
  },
  peg: {
    density: 1,
    bounce: 0.1,
    grip: 0.05,
    thick: 0,
    spin: 0,
    trim: 0,
    keel: 0,
  },
};

type State = "fixed" | "hang" | "loose" | "home";

interface Piece extends Rigid {
  kind: Kind;
  state: State;
  found: Found | null;
  spot: Spot;
  /** What carries the pose: a copy, the anchor, or the monitor's button. */
  el: HTMLElement | null;
  /** That element's own style attribute, to be put back untouched. */
  style: string | null;
  /** Document position of the centre when `el` was last lined up. */
  ax: number;
  ay: number;
  hidden: Range | null;
  /** Characters and their offsets, where one fillText would drift. */
  bits: { text: string; x: number }[] | null;
  /** Buoyancy samples in the body's frame. */
  dots: number[];
  dot: number;
  /** Share of it under water. */
  wet: number;
  soak: number;
  need: number;
  strain: number;
  pull: Pull | null;
  /** Rolling along the sentence: -1, 0, 1. */
  roll: number;
  shelf: number;
  hover: boolean;
  focus: string;
  /** Underline drawn, 0 … 1. */
  line: number;
  /** Where the waterline crosses it, up from the centre, and its slope. */
  tide: number;
  slope: number;
  /** -1 in front of the water, 0 cut by it, 1 behind. */
  side: number;
  /** Seconds left of a throw. */
  throw: number;
  /** Seconds left as something the fluid has to go around. */
  hard: number;
  /** Seconds left of standing still for somebody. */
  keep: number;
  /** Standing still, and where. */
  calm: boolean;
  tx: number;
  ty: number;
  /** Just thrown: whoever is still near is not reaching for it. */
  flung: boolean;
  /** The stretch of surface it drifts about, NaN for anywhere. */
  berth: number;
  /** Seconds it has been stuck below the monitor. */
  below: number;
  /** Seconds it has been short of room, and whether it is in the air over it. */
  cramped: number;
  leap: boolean;
  /** Seconds it has stood on end in the dry, where no water rights it. */
  tipped: number;
  /** Border box and content bottom of `el`, around the centre. */
  box: [number, number, number, number, number];
  last: string;
  /** The pose the page last showed, for things that can be clicked. */
  shown: [number, number, number];
  /** Seconds until it sets off for home, NaN when nobody asked. */
  leave: number;
  /** The way home: from where, how fast it was going, how long it takes, and
   * how long it has been under way. */
  from: number[];
  takes: number;
  t: number;
}

/** The 404 loses its screws. Index into the figures, when it slips (seconds,
 * or the share of the tank already filled when the reader jumped ahead), how
 * long it hangs on, by which corner, which way it rolls after, and how fast it
 * leaves sideways. */
const FALLS = [
  { i: 2, at: 14, full: 0.2, hang: 2.6, px: 0.95, py: 0.4, roll: 0, pop: -250 },
  { i: 1, at: 27, full: 0.3, hang: 0, px: 0, py: 0, roll: 1, pop: 40 },
  {
    i: 0,
    at: 48,
    full: 0.36,
    hang: 5.5,
    px: 0.6,
    py: -0.92,
    roll: 0,
    pop: -170,
  },
];
/** How close a mouse comes before a link stops for it. */
const REACH = 30;
/** How far a link swings about its berth before it is drawn back. */
const ROAM = 22;
/** Out from under the monitor, px/s. */
const CLIMB = -240;
/** The slip before the fall. */
const SLIP = 0.75;
/** Shaken harder than this, m/s², the screws work loose: at twice it, one in
 * this many seconds. */
const RATTLE = 12;
const SCREW = 0.7;
/** Gravity more level with the page than this has no up in it, as a share. */
const FLAT = 0.25;
/** Of the depth of the tank, what the monitor takes up. */
const DEEP = 0.7;
/** Share of a throw that reaches a link: it is for using. */
const LINK_KICK = 0.4;

const clamp = (v: number, a: number, b: number): number =>
  v < a ? a : v > b ? b : v;

export function createBodies(): Bodies {
  const main = document.querySelector("main") ?? document.body;
  const video = main.querySelector("video");
  /** The video sits in the button that pauses it, and the button is the thing
   * that floats: its ring, its hit area and its click go where it goes. */
  const monitor = video?.closest("button") ?? video;
  const page = createLoose();
  const solver = createSolver();
  const water = createWater();
  const ink = document
    .createElement("canvas")
    .getContext("2d") as CanvasRenderingContext2D;
  const spaced = "letterSpacing" in ink;
  const root = document.documentElement;
  const rootStyle = root.getAttribute("style");
  const { body } = document;
  const bodyStyle = body.getAttribute("style");

  const pieces: Piece[] = [];
  const list: Piece[] = [];
  const byEl = new Map<Element, Piece>();
  const byNode = new Map<Node, Piece[]>();
  let sx = scrollX;
  let sy = scrollY;
  /** The window it was last measured in. */
  let wide = innerWidth;
  let tall = innerHeight;
  let clock = 0;
  let left = 0;
  let falling: { p: Piece; t: number; k: number } | null = null;
  /** Seconds of rattling the next screw has had. */
  let rattled = 0;
  let since = 9;
  /** On the way back to being a page: nothing gets knocked loose again, and
   * what a hand still pulls off follows the rest when it is let go. */
  let homing = false;

  const poster = new Image();
  if (video?.poster) poster.src = video.poster;

  /* ---- finding everything ---- */

  const nowhere: Spot = {
    x: 0,
    y: 0,
    hw: 1,
    hh: 1,
    tx: 0,
    ty: 0,
    font: "",
    color: "",
    ls: "0px",
  };

  const make = (
    kind: Kind,
    found: Found | null,
    el: HTMLElement | null,
  ): Piece => {
    const p: Piece = {
      ...makeRigid(),
      kind,
      state: "fixed",
      found,
      spot: nowhere,
      el,
      style: el?.getAttribute("style") ?? null,
      ax: 0,
      ay: 0,
      hidden: null,
      bits: null,
      dots: [],
      dot: 0,
      wet: 0,
      soak: 0,
      need: 0.45 + Math.random() * 1.5,
      strain: 0,
      pull: null,
      roll: 0,
      shelf: 0,
      hover: false,
      focus: "",
      line: 0,
      tide: -99,
      slope: 0,
      side: 9,
      hard: 0,
      throw: 0,
      keep: 0,
      calm: false,
      tx: 0,
      ty: 0,
      flung: false,
      berth: NaN,
      below: 0,
      cramped: 0,
      leap: false,
      tipped: 0,
      box: [0, 0, 0, 0, 0],
      last: "",
      shown: [0, 0, 0],
      leave: NaN,
      from: [0, 0, 0, 0, 0],
      takes: 1,
      t: 0,
    };
    p.bounce = STUFF[kind].bounce;
    p.grip = STUFF[kind].grip;
    pieces.push(p);
    if (el) byEl.set(el, p);
    if (found) {
      const mates = byNode.get(found.node);
      if (mates) mates.push(p);
      else byNode.set(found.node, [p]);
    }
    return p;
  };

  for (const f of findPieces(main, EMOJI)) make(f.kind, f, f.el);
  if (monitor) make("monitor", null, monitor);
  const digits = pieces.filter((p) => p.kind === "digit");
  for (const p of digits) p.lane = 1;

  /** Points the water is felt at, about one per 14px, all inside the shape. */
  const scatter = (p: Piece): void => {
    const nx = clamp(Math.round((p.hw * 2) / 16), 2, 9);
    const ny = clamp(Math.round((p.hh * 2) / 16), 2, 6);
    p.dots.length = 0;
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++)
        p.dots.push(
          (((i + 0.5) / nx) * 2 - 1) * p.hw,
          (((j + 0.5) / ny) * 2 - 1) * p.hh,
        );
    p.dot = p.mass / STUFF[p.kind].density / (nx * ny);
  };

  /** A copy of the piece, and the box the browser gave it. */
  const copy = (p: Piece): void => {
    if (!p.found) return;
    p.el = page.clone(p.found, p.spot);
    p.ax = p.spot.x - sx;
    p.ay = p.spot.y - sy;
    byEl.set(p.el, p);
    boxed(p, 0);
  };
  const boxed = (p: Piece, pad: number): void => {
    if (!p.el) return;
    const b = p.el.getBoundingClientRect();
    const cx = p.spot.x - sx;
    const cy = p.spot.y - sy;
    p.box = [
      b.left - cx,
      b.top - cy,
      b.right - cx,
      b.bottom - cy,
      b.bottom - pad - cy,
    ];
  };

  const relist = (): void => {
    list.length = 0;
    for (const p of pieces) {
      const out = p.state === "loose" || p.state === "hang";
      p.solid = p.kind === "monitor" || out;
      p.fixed = !out || p.calm;
      p.ghost = p.state === "home" || (p.kind === "peg" && p.ghost);
      if (p.fixed) p.im = p.ii = 0;
      if (p.solid) list.push(p);
    }
  };

  const seat = (p: Piece): void => {
    p.sx = p.ox = p.x = p.spot.x - sx;
    p.sy = p.oy = p.y = p.spot.y - sy;
    p.sa = p.oa = p.a = 0;
    p.vx = p.vy = p.w = 0;
  };

  /* ---- on and off the page ---- */

  const pin = (): void => {
    /* a turning corner may cross the window's edge; that must not grow a
     * scrollbar on a page that has none, nor take away one it needs */
    if (root.scrollWidth <= innerWidth) {
      root.style.overflowX = "clip";
      /* On a phone the root's own clip is not enough: what sticks out still
       * counts as the page's width. Turned upright again it would zoom out to
       * show the links where they lay in the wider window, and stay there. */
      body.style.overflowX = "clip";
    }
    if (root.scrollHeight <= innerHeight) root.style.overflowY = "clip";
  };

  const loosen = (p: Piece, vx = 0, vy = 0, w = 0): void => {
    if (p.state === "loose") return;
    if (p.state === "fixed" && p.kind !== "monitor" && p.kind !== "link") {
      if (!page.able || !p.found) return;
      if (!p.el) copy(p);
      if (!p.el) return;
      p.el.style.opacity = "";
      p.hidden = page.hide(p.found);
    }
    if (p.kind === "link" && p.el) {
      const b = p.box;
      p.el.style.transformOrigin = `${-b[0]}px ${-b[1]}px`;
      p.el.style.touchAction = "none";
      p.el.style.position = "relative";
    }
    if (p.el) p.el.style.willChange = "transform";
    pin();
    p.state = "loose";
    p.vx += vx;
    p.vy += vy;
    p.w += w;
    p.strain = 0;
    p.side = 9;
    p.tide = -99;
    p.hard = 0;
    p.keep = p.below = p.cramped = 0;
    p.leap = false;
    p.berth = p.leave = NaN;
    relist();
  };

  /** Page again, exactly. */
  const fix = (p: Piece): void => {
    p.state = "fixed";
    p.soak = p.strain = p.roll = p.keep = 0;
    p.calm = p.flung = p.leap = false;
    p.past = null;
    p.side = 9;
    if (p.kind === "digit") p.lane = 1;
    if (p.hidden) page.show(p.hidden);
    p.hidden = null;
    solver.forget(p);
    seat(p);
    p.last = "";
    if (p.kind === "digit" && p.el) {
      p.el.style.opacity = "0";
      p.el.style.pointerEvents = "auto";
      p.el.style.zIndex = "1";
      p.el.style.maskImage = "";
    } else if (p.kind === "word" && p.el) {
      byEl.delete(p.el);
      p.el.remove();
      p.el = null;
    } else if (p.el) {
      restore(p.el, p.style);
      if (p.kind === "monitor") handle(p.el);
    }
    if (p.el && p.kind === "digit") p.el.style.willChange = "";
    if (pieces.every((q) => q.state === "fixed")) unpin();
    relist();
  };

  const unpin = (): void => {
    restore(root, rootStyle);
    restore(body, bodyStyle);
  };

  const restore = (el: Element, style: string | null): void => {
    /* written first even when it is about to go: Chromium leaves an empty
     * attribute behind if the styles were only ever set from script */
    el.setAttribute("style", style ?? "");
    if (style === null) el.removeAttribute("style");
  };

  /** Can be torn off by hand from the first second. */
  const handle = (el: HTMLElement): void => {
    el.style.touchAction = "none";
    el.style.cursor = "grab";
  };

  /* ---- measuring ---- */

  /** Where a piece is on a page that has turned by itself. */
  const around = (p: Piece, quarter: Quarter, w: number, h: number): void => {
    for (let i = 0; i < quarter; i++) {
      [p.vx, p.vy] = [p.vy, -p.vx];
      p.sa = p.oa = p.a = p.sa - Math.PI / 2;
    }
    const x = p.sx / wide;
    const y = p.sy / tall;
    p.sx = w * (quarter === 1 ? y : quarter === 2 ? 1 - x : 1 - y);
    p.sy = h * (quarter === 1 ? 1 - x : quarter === 2 ? 1 - y : x);
  };

  const measure = (quarter: Quarter = 0): void => {
    /* the screw it hangs by has moved from under it */
    if (falling?.p.state === "hang") letGo(falling.p);
    sx = scrollX;
    sy = scrollY;
    const w = innerWidth;
    const h = innerHeight;
    /* everything stands in its place while it is measured */
    for (const p of pieces)
      if (p.el && (p.kind === "link" || p.kind === "monitor"))
        p.el.style.transform = "none";
    root.style.overflowX = root.style.overflowY = body.style.overflowX = "";
    if (pieces.some((p) => p.state !== "fixed")) pin();
    for (const p of pieces) {
      const was = p.spot;
      if (p.found) {
        const s = measureSpot(p.found, ink);
        if (!s) continue;
        p.spot = s;
        p.bits = null;
        if (p.kind === "peg" || (!spaced && s.ls !== "0px")) {
          p.bits = [];
          const r = document.createRange();
          let i = p.found.from;
          const x0 = s.x + s.tx - sx;
          for (const ch of p.found.text) {
            r.setStart(p.found.node, i);
            i += ch.length;
            r.setEnd(p.found.node, i);
            p.bits.push({ text: ch, x: r.getBoundingClientRect().left - x0 });
          }
        }
        if (p.kind === "link" && p.el) {
          boxed(p, parseFloat(getComputedStyle(p.el).paddingBottom) || 0);
        } else if (p.el) {
          page.align(p.el, p.found);
          p.ax = s.x - sx;
          p.ay = s.y - sy;
        }
      } else if (p.el) {
        const b = p.el.getBoundingClientRect();
        p.box = [-b.width / 2, -b.height / 2, b.width / 2, b.height / 2, 0];
        p.spot = {
          ...nowhere,
          x: b.left + b.width / 2 + sx,
          y: b.top + b.height / 2 + sy,
          hw: b.width / 2,
          hh: b.height / 2,
        };
      }
      const s = p.spot;
      if (s.hw !== was.hw || s.hh !== was.hh) {
        setShape(
          p,
          shapeOf(p.kind, p.found?.text ?? "", s),
          STUFF[p.kind].density,
        );
        scatter(p);
        solver.forget(p);
      }
      if (p.state === "fixed") seat(p);
      else {
        /* the water goes with the window, and whatever floats goes with it */
        if (quarter) around(p, quarter, w, h);
        else {
          if (w !== wide) p.sx *= w / wide;
          p.sy = w !== wide ? (p.sy * h) / tall : p.sy + h - tall;
        }
        p.sx = p.ox = clamp(p.sx, p.hh, Math.max(p.hh, w - p.hh));
        p.sy = p.oy = clamp(p.sy, p.hh, Math.max(p.hh, h - p.hh));
        /* and new water is poured round it there, not where it was drawn last */
        [p.x, p.y, p.a] = [p.sx, p.sy, p.sa];
        /* where it stood still for somebody may not be in the window now */
        p.calm = false;
      }
      p.last = "";
    }
    if (page.able)
      for (const p of digits)
        if (!p.el) {
          copy(p);
          if (p.el) (p.el as HTMLElement).style.opacity = "0";
        }
    for (const p of pieces) write(p);
    wide = w;
    tall = h;
    relist();
  };

  /* ---- the pose, on the page ---- */

  const write = (p: Piece): void => {
    if (!p.el) return;
    const link = p.kind === "link" || p.kind === "monitor";
    let { x, y, a } = p;
    if (link) {
      /* Bobbing in place is standing still. Nothing that presses links by
       * machine will press one whose box changes every frame, so less than
       * half a pixel of movement is not shown. */
      const s = p.shown;
      if (
        p.state === "loose" &&
        !p.pull &&
        !p.calm &&
        Math.abs(x - s[0]) + Math.abs(y - s[1]) < 0.5 &&
        Math.abs(a - s[2]) * p.rad < 0.5
      )
        [x, y, a] = s;
      else p.shown = [x, y, a];
      if (p.kind === "link") {
        p.x = x;
        p.y = y;
        p.a = a;
      }
    }
    const dx = x - (link ? p.spot.x - sx : p.ax);
    const dy = y - (link ? p.spot.y - sy : p.ay);
    const t =
      dx === 0 && dy === 0 && a === 0
        ? ""
        : `translate(${dx.toFixed(2)}px,${dy.toFixed(2)}px) rotate(${a.toFixed(4)}rad)`;
    if (t === p.last) {
      if (t || !p.el.style.transform) return;
    }
    p.last = t;
    p.el.style.transform = t;
  };

  /* ---- the hand ---- */

  interface Hold {
    p: Piece;
    pointer: number;
    x0: number;
    y0: number;
    x: number;
    y: number;
    lx: number;
    ly: number;
    far: boolean;
  }
  let hold: Hold | null = null;
  /** Where the mouse is, NaN when there is none, and how long it has rested. */
  let mx = NaN;
  let my = 0;
  let idle = 0;
  let hush = 0;

  const grip = (o: Hold): void => {
    const { p } = o;
    const heavy = p.kind === "monitor";
    p.pull = {
      b: p,
      lx: o.lx,
      ly: o.ly,
      tx: o.x,
      ty: o.y,
      hz: heavy ? 3.4 : 8,
      damp: heavy ? 0.75 : 0.9,
      max: p.mass * (heavy ? 17000 : 90000),
      jx: 0,
      jy: 0,
    };
  };

  const onDown = (e: PointerEvent): void => {
    hush = 0;
    if (hold || e.button !== 0 || !e.isPrimary) return;
    const t = e.target instanceof Element ? e.target : null;
    const p = t && (byEl.get(t) ?? byEl.get(t.closest("a,button") ?? t));
    if (!p || p.state === "home" || (p.state === "fixed" && p.kind === "link"))
      return;
    const c = Math.cos(p.a);
    const s = Math.sin(p.a);
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    hold = {
      p,
      pointer: e.pointerId,
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      lx: clamp(c * dx + s * dy, -p.hw, p.hw),
      ly: clamp(c * dy - s * dx, -p.hh, p.hh),
      far: false,
    };
    if (p.state !== "fixed") {
      if (p.state === "hang") letGo(p);
      grip(hold);
    }
    try {
      t.setPointerCapture(e.pointerId);
    } catch {
      /* a pointer that is already gone */
    }
    root.style.cursor = "grabbing";
    if (p.kind !== "link" && p.el) p.el.style.cursor = "grabbing";
  };
  const onMove = (e: PointerEvent): void => {
    if (e.pointerType !== "touch") {
      mx = e.clientX;
      my = e.clientY;
      idle = 0;
    }
    if (!hold || e.pointerId !== hold.pointer) return;
    hold.x = e.clientX;
    hold.y = e.clientY;
    /* a thumb rolls further than that just by pressing */
    const slack = e.pointerType === "mouse" ? 5 : 14;
    if (Math.hypot(hold.x - hold.x0, hold.y - hold.y0) > slack) hold.far = true;
    if (hold.p.pull) {
      hold.p.pull.tx = hold.x;
      hold.p.pull.ty = hold.y;
    }
  };
  const drop = (): void => {
    if (!hold) return;
    const { p } = hold;
    p.pull = null;
    p.flung = hold.far;
    if (p.state === "fixed") seat(p);
    if (p.kind !== "link" && p.el) p.el.style.cursor = "grab";
    root.style.cursor = "";
    hold = null;
  };
  const onUp = (e: PointerEvent): void => {
    if (!hold || e.pointerId !== hold.pointer) return;
    /* the click that ends a throw is not a click */
    if (hold.far) hush = e.timeStamp + 400;
    drop();
  };
  const onLeave = (): void => {
    mx = NaN;
  };
  const onClick = (e: MouseEvent): void => {
    if (e.detail === 0 || e.timeStamp > hush) return;
    hush = 0;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  /** The browser's own link and picture dragging, and its text selection. */
  const onNative = (e: Event): void => {
    if (hold) e.preventDefault();
  };
  const onScroll = (): void => {
    sx = scrollX;
    sy = scrollY;
    for (const p of pieces) if (p.state === "fixed") seat(p);
  };
  const onOver = (e: Event): void => {
    const t = e.target instanceof Element ? e.target.closest("a,button") : null;
    const p = t && byEl.get(t);
    if (p) p.hover = e.type === "pointerover" && matchHover.matches;
  };
  /** Asked every frame, not listened for: a press can turn the ring on or off
   * with no focus event at all. */
  const ring = (): void => {
    const t = document.activeElement;
    const on = t && byEl.get(t);
    if (ringed && ringed !== on) ringed.focus = "";
    ringed = on || null;
    if (!on || !t) return;
    if (!t.matches(":focus-visible")) on.focus = "";
    else if (!on.focus) on.focus = getComputedStyle(t).outlineColor;
  };
  let ringed: Piece | null = null;
  const matchHover = matchMedia("(hover: hover)");

  const cap = { capture: true };
  addEventListener("pointerdown", onDown, cap);
  addEventListener("pointermove", onMove, { capture: true, passive: true });
  addEventListener("pointerup", onUp, cap);
  addEventListener("pointercancel", onUp, cap);
  addEventListener("click", onClick, cap);
  addEventListener("dragstart", onNative, cap);
  addEventListener("selectstart", onNative, cap);
  addEventListener("scroll", onScroll, { passive: true });
  root.addEventListener("pointerleave", onLeave);
  for (const t of ["pointerover", "pointerout"])
    main.addEventListener(t, onOver);

  /* ---- the screws ---- */

  const letGo = (p: Piece): void => {
    p.pull = null;
    p.lane = 1;
    if (falling?.p === p) falling = null;
    loosen(p);
  };

  const unscrew = (dt: number, rough: number): void => {
    if (!page.able) return;
    since += dt;
    rattled += dt * Math.min(1, Math.max(0, rough / RATTLE - 1));
    if (!falling) {
      const k = left;
      const f = FALLS[k];
      const shaken = rattled > SCREW && !homing;
      if (!f || (water.mean < 0.04 && !shaken)) return;
      const p = digits[f.i];
      if (!p || p.state !== "fixed") {
        left++;
        return;
      }
      if (hold?.p === p) return;
      if (!shaken) {
        if (since < 3) return;
        if (clock < f.at && !(water.mean > f.full && clock > 1.2 + k * 3))
          return;
      }
      rattled = 0;
      falling = { p, t: 0, k };
      return;
    }
    const { p, k } = falling;
    const f = FALLS[k];
    if (hold?.p === p) return;
    falling.t += dt;
    const t = falling.t;
    if (p.state === "fixed") {
      /* a jolt, a sag, and a moment where it might still hold */
      const s = Math.min(1, t / 0.12);
      const lean = (f.px >= 0 ? -1 : 1) * 0.07;
      p.sa = p.a = lean * s * (1 + 0.5 * Math.exp(-t * 7) * Math.sin(t * 40));
      p.sy = p.y = p.spot.y - sy + 1.6 * s;
      if (t < SLIP) return;
      if (!f.hang) {
        left++;
        since = 0;
        p.roll = f.roll;
        falling = null;
        loosen(p, f.pop, 0, f.roll * 1.5);
        return;
      }
      loosen(p);
      p.state = "hang";
      p.lane = 0; /* it may knock on its neighbour while it swings */
      relist();
      const lx = f.px * p.hw;
      const ly = f.py * p.hh;
      p.pull = {
        b: p,
        lx,
        ly,
        tx: p.sx + Math.cos(p.sa) * lx - Math.sin(p.sa) * ly,
        ty: p.sy + Math.sin(p.sa) * lx + Math.cos(p.sa) * ly,
        hz: 30,
        damp: 1,
        max: p.mass * 1e6,
        jx: 0,
        jy: 0,
      };
      return;
    }
    if (p.state !== "hang" || !p.pull) {
      falling = null;
      left++;
      return;
    }
    /* half way through, the screw gives a little */
    const at = f.hang * 0.62;
    if (t - SLIP > at && t - SLIP - dt <= at) p.pull.ty += 3.5;
    if (t - SLIP > f.hang) {
      left++;
      since = 0;
      letGo(p);
      /* it goes with a ping: off to the side, clear of the words below */
      p.vx = f.pop;
      p.vy = -130;
      p.w = -7;
    }
  };

  /* ---- forces ---- */

  /** Which way is up on the page, length 1, and how much of gravity there is
   * along it, 0 to 1. A phone on a table has no up in the glass, so there it
   * is the last one it had. */
  let upx = 0;
  let upy = -1;
  let share = 1;

  const s3: [number, number, number] = [0, 0, 0];

  /** Weight, buoyancy, drag and ballast for one substep. */
  const float = (p: Piece, gx: number, gy: number): void => {
    const k = STUFF[p.kind];
    const c = Math.cos(p.sa);
    const s = Math.sin(p.sa);
    let wet = 0;
    let turn = 0;
    let ux = 0;
    let uy = 0;
    let uw = 0;
    let rr = 0;
    const d = p.dots;
    for (let i = 0; i < d.length; i += 2) {
      const rx = c * d[i] - s * d[i + 1];
      const ry = s * d[i] + c * d[i + 1];
      water.at(p.sx + rx, p.sy + ry, s3);
      const f = s3[0] * p.dot;
      if (f <= 0) continue;
      wet += f;
      turn += f * (ry * gx - rx * gy);
      ux += f * s3[1];
      uy += f * s3[2];
      uw += f * (rx * s3[2] - ry * s3[1]);
      rr += f * (rx * rx + ry * ry);
    }
    const full = p.dot * (d.length / 2);
    p.wet = wet / full;
    /* In a tank it nearly fills, the water beside the monitor has to go down as
       it comes up, three or four times as fast. All that has to be moved too,
       and it holds it back: without it the monitor would bob for good on a
       phone, pushed up late and let down late by water it had moved itself. */
    let tight = 0;
    if (p.kind === "monitor" && !p.pull) {
      const size =
        Math.abs(c * upy - s * upx) * p.hw + Math.abs(c * upx + s * upy) * p.hh;
      const room = Math.abs(upx) * tall + Math.abs(upy) * wide;
      const fills = Math.min(0.8, (2 * DEEP * size) / Math.max(1, room));
      tight = fills / (1 - fills);
    }
    /* the water that has to move with it */
    const m = p.mass + (0.55 + tight) * wet;
    const j = p.inertia + 0.55 * rr;
    p.im = 1 / m;
    p.ii = 1 / j;
    const up = (p.mass - wet) / m;
    p.vx += H * gx * up;
    p.vy += H * gy * up;
    if (p.past && p.throw <= 0) p.vy += H * ((CLIMB - p.vy) * 9 - gy * up);
    if (p.kind === "link" && p.throw <= 0) {
      /* a link is for using: it swings at its berth, it doesn't leave */
      const off = p.berth - p.sx;
      if (p.wet > 0.05 && Math.abs(off) > ROAM)
        p.vx += H * clamp((off - Math.sign(off) * ROAM) * 8, -520, 520);
      const over = p.hh + 8 - p.sy;
      if (over > 0) p.vy += H * over * 260;
    }
    let air = 0.04;
    let still = 0.5;
    if (p.pull) {
      p.throw = 1.2;
      air = 0.5;
      still = p.state === "hang" ? 0.55 : 4;
    }
    p.vx /= 1 + H * air;
    p.vy /= 1 + H * air;
    p.w /= 1 + H * still;
    if (tight > 0) {
      const q = (H * 25 * tight * wet) / m;
      const v = ((p.vx * upx + p.vy * upy) * q) / (1 + q);
      p.vx -= v * upx;
      p.vy -= v * upy;
      p.w /= 1 + H * 6 * p.wet * Math.min(1, tight);
    }
    if (wet > 0 && !p.leap) {
      ux /= wet;
      uy /= wet;
      if (tight > 0) {
        /* what it reads of slow water is its own wake, some frames old */
        const fast = clamp((Math.hypot(ux, uy) - 60) / 120, 0, 1);
        const real = 1 - Math.min(1, 1.6 * tight) * (1 - fast);
        ux *= real;
        uy *= real;
        uw *= real;
      }
      if (p.kind === "link") {
        const calm = Math.min(1, 170 / (Math.hypot(ux, uy) + 1));
        ux *= calm;
        uy *= calm;
      }
      const slip = Math.hypot(ux - p.vx, uy - p.vy);
      const g = (H * (wet * k.thick + 0.5 * p.wet * (p.hw + p.hh) * slip)) / m;
      p.vx = (p.vx + g * ux) / (1 + g);
      p.vy = (p.vy + g * uy) / (1 + g);
      const lean = p.sa - Math.atan2(upx, -upy);
      const upright = Math.cos(lean);
      p.w += (H * turn * k.trim * (0.15 + 0.85 * Math.max(0, upright))) / j;
      /* full strength all the way over: upside down is no resting place */
      const over = upright > 0 ? Math.sin(lean) : Math.sin(lean) < 0 ? -1 : 1;
      p.w -= H * k.keel * Math.min(1, p.wet * 2.5) * over * share;
      const q = (H * rr * k.spin) / j;
      p.w = (p.w + (rr > 0 ? (q * uw) / rr : 0)) / (1 + q);
    }
    /* a word pinched between two heavy things leaves like a pip */
    const v = Math.hypot(p.vx, p.vy);
    const top = p.throw > 0 ? 3800 : 1500;
    if (v > top) {
      p.vx *= top / v;
      p.vy *= top / v;
    }
    p.throw -= H;
    p.w = clamp(p.w, -40, 40);
  };

  /** Wet neighbours drift apart, so words stay words. */
  const mingle = (dt: number): void => {
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.kind === "monitor" || a.wet < 0.1) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.kind === "monitor" || b.wet < 0.1) continue;
        const dx = b.sx - a.sx;
        const gap = Math.abs(dx) - a.hw - b.hw;
        if (gap > 26 || Math.abs(b.sy - a.sy) > 26) continue;
        const f = 150 * dt * (1 - Math.max(0, gap) / 26) * (dx < 0 ? -1 : 1);
        if (!a.calm) a.vx -= f;
        if (!b.calm) b.vx += f;
      }
    }
  };

  const hit = (a: Rigid, b: Rigid, impulse: number): void => {
    if (homing) return;
    const p = a as Piece;
    const q = b as Piece;
    for (const [on, by] of [
      [p, q],
      [q, p],
    ]) {
      if (by.roll && on.state === "fixed") by.shelf = 0.08;
      if (on.state !== "fixed" || on.kind === "peg" || on.kind === "monitor")
        continue;
      if (by.kind === "monitor") on.strain += H * 9;
      else if (on.kind === "digit") continue;
      else if (impulse > on.mass * 1500) on.strain = 2;
      else on.strain += H / 1.3;
    }
  };

  /** Whether anything still in its place comes off this frame. */
  const work = (dt: number, gx: number, gy: number): void => {
    for (const p of pieces) {
      if (p.state !== "fixed" || p.kind === "peg") continue;
      if (hold?.p === p) {
        /* it gives a little, then the screw goes */
        const dx = hold.x - hold.x0;
        const dy = hold.y - hold.y0;
        const l = Math.hypot(dx, dy);
        const reach = p.kind === "monitor" ? 30 : 16;
        if (l > reach) {
          loosen(p, 0, 0, (hold.lx * dy - hold.ly * dx) / (l * p.hw * 2));
          grip(hold);
        } else {
          const give = 0.22;
          p.sx = p.x = p.spot.x - sx + dx * give;
          p.sy = p.y = p.spot.y - sy + dy * give;
          p.sa = p.a =
            ((hold.lx * dy - hold.ly * dx) / (p.hw * p.hw + p.hh * p.hh)) * 0.2;
        }
        continue;
      }
      if (p.kind === "monitor") {
        let wet = 0;
        for (let i = 0; i < p.dots.length; i += 2) {
          water.at(p.sx + p.dots[i], p.sy + p.dots[i + 1], s3);
          wet += s3[0] * p.dot;
        }
        p.wet = wet / (p.dot * (p.dots.length / 2));
        /* stuck to the page a little past the point it should float */
        if (wet > p.mass * 1.16 || p.strain > 1) loosen(p, 0, -30, 0.22);
        continue;
      }
      water.at(p.sx, p.sy, s3);
      p.soak = Math.max(0, p.soak + (s3[0] > 0.4 ? dt * s3[0] : -dt));
      p.strain = Math.max(0, p.strain - dt * 0.3);
      if (falling?.p === p) continue;
      if (
        p.strain > 1 ||
        p.soak > p.need + (p.kind === "word" ? 0.6 : 0) ||
        (p.kind === "digit" && p.soak > 1)
      )
        loosen(
          p,
          (Math.random() - 0.5) * 30 - gx * 0.01,
          -gy * 0.012,
          (Math.random() - 0.5) * 2.4,
        );
    }
  };

  const depart = (p: Piece): void => {
    if (hold?.p === p) drop();
    p.pull = null;
    p.leave = NaN;
    p.state = "home";
    p.calm = false;
    p.sa -= Math.round(p.sa / (2 * Math.PI)) * 2 * Math.PI;
    p.from = [p.sx, p.sy, p.sa, p.vx, p.vy];
    const way = Math.hypot(p.spot.x - sx - p.sx, p.spot.y - sy - p.sy);
    p.takes = (p.kind === "monitor" ? 0.95 : 0.7) + Math.min(0.5, way / 1500);
    p.t = 0;
    relist();
  };

  /** One substep of the way home. Up first and then across, so that a page's
   * worth of words leaves the pile as a ribbon and not as a swarm. */
  const goHome = (p: Piece): void => {
    p.t += H;
    const [x, y, a, vx, vy] = p.from;
    const lag = 0.2;
    const at = (from: number, to: number, v: number, u: number): number => {
      const k = clamp(u, 0, 1);
      const s = k * k * k * (10 - 15 * k + 6 * k * k);
      return from + (to - from) * s + v * k * p.takes * (1 - k) ** 4;
    };
    const u = p.t / p.takes;
    const wx = p.sx;
    const wy = p.sy;
    p.sx = at(x, p.spot.x - sx, vx, (u - lag) / (1 - lag));
    p.sy = at(y, p.spot.y - sy, vy, u / (1 - lag));
    p.sa = at(a, 0, 0, u / (1 - lag));
    p.vx = (p.sx - wx) / H;
    p.vy = (p.sy - wy) / H;
    if (u >= 1) fix(p);
  };

  /* ---- being reached for ---- */

  /** From the mouse to the nearest edge of a piece, 0 inside it. */
  const away = (p: Piece): number => {
    const c = Math.cos(p.a);
    const s = Math.sin(p.a);
    const x = c * (mx - p.x) + s * (my - p.y);
    const y = c * (my - p.y) - s * (mx - p.x);
    const b = p.box;
    return Math.hypot(
      Math.max(b[0] - x, 0, x - b[2]),
      Math.max(b[1] - y, 0, y - b[3]),
    );
  };

  /** A link stops for a mouse on its way to it, and so does whatever has the
   * keyboard: upright, in front of the water, until the hand has gone. A
   * mouse left lying on a link is no hand: once the water is over the link it
   * goes up without the mouse, and stops again when that comes after it. */
  const wait = (dt: number, w: number, h: number): void => {
    idle += dt;
    for (const p of pieces) {
      if (p.kind !== "link" && p.kind !== "monitor") continue;
      let calm = false;
      if (p.state === "loose") {
        const d = p.kind === "link" && mx === mx ? away(p) : 1e9;
        /* A throw starts behind the hand that threw it and passes under it on
         * the way out, so far away only counts once it is leaving. */
        if (p.flung) {
          const leaving = (p.x - mx) * p.vx + (p.y - my) * p.vy > 0;
          if ((d > 90 && leaving) || Math.hypot(p.vx, p.vy) < 130)
            p.flung = false;
        }
        const left = idle > 8 && p.wet > 0.95;
        const wanted =
          (d === 0 && !left) || (d < REACH && idle < 3) || p.focus !== "";
        if (hold?.p === p && hold.far) p.keep = 0;
        else if (wanted && !p.flung) p.keep = 0.5;
        else p.keep -= dt;
        calm = p.keep > 0;
      }
      if (calm === p.calm) continue;
      p.calm = calm;
      relist();
      if (!calm) continue;
      const b = p.box;
      p.tx = clamp(p.sx + p.vx * 0.04, 8 - b[0], Math.max(8, w - 8 - b[2]));
      p.ty = clamp(p.sy + p.vy * 0.04, 8 - b[1], Math.max(8, h - 8 - b[3]));
      p.sa -= Math.round(p.sa / (2 * Math.PI)) * 2 * Math.PI;
      p.im = p.ii = 0;
      p.throw = 0;
    }
  };

  /** One substep of standing still. It gives way to nothing, so the water and
   * everything in it goes round. */
  const stand = (p: Piece): void => {
    const x = p.tx - p.sx;
    const y = p.ty - p.sy;
    if (
      Math.abs(x) + Math.abs(y) < 0.06 &&
      Math.abs(p.sa) < 0.001 &&
      Math.hypot(p.vx, p.vy) + Math.abs(p.w) * 20 < 3
    ) {
      p.ox = p.sx = p.tx;
      p.oy = p.sy = p.ty;
      p.oa = p.sa = p.vx = p.vy = p.w = 0;
      return;
    }
    const k = p.kind === "monitor" ? 24 : 40;
    p.vx += H * (k * k * x - 2 * k * p.vx);
    p.vy += H * (k * k * y - 2 * k * p.vy);
    const q = p.kind === "monitor" ? 12 : 22;
    p.w += H * (-q * q * p.sa - 1.5 * q * p.w);
    p.sx += p.vx * H;
    p.sy += p.vy * H;
    p.sa += p.w * H;
  };

  /** The face stays where it is, and things bounce off it, but once it is
   * under it must not hold the whole raft down with it. */
  const duck = (dt: number): void => {
    for (const p of pieces) {
      if (p.kind !== "peg") continue;
      water.at(p.sx, p.sy, s3);
      p.soak = clamp(p.soak + (s3[0] > 0.6 ? dt : -dt), 0, 0.8);
      if (p.soak >= 0.8) p.ghost = true;
      else if (p.ghost && p.soak === 0)
        p.ghost = pieces.some(
          (q) =>
            q.state === "loose" &&
            Math.hypot(q.sx - p.sx, q.sy - p.sy) < q.rad + p.rad,
        );
    }
  };

  /* ---- berths ---- */

  let sorted = 0;
  let hopped = 0;
  const afloat: Piece[] = [];

  /** Shares the open surface out between the links, in the order they already
   * lie, so that each stays findable and none hides another. What the monitor
   * leaves no room for jumps on top of it, and one that comes up underneath
   * climbs past the front of it to get there. */
  const berths = (dt: number, w: number, gx: number, gy: number): void => {
    const tv = pieces[pieces.length - 1];
    const big = tv.kind === "monitor" && tv.state === "loose" ? tv : null;
    const ex = big
      ? Math.abs(Math.cos(big.sa)) * big.hw +
        Math.abs(Math.sin(big.sa)) * big.hh
      : 0;
    const ey = big
      ? Math.abs(Math.cos(big.sa)) * big.hh +
        Math.abs(Math.sin(big.sa)) * big.hw
      : 0;
    /* a tilted phone is on its own */
    const level = share > 0.5 && -upy > 0.75;
    afloat.length = 0;
    for (const p of pieces) {
      if (p.state !== "loose" || p === tv) continue;
      const dx = big ? Math.abs(p.sx - big.sx) - ex - p.hw : 1;
      const dy = big ? Math.abs(p.sy - big.sy) - ey - p.hh : 1;
      const under = level && !!big && dx < 0 && p.sy > big.sy && p.wet > 0.6;
      p.below = under ? p.below + dt : 0;
      if (!big || !level) {
        p.past = null;
        p.leap = false;
      } else if (p.below > (p.kind === "link" ? 0.7 : 2.5)) p.past = big;
      /* solid to it again only once clear of it: beside it, or on top */
      else if (p.past && (p.leap ? p.vy > 0 : Math.max(dx, dy) > 2)) {
        if (!p.leap || dy > 0 || dx > 0) p.past = null;
        p.leap = false;
      }
      if (p.kind !== "link") continue;
      const lean = Math.atan2(Math.sin(p.sa), Math.cos(p.sa));
      const rests = Math.hypot(p.vx, p.vy) < 60 && !p.calm && !p.pull;
      if (level && rests && p.wet < 0.3 && Math.abs(lean) > 0.6) {
        p.tipped += dt;
        if (p.tipped > 0.9) {
          /* a hop and half a turn, and it can be read again */
          p.vy -= 330;
          p.w = -lean / 0.3;
          p.tipped = -4;
        }
      } else p.tipped = Math.min(0, p.tipped + dt);
      const due = p.cramped > 1.2 && p.berth === p.berth;
      if (big && level && due && hopped > 0.7 && !p.calm && !p.pull) {
        const g = Math.hypot(gx, gy);
        const lip = big.sy - ey - p.hh;
        const v = Math.sqrt(2 * g * (Math.max(20, p.sy - lip) + 34));
        const t = v / g + Math.sqrt(68 / g);
        const to = clamp(p.berth, big.sx - ex * 0.8, big.sx + ex * 0.8);
        p.vx = (to - p.sx) / t;
        p.vy = -v;
        p.w = ((p.vx < 0 ? -1 : 1) * 2 * Math.PI) / t;
        p.sa -= Math.round(p.sa / (2 * Math.PI)) * 2 * Math.PI;
        p.throw = t;
        p.leap = true;
        p.past = big;
        p.cramped = -3;
        hopped = 0;
      }
      const riding = !!big && dx < 0 && p.sy < big.sy;
      if (p.wet > 0.02 && !riding) afloat.push(p);
      else {
        p.berth = NaN;
        p.cramped = Math.min(0, p.cramped);
      }
    }
    hopped += dt;
    if ((sorted -= dt) > 0) return;
    sorted = 0.25;
    const n = afloat.length;
    if (!n) return;
    if (!level) {
      for (const p of afloat) {
        p.berth = NaN;
        p.cramped = 0;
      }
      return;
    }
    afloat.sort((a, b) => a.sx - b.sx);
    const wide = (i: number): number => afloat[i].hw * 2 + 12;
    const up = !!big && big.wet < 0.97;
    const l = up ? clamp(big.sx - ex, 0, w) : w;
    const r = up ? clamp(big.sx + ex, 0, w) : w;
    let best = 1e9;
    let bi = 0;
    let bj = n;
    /* how much a run of links [i, j) moves to lie in [x0, x1) */
    const lay = (
      i: number,
      j: number,
      x0: number,
      x1: number,
      set: boolean,
    ): number => {
      let sum = 0;
      for (let k = i; k < j; k++) sum += wide(k);
      if (j > i && sum > x1 - x0 && !(x0 === l && x1 === r)) return 1e6;
      const gap = Math.max(0, x1 - x0 - sum) / (j - i);
      let x = x0 + Math.min(0, x1 - x0 - sum) / 2;
      let cost = 0;
      for (let k = i; k < j; k++) {
        const at = x + (gap + wide(k)) / 2;
        x += gap + wide(k);
        cost += Math.abs(at - afloat[k].sx);
        if (set) afloat[k].berth = clamp(at, wide(k) / 2, w - wide(k) / 2);
      }
      return cost;
    };
    for (let i = 0; i <= n; i++)
      for (let j = i; j <= n; j++) {
        if (!up && i < n) continue;
        const cost =
          lay(0, i, 0, l, false) +
          lay(i, j, l, r, false) +
          (j - i) * 260 +
          lay(j, n, r, w, false);
        if (cost < best) {
          best = cost;
          bi = i;
          bj = j;
        }
      }
    if (!up) bi = bj = n;
    lay(0, bi, 0, l, true);
    lay(bi, bj, l, r, true);
    lay(bj, n, r, w, true);
    for (let k = 0; k < n; k++) {
      const p = afloat[k];
      /* no room on this side of it, or its room is on the other */
      const stuck =
        up &&
        big.wet > 0.2 &&
        ((k >= bi && k < bj) || (k < bi ? p.sx > big.sx : p.sx < big.sx));
      p.cramped = stuck ? p.cramped + 0.25 : Math.min(0, p.cramped + 0.25);
    }
  };

  /* ---- which side of the water ---- */

  /** How deep a piece stays visible in front, px, fading as it goes. The water
   * is a slab seen a little from above, and what floats does so in the middle
   * of it, not behind it. */
  const FADE = 20;

  /** How far up from its centre the water stands on a piece, one side of it. */
  const level = (
    x: number,
    y: number,
    ux: number,
    uy: number,
    reach: number,
  ): number => {
    let was = 1;
    for (let s = -reach; s <= reach; s += 5) {
      water.at(x + ux * s, y + uy * s, s3);
      if (s3[0] < 0.5)
        return s === -reach
          ? -reach
          : s - 5 * ((0.5 - s3[0]) / Math.max(1e-3, was - s3[0]));
      was = s3[0];
    }
    return reach;
  };

  /** Small text drowns in a real surface: it is behind the lip, the foam and
   * every bead sitting on it. So what is above the waterline is shown in front
   * of the water's canvas, cut off along that line, and what is below is only
   * in the page texture, where the water bends it. */
  const surface = (p: Piece, dt: number): void => {
    if (!p.el) return;
    if (p.kind === "monitor") {
      const side = p.calm ? -1 : 1;
      if (side === p.side) return;
      p.side = side;
      p.el.style.position = p.calm ? "relative" : "";
      p.el.style.zIndex = p.calm ? "31" : "";
      return;
    }
    const ux = upx;
    const uy = upy;
    const c = Math.cos(p.a);
    const s = Math.sin(p.a);
    const wide = p.hw * 0.7;
    const ext =
      Math.abs(p.hw * (ux * c + uy * s)) + Math.abs(p.hh * (uy * c - ux * s));
    const r = ext + FADE + 4;
    const ox = -uy * Math.min(wide, 24);
    const oy = ux * Math.min(wide, 24);
    const l1 = level(p.x - ox, p.y - oy, ux, uy, r);
    const l2 = level(p.x + ox, p.y + oy, ux, uy, r);
    const mix = p.side === 9 ? 1 : 1 - Math.exp(-dt / 0.05);
    /* in the hand, or waiting for one: the water draws off it. In a pool it
       lies on top like a leaf */
    const lift = p.pull !== null || p.past !== null || p.calm || share < FLAT;
    const stands = lift ? -ext - 6 : (l1 + l2) / 2;
    p.tide += (stands - p.tide) * mix;
    const run = 2 * Math.hypot(ox, oy);
    const tips = lift ? 0 : clamp((l2 - l1) / run, -0.6, 0.6);
    p.slope += (tips - p.slope) * mix;
    const dry = p.tide < -ext - 1;
    const side = dry ? -1 : p.tide > ext + FADE ? 1 : 0;
    const el = p.el.style;
    if (side !== p.side) {
      const link = p.kind === "link" ? 1 : 0;
      el.zIndex = String((side === 1 ? 1 : 31) + link);
      if (side !== 0) el.maskImage = "";
      /* a link's own grey is lost in the water, and lying on the monitor */
      if (link) el.color = p.spot.color;
      p.side = side;
    }
    if (side !== 0) return;
    /* up, in the element's own frame, leaning with the surface */
    const t = Math.atan2(ux, -uy) - p.a - Math.atan(p.slope);
    const dx = Math.sin(t);
    const dy = -Math.cos(t);
    const b = p.box;
    const len = Math.abs((b[2] - b[0]) * dx) + Math.abs((b[3] - b[1]) * dy);
    const at =
      len / 2 + p.tide - ((b[0] + b[2]) / 2) * dx - ((b[1] + b[3]) / 2) * dy;
    el.maskImage = `linear-gradient(${t.toFixed(3)}rad,transparent ${(at - FADE).toFixed(1)}px,#000 ${(at - 1).toFixed(1)}px)`;
  };

  /** A word is only for throwing about. Lying over a link, or over the ring
   * that stops the water, it lets the press through to them. */
  const giveWay = (ring: readonly [number, number] | null): void => {
    const wide = (p: Piece): number =>
      Math.abs(Math.cos(p.a) * p.hw) + Math.abs(Math.sin(p.a) * p.hh);
    const tall = (p: Piece): number =>
      Math.abs(Math.sin(p.a) * p.hw) + Math.abs(Math.cos(p.a) * p.hh);
    for (const p of pieces) {
      if (!p.el || p.state === "fixed" || hold?.p === p) continue;
      if (p.kind !== "word" && p.kind !== "digit") continue;
      const w = wide(p) + 6;
      const h = tall(p) + 6;
      const over =
        (ring !== null &&
          Math.abs(ring[0] - p.x) < w + 14 &&
          Math.abs(ring[1] - p.y) < h + 14) ||
        pieces.some(
          (q) =>
            q.kind === "link" &&
            Math.abs(q.x - p.x) < w + wide(q) &&
            Math.abs(q.y - p.y) < h + tall(q),
        );
      p.el.style.pointerEvents = over ? "none" : "auto";
    }
  };

  /* ---- the painting ---- */

  const glyphs = (ctx: CanvasRenderingContext2D, p: Piece): void => {
    const s = p.spot;
    if (!p.found) return;
    ctx.font = s.font;
    ctx.fillStyle = s.color;
    if (p.bits) for (const b of p.bits) ctx.fillText(b.text, s.tx + b.x, s.ty);
    else {
      if (spaced) ctx.letterSpacing = s.ls;
      ctx.fillText(p.found.text, s.tx, s.ty);
    }
  };

  const LIME = "oklch(0.9392 0.1588 124.39)";

  /** Keeps the wet side of a line `cut` px off the centre. */
  const clip = (ctx: CanvasRenderingContext2D, p: Piece, cut: number): void => {
    const q = p.rad + 30;
    const far = -q * 2;
    ctx.beginPath();
    for (const [x, y] of [
      [-q, cut - p.slope * q],
      [q, cut + p.slope * q],
      [q, far],
      [-q, far],
    ])
      ctx.lineTo(upx * y - upy * x, upy * y + upx * x);
    ctx.clip();
  };

  const draw = (ctx: CanvasRenderingContext2D, p: Piece): void => {
    /* held or focused under water: whole and in front, so not twice */
    if (
      p.side === -1 &&
      p.wet > 0.1 &&
      p.state === "loose" &&
      p.kind !== "monitor"
    )
      return;
    ctx.save();
    ctx.translate(p.x, p.y);
    if (p.side === 0) clip(ctx, p, p.tide);
    if (p.a !== 0) ctx.rotate(p.a);
    if (p.kind === "monitor" && video) {
      const x = -p.hw;
      const y = -p.hh;
      if (video.readyState >= 2) ctx.drawImage(video, x, y, p.hw * 2, p.hh * 2);
      else if (poster.complete && poster.naturalWidth)
        ctx.drawImage(poster, x, y, p.hw * 2, p.hh * 2);
      else {
        ctx.fillStyle = "#777";
        ctx.fillRect(x, y, p.hw * 2, p.hh * 2);
      }
    } else {
      if (p.line > 0.004) {
        const b = p.box;
        ctx.fillStyle = LIME;
        ctx.fillRect(b[0], b[4] - 2, (b[2] - b[0]) * p.line, 2);
      }
      glyphs(ctx, p);
    }
    if (p.focus) {
      const b = p.box;
      ctx.strokeStyle = p.focus;
      ctx.lineWidth = 2;
      ctx.strokeRect(b[0] - 4, b[1] - 4, b[2] - b[0] + 8, b[3] - b[1] + 8);
    }
    ctx.restore();
  };

  /** Mine to draw: a link always (its underline and ring live under water
   * too), anything else once part of its line has moved. */
  const mine = (node: Node): boolean => {
    const mates = byNode.get(node);
    return (
      !!mates &&
      mates.some((p) => p.kind === "link" || p.state !== "fixed" || p.a !== 0)
    );
  };

  /* ---- the clock ---- */

  const pulls: Pull[] = [];
  const walls: Wall[] = [
    { nx: 0, ny: -1, d: 0 },
    { nx: 1, ny: 0, d: 0 },
    { nx: -1, ny: 0, d: 0 },
    { nx: 0, ny: 1, d: 0 },
  ];
  let acc = 0;

  const step = (dt: number, env: BodiesEnv): void => {
    const { w, h, gx, gy } = env;
    const along = Math.hypot(gx, gy);
    share = along / (Math.hypot(along, env.gz) || 1);
    if (share > FLAT) {
      upx = -gx / along;
      upy = -gy / along;
    }
    clock += dt;
    ring();
    water.update(
      env.view,
      list.filter((p) => p.solid),
      gx,
      gy,
      dt,
    );
    unscrew(dt, env.rough);
    work(dt, gx, gy);
    mingle(dt);
    for (const p of pieces) {
      if (homing && p.state === "loose" && Number.isNaN(p.leave))
        if (hold?.p !== p) p.leave = 0.6;
      if ((p.leave -= dt) <= 0) depart(p);
    }
    if (homing && !hold && pieces.every((p) => p.state === "fixed"))
      homing = false;
    duck(dt);
    wait(dt, w, h);
    berths(dt, w, gx, gy);

    walls[0].d = -h;
    walls[2].d = -w;
    /* open air overhead, unless the phone is upside down: a link must not
     * fall into the sky */
    walls[3].d = -upy * share < FLAT ? 0 : -h * 0.45;

    if (env.kick.x || env.kick.y)
      for (const p of pieces) {
        if ((p.state !== "loose" && p.state !== "hang") || p.calm || p.pull)
          continue;
        const k = p.kind === "link" ? LINK_KICK : 1;
        p.vx += env.kick.x * k;
        p.vy += env.kick.y * k;
      }

    acc += dt;
    let n = Math.floor(acc / H + 1e-6);
    acc = Math.max(0, acc - n * H);
    while (n-- > 0) {
      pulls.length = 0;
      for (const p of pieces) {
        if (p.state === "fixed") continue;
        p.ox = p.sx;
        p.oy = p.sy;
        p.oa = p.sa;
        if (p.state === "home") {
          goHome(p);
          continue;
        }
        if (p.calm) {
          stand(p);
          continue;
        }
        float(p, gx, gy);
        if (p.pull) pulls.push(p.pull);
        if (p.roll) {
          p.shelf -= H;
          if (p.shelf > 0) {
            const v = p.roll * 165;
            p.vx += (v - p.vx) * H * 5;
            p.w += (v / 13 - p.w) * H * 5;
          }
          if (p.wet > 0.2) p.roll = 0;
        }
      }
      solver.step(pieces, pulls, walls);
      solver.touches(hit);
    }

    const t = acc / H;
    for (const p of pieces) {
      if (p.kind === "link") {
        const to = p.hover ? 1 : 0;
        p.line += (to - p.line) * (1 - Math.exp(-dt / 0.04));
      }
      if (p.state !== "fixed") {
        if (p.calm) {
          water.at(p.sx, p.sy, s3);
          p.wet = s3[0];
        }
        p.x = p.ox + (p.sx - p.ox) * t;
        p.y = p.oy + (p.sy - p.oy) * t;
        p.a = p.oa + (p.sa - p.oa) * t;
        /* small things are solid while they fall, so they land with a splash,
         * and in the hand. Never switched on under water otherwise: a box that
         * appears in it is a small explosion, and those feed each other. */
        if (p.kind !== "monitor") {
          const falls =
            !p.calm && p.wet < 0.04 && p.vx ** 2 + p.vy ** 2 > 200 ** 2;
          p.hard =
            (p.pull && !p.calm) || falls ? 0.35 : Math.max(0, p.hard - dt);
          p.solid = p.hard > 0;
        }
        surface(p, dt);
      }
      write(p);
    }
    giveWay(env.ring);
  };

  if (monitor) handle(monitor);
  measure();

  return {
    list,
    get held() {
      return hold !== null;
    },
    get home() {
      return !hold && !falling && pieces.every((p) => p.state === "fixed");
    },
    step,
    measure,
    owns: mine,
    paint(ctx) {
      const was = ctx.textBaseline;
      ctx.textBaseline = "alphabetic";
      for (const [node, mates] of byNode)
        if (mine(node))
          for (const p of mates) if (p.kind !== "link") draw(ctx, p);
      for (const p of pieces) if (p.kind === "monitor") draw(ctx, p);
      for (const p of pieces) if (p.kind === "link") draw(ctx, p);
      ctx.textBaseline = was;
    },
    settle() {
      drop();
      falling = null;
      homing = true;
      /* the heavy one first, off the rest, and then the page sets itself
       * again in the order it is read */
      let k = 0;
      const line = (p: Piece): number =>
        p.kind === "monitor" ? -1e9 : p.spot.y * 20 + p.spot.x;
      for (const p of [...pieces].sort((a, b) => line(a) - line(b)))
        if (p.state === "fixed") seat(p);
        else if (p.state !== "home") {
          if (p.state === "hang") letGo(p);
          p.leave = p.kind === "monitor" ? 0 : 0.15 + 0.045 * k++;
        }
      clock = 0;
      left = 0;
      relist();
    },
    destroy() {
      hold = null;
      removeEventListener("pointerdown", onDown, cap);
      removeEventListener("pointermove", onMove, cap);
      removeEventListener("pointerup", onUp, cap);
      removeEventListener("pointercancel", onUp, cap);
      removeEventListener("click", onClick, cap);
      removeEventListener("dragstart", onNative, cap);
      removeEventListener("selectstart", onNative, cap);
      removeEventListener("scroll", onScroll);
      root.removeEventListener("pointerleave", onLeave);
      for (const t of ["pointerover", "pointerout"])
        main.removeEventListener(t, onOver);
      for (const p of pieces)
        if (p.el && (p.kind === "link" || p.kind === "monitor"))
          restore(p.el, p.style);
      page.destroy();
      unpin();
    },
  };
}
