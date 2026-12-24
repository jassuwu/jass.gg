/**
 * THE DINNER (better-splitwise's receipt, the performance).
 *
 * Scan, who had what, split, push: the product's own order, played on one
 * sheet of paper. The row's line is the slot. It prints the way a printer
 * hung on a wall has to, last line first, so the first thing anyone reads is
 * homelander asking to split it evenly, and the bill that answers him comes
 * out after.
 *
 * The clock only runs while nobody is holding the paper. A reader who grabs
 * it has the floor, and one who pulls hard enough tears it, on a line, which
 * is the whole job of the app done by hand.
 *
 * Every exit is one function and it is instant.
 */
import { easyOut, occupy, say, scenery } from "@/scripts/friend";
import { fitting, snug } from "@/scripts/gl-rig";
import { stopAll } from "@/scripts/sound";

import {
  BLOCKS,
  cuts,
  fromCents,
  GLYPHS,
  ITEMS,
  LENGTH,
  PEOPLE,
  print,
  SHARES,
  TAIL,
  WIDTH,
} from "./better-splitwise-bill";
import { HEAT_H, HEAT_W, LANE, Light } from "./better-splitwise-gl";
import { DEPTH, Paper, type Sheet } from "./better-splitwise-paper";
import { speak, type Voice } from "./better-splitwise-sound";

const Z = 40;
/* The whisper: enough to read what the total is, and what homelander says. */
const PEEK = 178;
const FEED = 320;
const HALO = 90;
const OUT_MS = 260; // a dismissed bill fades

/* The one line that is his alone. */
const HUGHIES = ITEMS.findIndex((i) => i.who.join() === "HU");

/* The reel's last word. */
const ADDED = ["added to ", "splitwise"] as const;
const TEAL = "#1cc29f";

type Phase =
  "peek" | "retract" | "print" | "lift" | "scan" | "split" | "push" | "gust";

export interface Act {
  /** A click while it was only whispering: the same paper keeps coming. */
  promote(): void;
  /** The pointer left the row. Onto the paper is not leaving. */
  left(e: PointerEvent): void;
  end(): void;
  readonly whispering: boolean;
}

interface Pile {
  el: HTMLElement;
  sum: HTMLElement;
  cents: number;
  shown: number;
}

interface Place {
  x: number;
  y: number;
}
interface Plan {
  /** Centre of each share, by `item:share`, in paper units from the origin. */
  at: Map<string, Place>;
  label: Map<string, Place>;
  title: Place;
  added: Place;
  w: number;
  h: number;
}

/** Who sits where once it is settled. Rows of [person, column width]. */
const WIDE: readonly (readonly (readonly [string, number])[])[] = [
  [
    ["HL", 300],
    ["BB", 150],
    ["FR", 150],
    ["MM", 150],
  ],
  [
    ["KM", 300],
    ["AN", 150],
    ["HU", 300],
  ],
];
const TALL: typeof WIDE = [
  [["HL", 300]],
  [
    ["BB", 150],
    ["FR", 150],
  ],
  [
    ["MM", 150],
    ["AN", 150],
  ],
  [["KM", 300]],
  [["HU", 300]],
];

function lay(
  rows: typeof WIDE,
  gapX: number,
  gapY: number,
  name: number,
  last: number,
): Plan {
  const at = new Map<string, Place>();
  const label = new Map<string, Place>();
  const w = Math.max(
    ...rows.map((r) => r.reduce((a, c) => a + c[1], 0) + gapX * (r.length - 1)),
  );
  const headH = (BLOCKS[0]?.v1 ?? 0) + 6;
  let y = headH;
  for (const row of rows) {
    const used = row.reduce((a, c) => a + c[1], 0);
    const gap = row.length > 1 ? (w - used) / (row.length - 1) : 0;
    let x = 0;
    let tall = 0;
    for (const [id, cw] of row) {
      label.set(id, { x, y });
      let py = y + name;
      const placed: { x: number; y: number; w: number; h: number }[] = [];
      BLOCKS.forEach((b) => {
        const it = ITEMS[b.item];
        const k = it ? it.who.indexOf(id) : -1;
        if (!it || k < 0) return;
        const c = cuts(b.item);
        const pw = (c[k + 1] ?? 0) - (c[k] ?? 0);
        const ph = b.v1 - b.v0;
        /* A sliver goes in beside something if there is room beside it. */
        const by = placed.find((q) => q.w + pw + 4 <= cw && q.h >= ph);
        const px = by ? by.x + by.w + 4 : x;
        const top = by ? by.y : py;
        at.set(`${b.item}:${k}`, { x: px + pw / 2, y: top + ph / 2 });
        placed.push({ x: px, y: top, w: pw, h: ph });
        if (!by) py += ph - 1;
      });
      tall = Math.max(tall, py - y + 1);
      x += cw + gap;
    }
    y += tall + gapY;
  }
  return {
    at,
    label,
    title: { x: w / 2, y: headH / 2 - 3 },
    added: { x: w / 2, y: y + 6 },
    w,
    h: y + 6 + last,
  };
}

const ease = (t: number): number => t * t * (3 - 2 * t);
/* A hand's lift, with no snatch in the middle: gets going, holds one speed,
   settles. Lines of type going by fast are a strobe, so the speed is what is
   fixed, and a longer way up takes longer. */
