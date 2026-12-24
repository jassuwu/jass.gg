/**
 * MONITORING THE SITUATION. A man in a dark room in front of forty screens,
 * taking himself very seriously. The page the reader was looking at turns out
 * to be the big screen in the middle of that room, and the camera falls back
 * over somebody's chair to show it.
 *
 * Every set is a camera standing on this page, now. The situation is whoever is
 * moving the pointer. The more they move, the more of the wall turns to look,
 * until it stops being forty pictures and is one. There is a hole in that
 * picture, because one set has no signal, and what a person does to a set with
 * no signal is hit it. It comes back with the one angle nobody had: the front
 * of the chair. Then the chair turns round.
 *
 * Exits are `easyOut()`'s. A press on a set is play; a press on anything else
 * is the way out, and so is the big screen, because that is the page. Escape,
 * Tab, a scroll and a hidden tab work from the first frame to the last.
 */
import { easyOut, scenery, spend, takeKeys } from "@/scripts/friend";
import { drop, fitting } from "@/scripts/gl-rig";
import { swallow } from "@/scripts/let-go";
import { play, stopAll } from "@/scripts/sound";

import { Facts, Steady, type Row } from "./facts";
import { COLS, FEED_STEP, Gl, rigs, ROWS, small, STEP, type Frame } from "./gl";
import {
  add,
  blend,
  clamp,
  dot,
  ease,
  eye,
  hash,
  mix,
  place,
  pose,
  ray,
  span,
  within,
  type Eye,
  type Pose,
  type V3,
} from "./mesh";
import { lend } from "./peek";
import {
  film,
  NONE,
  photograph,
  ready,
  stand,
  TAN,
  write,
  type Aim,
  type Shot,
} from "./shot";
import { voice, type Voice } from "./voice";
import {
  button,
  chair,
  desk,
  DESK,
  plan,
  strut,
  WIDE,
  type Box,
  type Plan,
  type Slot,
} from "./wall";

/* What a set can be showing. `src` is where the picture comes from and `pal`
   is what the camera does to it; the shader has the same two lists. */
const PAGE = 0;
const CHAIR = 1;
const LOST = 2;
const SELF = 3;
const SHEET = 4;
const PLAN = 5;
const FLAT = 6;
const CHANNELS: Array<[src: number, pal: number]> = [
  [PAGE, 0],
  [PAGE, 1],
  [PAGE, 2],
  [PAGE, 3],
  [PAGE, 4],
  [PAGE, 5],
  [PAGE, 7],
  [PAGE, 6],
  [PLAN, 0],
  [SHEET, 0],
  [SHEET, 1],
  [SHEET, 2],
  [SHEET, 3],
  [SELF, 0],
];
const FIX_AT = 3;
/** Seconds the room's own shutter stays open: long enough that a line of the
 * page going past the edge of the picture is a streak. */
const SHUTTER = 0.15;
const SEAT_EYE = 3.7;

interface Mark {
  name: string;
  x: number;
  y: number;
}

interface Unit extends Slot {
  i: number;
  src: number;
  pal: number;
  /** Which sheet of numbers, or a seed. */
  seed: number;
  mark: Mark;
  tag: number;
  /** When it is switched on, and how far on it is. */
  on: Slot["on"];
  wakes: number;
  power: number;
  dark: number;
  /** How worked up the room has to be before this one turns to look. */
  nerve: number;
  lock: number;
  late: boolean;
  replay: number;
  share: number;
  cam: {
    x: number;
    y: number;
    az: number;
    el: number;
    d: number;
    turn: number;
  };
  home: { az: number; el: number; d: number; sway: number };
  near: { az: number; el: number; d: number };
  box: [number, number, number, number];
  /** A knock, as a spring: out of the wall, and round. */
  z: number;
  vz: number;
  roll: number;
  vr: number;
  hold: number;
  live: Pose;
}

const STAGE_Z = 2147483000;
/** A little longer than the fade takes when it is drawn on time. */
const FADE_MS = 350;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");

/** Everything worth pointing a camera at, by the name it goes by here. */
function marks(): Mark[] {
  const out: Mark[] = [];
  const put = (el: Element | null, name?: string): void => {
    const r = el?.getClientRects()[0];
    const s = (name ?? el?.textContent ?? "").replace(/\s+/g, " ").trim();
    if (r && r.width && s)
      out.push({
        name: s,
        x: r.left + r.width / 2 + scrollX,
        y: r.top + r.height / 2 + scrollY,
      });
  };
  put(
    document.querySelector("main svg.sig") ?? document.querySelector("main h1"),
    "jass",
  );
  for (const el of document.querySelectorAll(
    "main li[data-entry] > a, main h2, main header li > a, main time",
  ))
    put(el);
  return out;
}

export function rowsNow(rest: Map<string, number>): Row[] {
  return [...document.querySelectorAll<HTMLElement>("li[data-entry]")].map(
    (li) => {
      const r = li.getBoundingClientRect();
      const name = li.dataset.entry ?? "";
      return {
        name: li.querySelector("a")?.textContent?.trim() ?? name,
        x: r.left + scrollX,
        y: r.top + scrollY,
        w: r.width,
        h: r.height,
        rest: rest.get(name) ?? 0,
      };
    },
  );
}

export { hush, peek } from "./peek";
export const warm = (): void => rigs.warm();

let leftover: (() => void) | undefined;

export interface Ask {
  x: number;
  y: number;
  rest: Map<string, number>;
}

export async function open(
  ask: Ask,
  keep: () => (() => void) | undefined,
): Promise<void> {
  leftover?.();
  /* The whisper has already photographed the page and has the card warm. */
  const held = lend();
  if (held) {
    const release = keep();
    if (release) run(ask, release, held.shot, held.gl);
    else held.gl.end();
    return;
  }
  const [rig] = await Promise.all([rigs.take(), ready()]);
  if (!rig) return;
  const release = keep();
  const shot = release && photograph();
  if (!release || !shot) {
    release?.();
    drop(rig);
    return;
  }
  run(ask, release, shot, new Gl(rig, shot.paper, small()));
}

