/**
 * THE CURTAIN CALL. This page has always called itself a theatre: a call
 * sheet, a cast, acts, doors. It never had anybody come back out.
 *
 * The page was the curtain the whole time. It gathers where it hangs, the
 * house goes down, and it goes up. Everyone the reader has met walks on in
 * turn, each to its own sound, and they bow. Then one cut, off in the flies,
 * and the rope lets go; and on the cloth, in the dark, the name is signed where
 * the name goes. The lights come up and it is the page.
 *
 * The reader has the follow spot from the start and it is their pointer. A
 * press that travels throws a coin, and so does a flick of the mouse, or a
 * key. A press that does not travel gives the page back at once, like every
 * other act, and so do Escape, Tab, a scroll, printing, and a hidden tab.
 */
import { easyOut, occupy, say, scenery, spend } from "@/scripts/friend";
import { drop, fitting, Rigs, type Rig } from "@/scripts/gl-rig";
import { STROKES, LIFT } from "@/scripts/ink-arrive";
import { drawn, swallow } from "@/scripts/let-go";
import { isAwake, isMuted, onWake } from "@/scripts/sound";
import {
  pageCanvas,
  pageColorSpace,
  paintPage,
  readColor,
  readPage,
} from "@/scripts/page-capture";
import { KEYS } from "../board/keys";
import * as sound from "./band";
import { CUE } from "./cues";
import { clamp, ramp, type V3 } from "./maths";
import { kit, SOURCES, Stage, type Kit } from "./stage";

const rigs = new Rigs(SOURCES, ["EXT_color_buffer_float"]);
let things: Promise<Kit> | undefined;

/** Everything that takes time, while the last act is still on. */
export async function ready(): Promise<Kit> {
  rigs.warm();
  things ??= kit().catch((e: unknown) => {
    things = undefined;
    throw e;
  });
  void sound.warm();
  return things;
}

const linear = (v: number): number =>
  v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
const colour = (css: string): V3 => {
  const [r, g, b] = readColor(css);
  return [linear(r), linear(g), linear(b)];
};

const NAMED: Record<string, string> = { " ": "space", Enter: "enter" };

const LATE_MS = 8000;

/** A busy driver can take longer over the shaders than a rig waits for, and has
 * them the next time it is asked. One that says no at once means it. */
async function patient(tooLate: () => boolean): Promise<Rig | undefined> {
  for (;;) {
    const asked = performance.now();
    const rig = await rigs.take();
    if (rig || tooLate() || performance.now() - asked < 1000) return rig;
  }
}

/* The name's corner of its own font, with room for the j. */
const BOX = { x: -150, y: -780, w: 2220, h: 1190 };

/**
 * The name, by itself: how much ink is at each place, in red, and in green
 * when the pen gets there. The letters are the page's own outlines and the
 * road through them is the one the wet ink takes.
 */
function pen(sig: SVGSVGElement): HTMLCanvasElement {
  const W = 1110;
  const H = Math.round((W * BOX.h) / BOX.w);
  const sheet = (): CanvasRenderingContext2D => {
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.fillStyle = "#000";
    g.fillRect(0, 0, W, H);
    g.scale(W / BOX.w, H / BOX.h);
    g.translate(-BOX.x, -BOX.y);
    return g;
  };
  const ink = sheet();
  ink.fillStyle = "#fff";
  for (const [id, dx] of [
    ["js", 0],
    ["jd", 0],
    ["a", 0],
    ["s", 904],
    ["s", 1447],
  ] as const) {
    const d = sig.querySelector(`#wm-${id}`)?.getAttribute("d");
    if (!d) continue;
    ink.save();
    ink.translate(dx, 0);
    ink.fill(new Path2D(d));
    ink.restore();
  }
  const when = sheet();
  when.fillStyle = "#fff";
  when.fillRect(BOX.x, BOX.y, BOX.w, BOX.h);
  when.lineCap = "round";
  when.lineWidth = 176;
  /* Last first, so that where two strokes cross the earlier one is on top. */
  for (const s of [...STROKES].reverse()) {
    const n = (s.stops.length - 1) * 6;
    for (let i = n - 1; i >= 0; i--) {
      const at = (k: number): [number, number] => {
        const j = Math.min(s.stops.length - 2, Math.floor(k / 6));
        const [a, b] = [s.stops[j]!, s.stops[j + 1]!];
        const f = k / 6 - j;
        return [a[0] + (b[0] - a[0]) * f + s.dx, a[1] + (b[1] - a[1]) * f];
      };
      const v = Math.round((250 * (s.from + ((s.to - s.from) * i) / n)) / LIFT);
      when.strokeStyle = `rgb(${v} ${v} ${v})`;
      when.beginPath();
      when.moveTo(...at(i));
      when.lineTo(...at(i + 1));
      when.stroke();
    }
  }
  const a = ink.getImageData(0, 0, W, H);
  const b = when.getImageData(0, 0, W, H);
  for (let i = 0; i < a.data.length; i += 4) a.data[i + 1] = b.data[i]!;
  ink.putImageData(a, 0, 0);
  return ink.canvas;
}