const CLIMB = 156; // px a second, over the whole way
const READ = 0.62; // how far through the climb the light comes on
const rise = (t: number): number =>
  t < 0.15
    ? (t * t) / 0.225
    : t < 0.65
      ? (t - 0.075) / 0.75
      : 1 - (1 - t) ** 2 / 0.525;
const clamp = (x: number, a: number, b: number): number =>
  Math.max(a, Math.min(b, x));

/** Where the print head stops, in paper out. Text, then a breath. */
const STOPS: readonly number[] = (() => {
  const out = [24, 42, 87, 102, 117, 129, 158, 170].map((x) => x + TAIL);
  let v = 170 + TAIL;
  for (let i = ITEMS.length - 1; i >= 0; i--) {
    const b = BLOCKS[i + 1];
    if (!b) continue;
    const h = b.v1 - b.v0;
    if (h > 60) out.push(v + h * 0.42);
    v += h;
    out.push(v);
  }
  out.push(v + 24, v + 52, LENGTH);
  return out;
})();

/** Everything slow, done on intent so the click has nothing to wait for. */
export interface Kit {
  canvas: HTMLCanvasElement;
  light: Light;
  lost(): boolean;
  free(): void;
}
export async function prepare(): Promise<Kit> {
  const font = getComputedStyle(document.documentElement)
    .getPropertyValue("--font-ioskeley")
    .trim();
  await Promise.all([
    document.fonts.load(`400 12px ${font}`, GLYPHS),
    document.fonts.load(`700 12px ${font}`, GLYPHS),
  ]).catch(() => undefined);
  const canvas = document.createElement("canvas");
  const [w, h] = [document.documentElement.clientWidth, innerHeight];
  const dpr = fitting(w, h, 2);
  snug(canvas, w * dpr, h * dpr);
  const light = new Light(canvas);
  try {
    await light.ready();
  } catch (e) {
    light.free();
    throw e;
  }
  const k = Math.min(4, Math.max(2.6, (devicePixelRatio || 1) * 1.7));
  light.setInk(print(font, k, new Date()));
  return {
    canvas,
    light,
    lost: () => !!canvas.getContext("webgl2")?.isContextLost(),
    free: () => light.free(),
  };
}