function run(ask: Ask, release: () => void, shot: Shot, gl: Gl): void {
  const { page } = shot;
  const machine = getComputedStyle(
    document.querySelector("main h2") ?? document.body,
  ).fontFamily;
  const facts = new Facts(page, rowsNow(ask.rest), machine);
  const root = document.createElement("div");
  root.style.cssText = `position:fixed;inset:0;z-index:${STAGE_Z};overflow:hidden;touch-action:none;cursor:default;user-select:none;-webkit-user-select:none;background:${page.background}`;
  gl.canvas.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;display:block";
  root.append(scenery(gl.canvas, true));

  const all = marks();
  const room: Plan = plan(innerWidth / innerHeight < 0.95);
  const { R, foot, rows: tallness, arc } = room;
  const sets = cast(room, all);
  const lost = sets.find((s) => s.src === LOST)!;
  const big = sets[0];
  gl.put("tags", tags(sets, machine));
  gl.put("facts", facts.sheets);
  gl.put("clock", facts.clock);

  /* ---- where the reader's pointer is ---- */

  let hx = ask.x;
  let hy = ask.y;
  const steady = new Steady(hx, hy);
  let sx = hx + scrollX;
  let sy = hy + scrollY;
  facts.start(sx, sy);

  /* ---- the clock, and what has happened so far ---- */

  let t = 0;
  let last = 0;
  let alert = 0;
  let whole = -1;
  let slaps = 0;
  let sync = 0.0;
  let found = -1;
  let ending = -1;
  let held: Unit | undefined;
  let over: Unit | undefined;
  let replayAt = -1;
  let clip: [number, number] = [0, 0];
  let v: Voice | undefined;
  /* The screen's own pixels, and how many of them the room gets. */
  let dpr = fitting(innerWidth, innerHeight, 2);
  let finer = Math.min(1, 1.5 / dpr);
  let raf = 0;
  let live = true;
  let drawn: Frame | undefined;
  const pace = new Pulse();
  const look = { x: 0, y: 0 };
  const wide = { x: sx, y: sy };
  const boxes = new Float32Array(STEP * 420);
  const glass = new Float32Array(STEP * 40);
  const feeds = new Float32Array(FEED_STEP * 40);
  const hero = new Float32Array(FEED_STEP);
  const mosaic = new Float32Array(FEED_STEP);
  const path = new Float32Array(96);
  const still = [...room.still];
  const wood = desk();

  play({
    tier: "full",
    level: 0.5,
    synth: (ctx, out) => {
      v = voice(ctx, out);
      v.open();
    },
  });

  /* ---- the eye ---- */

  const middle = foot + tallness / 2;
  const fov = room.tall ? 0.98 : 0.8;
  const rest = (): { at: V3; to: V3 } => {
    const asp = innerWidth / innerHeight;
    const tan = Math.tan(fov / 2);
    /* Far enough back to see the wall top to bottom with some floor under it,
       and on a wide window no further: the ends go past the edges of sight. */
    const need = room.tall
      ? Math.max(18.6 / (2 * tan), 7.4 / (2 * tan * asp))
      : Math.max(12.5 / (2 * tan), 16 / (2 * tan * asp));
    const z = need - R;
    return {
      at: [0, room.tall ? 7.6 : 5.05, z],
      to: [0, room.tall ? 6.6 : 3.85, -R],
    };
  };
  const front = place(big.o, 0, 0, big.half[2]);
  const glassH = big.half[1] * big.glass[3];
  const glassW = big.half[0] * big.glass[2];
  /* The stretch of page the big screen shows: all of the window, and as much
     again of the page around it as its shape has room for. */
  const region = (): [number, number, number, number] => {
    const w = Math.max(innerWidth, (innerHeight * glassW) / glassH);
    const h = (w * glassH) / glassW;
    return [
      scrollX + innerWidth / 2 - w / 2,
      scrollY + innerHeight / 2 - h / 2,
      w,
      h,
    ];
  };
  const seat = { x: 0, z: room.tall ? -1.7 : -1.15 };

  const eyeAt = (k: number, dolly: number): Eye => {
    const asp = innerWidth / innerHeight;
    const r = rest();
    const [, , rw] = region();
    const d0 = (innerHeight * ((2 * glassW) / rw)) / (2 * Math.tan(fov / 2));
    const away = add(r.at, front, -1);
    const d1 = Math.hypot(...away) * (1 - dolly * 0.1);
    const d = Math.exp(mix(Math.log(d0), Math.log(d1), k));
    const dir: V3 = [
      mix(0, away[0] / d1, k),
      mix(0, away[1] / Math.hypot(...away), k),
      1,
    ];
    const l = Math.hypot(...dir);
    const at = add(front, [dir[0] / l, dir[1] / l, dir[2] / l], d);
    /* Over the top of whoever is sitting there. */
    at[1] += Math.sin(Math.PI * clamp(k)) * 0.5;
    at[0] += look.x * 0.55 * k;
    at[1] += look.y * 0.3 * k;
    /* And down to look them in the eye. */
    at[1] = mix(at[1], SEAT_EYE, dolly);
    const to: V3 = [
      mix(front[0], r.to[0] + look.x * (room.tall ? 1.5 : 1.9), k),
      mix(front[1], mix(r.to[1] + look.y * 0.55, 1.9, dolly), k),
      mix(front[2], r.to[2], k),
    ];
    return eye(at, to, fov, asp);
  };

  /* ---- picking ---- */

  let seeing = eyeAt(0, 0);
  let far = Math.log(Math.hypot(...add(seeing.at, front, -1)));
  /** The set at a point of the window. `reach` is how far outside its own case
   * one still counts: the seams between them belong to somebody, because beside
   * the wall is where a press leaves by. */
  const under = (x: number, y: number, reach = 0.1): Unit | undefined => {
    const d = ray(seeing, (x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
    let best = Infinity;
    let hit: Unit | undefined;
    for (const s of sets) {
      const o = s.live;
      const at = place(o, 0, 0, s.half[2]);
      const den = dot(d, o.f);
      if (den > -0.01) continue;
      const k = dot(add(at, seeing.at, -1), o.f) / den;
      if (k < 0) continue;
      const p = add(add(seeing.at, d, k), at, -1);
      const off = Math.max(
        Math.abs(dot(p, o.r)) - s.half[0],
        Math.abs(dot(p, o.u)) - s.half[1],
        0,
      );
      /* The one in front, and among equals the one it is nearest to. */
      if (off > reach || k + off * 4 > best) continue;
      best = k + off * 4;
      hit = s;
    }
    return hit;
  };

  /* ---- hands ---- */

  const settled = (): boolean => t > 1.9 && ending < 0;
  /* Pulling a set close, putting it back, and turning it over to the next
     channel each fill a good part of somebody's sight, so they happen one at a
     time however fast they are asked for. A quick hand is not ignored: the last
     thing it asked for is what comes next. */
  /** What should be in hand, and whether it is to be turned over once there. */
  let aimed: Unit | undefined;
  let turnOver = false;
  let busy = 0;
  const handle = (): void => {
    if (t < busy || (held === aimed && !turnOver)) return;
    if (held !== aimed) {
      /* Never one going home and another on its way in at the same time. */
      held = held ? undefined : aimed;
      busy = t + 1.25;
      v?.relay(held ? held.o.p[0] / 6 : 0, held ? 1.4 : 1);
      return;
    }
    turnOver = false;
    if (!held) return;
    const s = held;
    const at = CHANNELS.findIndex(
      ([a, b]) => a === s.src && b === (a === SHEET ? s.seed : s.pal),
    );
    const [src, pal] = CHANNELS[(at + 1) % CHANNELS.length];
    s.src = src;
    if (src === SHEET) s.seed = pal;
    s.pal = src === SHEET ? 0 : pal;
    /* The picture gives a jump and does not go out. */
    s.power = Math.min(s.power, 0.72);
    busy = t + 0.6;
    v?.relay(0, 2);
  };
  let slapped = -9;
  const hit = (): void => {
    if (t < slapped + 0.35) return;
    slapped = t;
    lost.vz += 5.2 + slaps;
    lost.vr += (slaps % 2 ? -1 : 1) * 1.9;
    for (const s of sets) {
      if (s === lost) continue;
      const far = Math.hypot(s.o.p[0] - lost.o.p[0], s.o.p[1] - lost.o.p[1]);
      s.vz += 1.2 / (1 + far * far);
      s.vr += (hash(s.i + slaps) - 0.5) * (1.5 / (1 + far));
    }
    slaps++;
    v?.slap(slaps);
    navigator.vibrate?.(18);
    if (slaps >= FIX_AT && found < 0) {
      found = t;
      v?.found();
    }
  };
  /** True if the press was for the room. */
  const press = (x: number, y: number, reach?: number): boolean => {
    const s = under(x, y, reach);
    if (!settled()) return false;
    if (aimed) {
      if (!s) return false;
      if (s === aimed) turnOver = true;
      else {
        aimed = undefined;
        turnOver = false;
      }
      return true;
    }
    if (!s || s === big) return false;
    /* Whoever is still slapping it when the picture comes back is still
       slapping it. */
    if (s === lost) hit();
    else aimed = s;
    return true;
  };

  /* ---- leaving ---- */

  let leaving = -1;
  const gone = (): void => {
    if (!root.isConnected) return;
    if (leftover === gone) leftover = undefined;
    cancelAnimationFrame(raf);
    root.remove();
    gl.end();
  };
  /** The page is the reader's again from this line on. `slow` is only how long
   * the picture takes to get out of the way. */
  const quit = (slow = 0): void => {
    if (!live) return;
    live = false;
    off();
    ears.abort();
    release();
    if (ending < 0 || slow === 0) stopAll();
    else v?.close();
    v?.end();
    if (!slow) {
      gone();
      return;
    }
    leaving = 0;
    root.style.pointerEvents = "none";
    root.setAttribute("aria-hidden", "true");
    root.removeAttribute("role");
    leftover = gone;
    /* By the clock on the wall as well, for a machine too busy to draw it. */
    setTimeout(gone, FADE_MS);
  };
  const out = (): void => quit(document.hidden ? 0 : 0.26);
  const off = easyOut(out, (e) => {
    if (press(e.clientX, e.clientY)) return true;
    swallow();
    return false;
  });
  const ears = new AbortController();
  const on = { signal: ears.signal, capture: true };
  document.addEventListener("visibilitychange", () => quit(), on);
  addEventListener("beforeprint", () => quit(), on);
  addEventListener("pagehide", () => quit(), on);
  gl.canvas.addEventListener("webglcontextlost", () => quit(), on);
  reduced.addEventListener("change", () => quit(), on);
  const roll = (): void => {
    spend();
    out();
  };
  addEventListener("wheel", roll, { ...on, passive: true });
  addEventListener("scroll", roll, { ...on, passive: true });
  addEventListener("contextmenu", (e) => e.preventDefault(), on);
  const follow = (e: PointerEvent): void => {
    hx = e.clientX;
    hy = e.clientY;
  };
  for (const kind of ["pointermove", "pointerdown"] as const)
    addEventListener(kind, follow, { ...on, passive: true });
  /* On the keys: the arrows walk the pointer about, space is a press. */
  const keys = new Set<string>();
  addEventListener(
    "keydown",
    (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^Arrow/.test(e.key)) keys.add(e.key);
      else if (e.key !== " " && e.key !== "Enter") return;
      e.preventDefault();
      e.stopPropagation();
      if (
        (e.key === " " || e.key === "Enter") &&
        !e.repeat &&
        t > 0.3 &&
        /* The keys have two ways out of their own, so a press on them is
           always for the nearest set. */
        !press(hx, hy, under(hx, hy) ? undefined : 2.5)
      )
        out();
    },
    on,
  );
  addEventListener("keyup", (e) => keys.delete(e.key), on);
  addEventListener("blur", () => keys.clear(), on);

  document.body.append(root);
  /* The words it was asked for with are its name. */
  takeKeys(root, "monitoring the situation");

  /* ---- a frame ---- */

  let nb = 0;
  const box = (
    o: Pose,
    half: V3,
    r: number,
    a: ArrayLike<number>,
    b: ArrayLike<number>,
    c: ArrayLike<number>,
  ): void => {
    write(boxes, nb++, o, half, r, a, b, c);
  };
  const thing = (b: Box): void =>
    box(b.o, b.half, b.r, [...b.rgb, b.glow > 0 ? 2 : 1], NONE, [
      b.gloss,
      b.bend,
      b.glow,
      0,
    ]);
  const tile = (i: number): [number, number, number, number] => [
    (i % COLS) / COLS,
    Math.floor(i / COLS) / ROWS,
    1 / COLS,
    1 / ROWS,
  ];

  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, last ? (now - last) / 1000 : 0.016);
    last = now;
    if (pace.late(dt)) finer = Math.max(0.85 / dpr, finer * 0.8);
    if (leaving >= 0) {
      leaving += dt;
      if (leaving > 0.27) {
        gone();
        return;
      }
    } else if (gl.gone()) {
      quit();
      return;
    }
    tick(dt);
  };

  const tick = (dt: number, show = true): void => {
    t += dt;
    if (keys.size) {
      const k = 520 * dt;
      hx = clamp(
        hx +
          ((keys.has("ArrowRight") ? 1 : 0) - (keys.has("ArrowLeft") ? 1 : 0)) *
            k,
        0,
        innerWidth,
      );
      hy = clamp(
        hy +
          ((keys.has("ArrowDown") ? 1 : 0) - (keys.has("ArrowUp") ? 1 : 0)) * k,
        0,
        innerHeight,
      );
    }
    steady.step(dt, hx, hy);
    sx = steady.x + scrollX;
    sy = steady.y + scrollY;
    const before = facts.gone;
    facts.step(t, dt, sx, sy, [hx + scrollX, hy + scrollY]);
    gl.heat(facts.heat, facts.gw, facts.gh);
    if (facts.write(t)) {
      gl.put("clock", facts.clock);
      gl.put("facts", facts.sheets);
    }

    /* The room gets worked up by itself, and a good deal faster by being given
       something to look at. */
    if (t > 2.6 && ending < 0)
      alert = clamp(alert + dt * 0.014 + (facts.gone - before) / 21000);
    if (alert >= 1 && whole < 0 && facts.idle < 0.3 && !held && found < 0) {
      whole = t;
      v?.whole();
    }
    if (leaving < 0) v?.room(alert, facts.speed);

    /* The hint, for whoever has not hit it: it catches by itself now and then.
       And if nobody ever does, it comes good in its own time. */
    const slip = found >= 0 ? span(t, found, found + 1.1) : 0;
    const glimpse =
      0.26 * Math.max(0, Math.sin(t * 0.9) * Math.sin(t * 0.37 + 1)) ** 2;
    sync +=
      (Math.max(slip, clamp(slaps / FIX_AT) * 0.55, glimpse) - sync) *
      (1 - Math.exp(-dt * 7));
    if (whole > 0 && t > whole + 26 && found < 0 && !held && !aimed) {
      found = t;
      v?.found();
    }
    if (found >= 0 && ending < 0 && t > found + 2.1 && !held && !aimed)
      ending = t;
    const e = ending < 0 ? -1 : t - ending;

    if (
      facts.speed > 1900 &&
      !steady.shaken &&
      replayAt < 0 &&
      t > 3 &&
      ending < 0
    ) {
      replayAt = t + 0.35;
      clip = [t - 0.45, t + 0.35];
    }
    if (replayAt > 0 && t > replayAt + 4.2) replayAt = -1;

    handle();

    /* ---- the eye ---- */
    const near = 1 - Math.exp(-dt * 2.6);
    look.x = mix(look.x, held ? 0 : (steady.x / innerWidth) * 2 - 1, near);
    look.y = mix(look.y, held ? 0 : 1 - (steady.y / innerHeight) * 2, near);
    const HOME = 9.4;
    let back = span(t, 0.06, 2.3);
    if (e > HOME) back = 1 - span(e, HOME, HOME + 2.3);
    if (e > HOME + 2.32 && live) quit(0.12);
    const away = leaving >= 0 ? 1 - ease(leaving / 0.24) : 1;
    if (leaving >= 0 && e < HOME) back *= away;
    const turned = e < 0 ? 0 : span(e, 3.2, 6.2);
    const dolly =
      e < 0 ? 0 : span(e, 2.6, 6) * (1 - span(e, HOME - 0.6, HOME + 1.3));
    const view = (seeing = eyeAt(back, dolly));
    const depth = Math.log(Math.hypot(...add(view.at, front, -1)));
    const rush = dt > 0 ? clamp(Math.abs(depth - far) / dt, 0, 2) : 0;
    far = depth;
    const real = Math.max(
      1 - span(t, 0.02, 0.32),
      e > HOME ? span(e, HOME + 2.02, HOME + 2.3) : 0,
      leaving >= 0 ? span(leaving, 0.12, 0.25) : 0,
    );
    const flat = Math.max(
      1 - span(t, 0.05, 1.0),
      e > HOME ? span(e, HOME + 1.1, HOME + 2.2) : 0,
      leaving >= 0 ? 1 - away : 0,
    );

    /* ---- every set ---- */
    over = settled() && !held ? under(hx, hy) : undefined;
    nb = 0;
    const aim = wallAt(view, steady.x, steady.y, R);
    let nh = 0;
    const share =
      whole > 0
        ? span(t, whole, whole + 1.4) * (1 - span(t, whole + 6.2, whole + 7.4))
        : 0;
    const chairAt = pose(
      [seat.x, 0, seat.z],
      Math.PI + look.x * -0.1 + turned * Math.PI,
      0,
    );
    for (const s of sets) {
      drive(s, dt, e);
      /* the wall, as furniture */
      s.vz += (-150 * s.z - 11 * s.vz) * dt;
      s.z += s.vz * dt;
      s.vr += (-190 * s.roll - 10 * s.vr) * dt;
      s.roll += s.vr * dt;
      s.hold +=
        ((held === s ? 1 : 0) - s.hold) *
        (1 - Math.exp(-dt * (held === s ? 6.5 : 8)));
      const dx = aim[0] - s.o.p[0];
      const dy = aim[1] - s.o.p[1];
      const care =
        s === big
          ? 0
          : (0.018 + 0.05 * s.lock * (1 - share)) * clamp(back * 2 - 1);
      const yaw = clamp(dx * 0.35, -1, 1) * care;
      const pitch = clamp(dy * 0.35, -1, 1) * care;
      const nudge = s === over && s !== big ? 0.14 : 0;
      s.dark += (nudge - s.dark) * (1 - Math.exp(-dt * 12));
      const slot = within(s.o, [0, 0, s.z * 0.16 + s.dark], yaw, pitch);
      const spun = s.roll ? { ...slot, ...twist(slot, s.roll * 0.16) } : slot;
      const fit = Math.max(
        s.half[1] / (0.6 * view.tan),
        s.half[0] / (0.9 * view.tan * view.aspect),
      );
      const face: Pose = {
        r: view.r,
        u: view.u,
        f: [-view.f[0], -view.f[1], -view.f[2]],
        p: add(add(view.at, view.f, fit + s.half[2]), view.u, 0.04 * fit),
      };
      const inHand = within(
        face,
        [0, 0, 0],
        ((steady.x / innerWidth) * 2 - 1) * 0.16,
        ((steady.y / innerHeight) * 2 - 1) * -0.1,
      );
      s.live =
        s.hold > 0.002 ? blend(spun, inHand, ease(clamp(s.hold * 1.02))) : spun;
      const at = tile(s.i);
      box(
        s.live,
        s.half,
        s === big ? 0.05 : 0.07,
        [...s.rgb, clamp(s.power) * 0.97],
        at,
        s.glass,
      );
      if (s.hold > 0.02)
        thing(
          strut(place(s.o, 0, 0, -0.2), place(s.live, 0, 0, -s.half[2]), 0.06),
        );
      const [gx, gy, gw, gh] = s.glass;
      const g: Pose = {
        ...s.live,
        p: place(s.live, gx * s.half[0], gy * s.half[1], 0),
      };
      s.share +=
        ((s === lost || s === held
          ? 0
          : clamp(share * 2.2 - hash(s.i * 2.2) * 1.2)) -
          s.share) *
        (1 - Math.exp(-dt * 14));
      write(
        glass,
        s.i,
        g,
        [gw * s.half[0], gh * s.half[1], s.half[2] + 0.004],
        s === big ? 0.13 : 0.1,
        s.on,
        at,
        [s.power, s.seed, s.share, s === big ? 1 : s.hold > 0.3 ? 2 : 0],
      );
      camera(feeds, s.i, s, at);
      if (s.hold > 0.02 && s === (held ?? s)) {
        camera(hero, 0, s, [0, 0, 1, 1]);
        nh = 1;
      }
    }
    for (const b of still) thing(b);
    for (const s of sets) {
      const hot =
        s.power * (s === lost && found < 0 ? 0.5 + 0.5 * Math.sin(t * 2.4) : 1);
      const c: V3 =
        s === lost && found < 0
          ? [1, 0.35, 0.03]
          : s.lock > 0.6
            ? [1, 0.05, 0.03]
            : [1, 0.72, 0.4];
      box(button(s.i), [0.062, 0.034, 0.014], 0.012, [...c, 2], NONE, [
        0,
        0,
        0.02 + (s.lock > 0.6 ? 0.7 : s === lost ? 0.45 : 0.045) * hot,
        0,
      ]);
    }
    const from = nb;
    for (const b of wood) thing(b);
    for (const b of chair(chairAt)) thing(b);

    /* ---- whoever is in it ---- */
    const size = 0.124;
    const lean = look.x * (0.13 - 0.02 * turned);
    const nod = e > 6 ? 0.16 * Math.sin(clamp((e - 6.3) / 1.1) * Math.PI) : 0;
    const body = within(chairAt, [0, 1.62, -0.12], 0, -0.13 + look.y * 0.05);
    const tilt = {
      ...body,
      ...twist(body, lean + nod),
    };
    const arrow: Pose = {
      ...tilt,
      p: place(tilt, -5.4 * size, 19.3 * size, 0),
    };

    const w = clamp(1 - Math.exp(-dt * 5));
    wide.x = mix(wide.x, sx, w);
    wide.y = mix(wide.y, sy, w);
    const one = whole > 0 && t < whole + 8;
    if (one) giant(mosaic);
    if (replayAt > 0 && t > replayAt) facts.path(path, clip[0], clip[1]);
    else facts.path(path, t - 1.6, t);

    const hot = alert * (1 - turned);
    const watch = eye(
      [1.0, 3.35, -4.6],
      [seat.x - 0.02, 2.95, seat.z],
      0.74,
      1.333,
    );
    gl.size(innerWidth * dpr, innerHeight * dpr, finer);
    const f: Frame = {
      t,
      eye: view,
      feeds,
      feedCount: sets.length,
      hero: nh ? hero : undefined,
      mosaic: one ? mosaic : undefined,
      boxes,
      boxCount: nb,
      glass,
      glassCount: sets.length,
      arrow,
      arrowScale: size,
      chair: lost.power > 0.1 ? watch : undefined,
      chairBoxes: [from, nb - from],
      region: region(),
      me: [sx, sy],
      path,
      hand: [hx / innerWidth, 1 - hy / innerHeight],
      real,
      flat,
      rush: rush * SHUTTER,
      film: 1 - flat,
      mood: [0.01 + 0.05 * hot * hot, 0.014, 0.022 - 0.008 * hot],
      face: turned * 0.62,
      desk: [DESK.top, DESK.z, DESK.w, DESK.d],
      seat: [seat.x, 0, seat.z, 0],
      cyl: [R, arc * 1.35, (foot + tallness) * 1.12, 0],
      map: [
        1 / 1.35,
        foot / ((foot + tallness) * 1.12),
        tallness / ((foot + tallness) * 1.12),
        0,
      ],
      gain: 1.75,
      /* The room's own light comes up once the camera is over the desk, and
         goes down before it leaves: bright edges a hand's width from the lens
         would go past like railings. */
      dusk: Math.max(
        1 - span(t, 1.1, 2.6),
        e < 0 ? 0 : span(e, HOME - 0.7, HOME + 0.25),
      ),
    };
    if (import.meta.env.DEV) drawn = f;
    if (show) gl.draw(f);
  };

  /* ---- what one set is up to ---- */

  const drive = (s: Unit, dt: number, e: number): void => {
    /* on, and at the very end off again, from the edges in */
    let want = t > s.wakes ? 1 : 0;
    const rim = Math.hypot(
      (s.o.p[0] / R) * 1.2,
      (s.o.p[1] - middle) / (tallness / 2),
    );
    if (
      e > 7.4 &&
      s !== big &&
      e > 7.4 + (1.5 - clamp(rim, 0, 1.45)) * 1.1 + hash(s.i) * 0.12
    )
      want = 0;
    if (want && !s.power) v?.relay(s.o.p[0] / 6, 0.7);
    if (!want && s.power > 0.98 && e > 0) v?.dark(s.o.p[0] / 6);
    s.power = clamp(s.power + (want ? dt / 0.55 : -dt / 0.3));
    /* the last angle, handed round */
    if (e > 0 && s !== big && s.src !== CHAIR) {
      const far = Math.hypot(s.o.p[0] - lost.o.p[0], s.o.p[1] - lost.o.p[1]);
      if (e > 0.7 + far * 0.17) {
        if (s === lost) s.pal = 0;
        else {
          s.pal = s.src === PAGE ? s.pal : Math.floor(hash(s.i) * 7);
          s.power = Math.min(s.power, 0.55);
          v?.relay(s.o.p[0] / 6, 0.5);
        }
        s.src = CHAIR;
        s.replay = 0;
      }
    }
    if (s.src === LOST && found >= 0) s.pal = 0;
    const wants =
      s === held || (alert > s.nerve && s.src === PAGE && s !== big);
    if (wants && s.lock < 0.02 && s !== held) v?.relay(s.o.p[0] / 6, 0.35);
    s.lock +=
      ((wants ? 1 : 0) - s.lock) * (1 - Math.exp(-dt * (wants ? 2.6 : 1.4)));
    if (s.lock < 0.03 && wants) s.lock = 0.03;
    const c = s.cam;
    const replay = s.replay && replayAt > 0 && t > replayAt;
    const k = 1 - Math.exp(-dt * mix(1.2, c.turn, s.lock));
    const calm = Math.min(1, facts.idle / 6);
    const tx = mix(
      s.mark.x + Math.sin(t * s.home.sway + s.seed * 9) * s.home.d * 0.16,
      sx,
      s.lock,
    );
    const ty = mix(s.mark.y, sy, s.lock);
    c.x = mix(c.x, tx, k);
    c.y = mix(c.y, ty, k);
    let az = mix(
      s.home.az + Math.sin(t * s.home.sway * 1.3 + s.seed * 5) * 0.42,
      s.near.az + t * 0.07 * (s.seed - 0.5),
      s.lock,
    );
    let el = mix(s.home.el, s.near.el, s.lock);
    let d = mix(s.home.d, s.near.d * (1 - 0.3 * calm), s.lock);
    if (s === held) {
      az = s.near.az + ((steady.x / innerWidth) * 2 - 1) * 2.4;
      el = mix(1.35, 0.2, clamp(steady.y / innerHeight));
      d = 150;
    }
    if (replay) {
      d = 170;
      el = 0.5;
      az = s.replay * 2.1;
    }
    const q = 1 - Math.exp(-dt * 4);
    c.az = mix(c.az, az, q);
    c.el = mix(c.el, el, q);
    c.d = mix(c.d, d, 1 - Math.exp(-dt * 2.4));
  };

  const camera = (
    to: Float32Array,
    i: number,
    s: Unit,
    at: ArrayLike<number>,
  ): void => {
    const c = s.cam;
    const asp = (s.half[0] * s.glass[2]) / (s.half[1] * s.glass[3]);
    let [px, py] = [sx, sy];
    let [x, y] = [c.x, c.y];
    const replay = s.replay && replayAt > 0 && t > replayAt;
    if (s.late) [px, py] = facts.when(t - 2);
    if (s.late && s.lock > 0.5)
      [x, y] = [mix(x, px, s.lock), mix(y, py, s.lock)];
    if (replay) {
      const k = (t - replayAt) / 4.2;
      [px, py] = facts.when(mix(clip[0], clip[1], k));
      [x, y] = facts.when(mix(clip[0], clip[1], k) - 0.05);
    }
    const from: Aim = { x, y, az: c.az, el: c.el, d: c.d };
    const { P, r, u, f: fw } = stand(from);
    /* the box, in the picture's own coordinates */
    const S: V3 = [px + 9, py + 16, 14];
    const w = add(S, P, -1);
    const z = dot(w, fw);
    const bx = dot(w, r) / (z * TAN * asp);
    const by = dot(w, u) / (z * TAN);
    const seen =
      s.src === PAGE && z > 10 && Math.abs(bx) < 1.05 && Math.abs(by) < 1.05;
    const b = s.box;
    const fresh = b[3] < 0.03;
    const q = fresh ? 1 : 0.34;
    if (seen) {
      b[0] = mix(b[0], bx, q);
      b[1] = mix(b[1], by, q);
      b[2] = mix(b[2], clamp(25 / (z * TAN), 0.05, 0.62), q);
    }
    const plain = s.src === FLAT;
    if (plain) {
      const g = region();
      b[0] = ((sx + 6 - g[0]) / g[2]) * 2 - 1;
      b[1] = 1 - ((sy + 10 - g[1]) / g[3]) * 2;
      b[2] = 0.07;
    }
    b[3] = mix(
      b[3],
      plain ? 0.9 : seen ? (s.lock > 0.5 || replay ? 1 : 0.55) : 0,
      0.12,
    );
    film(to, i, at, from, asp, s.src, [px, py], s.seed, b, [
      ...[s.pal, 1, 0, s.late ? 1 : 0],
      ...[sync, s.seed, s.tag, replay ? 1 : 0],
    ]);
  };

  /** One picture across the whole wall, of the only thing it cares about. */
  const giant = (to: Float32Array): void => {
    const asp = (room.cols * WIDE) / room.rows;
    const el = 0.92;
    const az = 0.34 * Math.sin((t - whole) * 0.42);
    const d = room.tall ? 96 : 82;
    /* Held near the middle whatever the hand does. A white shape the size of a
       car, going from side to side at the speed of a wrist, is a strobe. */
    const px = wide.x + clamp(sx - wide.x, -14, 14);
    const py = wide.y + clamp(sy - wide.y, -9, 9);
    film(
      to,
      0,
      [0, 0, 1, 1],
      { x: wide.x + 9, y: wide.y + 15, az, el, d },
      asp,
      PAGE,
      [px, py],
      0.5,
      [0, 0, 0.3, 0],
      [1, 1, 0, 0, 0, 0, -1, 0],
    );
  };

  raf = requestAnimationFrame(frame);

  if (import.meta.env.DEV) {
    /* For looking at one moment at a time. Not in the build. */
    (window as unknown as { __room?: unknown }).__room = {
      hold: () => cancelAnimationFrame(raf),
      go: () => (raf = requestAnimationFrame(frame)),
      step: (s: number, at?: [number, number]) => {
        const n = Math.max(1, Math.round(s * 60));
        for (let i = 0; i < n; i++) {
          if (at) [hx, hy] = [mix(hx, at[0], 0.12), mix(hy, at[1], 0.12)];
          tick(1 / 60, i > n - 3);
        }
        return { t, alert, whole, found, ending, sync, held: held?.i };
      },
      press: (x: number, y: number) => press(x, y),
      where: (i: number | "lost") => {
        const s = i === "lost" ? lost : sets[i];
        const p = add(place(s.live, 0, 0, s.half[2]), seeing.at, -1);
        const z = dot(p, seeing.f);
        return [
          ((dot(p, seeing.r) / (z * seeing.tan * seeing.aspect) + 1) / 2) *
            innerWidth,
          ((1 - dot(p, seeing.u) / (z * seeing.tan)) / 2) * innerHeight,
        ];
      },
      set: (o: {
        alert?: number;
        whole?: boolean;
        found?: boolean;
        t?: number;
      }) => {
        if (o.alert !== undefined) alert = o.alert;
        if (o.whole) whole = t;
        if (o.found) found = t;
      },
      /* what one part of a frame costs: the same frame, over and over */
      cost: (k: number, change: (f: Frame) => void, n = 24) => {
        const f = { ...drawn! };
        change(f);
        gl.size(innerWidth * dpr, innerHeight * dpr, k / dpr);
        const c = gl.canvas.getContext("webgl2")!;
        const px = new Uint8Array(4);
        const all: number[] = [];
        for (let i = 0; i < n; i++) {
          const a = performance.now();
          gl.draw(f);
          c.readPixels(0, 0, 1, 1, c.RGBA, c.UNSIGNED_BYTE, px);
          all.push(performance.now() - a);
        }
        all.sort((a, b) => a - b);
        return +all[n >> 2].toFixed(2);
      },
      /* a small canvas, for filming: k canvas pixels to a css one */
      dots: (k: number) => (dpr = k),
      finer: (k?: number) => (k ? (finer = k / dpr) : finer * dpr),
      sets,
      facts,
      canvas: gl.canvas,
      quit,
    };
  }
}