export interface Show {
  /** Give the page back, now. */
  end(): void;
  /** For looking at one moment of it, on a dev server and nowhere else. */
  hold?(t: number | undefined): void;
}

/**
 * On with it. Resolves with the running show, or nothing if this browser
 * can't, or if the reader thought better of it while it was getting ready.
 * `done` hears whether there was anything to see.
 */
export async function perform(
  done: (shown: boolean) => void,
  from = 0,
): Promise<Show | undefined> {
  const release = occupy();
  let over = false;
  let off = (): void => {};
  let rig: Rig | undefined;
  let band: sound.Band | undefined;
  let raf = 0;
  let shown = false;
  const end = (): void => {
    if (over) return;
    over = true;
    clearTimeout(late);
    cancelAnimationFrame(raf);
    band?.stop();
    sound.free();
    off();
    drop(rig);
    release();
    done(shown);
  };
  /* Whoever has waited this long has stopped waiting. */
  const by = performance.now() + LATE_MS;
  const late = window.setTimeout(end, LATE_MS);
  /* A press that travels is a throw. One that does not is the way out, and it
     is known for one when it lifts. */
  let press: { id: number; x: number; y: number; at: number } | undefined;
  let live = false;
  const uninstall = easyOut(end, (e) => {
    if (!live || e.button) return false;
    if (press) return true;
    press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: e.timeStamp };
    return true;
  });
  const stop = new AbortController();
  const on = { signal: stop.signal, capture: true, passive: true };
  off = () => {
    uninstall();
    stop.abort();
  };
  const hidden = (): void => {
    if (document.hidden) end();
  };
  document.addEventListener("visibilitychange", hidden, on);
  for (const type of ["wheel", "pagehide"]) addEventListener(type, end, on);
  /* A page that is still loading says both of these without moving. */
  const [x0, y0, w0, h0] = [scrollX, scrollY, innerWidth, innerHeight];
  const moved = (): void => {
    if (
      Math.hypot(scrollX - x0, scrollY - y0) > 1 ||
      innerWidth !== w0 ||
      innerHeight !== h0
    )
      end();
  };
  for (const type of ["scroll", "resize"]) addEventListener(type, moved, on);

  try {
    /* A cold start waits for the band to tune up, if anyone can hear it, but
       not for long: it can join in anywhere. */
    const band0 = isAwake() && !isMuted() ? sound.warm() : undefined;
    const set = ready();
    const [r, k] = await Promise.all([
      patient(() => over || performance.now() > by),
      set,
      Promise.race([band0, new Promise((go) => setTimeout(go, 1800))]),
    ]);
    rig = r;
    if (over) {
      drop(rig);
      return;
    }
    if (!rig) {
      end();
      return;
    }
    const { canvas } = rig;
    const stage = hang(rig, k);
    stage.prime();
    await drawn(rig.gl, 1200);
    if (over) return;
    if (rig.gl.isContextLost()) {
      end();
      return;
    }
    canvas.addEventListener("webglcontextlost", end, on);

    let t0 = performance.now() - from * 1000;
    let last = t0;
    let held: number | undefined;
    let t = from;
    const spot: [number, number] = [0, 0];
    let seen = -9;
    let thrown = -9;
    let cheers = 0;
    band = sound.strikeUp(from);
    /* Nobody has pressed anything since the page loaded, so it may not sound.
       The first thing they throw lets the band in, unless it was goodbye. */
    if (!band && !isAwake())
      onWake(() =>
        setTimeout(() => {
          if (!over) band ??= sound.strikeUp(t);
        }, 250),
      );

    const point = (e: PointerEvent): void => {
      spot[0] = (e.clientX / innerWidth) * 2 - 1;
      spot[1] = 1 - (e.clientY / innerHeight) * 2;
      seen = t;
    };
    /** Something for the company, from here to about there. */
    const toss = (x: number, y: number, flight = 0.95): void => {
      if (t < CUE.up || t > CUE.cut || t - thrown < 0.09) return;
      thrown = t;
      const { from: a, to: b } = stage.reach(x, y);
      stage.till.toss(a, b, flight);
      stage.cat.see();
      band?.toss(x);
      cheers += 1;
      if (cheers % 3 === 1) band?.cheer(0.5);
    };
    let still: { x: number; y: number; at: number } | undefined;
    addEventListener(
      "pointermove",
      (e) => {
        point(e);
        if (e.pointerType !== "mouse" || press) return;
        /* A flick of the wrist, towards the stage. */
        if (!still || e.timeStamp - still.at > 90)
          still = { x: e.clientX, y: e.clientY, at: e.timeStamp };
        const up = still.y - e.clientY;
        const s = Math.max(16, e.timeStamp - still.at);
        if (up > 70 && up / s > 1.5 && t - thrown > 0.4) {
          toss(spot[0] + ((e.clientX - still.x) / innerWidth) * 0.6, spot[1]);
          still = undefined;
        }
      },
      on,
    );
    const lift = (e: PointerEvent): void => {
      if (e.pointerId !== press?.id) return;
      const [dx, dy] = [e.clientX - press.x, e.clientY - press.y];
      const far = Math.hypot(dx, dy);
      const quick = Math.max(40, e.timeStamp - press.at);
      press = undefined;
      if (far < 12 || e.type === "pointercancel") {
        spend();
        swallow();
        end();
        return;
      }
      point(e);
      /* It goes where the hand was going, and further if it was in a hurry. */
      const push = clamp((far / quick) * 0.55, 0.1, 1.1);
      toss(
        spot[0] + ((dx / far) * push * 260) / innerWidth,
        spot[1] - ((dy / far) * push * 220) / innerHeight,
        1.05 - push * 0.2,
      );
    };
    addEventListener("pointerup", lift, on);
    addEventListener("pointercancel", lift, on);
    addEventListener(
      "keydown",
      (e) => {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        if (e.key.length > 1 && e.key !== "Enter") return;
        e.preventDefault();
        if (e.repeat) return;
        /* The same key goes down in the pit. */
        const key = KEYS.findIndex(
          (k) => k.name === (NAMED[e.key] ?? e.key.toLowerCase()),
        );
        if (key >= 0) stage.pit.press(key);
        toss(Math.random() * 1.4 - 0.7, 0.1 - Math.random() * 0.45);
      },
      { signal: stop.signal, capture: true },
    );
    let run = 0;
    stage.till.onLand = (at, force, hits, mine) => {
      if (!mine) return;
      if (!hits) run++;
      band?.land(clamp(at[0] / stage.plot.wing, -1, 1), force, run + hits);
    };

    const tick = (now: number): void => {
      if (over) return;
      raf = requestAnimationFrame(tick);
      if (held !== undefined) return;
      const dt = clamp((now - last) / 1000, 0, 0.05);
      last = now;
      t = (now - t0) / 1000;
      if (t >= CUE.end) {
        end();
        return;
      }
      draw(dt);
    };
    const draw = (dt: number, unlit = false): void => {
      live = t > 0.4;
      const led = t - seen < 2.6 && t > CUE.up;
      stage.draw({
        t,
        dt,
        led,
        spot: led ? spot : follow(t, stage.plot.narrow),
        frozen: t > CUE.cut,
        unlit,
      });
    };
    /* The first picture goes up before the page is covered with it. */
    draw(0);
    canvas.style.cssText =
      "position:fixed;inset:0;width:100vw;height:100dvh;z-index:2147483647;touch-action:none;cursor:none";
    canvas.setAttribute("data-capture", "skip");
    document.body.append(scenery(canvas, true));
    shown = true;
    clearTimeout(late);
    say(
      [...document.querySelectorAll<HTMLElement>("li[data-acts]")]
        .map((r) => r.dataset.entry)
        .join(", "),
    );
    raf = requestAnimationFrame(tick);

    const show: Show = { end };
    if (import.meta.env.DEV)
      show.hold = (at) => {
        if (at === undefined) {
          held = undefined;
          t0 = performance.now() - t * 1000;
          last = performance.now();
          return;
        }
        /* Walk there, so that everything thrown has landed. */
        held = at;
        while (t < at - 1 / 50) {
          t += 1 / 50;
          draw(1 / 50, true);
        }
        t = at;
        draw(1 / 100);
      };
    return show;
  } catch (e) {
    if (import.meta.env.DEV) console.error(e);
    end();
    return;
  }
}

