/**
 * THE FLOOD, the director. One clock drives the crying, the loose things and
 * the fluid. This file is that clock, the hand in the water, the order of the
 * acts, and the way out.
 *
 * The acts: it rises, somebody pulls the plug (or presses Escape), it drains,
 * everything finds its way home, one last tear, and the page is the page
 * again, with nothing of the flood left on it. A second Escape skips all that.
 */
import { createBodies } from "./bodies";
import { createCrier } from "./cry";
import { createPlug } from "./plug";
import { createStage, EMOJI, type Painter } from "./stage";
import { createSway } from "./sway";
import { pageAngle } from "../water-404-sensors";
import { createWatch } from "../water-404-watch";
import {
  sampleView,
  surfaceAt,
  type CreateEngine,
  type FrameInput,
  type Quarter,
  type Stir,
} from "./types";

const GRAVITY = 2000;
/** Where the rise is headed, as a share of the viewport. */
const RISE = 0.8;
/** The rise, as seconds of steady crying (`cry.ts` counts in the same). */
const RISE_S = 85;
/** Once the face has cried itself out, water nobody touches for this long
 * stands still, seconds. */
const BORED = 60;
/** Leaning further than this, the bottom of the screen is no floor and the top
 * no surface, as a cosine. */
const LEVEL = 0.96;
/** No display is slower than this, seconds a frame. The machine is. */
const CRAWL = 1 / 24;

/** #flood=60 starts the tank at 60%. null without a number. */
const jump = (): number | null => {
  const m = /^#flood=(\d+)/.exec(location.hash);
  return m ? Math.min(100, Number(m[1])) / 100 : null;
};

let started = false;

/** Resolves false when this machine can't carry it, or takes longer than
 * `patience` ms to say so. The crying waits for `beat`. If it turns out later
 * that it can't, the page goes dry and `instead` is called. */