/** Turn a pose about the way it faces. */
function twist(o: Pose, a: number): { r: V3; u: V3 } {
  const [c, s] = [Math.cos(a), Math.sin(a)];
  return {
    r: [
      o.r[0] * c + o.u[0] * s,
      o.r[1] * c + o.u[1] * s,
      o.r[2] * c + o.u[2] * s,
    ],
    u: [
      o.u[0] * c - o.r[0] * s,
      o.u[1] * c - o.r[1] * s,
      o.u[2] * c - o.r[2] * s,
    ],
  };
}

/** Where on the wall the pointer is pointing. */
function wallAt(e: Eye, x: number, y: number, R: number): V3 {
  const d = ray(e, (x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2);
  const [px, , pz] = e.at;
  const a = d[0] * d[0] + d[2] * d[2] + 1e-6;
  const b = px * d[0] + pz * d[2];
  const q = b * b - a * (px * px + pz * pz - R * R);
  return add(e.at, d, (-b + Math.sqrt(Math.max(0, q))) / a);
}

/** Who watches what. */
function cast(room: Plan, all: Mark[]): Unit[] {
  const { slots } = room;
  const mid: V3 = slots[0].o.p;
  const off = (s: Slot): number =>
    Math.hypot(s.o.p[0] - mid[0], s.o.p[1] - mid[1]);
  const twos = slots
    .map((s, i) => ({ s, i }))
    .filter((q) => q.i && q.s.s === 2);
  const nearest = (x: number, y: number): number => {
    const far = (q: { s: Slot }): number =>
      Math.hypot(q.s.o.p[0] - mid[0] - x, q.s.o.p[1] - mid[1] - y);
    twos.sort((a, b) => far(a) - far(b));
    return twos.shift()!.i;
  };
  const given = new Map<number, [src: number, pal: number, seed?: number]>();
  /* Beside the big one, at the height of a hand: the hole in the picture. */
  given.set(room.tall ? nearest(1.4, -3) : nearest(3.9, -0.6), [LOST, 0]);
  given.set(room.tall ? nearest(-1.6, 3) : nearest(-3.9, 0.7), [SELF, 0]);
  given.set(room.tall ? nearest(1.6, 3.2) : nearest(3.7, 2.4), [SHEET, 0, 0]);
  given.set(room.tall ? nearest(-1.6, -3) : nearest(-3.7, -2.2), [PLAN, 0]);
  given.set(room.tall ? nearest(-2, 5) : nearest(-6, 2.6), [SHEET, 0, 1]);
  given.set(room.tall ? nearest(2, -5) : nearest(6, -2.6), [SHEET, 0, 2]);
  const replay = room.tall
    ? [nearest(-2.5, -5), nearest(0, -5), nearest(0, 5)]
    : [nearest(-1.4, 3), nearest(1.3, 3), nearest(6, 2)];
  const late = room.tall ? nearest(2, 5) : nearest(-6, -1);
  /* Everybody else gets something of their own, until there is nothing left. */
  const posts = all
    .slice(1)
    .map((m, i) => ({ m, k: hash(i * 5.7 + 2) }))
    .sort((a, b) => a.k - b.k)
    .map((q) => q.m);
  let post = 0;
  const pals = [1, 2, 0, 3, 0, 5, 1, 7, 2, 4, 0, 6];
  let p = 0;
  return slots.map((s, i): Unit => {
    const [src, pal, seed] = i
      ? (given.get(i) ?? [PAGE, pals[p++ % pals.length]])
      : [FLAT, 0];
    const h = (k: number): number => hash(i * 13.7 + k);
    const mark = (pal === 0 && h(1) < 0.4
      ? all[0]
      : posts[post++ % Math.max(1, posts.length)]) ?? {
      name: "",
      x: innerWidth / 2,
      y: innerHeight / 2,
    };
    const near = off(s);
    const home = {
      az: (h(2) - 0.5) * 2.6,
      el: 0.28 + h(3) * 0.8,
      d: mark === all[0] ? 95 + h(4) * 90 : 130 + h(4) ** 2 * 420,
      sway: 0.16 + h(5) * 0.3,
    };
    return {
      ...s,
      i,
      src,
      pal,
      seed: seed ?? h(6),
      mark,
      tag: i,
      wakes: i ? 0.55 + near * 0.17 + h(7) * 0.55 : -1,
      power: i ? 0 : 1,
      dark: 0,
      nerve: 0.05 + h(8) * 0.88,
      lock: 0,
      late: i === late,
      replay: replay.indexOf(i) + 1,
      share: 0,
      cam: {
        x: mark.x,
        y: mark.y,
        az: home.az,
        el: home.el,
        d: home.d,
        turn: 2.5 + h(9) * 5,
      },
      home,
      near: {
        az: (h(10) - 0.5) * 6.28,
        el: 0.22 + h(11) * 1.0,
        d: 78 + h(12) ** 2 * 190,
      },
      box: [0, 0, 0.1, 0],
      z: 0,
      vz: 0,
      roll: 0,
      vr: 0,
      hold: 0,
      live: s.o,
    };
  });
}

/** Whether the room is too much for this machine. `gl-rig` has one of these for
 * drawings that may run at 30; a room somebody walks into may not, so this one
 * minds a frame that misses 60 half the time, and gives up after four steps. */
class Pulse {
  private mean = 1 / 60;
  private seen = 0;
  private left = 4;

  late(dt: number): boolean {
    this.mean += (dt - this.mean) * 0.05;
    if (++this.seen < 50 || this.mean < 0.0215 || !this.left) return false;
    this.seen = 0;
    this.mean = 1 / 60;
    this.left--;
    return true;
  }
}

/** The number of the set and the name of what it was put there to watch. */
function tags(sets: Unit[], face: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 32 * 40;
  const pen = c.getContext("2d", { alpha: false })!;
  pen.fillStyle = "#000";
  pen.fillRect(0, 0, c.width, c.height);
  pen.fillStyle = "#fff";
  pen.textBaseline = "middle";
  pen.font = `26px ${face}`;
  for (const s of sets)
    pen.fillText(
      `${String(s.i + 1).padStart(2, "0")} ${s.src === PAGE ? s.mark.name : ""}`,
      2,
      s.i * 32 + 17,
    );
  return c;
}