/** Take the page's photograph and build the stage behind it. */
function hang(rig: Rig, k: Kit): Stage {
  const [w, h] = [innerWidth, innerHeight];
  const dpr = fitting(w, h);
  const sig = document.querySelector<SVGSVGElement>("svg.sig")!;
  const shot = (named: boolean): HTMLCanvasElement => {
    if (!named) sig.setAttribute("data-capture", "skip");
    let page: ReturnType<typeof readPage>;
    try {
      page = readPage();
    } finally {
      if (!named) sig.removeAttribute("data-capture");
    }
    const { canvas, ctx } = pageCanvas(w * dpr, h * dpr)!;
    paintPage(ctx, page, { x: scrollX, y: scrollY, scale: dpr });
    return canvas;
  };
  const r = sig.getBoundingClientRect();
  const em = r.height / 1000;
  const css = getComputedStyle(document.documentElement);
  /* Where the name goes, if that is in the window. If the reader is further
     down the page it is signed across the middle, and dries as it gets light. */
  const seen = r.top > -4 && r.bottom < h;
  const size = Math.min(w * 0.62, 520);
  const box: [number, number, number, number] = seen
    ? [r.left + BOX.x * em, r.top + (BOX.y + 756) * em, BOX.w * em, BOX.h * em]
    : [(w - size) / 2, h * 0.4, size, (size * BOX.h) / BOX.w];
  const back = readPage().background;
  const paper = colour(back);
  const acts = [
    ...document.querySelectorAll<HTMLElement>("li[data-entry][data-acts]"),
  ];
  const rows = acts.length
    ? acts
    : [...document.querySelectorAll<HTMLElement>("li[data-entry]")];
  return new Stage(rig, w, h, dpr, k, {
    page: shot(true),
    bare: shot(false),
    name: pen(sig),
    sig: [box[0] / w, box[1] / h, box[2] / w, box[3] / h],
    seen,
    paper,
    lime: colour(getComputedStyle(sig).color),
    dark: paper[1] < 0.2,
    names: rows.map((el) => el.dataset.entry ?? ""),
    fonts: {
      paper: getComputedStyle(document.body).fontFamily,
      machine: css.getPropertyValue("--font-ioskeley") || "monospace",
    },
    space: pageColorSpace(),
  });
}

/** Whoever is on the lamp when the reader is not. */
function follow(t: number, narrow: boolean): [number, number] {
  const x = (at: number): number => at * (narrow ? 0.6 : 1);
  if (t < CUE.sit + 0.3) {
    /* It goes to meet the cat, and walks it on. */
    return [-0.85 * (1 - ramp(CUE.cat, CUE.sit - 0.4, t)), -0.32];
  }
  if (t < CUE.paper) return [x(Math.sin((t - CUE.sit) * 2.2) * 0.55), -0.2];
  if (t < CUE.eye) return [x(0.7 * Math.sin((t - CUE.paper) * 1.6)), 0.05];
  if (t < CUE.quilt) return [0, -0.28];
  if (t < CUE.bow - 0.4)
    return [x(0.35 * Math.sin((t - CUE.quilt) * 1.1)), -0.3];
  return [0, -0.3];
}