export async function start(
  create: CreateEngine,
  beat: Promise<void>,
  patience: number,
  instead: () => void,
): Promise<boolean> {
  if (started) return true;

  let node: Text | null = null;
  let at = -1;
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    at = (n as Text).data.indexOf(EMOJI);
    if (at >= 0) {
      node = n as Text;
      break;
    }
  }
  if (!node) return true; /* no emoji, no water, and no fallback either */

  const stage = createStage();
  if (!stage) return false;

  let w = innerWidth;
  let h = innerHeight;
  let dpr = Math.min(devicePixelRatio || 1, 2);
  let lost = false;
  let teardown = (): void => {};
  const making = create(w, h, dpr, (broken) => {
    lost = true;
    if (!started) return;
    teardown();
    if (broken) instead();
  });
  const late = new Promise<null>((r) => setTimeout(() => r(null), patience));
  const engine = await Promise.race([making, late]);
  if (!engine) {
    /* if it does turn up, there is already other water on the page */
    void making.then((e) => e?.destroy());
    return false;
  }
  await beat;
  if (lost) return false; /* it went while nothing was up yet to take down */
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    engine.destroy();
    return true;
  }
  if (innerWidth !== w || innerHeight !== h) {
    w = innerWidth;
    h = innerHeight;
    engine.resize(w, h, dpr);
  }
  started = true;

  engine.canvas.style.cssText =
    "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:30";
  engine.canvas.setAttribute("aria-hidden", "true");
  document.body.appendChild(engine.canvas);

  const crier = createCrier(node, at);
  const bodies = createBodies();
  const s3: [number, number, number] = [0, 0, 0];
  const wetAt = (x: number, y: number): boolean => {
    sampleView(engine.view, x, y, s3);
    return s3[0] > 0.3;
  };
  const sway = createSway(GRAVITY);
  /** rising → draining → home → coda */
  let act: "rising" | "draining" | "home" | "coda" = "rising";
  let actT = 0;
  /** Seconds since the last tear. */
  let dried = 0;
  const turn = (next: typeof act): void => {
    act = next;
    actT = 0;
  };
  const plug = createPlug(() => {
    turn("draining");
    crier.hush();
  });
  const painter: Painter = {
    owns: (n) => crier.owns(n) || bodies.owns(n),
    paint(ctx) {
      plug.paint(ctx);
      bodies.paint(ctx);
      crier.paint(ctx);
    },
  };
  const measure = (quarter: Quarter = 0): void => {
    stage.measure(w, h, Math.min(dpr, 1.5));
    bodies.measure(quarter);
  };
  measure();

  const stirs: Stir[] = [];
  const kick = { x: 0, y: 0, z: 0 };
  let tier = 0;
  let drawn = false;
  const input: FrameInput = {
    dt: 0,
    gx: 0,
    gy: GRAVITY,
    gz: 0,
    kick,
    loose: false,
    bodies: bodies.list,
    emits: [],
    blobs: [],
    stirs,
    drain: null,
    page: null,
    dark: stage.dark,
    paper: stage.paper,
    tier: 0,
  };

  const target = (): number => w * h * RISE;

  /** How the page was turned on the phone when the tank was last measured. */
  let angle = pageAngle();

  const step = (dt: number): void => {
    if (dt > 0) {
      const [cx, cy] = crier.middle;
      sampleView(engine.view, cx, cy, s3);
      const level = input.gy > LEVEL * Math.hypot(input.gx, input.gy, input.gz);
      crier.step(dt, {
        w,
        /* it reckons by the depth of the water whether it is under. That only
           holds while the water lies at the bottom */
        h: level ? h : h * 4,
        full: Math.min(1, engine.wet / target()),
        rate: target() / RISE_S,
        drowned: s3[0] > 0.5,
        surface: surfaceAt(engine.view, cx, h),
      });
      const full = engine.wet / (w * h);
      sway.step(dt, { w, h, angle, full, open: act !== "rising" });
      const [gx, gy, gz] = sway.g;
      Object.assign(input, { gx, gy, gz });
      [kick.x, kick.y, kick.z] = sway.kick;
      input.loose = sway.loose;
      if (sway.jolt) crier.jolt(sway.jolt);
      const depth = engine.wet / w;
      bodies.step(dt, {
        w,
        h,
        gx,
        gy,
        gz,
        kick,
        rough: sway.rough,
        view: engine.view,
        ring: plug.ring,
      });
      plug.step(dt, {
        w,
        h,
        gx,
        gy,
        kick,
        view: engine.view,
        depth,
      });
      actT += dt;
      dried = crier.emits.length ? 0 : dried + dt;
      if (act === "draining" && (depth < 8 || actT > 14)) {
        /* the last film won't run off on its own; it dries */
        engine.canvas.style.transition = "opacity 500ms";
        engine.canvas.style.opacity = "0";
        turn("home");
      } else if (act === "home" && actT > 0.9 && input.drain) {
        plug.destroy();
        input.drain = null;
        engine.fill(0);
        engine.canvas.style.transition = "none";
        engine.canvas.style.opacity = "1";
        bodies.settle();
      } else if (act === "home" && !input.drain && bodies.home) {
        turn("coda");
        crier.coda();
      } else if (act === "coda" && crier.still && actT > 1) {
        teardown();
        return;
      }
      if (act === "draining" || (act === "home" && input.drain))
        input.drain = plug.drain;
    }
    const water =
      engine.wet > 0 || crier.emits.length > 0 || crier.blobs.length > 0;
    input.dt = dt;
    /* The monitor likes to wedge itself across the floor and dam the tank.
       That is worth a few seconds, and then the dam goes. */
    input.bodies =
      act === "draining" && actT > 5.5
        ? bodies.list.filter((b) => b.hw < 60)
        : bodies.list;
    input.emits = dt > 0 ? crier.emits : [];
    input.blobs = crier.blobs;
    /* a dry page has nothing to bend, so nobody redraws it */
    input.page = water || !drawn ? stage.draw(painter) : null;
    drawn = true;
    input.dark = stage.dark;
    input.paper = stage.paper;
    input.tier = tier;
    engine.frame(input);
    stirs.length = 0;
  };

  /* ---- the hand ---- */

  const hands = new Map<number, { x: number; y: number; t: number }>();
  const onMove = (e: PointerEvent): void => {
    const was = hands.get(e.pointerId);
    const now = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    hands.set(e.pointerId, now);
    if (!was || bodies.held || plug.held) return;
    const gap = Math.max(4, now.t - was.t) / 1000;
    const dx = now.x - was.x;
    const dy = now.y - was.y;
    if (gap > 0.12 || dx * dx + dy * dy < 1) return;
    const cap = (v: number): number => Math.max(-3000, Math.min(3000, v));
    stirs.push({
      x0: was.x,
      y0: was.y,
      x1: now.x,
      y1: now.y,
      r: e.buttons ? 34 : 22,
      vx: cap(dx / gap),
      vy: cap(dy / gap),
      push: 0,
    });
  };
  const onDown = (e: PointerEvent): void => {
    const x = e.clientX;
    const y = e.clientY;
    hands.set(e.pointerId, { x, y, t: e.timeStamp });
    if (bodies.held || plug.held) return;
    stirs.push({
      x0: x,
      y0: y,
      x1: x,
      y1: y,
      r: 60,
      vx: 0,
      vy: 300,
      push: 900,
    });
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse") hands.delete(e.pointerId);
  };
  /* Dragging through water stirs it. Dragging over dry text still selects. */
  const onSelect = (e: Event): void => {
    for (const p of hands.values()) if (wetAt(p.x, p.y)) e.preventDefault();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    if (act !== "rising" || engine.wet < w * 24) teardown();
    else plug.pull();
  };
  addEventListener("pointermove", onMove, { passive: true });
  addEventListener("pointerdown", onDown, { passive: true });
  addEventListener("pointerup", onUp, { passive: true });
  addEventListener("pointercancel", onUp, { passive: true });
  addEventListener("selectstart", onSelect);
  addEventListener("keydown", onKey);

  /* A finger in the tank is not a scroll, on a page with nothing to scroll. */
  const root = document.documentElement;
  const touch = root.style.touchAction;
  const calm = (): void => {
    root.style.touchAction =
      root.scrollHeight <= innerHeight + 1 ? "pinch-zoom" : touch;
  };
  calm();

  /* ---- the clock ---- */

  let raf = 0;
  let last = 0;
  /* Shed looks, never frames, and judge "slow" against this display's own
     cadence: a 30Hz screen is not a slow machine. */
  const sample: number[] = [];
  let slowAt = 0;
  let slow = 0;
  let grace = 10;
  /** Seconds it has crawled with nothing left to shed. */
  let crawl = 0;
  const judge = (raw: number): void => {
    if (grace > 0) grace--;
    else if (!slowAt) {
      sample.push(raw);
      if (sample.length === 40 || (raw > CRAWL && sample.length > 7))
        slowAt = Math.min(
          CRAWL,
          1.5 * [...sample].sort((a, b) => a - b)[(sample.length * 0.3) | 0],
        );
    } else if (raw > slowAt) {
      /* a long frame is several short ones' worth of waiting */
      slow += Math.max(1, Math.min(6, raw * 60));
      if (tier === 3) crawl += raw > CRAWL ? Math.min(raw, 0.25) : 0;
      else if (slow > 40) {
        tier++;
        slow = 0;
        grace = raw > CRAWL ? 5 : 30;
      }
    } else {
      slow = Math.max(0, slow - 0.5);
      crawl = Math.max(0, crawl - raw);
    }
  };
  const frame = (now: number): void => {
    raf = requestAnimationFrame(frame);
    if (act === "rising" && dried > 20) watch.rest(BORED);
    const raw = Math.max(0, (now - last) / 1000);
    last = now;
    judge(raw);
    if (crawl > 4) {
      teardown();
      return instead();
    }
    try {
      step(Math.min(1 / 30, raw));
    } catch (e) {
      /* it would throw again next frame, over a picture that never moves */
      console.warn("flood:", e);
      teardown();
      instead();
    }
  };
  const play = (): void => {
    if (raf) return;
    grace = 10;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };
  const pause = (): void => {
    cancelAnimationFrame(raf);
    raf = 0;
  };
  const watch = createWatch(play, pause);

  let resizeTimer = 0;
  /** Looks again at a page that has turned and hasn't changed shape yet. */
  let looks = 0;
  const refit = (): void => {
    if (!innerWidth || !innerHeight) return; /* on its way somewhere */
    const to = pageAngle();
    const quarter = (((((to - angle) / 90) % 4) + 4) % 4) as Quarter;
    const same = innerWidth > innerHeight === w > h;
    if (quarter % 2 && same && looks++ < 6) {
      resizeTimer = window.setTimeout(refit, 60);
      return;
    }
    looks = 0;
    const turned = quarter % 2 && same ? 0 : quarter;
    angle = to;
    w = innerWidth;
    h = innerHeight;
    dpr = Math.min(devicePixelRatio || 1, 2);
    /* the things first: the water is poured in around them */
    measure(turned);
    engine.resize(w, h, dpr, turned);
    calm();
  };
  const onResize = (): void => {
    clearTimeout(resizeTimer);
    /* A window dragged by its corner is waited for. A page that turned is
       not: until the tank has followed it, everything hangs the wrong way. */
    resizeTimer = window.setTimeout(refit, pageAngle() === angle ? 200 : 60);
  };
  addEventListener("resize", onResize);
  /* from one side straight to the other the window keeps its size */
  const { orientation } = screen;
  orientation?.addEventListener("change", onResize);
  const scheme = matchMedia("(prefers-color-scheme: dark)");
  const onScheme = (): void => measure();
  scheme.addEventListener("change", onScheme);

  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  const drain = (): void => {
    if (reduced.matches) teardown();
  };
  reduced.addEventListener("change", drain);

  let gone = false;
  teardown = (): void => {
    if (gone) return;
    gone = true;
    pause();
    /* first, so that whatever goes wrong below, the page is uncovered */
    engine.canvas.remove();
    engine.destroy();
    clearTimeout(resizeTimer);
    watch.destroy();
    removeEventListener("resize", onResize);
    orientation?.removeEventListener("change", onResize);
    removeEventListener("pointermove", onMove);
    removeEventListener("pointerdown", onDown);
    removeEventListener("pointerup", onUp);
    removeEventListener("pointercancel", onUp);
    removeEventListener("selectstart", onSelect);
    removeEventListener("keydown", onKey);
    root.style.touchAction = touch;
    if (!root.getAttribute("style")) root.removeAttribute("style");
    scheme.removeEventListener("change", onScheme);
    reduced.removeEventListener("change", drain);
    crier.destroy();
    bodies.destroy();
    plug.destroy();
    sway.destroy();
  };

  const pre = jump();
  if (pre !== null) engine.fill(pre * h);

  /* ---- the hook, only behind #flood ---- */

  if (location.hash.startsWith("#flood")) {
    /** Fixed 1/60 steps, as fast as they go. Leaves the tank paused. */
    const run = async (seconds: number): Promise<void> => {
      pause();
      for (let i = Math.round(seconds * 60); i > 0; i--) {
        step(1 / 60);
        await engine.settle();
      }
    };
    const hook = {
      engine,
      bodies,
      crier,
      plug,
      input,
      stirs,
      step,
      run,
      pause,
      play,
      teardown,
      /** Tank to `pct` percent, calm. */
      level: (pct: number) => engine.fill((pct / 100) * h),
      tier: (n: number) => (tier = n),
      get act() {
        return act;
      },
      get wet() {
        return engine.wet / (w * h);
      },
    };
    Object.assign(window, { __flood: hook });
  }

  play();
  return true;
}