export function perform(
  row: HTMLElement,
  handle: HTMLElement,
  kit: Kit,
  full: boolean,
  from: { x: number; y: number; mouse: boolean; scroll: number },
  onGone: () => void,
): Act {
  const { canvas, light } = kit;
  const W = document.documentElement.clientWidth;
  const H = innerHeight;

  /* ---- the ground ---- */
  const S = Math.max(
    0.62,
    Math.min((H - 28) / LENGTH, (W - 36) / WIDTH, W < 700 ? 1 : 1.08),
  );
  /* The names stop shrinking before the paper does, so they keep their room. */
  const wide = lay(WIDE, 34, 20, Math.max(36, 31 / S), 62);
  const fit = (p: Plan): number =>
    Math.min((W - 28) / p.w, (H - 24) / p.h, 1.1);
  /* On a short phone the sums stop shrinking before the table does. */
  let tall = lay(TALL, 22, 14, 41, 46);
  tall = lay(TALL, 22, 14, Math.max(41, 31 / fit(tall)), 46);
  const plan = fit(wide) > Math.min(0.7, fit(tall)) ? wide : tall;
  /* The piles take more room than the receipt did. If the window cannot hold
     them at the size it was printed, the reader steps back to see them all. */
  const back = Math.min(1, fit(plan) / S);
  const Q = S * back;
  const PW = WIDTH * S;
  const rects = handle.getClientRects();
  const line = rects[rects.length - 1] ?? handle.getBoundingClientRect();
  const slotX = clamp(
    W < 700 ? (W - PW) / 2 : line.left + line.width / 2 - PW / 2,
    14,
    W - PW - 14,
  );
  const slotY = line.bottom - 1;
  const cx = slotX + PW / 2;
  const cy = H * 0.42;
  const roomY = (H - LENGTH * S) / 2 - 4;
  const liftY = slotY + LENGTH * S < H - 14 ? slotY : Math.max(8, roomY);
  const climb = Math.max(2, (slotY - liftY) / CLIMB);
  /* However long that is, it is torn at the same point of its sway. Caught on
     the way back, the slip off the bottom turns over in front of the reader,
     white and grey and white. */
  const sway = 0.4 - (liftY === slotY ? 0 : 0.95 * (READ * climb - 1.24));
  const ox = (W - plan.w * Q) / 2;
  const oy = Math.max(8, (H - plan.h * Q) / 2);
  const view = { cx, cy, zoom: 1 };
  const worldX = (x: number): number => cx + (x - cx) / view.zoom;
  const worldY = (y: number): number => cy + (y - cy) / view.zoom;

  const paper = new Paper(S, view);
  let main: Sheet | undefined = paper.make(
    [0, 0, WIDTH, LENGTH],
    0,
    BLOCKS.length - 1,
  );
  main.held = true;
  main.kind[3] = 1;
  main.kind[1] = 0;
  main.curl = 1 / (120 * S);

  let phase: Phase = full ? "print" : "peek";
  let fed = 0;
  let pause = 0;
  let stop = 0;
  let rate = 0;
  let open = 0;
  let lifted = 0;
  let clock = 0;
  let beat = 0;
  let scanV = -40;
  let scanOn = 0;
  let pushY = 0;
  let pushOn = 0;
  let veil = 0;
  /* When the mouse left, by the wall clock: a reader's half second is not the
     paper's, and the paper's runs slow when the machine does. */
  let leftAt = 0;
  let been = from.mouse;
  let live = true;
  const gone: Sheet[] = [];
  const lane = new Uint8Array(LANE * 2);
  const glow = new Float32Array(LANE);
  const burn = new Float32Array(LANE);
  let burnAll = false;
  /* Seconds of attention left over from the last rub. */
  let rubbing = 0;

  paper.slot = { v: LENGTH, x: slotX, y: slotY, z: 3, cos: 1, sin: 0 };
  paper.roll.end = LENGTH;

  const topAt = (): number =>
    slotY + (liftY - slotY) * rise(clamp(lifted, 0, 1));
  paper.hold = (s) => {
    const inside = LENGTH - fed;
    const e = rise(clamp(lifted, 0, 1));
    const z = 3 + 62 * S * e;
    /* Off the page it is nearer, and nearer is bigger: hang it a touch lower
       so the teeth stay in the window. */
    const top = cy + (topAt() - cy) * (1 - z / DEPTH);
    /* It hangs by its top edge, and nothing hangs square to the reader. */
    const turn = e * (0.17 + 0.17 * Math.sin(paper.time * 0.95 + sway));
    const cos = Math.cos(turn);
    const sin = -Math.sin(turn);
    const at = paper.slot;
    if (at) {
      at.v = inside;
      at.y = top;
      at.z = z;
      at.cos = cos;
      at.sin = sin;
    }
    const { nu, nv } = s;
    for (let j = 0; j < nv; j++) {
      const v = s.rect[1] + ((s.rect[3] - s.rect[1]) * j) / (nv - 1);
      const pin = v <= inside + 0.01 || j === 0;
      for (let i = 0; i < nu; i++) {
        const a = j * nu + i;
        s.pinned[a] = pin ? 1 : 0;
        if (!pin) continue;
        const f = (i / (nu - 1)) * 2 - 1;
        const o = a * 3;
        s.p[o] = s.q[o] = cx + (f * cos * PW) / 2;
        s.p[o + 1] = s.q[o + 1] = top - (inside - v) * S;
        s.p[o + 2] = s.q[o + 2] = z + (f * sin * PW) / 2 - 7 * S * e * f * f;
      }
    }
  };
  paper.hold(main);

  /* ---- the names ---- */
  const css = getComputedStyle(document.documentElement);
  const font = css.getPropertyValue("--font-ioskeley").trim();
  const sheet = scenery(document.createElement("div"));
  sheet.style.cssText += `position:fixed;inset:0;z-index:${Z - 1};pointer-events:none;overflow:hidden;font-family:${font};color:var(--color-foreground);`;
  /* The page steps back while the bill is being settled. Under the names, and
     both of them under the paper, so a flying scrap covers what it passes. */
  const curtain = document.createElement("div");
  curtain.style.cssText =
    "position:absolute;inset:0;background:var(--color-background);opacity:0;";
  sheet.append(curtain);
  const piles = new Map<string, Pile>();
  for (const p of PEOPLE) {
    const at = plan.label.get(p.id);
    if (!at) continue;
    const el = document.createElement("div");
    el.style.cssText = `position:absolute;left:${ox + at.x * Q}px;top:${oy + (at.y + 2) * Q}px;opacity:0;transform:translateY(5px);transition:opacity .22s ease-out,transform .22s ease-out;line-height:1.15;white-space:nowrap;`;
    const name = document.createElement("div");
    const dot = document.createElement("span");
    dot.style.cssText = `display:inline-block;width:.68em;height:.68em;margin-right:.5em;background:${p.hue};`;
    name.append(dot, p.name);
    name.style.cssText = `font-size:${Math.max(10, 11 * Q)}px;color:var(--color-muted-foreground);`;
    const sum = document.createElement("div");
    sum.style.cssText = `font-size:${Math.max(13, 16 * Q)}px;font-weight:700;font-variant-numeric:tabular-nums;`;
    sum.textContent = fromCents(0);
    el.append(name, sum);
    sheet.append(el);
    piles.set(p.id, { el, sum, cents: 0, shown: 0 });
  }
  /* The last beat, at the size the reel says it: the biggest thing here. */
  const added = document.createElement("div");
  const big = (plan === wide ? 46 : 33) * Q;
  added.style.cssText = `position:absolute;left:0;right:0;text-align:center;top:${oy + plan.added.y * Q}px;font-size:${Math.min(big, (W - 28) / 11)}px;line-height:1.1;font-weight:700;letter-spacing:-.03em;white-space:nowrap;opacity:0;transform:translateY(${big * 0.6}px) scale(.94);transition:opacity .16s ease-out,transform .5s cubic-bezier(.2,1.7,.35,1);`;
  const brand = document.createElement("span");
  brand.textContent = ADDED[1];
  brand.style.color = TEAL;
  added.append(ADDED[0], brand);
  sheet.append(added);

  canvas.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;z-index:${Z};pointer-events:none;touch-action:none;`;
  scenery(canvas, true);
  document.body.append(sheet, canvas);

  const dark = matchMedia("(prefers-color-scheme: dark)");
  light.dark = dark.matches;
  let dpr = fitting(W, H, 2);
  light.size(W, H, dpr, cx, cy);

  let voice: Voice = speak(full ? "full" : "whisper");
  let torn = 0;
  paper.onTear = (n) => {
    torn += n / 40;
  };
  paper.onLand = (s) => {
    const it = ITEMS[BLOCKS[s.b0]?.item ?? -1];
    const id = it?.who[s.share];
    const pile = id ? piles.get(id) : undefined;
    const cents = SHARES[BLOCKS[s.b0]?.item ?? -1]?.[s.share] ?? 0;
    if (!pile) return;
    pile.cents += cents;
    pile.el.style.opacity = "1";
    pile.el.style.transform = "none";
    voice.land(Math.min(1, cents / 120000));
  };

  /* ---- the warm finger ---- */
  const heat = new Float32Array(HEAT_W * HEAT_H);
  const heat8 = new Uint8Array(HEAT_W * HEAT_H);
  let hot = false;
  const warm = (u: number, v: number, dose: number, r: number): void => {
    const x = (u / WIDTH) * HEAT_W;
    const y = (v / LENGTH) * HEAT_H;
    const n = Math.ceil(r * 2.2);
    for (
      let j = Math.max(0, Math.floor(y - n));
      j < Math.min(HEAT_H, y + n);
      j++
    )
      for (
        let i = Math.max(0, Math.floor(x - n));
        i < Math.min(HEAT_W, x + n);
        i++
      ) {
        const d2 = (i + 0.5 - x) ** 2 + (j + 0.5 - y) ** 2;
        const k = j * HEAT_W + i;
        const t = Math.min(1, (heat[k] ?? 0) + dose * Math.exp(-d2 / (r * r)));
        heat[k] = t;
        heat8[k] = t * 255;
      }
    hot = true;
  };

  /* ---- the reader ---- */
  const ptr = {
    x: from.x,
    y: from.y,
    t: 0,
    speed: 0,
    mouse: from.mouse,
    seen: false,
  };
  let held: number | undefined;
  let onPaper = false;
  /* The press under way landed on the paper, so the page does not get it. */
  let ours = false;

  const over = (on: boolean): void => {
    if (on === onPaper) return;
    onPaper = on;
    canvas.style.pointerEvents = on ? "auto" : "none";
    canvas.style.cursor = on ? "grab" : "";
  };
  const isHandle = (e: Event): boolean =>
    e.target instanceof Node && handle.contains(e.target);

  /** A press that ends it was aimed at the table, not at the link the table
      was covering, and its click is still to come. */
  const swallow = (): void => {
    const one = new AbortController();
    const once = { capture: true, signal: one.signal };
    const stop = (e: MouseEvent): void => {
      if (!e.detail) return;
      e.preventDefault();
      e.stopPropagation();
      one.abort();
    };
    addEventListener("click", stop, once);
    addEventListener("pointerdown", () => one.abort(), once);
    window.setTimeout(() => one.abort(), 700);
  };

  /** Which presses are play. Any other one is the reader asking for the page. */
  const mine = (e: PointerEvent): boolean => {
    const h = paper.hit(e.clientX, e.clientY);
    ours = !!h && e.button === 0 && phase !== "gust";
    /* On the row's own line, a press while it whispers is the way in. */
    if (!h || !ours) {
      if (phase === "peek" || phase === "retract") return isHandle(e);
      if (+curtain.style.opacity > 0.2) swallow();
      return false;
    }
    if (held !== undefined) return true;
    held = e.pointerId;
    paper.grab = {
      sheet: h.sheet,
      u: h.u,
      v: h.v,
      x: worldX(e.clientX),
      y: worldY(e.clientY),
      z: h.z + 30 * S,
      pull: 0,
    };
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.mouse = e.pointerType === "mouse";
    over(true);
    canvas.style.cursor = "grabbing";
    return true;
  };
  const onMove = (e: PointerEvent): void => {
    if (held !== undefined && e.pointerId !== held) return;
    const now = e.timeStamp;
    const dt = clamp((now - ptr.t) / 1000, 0.002, 0.1);
    const vx = (e.clientX - ptr.x) / dt;
    const vy = (e.clientY - ptr.y) / dt;
    ptr.x = e.clientX;
    ptr.y = e.clientY;
    ptr.t = now;
    ptr.seen = true;
    ptr.mouse = e.pointerType === "mouse";
    ptr.speed = Math.hypot(vx, vy);
    const a = paper.hand;
    a.x = worldX(ptr.x);
    a.y = worldY(ptr.y);
    a.vx = clamp(a.vx * 0.5 + vx * 0.5, -2600, 2600);
    a.vy = clamp(a.vy * 0.5 + vy * 0.5, -2600, 2600);
    const g = paper.grab;
    if (g) {
      g.x = worldX(ptr.x);
      g.y = worldY(ptr.y);
    }
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerId !== held) return;
    held = undefined;
    paper.grab = undefined;
    canvas.style.cursor = onPaper ? "grab" : "";
    if (e.pointerType !== "mouse") over(false);
    /* Pulling on the bit that is showing is asking for the rest of it. */
    if (phase === "peek") promote();
    if (yanked) {
      yanked = false;
      burnAll = true;
      scanOn = 0;
      go("split");
    }
  };
  /* A finger on the paper is on the paper, not on the page under it. */
  const onTouch = (e: TouchEvent): void => {
    const t = e.changedTouches[0];
    if (t && paper.hit(t.clientX, t.clientY)) e.preventDefault();
  };
  const onMouseDown = (e: MouseEvent): void => {
    if (ours) e.preventDefault();
  };
  const onClick = (e: MouseEvent): void => {
    if (!ours) return;
    e.preventDefault();
    e.stopPropagation();
  };
  /* The browser says "scroll" on a frame, and a busy machine can be a second
     short of those. So a wheel is taken at its word, and every tick looks. */
  const y0 = from.scroll;
  const onScroll = (): void => {
    if (Math.abs(scrollY - y0) > 3) end();
  };
  const onWheel = (): void => end();
  const onHide = (): void => {
    if (document.hidden) end();
  };
  const onSize = (): void => {
    if (
      Math.abs(document.documentElement.clientWidth - W) > 1 ||
      Math.abs(innerHeight - H) > 130
    )
      end();
  };
  const onLost = (): void => end();
  /* Off the edge of the window is as gone as off the edge of the paper, and
     nothing else says so. */
  const onExit = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse" || held !== undefined) return;
    ptr.x = ptr.y = -1e5;
    ptr.seen = true;
  };

  addEventListener("pointermove", onMove, true);
  addEventListener("pointerup", onUp, true);
  addEventListener("pointercancel", onUp, true);
  addEventListener("touchstart", onTouch, { capture: true, passive: false });
  addEventListener("mousedown", onMouseDown, true);
  addEventListener("click", onClick, true);
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("wheel", onWheel, { passive: true });
  addEventListener("resize", onSize);
  document.addEventListener("visibilitychange", onHide);
  document.documentElement.addEventListener("pointerleave", onExit);
  canvas.addEventListener("webglcontextlost", onLost);
  const release = occupy();
  const offOut = easyOut(() => end(), mine);

  /* ---- the clock ---- */
  let yanked = false;
  const go = (p: Phase): void => {
    phase = p;
    clock = 0;
    beat = 0;
  };

  /** Back in, and gone in 400 ms by the wall, however few frames that is. */
  let home: number | undefined;
  const away = (): void => {
    go("retract");
    window.clearTimeout(home);
    home = window.setTimeout(() => {
      if (phase === "retract") end();
    }, 400);
  };

  const feed = (dt: number): void => {
    const goal = phase === "peek" ? PEEK : LENGTH;
    const was = fed;
    if (pause > 0) pause -= dt;
    else if (fed < goal) {
      const next = STOPS[stop] ?? LENGTH;
      /* Dense lines print slower than empty paper feeds. */
      fed = Math.min(fed + FEED * dt * (fed < PEEK ? 0.8 : 1), next, goal);
      if (fed >= next) {
        stop++;
        pause = 0.028 + (0.05 * ((stop * 7919) % 13)) / 13;
      }
    }
    rate = (fed - was) / dt / FEED;
    if (fed >= LENGTH && phase === "print") {
      if (main) main.kind[1] = 1;
      voice.chop();
      go("lift");
    }
  };

  const blockAt = (v: number): number =>
    BLOCKS.findIndex((b) => v >= b.v0 && v < b.v1);

  /** Tear the lowest line of a sheet that still has lines on it. */
  const rip = (s: Sheet, secs: number, dir: number): void => {
    const b = BLOCKS[s.b1];
    if (!b || s.b0 === s.b1) return;
    const [up, low] = paper.tearAcross(s, s.b1 - 1, b.v0, secs, dir);
    if (s === main) main = up;
    low.curl = b.kind === "foot" ? 1 / (70 * S) : 1 / (240 * S);
    low.float = 0;
    /* It drops. Left to tumble it turns over four times on the way, white and
       grey and white, and that is a strobe. */
    if (b.kind === "foot") low.weight = 2.2;
    else if (s.float > 0) low.weight = 0.2;
  };

  const place = (
    s: Sheet,
    at: Place,
    z: number,
    tilt: number,
    wait: number,
    slow = 0.55,
  ): void => {
    const side = tilt > 0 ? 1 : -1;
    const up = Math.abs(Math.sin(at.x * 3.1 + at.y * 1.7));
    s.goal = {
      x: cx + (ox + at.x * Q - cx) / back,
      y: cy + (oy + at.y * Q - cy) / back,
      z,
      angle: tilt,
      cup: 26 / ((s.rect[2] - s.rect[0]) / 2 + 20) ** 2 / S,
      cx: side / ((s.rect[2] - s.rect[0]) * S),
      cy: (up > 0.5 ? 1 : -1) / ((s.rect[3] - s.rect[1]) * S),
      up: (18 + 30 * up) * S,
      slow,
      t: -wait,
      landed: false,
    };
  };

  /** One item, to the people who had it. */
  const deal = (s: Sheet): void => {
    const item = BLOCKS[s.b0]?.item ?? -1;
    const parts = paper.tearDown(s, cuts(item), 0.13);
    parts.forEach((p, k) => {
      const at = plan.at.get(`${item}:${k}`);
      if (!at) return;
      const r = Math.sin(item * 12.9 + k * 78.2) * 0.5;
      p.curl = (1 / (165 * S)) * (0.5 + Math.abs(r) * 1.7);
      p.twist = (r * 1.1) / (420 * S);
      p.weight = 0.5;
      const wide = p.rect[2] - p.rect[0];
      const sad = item === HUGHIES;
      if (sad) {
        /* His is a raita. It takes its time coming down, and nobody helps. */
        p.weight = 0.1;
        p.float = 3;
      }
      place(
        p,
        { x: at.x + 5 * Math.sin(k * 5 + item), y: at.y + 4 * r },
        (4 + item * 1.9) * S,
        sad ? 0.05 : r * Math.min(0.3, 14 / wide),
        sad ? 0.95 : 0.05 + k * 0.07 + 0.12 * Math.abs(r),
        sad ? 0.95 : 1.3 + 0.4 * Math.abs(r),
      );
    });
  };

  const split = (dt: number): void => {
    beat -= dt;
    for (const s of [...paper.sheets]) {
      if (s.goal || paper.tearing(s) || paper.grab?.sheet === s) continue;
      const kind = BLOCKS[s.b0]?.kind;
      if (s.b0 === s.b1 && kind === "item" && s.share < 0) deal(s);
    }
    if (beat > 0) return;
    const loose = paper.sheets.find(
      (s) => s !== main && !s.goal && s.b0 !== s.b1 && !paper.tearing(s),
    );
    const next = loose ?? (main && main.b0 !== main.b1 ? main : undefined);
    if (next && !(next === main && paper.tearing(next) && beat > -0.12)) {
      const foot = BLOCKS[next.b1]?.kind === "foot";
      rip(next, foot ? 0.2 : 0.15, next.b1 % 2 ? 1 : -1);
      /* His even split gets the floor to itself, every line after it is torn
         where it can be seen, and the big plates at the top go slowest. What
         crosses the page here crosses it light over dark: more than three of
         those in one second is more than some eyes can take. */
      beat = foot ? 0.7 : next.b1 > 2 ? 0.4 : 0.68;
      return;
    }
    if (main && main.b0 === main.b1 && !paper.tearing(main)) {
      main.held = false;
      main.pinned.fill(0);
      main.curl = 1 / (420 * S);
      place(main, plan.title, 4 * S, -0.012, 0.12, 0.8);
      main = undefined;
      return;
    }
    /* The word sets off while the last plate is still settling, and gets there
       after it. */
    const all = paper.sheets.every(
      (s) =>
        BLOCKS[s.b0]?.kind === "foot" ||
        (s.goal && (s.goal.landed || s.goal.slow - s.goal.t < 0.2)),
    );
    if (all && !main) {
      go("push");
    }
  };

  const story = (dt: number): void => {
    clock += dt;
    /* It is still settling when the light comes on. */
    if (lifted > 0 || (phase === "lift" && clock > 0.16))
      lifted = Math.min(1, lifted + dt / climb);
    if (phase === "lift") {
      const need = liftY !== slotY;
      if (need ? lifted > READ : clock > 0.7) go("scan");
    } else if (phase === "scan") {
      const t = clock / 1.7;
      scanV = -24 + (LENGTH - 40) * clamp(t, 0, 1);
      scanOn = clamp(t * 9, 0, 1) * clamp((1.04 - t) * 6, 0, 1);
      if (t > 1.3) {
        scanOn = 0;
        burnAll = true;
        go("split");
      }
    } else if (phase === "split") split(dt);
    else if (phase === "push") {
      /* The word lands, and its light goes up the table through everyone's
         paper. That is the push. */
      const up = clamp((clock - 0.42) / 1.15, 0, 1);
      const from = oy + plan.added.y * Q + big * 0.5;
      pushY = from + (oy - 60 - from) * up * up * (3 - 2 * up);
      pushOn =
        clamp((clock - 0.3) * 6, 0, 1) * clamp((1.75 - clock) * 2.6, 0, 1);
      if (clock > 0.3 && added.style.opacity === "0") {
        added.style.opacity = "1";
        added.style.transform = "none";
        voice.added();
        /* The same table, for someone who cannot see it. */
        say(
          [
            ...PEOPLE.map(
              (p) => `${p.name} ${fromCents(piles.get(p.id)?.cents ?? 0)}`,
            ),
            ADDED.join(""),
          ].join(", "),
        );
      }
      if (clock > 1.8) {
        go("gust");
        for (const el of [added, ...[...piles.values()].map((p) => p.el)]) {
          el.style.transition = "opacity .3s ease-out";
          el.style.opacity = "0";
        }
        for (const s of paper.sheets) {
          s.goal = undefined;
          s.weight = 0.12;
        }
      }
    } else if (phase === "gust") {
      paper.gust = 0.7 * Math.min(1, clock / 0.28) + Math.max(0, clock - 0.7);
      if (paper.sheets.length === 0 || clock > 0.9) end();
    }
  };

  const lanes = (dt: number): void => {
    for (let i = 0; i < LANE; i++) {
      const v = ((i + 0.5) / LANE) * LENGTH;
      const b = BLOCKS[blockAt(v)];
      const read =
        burnAll ||
        (phase === "scan" &&
          b !== undefined &&
          scanV > b.v0 + (b.v1 - b.v0) * 0.85);
      const here =
        phase === "scan" && b?.kind === "item" && read && scanV - b.v1 < 46;
      const g = glow[i] ?? 0;
      glow[i] = here ? Math.min(0.85, g + dt * 9) : g * Math.exp(-dt * 3.2);
      const k = burn[i] ?? 0;
      burn[i] = read ? Math.min(1, k + dt * 2.4) : k;
      lane[i * 2] = (glow[i] ?? 0) * 255;
      lane[i * 2 + 1] = (burn[i] ?? 0) * 255;
    }
    light.setLane(lane);
  };

  const box = { l: 0, t: 0, r: 0, b: 0 };
  const bounds = (): void => {
    const r = row.getBoundingClientRect();
    box.l = r.left;
    box.t = r.top;
    box.r = r.right;
    box.b = r.bottom;
    for (const s of paper.sheets)
      for (let i = 0; i < s.p.length; i += 3) {
        const y = cy + ((s.p[i + 1] ?? 0) - cy) * view.zoom;
        if (s === main && y < slotY && lifted === 0) continue;
        const x = cx + ((s.p[i] ?? 0) - cx) * view.zoom;
        if (x < box.l) box.l = x;
        if (x > box.r) box.r = x;
        if (y < box.t) box.t = y;
        if (y > box.b) box.b = y;
      }
    if (phase === "split" || phase === "push") {
      box.l = Math.min(box.l, ox);
      box.r = Math.max(box.r, ox + plan.w * Q);
      box.t = Math.min(box.t, oy);
      box.b = Math.max(box.b, oy + plan.h * Q);
    }
  };

  const barA = [0, 0, 0];
  const barB = [0, 0, 0];
  const update = (dt: number): void => {
    open +=
      ((phase === "retract" && fed <= 0 ? 0 : lifted > 0.02 ? 0 : 1) - open) *
      Math.min(1, dt * 22);
    rate = 0;
    if (phase === "retract") {
      fed = Math.max(0, fed - 760 * dt);
      rate = fed > 0 ? 0.5 : 0;
      if (fed <= 0 && open < 0.06) {
        end();
        return;
      }
    } else if (phase === "peek" || phase === "print") {
      if (phase === "peek") clock += dt;
      feed(dt);
    } else if (!paper.grab) story(rubbing > 0 ? dt * 0.15 : dt);
    rubbing -= dt;
    if (!live) return;

    /* Pull hard enough and it goes, on the line above what you are holding. */
    const g = paper.grab;
    if (
      g &&
      !yanked &&
      main &&
      g.sheet === main &&
      phase !== "peek" &&
      phase !== "print"
    ) {
      const b = blockAt(g.v);
      const from = BLOCKS[b];
      if (from && b > main.b0 && g.pull > 58 * S) {
        const [up, low] = paper.tearAcross(
          main,
          b - 1,
          from.v0,
          0.16,
          g.x > cx ? -1 : 1,
        );
        main = up;
        /* It holds somebody's dinner. It may not fall off the page. */
        if (BLOCKS[low.b0]?.kind === "item") {
          low.weight = 0.03;
          low.float = 5;
        }
        yanked = phase === "lift" || phase === "scan";
        burnAll = true;
        scanOn = 0;
      }
    }

    /* The curl breathes and never goes. A short end curls up loosely, or it
       would climb over the row's own line; more paper, and it winds. */
    const T = paper.time;
    const { roll } = paper;
    const out = clamp((fed - PEEK) / 170, 0, 1);
    const breath =
      phase === "peek" ? 0.3 * Math.sin(clock * 2.6) : 0.16 * Math.sin(T * 1.5);
    roll.curl = (1 / ((37 - 17 * out) * S)) * (1 + breath);
    roll.skew = 0.42 * Math.sin(T * 0.8 + 1);
    paper.wave = (1 / (112 * S)) * clamp((fed - 200) / 300, 0.15, 1);
    if (main) main.weight = 0.55;
    paper.sway = 85 * Math.sin(T * 1.15 + 2);

    torn = 0;
    paper.step(dt);
    for (const s of paper.sheets) {
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (let i = 0; i < s.p.length; i += 3) {
        const x = cx + ((s.p[i] ?? 0) - cx) * view.zoom;
        const y = cy + ((s.p[i + 1] ?? 0) - cy) * view.zoom;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
      if (y0 > H + 60 || y1 < -60 || x0 > W + 40 || x1 < -40) gone.push(s);
    }
    for (const s of gone.splice(0))
      if (s !== main && (phase === "gust" || BLOCKS[s.b0]?.kind === "foot"))
        paper.drop(s);

    const wantVeil = phase === "split" || phase === "push" ? 1 : 0;
    veil += (wantVeil - veil) * Math.min(1, dt * 5);
    if (wantVeil) view.zoom += (back - view.zoom) * Math.min(1, dt * 3.2);
    curtain.style.opacity = veil.toFixed(3);
    lanes(dt);

    /* heat, and what the pointer is over */
    const still = performance.now() - ptr.t > 130;
    if (g) {
      warm(g.u, g.v, dt * 0.4, 5);
    } else if (ptr.seen && ptr.mouse) {
      const h = paper.hit(ptr.x, ptr.y);
      over(!!h && phase !== "gust");
      if (h && !still && ptr.speed > 4) {
        const slow = Math.exp(-ptr.speed / 420);
        warm(h.u, h.v, dt * 3.4 * slow, 5);
        if (slow > 0.2) rubbing = 0.45;
      }
    }
    if (hot) {
      light.setHeat(heat8);
      hot = false;
    }

    /* a hand that has left is a reader who has left */
    if (g) leftAt = 0;
    if (ptr.mouse && ptr.seen && !g) {
      bounds();
      const pad = phase === "peek" ? 10 : HALO;
      const out =
        ptr.x < box.l - pad ||
        ptr.x > box.r + pad ||
        ptr.y < box.t - pad ||
        ptr.y > box.b + pad;
      if (phase === "peek") {
        if (out) away();
      } else if (phase !== "retract") {
        const now = performance.now();
        /* A mouse parked elsewhere while a keyboard asked never arrived. */
        if (!out) {
          been = true;
          leftAt = 0;
        } else if (!been || leftAt === 0) leftAt = now;
        else if (now - leftAt > 450) {
          end();
          return;
        }
      }
    }

    for (const p of piles.values()) {
      if (p.shown === p.cents) continue;
      const left = p.cents - p.shown;
      p.shown =
        Math.abs(left) < 400
          ? p.cents
          : p.shown + Math.round(left * Math.min(1, dt * 16));
      p.sum.textContent = fromCents(p.shown);
    }

    voice.feed(rate);
    voice.tear(Math.min(1, torn));
    voice.rustle(clamp((paper.rustle - 40) / 900, 0, 1));
    voice.scan(scanOn, clamp(scanV / LENGTH, 0, 1));
  };

  const draw = (): void => {
    if (!live) return;
    const sv = clamp(scanV, 0, LENGTH);
    if (main) {
      paper.at(main, 0, Math.min(sv, main.rect[3]), barA);
      paper.at(main, WIDTH, Math.min(sv, main.rect[3]), barB);
    }
    light.draw({
      sheets: paper.sheets,
      zoom: view.zoom,
      clip: LENGTH - fed,
      main: fed < LENGTH ? main : undefined,
      slit: { x: slotX, y: slotY, w: PW, open },
      scan: { v: scanV, on: scanOn, a: barA, b: barB },
      push: { y: pushY, world: worldY(pushY), on: pushOn },
      /* The breath takes the ink and the shadows with it. */
      fade: phase === "gust" ? 1 - ease(clamp((clock - 0.04) / 0.8, 0, 1)) : 1,
    });
  };

  const promote = (): void => {
    if (phase !== "peek" && phase !== "retract") return;
    if (phase === "retract") stop = STOPS.findIndex((s) => s > fed);
    go("print");
    voice = speak("full");
  };

  let raf = 0;
  let last = 0;
  let slow = 0;
  let manual = false;
  const tick = (t: number): void => {
    onScroll();
    if (!live) return;
    raf = requestAnimationFrame(tick);
    if (manual) return;
    const ms = last ? t - last : 16.7;
    last = t;
    if (ms > 21 && ms < 200) slow++;
    else if (slow > 0) slow -= 0.25;
    if (slow > 40 && dpr > 1.25) {
      dpr = dpr > 1.5 ? 1.5 : 1.25;
      slow = 0;
      light.lull.first(() => light.size(W, H, dpr, cx, cy));
    }
    /* A slow frame is several small ones, or the paper goes soft and dinner
       runs long. Past a tenth of a second it was a stall, and is forgotten. */
    const span = Math.min(ms, 100) / 1000;
    const n = Math.ceil(span / 0.021);
    for (let i = 0; i < n && live; i++) update(Math.max(0.004, span / n));
    draw();
  };

  const end = (): void => {
    if (!live) return;
    live = false;
    cancelAnimationFrame(raf);
    removeEventListener("pointermove", onMove, true);
    removeEventListener("pointerup", onUp, true);
    removeEventListener("pointercancel", onUp, true);
    removeEventListener("touchstart", onTouch, true);
    removeEventListener("mousedown", onMouseDown, true);
    removeEventListener("click", onClick, true);
    removeEventListener("scroll", onScroll);
    removeEventListener("wheel", onWheel);
    window.clearTimeout(home);
    removeEventListener("resize", onSize);
    document.removeEventListener("visibilitychange", onHide);
    document.documentElement.removeEventListener("pointerleave", onExit);
    canvas.removeEventListener("webglcontextlost", onLost);
    offOut();
    release();
    stopAll();
    /* The page is given back now; the paper takes a moment to fade off it. */
    const gone = (): void => {
      canvas.remove();
      sheet.remove();
      kit.free();
    };
    if (document.hidden) gone();
    else {
      canvas.style.pointerEvents = "none";
      for (const el of [canvas, sheet])
        el.animate(
          { opacity: [1, 0] },
          { duration: OUT_MS, easing: "ease-out", fill: "forwards" },
        );
      setTimeout(gone, OUT_MS);
    }
    onGone();
  };

  update(1 / 60);
  draw();
  raf = requestAnimationFrame(tick);

  if (import.meta.env.DEV)
    Object.assign(window, {
      __bs: {
        paper,
        light,
        plan,
        S,
        end,
        get phase() {
          return phase;
        },
        get clock() {
          return clock;
        },
        manual: (on: boolean) => {
          manual = on;
          last = 0;
        },
        step: (secs: number) => {
          for (let t = 0; t < secs - 1e-6 && live; t += 1 / 60) update(1 / 60);
          draw();
        },
        warm: (u: number, v: number, d: number) => warm(u, v, d, 3.6),
      },
    });

  return {
    get whispering() {
      return phase === "peek" || phase === "retract";
    },
    promote,
    left: (e) => {
      if (phase === "peek" && !paper.grab && !paper.hit(e.clientX, e.clientY))
        away();
    },
    end,
  };
}
