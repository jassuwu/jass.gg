/**
 * THE WINDOW AT THE END OF THE PAGE. Every portfolio shows its owner's clock;
 * a friend notices yours. This is that idea with the glass put in: a hole in
 * the page, and through it the reader's own sky, right now, worked out from
 * their clock and time zone and nothing else.
 *
 * At rest it is a picture that is slightly alive. What it does when touched:
 *
 *   click     the window opens. You are at the sill, the sky is the whole
 *             screen, and one day goes round, slow at dawn and dusk, and
 *             brings you home to this minute.
 *   drag      you have hold of the clock, in the small window or the open
 *             one. Let go and it swings back to now.
 *   any out   Escape, a click, a scroll, a hidden tab. The page is live again
 *             on the same event.
 *
 * It costs nothing until it is near the screen: Window.astro only imports
 * this file then. Off screen it stops, and after a while hands its GPU
 * context back. Reduced motion gets one still frame, and a still sky.
 *
 * Seams, all sessionStorage, for whoever checks the work at a civilised hour:
 *   friend:pretend-hour   0–23, the one the murmur already had
 *   friend:pretend-now    an instant, "2026-12-24T05:00+05:30"
 *   friend:pretend-zone   an IANA zone, "Australia/Sydney"
 */
import { easyOut, free, isOccupied, occupy } from "../friend";
import { build } from "./gl";
import type { Machine } from "./gl";
import { clamp, compose, facing, homeOf, mix, smooth, weatherAt } from "./look";
import type { Moment } from "./look";
import { altOf, offsetAt, placeOf, skyAt, unit } from "./sky";
import type { Sky, Vec } from "./sky";

/** The opening, css px. Window.astro reserves exactly this much page. */
const W = 150;
const H = 104;
const HOUR = 3.6e6;
const DAY = 24 * HOUR;
/** How long the day takes to go round. */
const FILM = 25000;
const OPEN = 1150;
const SHUT = 420;
/** Drag this far in the small window for a whole day. */
const REACH = 480;
/** How far the clouds get in a day of film, in seconds of ordinary drift. */
const RUSH = 900;

const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const darkness = matchMedia("(prefers-color-scheme: dark)");

const ease = (t: number): number =>
  t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
const out = (t: number): number => 1 - (1 - t) ** 3;

/* ---- the reader's clock ---- */

const seam = (key: string): string | undefined => {
  try {
    return sessionStorage.getItem(`friend:pretend-${key}`) ?? undefined;
  } catch {
    return undefined;
  }
};

function clock(): { now: () => number; zone?: string; named?: string } {
  const pretend = seam("zone");
  let zone = pretend;
  try {
    if (pretend) offsetAt(0, pretend);
  } catch {
    zone = undefined;
  }
  const instant = Date.parse(seam("now") ?? "");
  const hour = seam("hour");
  let shift = 0;
  if (!Number.isNaN(instant)) shift = instant - Date.now();
  else if (hour && /^\d{1,2}$/.test(hour) && Number(hour) <= 23) {
    const t = Date.now();
    const local = t + offsetAt(t, zone) * 60000;
    shift = Number(hour) * HOUR - (((local % DAY) + DAY) % DAY);
  }
  return {
    now: () => Date.now() + shift,
    zone,
    named: pretend ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

/** The text alternative, and it is only facts. AGENT DRAFT — jass rewrites the
 * words around the numbers, if they like. */
function describe(sky: Sky): string {
  const deg = (v: Vec): string => {
    const a = Math.round(altOf(v));
    return a < 0 ? `${-a}° below the horizon` : `${a}° up`;
  };
  return `window. sun ${deg(sky.sun)}, moon ${deg(sky.moon)}, ${Math.round(sky.lit * 100)}% lit`;
}

/* ---- what falls and what flies ---- */

/** Peak day of the year, days either side, meteors an hour, radiant. */
const SHOWERS = [
  [3, 2, 110, 230, 49],
  [112, 3, 18, 271, 34],
  [126, 6, 50, 338, -1],
  [211, 8, 25, 340, -16],
  [224, 6, 100, 48, 58],
  [294, 6, 20, 95, 16],
  [321, 4, 15, 152, 22],
  [348, 5, 150, 112, 33],
  [357, 2, 10, 217, 76],
] as const;

interface Crossing {
  from: Vec;
  to: Vec;
  t0: number;
  span: number;
  power: number;
}
const slide = (a: Vec, b: Vec, t: number): Vec =>
  unit([mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)]);
/** A direction near where the window faces, by azimuth offset and altitude. */
const near = (face: number, az: number, alt: number): Vec => {
  const [a, b] = [((face + az) * Math.PI) / 180, (alt * Math.PI) / 180];
  return [Math.sin(a) * Math.cos(b), Math.sin(b), -Math.cos(a) * Math.cos(b)];
};

function meteor(face: number, sky: Sky, ms: number, wide: number): Crossing {
  const day = (ms - Date.UTC(new Date(ms).getUTCFullYear(), 0, 1)) / DAY + 1;
  const from = near(
    face,
    (Math.random() - 0.5) * wide,
    22 + Math.random() * 26,
  );
  /* From a shower's radiant if one is running and up, else from anywhere. */
  let away: Vec = unit([Math.random() - 0.5, 0.9, Math.random() - 0.5]);
  for (const [peak, width, rate, ra, de] of SHOWERS) {
    if (Math.random() > (rate / 160) * Math.exp(-(((day - peak) / width) ** 2)))
      continue;
    const [r, d] = [(ra * Math.PI) / 180, (de * Math.PI) / 180];
    const e = [
      Math.cos(r) * Math.cos(d),
      Math.sin(r) * Math.cos(d),
      Math.sin(d),
    ];
    const t = sky.turn;
    const v = [0, 1, 2].map(
      (i) => t[i] * e[0] + t[i + 3] * e[1] + t[i + 6] * e[2],
    ) as Vec;
    if (v[1] > 0) away = v;
  }
  const L = 0.12 + Math.random() * 0.2;
  const to = unit([
    from[0] - away[0] * L,
    from[1] - away[1] * L,
    from[2] - away[2] * L,
  ]);
  return {
    from,
    to,
    t0: 0,
    span: 420 + Math.random() * 500,
    power: 0.5 + Math.random() ** 2,
  };
}

/* ---- the window ---- */

const STYLE = `
[data-window] {
  canvas { pointer-events: none }
  button {
    position: absolute; inset: 0; appearance: none; border: 0; background: none;
    cursor: pointer; -webkit-tap-highlight-color: transparent;
    /* Sideways is the clock's, up and down is still the page's. */
    touch-action: pan-y;
  }
  /* The page's ring, clear of the glass. */
  button:focus-visible { outline-offset: 7px }
  time {
    position: fixed; left: max(1.5rem, calc(50vw - 312px)); bottom: 1.5rem; z-index: 61;
    color: white; opacity: 0; pointer-events: none; forced-color-adjust: none;
  }
  &[data-open] canvas { pointer-events: auto; cursor: grab; touch-action: pan-y }
  &[data-open] canvas:active { cursor: grabbing }
}`;

export function hang(box: HTMLElement): void {
  const time = clock();
  const place = placeOf(time.named, time.now());
  const localHour = (ms: number): number =>
    (((ms / HOUR + offsetAt(ms, time.zone) / 60) % 24) + 24) % 24;

  /* The handle is a real button over the glass; the picture itself takes no
     pointer, because the light it throws lies across the footer's words and
     those have to stay selectable. */
  const style = document.createElement("style");
  style.textContent = STYLE;
  document.head.append(style);
  const handle = document.createElement("button");
  handle.type = "button";
  handle.setAttribute("aria-label", describe(skyAt(time.now(), place)));
  handle.setAttribute("aria-expanded", "false");
  /* A press before there is glass would open nothing, so there is no button
     until there is. */
  handle.hidden = true;
  box.append(handle);
  const readout = document.createElement("time");
  readout.hidden = true;
  box.append(readout);

  let canvas: HTMLCanvasElement | undefined;
  let machine: Machine | undefined;
  let broken = false;

  let seen = false;
  let frame = 0;
  let nap = 0;
  let last = 0;
  let stirred = performance.now();

  /* The clock's hand. `offset` is how far from now the picture is; `loop`
     bends the last hours of the film so the day closes on itself. */
  let offset = 0;
  let loop = 0;
  let hand: "home" | "film" | "held" | "loose" | "back" = "home";
  let handAt = 0;
  let handFrom = 0;
  let speed = 0;
  let film: number[] = [];
  let rushed = 0;

  /* The opening. */
  let open = 0;
  let openFrom = 0;
  let openAt = 0;
  let going: "rest" | "opening" | "open" | "shutting" = "rest";
  let release: (() => void) | undefined;
  let outs: (() => void) | undefined;
  let coarse = 1;
  let quality = 1;
  const pace: number[] = [];

  const eye: [number, number] = [0, 0];
  const gaze: [number, number] = [0, 0];
  let fall: Crossing | undefined;
  let plane: Crossing | undefined;
  let nextFall = performance.now() + 6000 + Math.random() * 20000;
  let nextPlane = performance.now() + 15000 + Math.random() * 60000;
  let said = 0;

  /* ---- time ---- */

  const skyOff = (off: number, bend: number): Sky => {
    const base = time.now();
    return skyAt(
      base + off * (1 - bend),
      place,
      /* A sidereal day is four minutes short of a real one. Taking that back
         as the loop closes is what lands the sun where it started. */
      base + off * (1 - bend * 0.0027304),
    );
  };
  /** The film lingers where the light is changing, and gets on with it in the
   * small hours, when the only thing moving is the moon. */
  const cut = (): number[] => {
    const table = [0];
    for (let i = 0; i < 144; i++) {
      const alt = altOf(skyOff((i / 144) * DAY, 0).sun);
      const w =
        mix(1, 0.62, smooth(-22, -34, alt)) +
        4.6 * Math.exp(-(((alt + 3) / 6.5) ** 2)) +
        1.6 * Math.exp(-(((alt + 14) / 6) ** 2));
      table.push(table[i] + w);
    }
    return table.map((v) => v / table[144]);
  };
  const reel = (e: number): number => {
    let i = 1;
    while (i < 144 && film[i] < e) i++;
    return (i - 1 + (e - film[i - 1]) / (film[i] - film[i - 1])) / 144;
  };

  const windHome = (t: number): void => {
    if (!offset) {
      hand = "home";
      return;
    }
    hand = "back";
    handAt = t;
    handFrom = offset;
  };

  const turnHand = (t: number, dt: number): void => {
    if (hand !== "film") loop *= Math.exp(-dt / 180);
    if (hand === "film") {
      const e = (t - handAt) / FILM;
      if (e >= 1) {
        /* Home, exactly. Only the clouds have moved on, so they keep it. */
        rushed += RUSH;
        offset = loop = 0;
        hand = "home";
        if (going === "open") shut();
        return;
      }
      /* Ease away from the present and back into it. */
      const g = mix(e, ease(e), 0.35);
      offset = reel(clamp(g)) * DAY;
      loop = smooth(0.5, 1, offset / DAY);
    } else if (hand === "loose") {
      offset += speed * dt;
      speed *= Math.exp(-dt / 320);
      if (t - handAt > 1500) windHome(t);
    } else if (hand === "back") {
      const span = clamp(600 + (Math.abs(handFrom) / DAY) * 1500, 600, 2600);
      const e = clamp((t - handAt) / span);
      offset = handFrom * (1 - ease(e));
      if (e >= 1) {
        offset = 0;
        hand = "home";
        handAt = t;
      }
    } else if (hand === "home" && going === "open" && t - handAt > 1600) {
      shut();
    }
  };

  /* ---- where the hole is ---- */

  const viewport = (): [number, number] => [innerWidth, innerHeight];
  /** Setting a canvas's size wipes it, even to the size it already was. */
  const resize = (w: number, h: number): void => {
    if (!canvas) return;
    if (canvas.width !== Math.round(w)) canvas.width = Math.round(w);
    if (canvas.height !== Math.round(h)) canvas.height = Math.round(h);
  };

  /** At rest the canvas covers the window and the ground its light reaches. */
  const settle = (): void => {
    if (!canvas) return;
    const b = box.getBoundingClientRect();
    const page = document.documentElement.clientWidth;
    const left = Math.min(56, Math.floor(b.left));
    const width = Math.min(470, Math.floor(page - b.left)) + left;
    const foot = box.closest("footer")?.getBoundingClientRect();
    const height = Math.ceil((foot?.bottom ?? b.bottom) - b.top) + 8 + 34;
    const dpr = Math.min(3, devicePixelRatio || 1);
    Object.assign(canvas.style, {
      position: "absolute",
      left: `${-left}px`,
      top: "-8px",
      width: `${width}px`,
      height: `${height}px`,
      zIndex: "",
      /* On paper the light is a stain. Multiplied, it darkens the words along
         with the page and they stay as readable as they were; laid over, it
         would fade them. */
      mixBlendMode: darkness.matches ? "" : "multiply",
    });
    resize(width * dpr, height * dpr);
    machine?.size(Math.round(W * dpr), Math.round(H * dpr), 1);
    canvas.dataset.left = String(left);
    canvas.dataset.dpr = String(dpr);
  };

  const spread = (): void => {
    if (!canvas) return;
    const [w, h] = viewport();
    const budget = matchMedia("(pointer: coarse)").matches ? 1.5e6 : 3.2e6;
    const dpr =
      Math.min(devicePixelRatio || 1, Math.sqrt(budget / (w * h))) * quality;
    Object.assign(canvas.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: `${w}px`,
      height: `${h}px`,
      zIndex: "60",
      mixBlendMode: "",
    });
    resize(w * dpr, h * dpr);
    canvas.dataset.left = "0";
    canvas.dataset.dpr = String(dpr);
    machine?.size(canvas.width, canvas.height, coarse);
  };

  /* ---- one frame ---- */

  const paint = (t: number): void => {
    if (!machine || !canvas) return;
    const dpr = Number(canvas.dataset.dpr);
    const base = time.now();
    const sky = skyOff(offset, loop);
    const ms = base + offset;
    const settled = base + offset * (1 - loop);
    const face = facing(
      (o) => skyOff(o, loop),
      offset,
      offset * (1 - loop),
      place,
    );

    let rect: Moment["rect"];
    let scale = 1;
    if (going === "rest") {
      rect = [
        Number(canvas.dataset.left) * dpr,
        canvas.height - (8 + H) * dpr,
        W * dpr,
        H * dpr,
      ];
    } else {
      /* Walking up to it: the hole grows and the sky does not come closer,
         there is just more of it. */
      const [vw, vh] = viewport();
      const b = box.getBoundingClientRect();
      scale = 1 + 2.4 * open;
      const m = 4.6 * scale + 1;
      const [w1, h1] = [vw + 2 * m, vh + 2 * m];
      const w = W * (w1 / W) ** open;
      const k = (w - W) / (w1 - W);
      const h = mix(H, h1, k);
      const x = mix(b.left, -m, k);
      const y = mix(b.top, -m, k);
      rect = [x * dpr, canvas.height - (y + h) * dpr, w * dpr, h * dpr];
    }

    const still = reduced.matches;
    const moment: Moment = {
      ms,
      sky,
      place,
      hour: localHour(ms),
      face,
      home,
      weather: weatherAt(settled, place, altOf(sky.sun)),
      drift: ((base / 1000) % 40000) + rushed + (offset / DAY) * RUSH,
      time: (t / 1000) % 1000,
      rect,
      canvas: [canvas.width / dpr, canvas.height / dpr],
      picture:
        going === "rest"
          ? [Math.round(W * dpr), Math.round(H * dpr)]
          : [canvas.width, canvas.height],
      dpr,
      open,
      scale,
      dark: darkness.matches,
      eye: gaze,
      steps: going === "rest" ? 44 : 40,
      still,
    };

    /* Something crosses now and then. */
    if (!still) {
      const dusk = altOf(sky.sun);
      const filming = hand === "film";
      if (!fall && t > nextFall && dusk < -12) {
        fall = meteor(face, sky, ms, going === "rest" ? 50 : 90);
        fall.t0 = t;
      }
      if (fall) {
        const e = (t - fall.t0) / fall.span;
        if (e >= 1) {
          fall = undefined;
          nextFall = t + (filming ? 700 : 22000) * (0.4 + 1.6 * Math.random());
        } else
          moment.meteor = {
            a: slide(fall.from, fall.to, Math.max(0, e - 0.45)),
            b: slide(fall.from, fall.to, e),
            k: fall.power * Math.sin(Math.PI * e) * (1 - open * 0.2),
          };
      }
      if (!plane && t > nextPlane && !filming) {
        const s = Math.random() < 0.5 ? 1 : -1;
        plane = {
          from: near(face, -64 * s, 16 + Math.random() * 12),
          to: near(face, 64 * s, 22 + Math.random() * 14),
          t0: t,
          span: 62000,
          power: 1,
        };
      }
      if (plane) {
        const e = (t - plane.t0) / plane.span;
        const beat = (t / 1000) % 1.3;
        if (e >= 1 || filming) {
          plane = undefined;
          nextPlane = t + 60000 + Math.random() * 120000;
        } else
          moment.jet = {
            at: slide(plane.from, plane.to, e),
            tail: slide(plane.from, plane.to, Math.max(0, e - 0.11)),
            flash:
              smooth(-2, -7, dusk) *
              (beat < 0.07 || (beat > 0.16 && beat < 0.22) ? 1.3 : 0.24),
            red: beat < 0.1 || (beat > 0.14 && beat < 0.24) ? 0 : 1,
            trail: 0.5 * smooth(-7, -2, dusk),
          };
      }
    }

    machine.draw(compose(moment));

    if (going === "rest") {
      const minute = Math.floor(ms / 60000);
      if (minute !== said) {
        said = minute;
        handle.setAttribute("aria-label", describe(sky));
      }
    } else {
      const h = moment.hour;
      const text = `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor((h % 1) * 60)).padStart(2, "0")}`;
      if (readout.textContent !== text) readout.textContent = text;
      readout.style.opacity = String(smooth(0.8, 1, open) * 0.8);
    }
  };

  /* ---- the loop ---- */

  const busy = (): boolean =>
    going !== "rest" || (hand !== "home" && !reduced.matches);

  const tick = (t: number): void => {
    frame = 0;
    if (!machine || (!seen && going === "rest") || document.hidden) return;
    const dt = Math.min(64, t - last || 16);
    if (going !== "rest" && last) measure(t - last);
    last = t;

    if (going === "opening" || going === "shutting") {
      const to = going === "opening" ? 1 : 0;
      const span = to ? OPEN : SHUT;
      const e = clamp((t - openAt) / span);
      open = mix(openFrom, to, to ? ease(e) : out(e));
      if (e >= 1) {
        open = to;
        if (to) {
          going = "open";
          handAt = t;
          if (hand === "home" && !reduced.matches) roll(t + 500);
        } else put();
      }
    }
    turnHand(t, dt);
    const k = 1 - Math.exp(-dt / 110);
    gaze[0] += (eye[0] - gaze[0]) * k;
    gaze[1] += (eye[1] - gaze[1]) * k;
    paint(t);
    next();
  };

  /** Sixty frames while something is being handled, a slow twenty while there
   * is someone here to see a star twinkle, one every few seconds after that. */
  const next = (): void => {
    if (frame || nap) return;
    if (reduced.matches) return;
    /* The glass goes in a little before it is reached, but nobody is watching
       stars twinkle below the fold. The scroll that brings it up wakes it. */
    if (going === "rest" && box.getBoundingClientRect().top > innerHeight)
      return;
    const watching =
      Math.abs(eye[0] - gaze[0]) + Math.abs(eye[1] - gaze[1]) > 0.004;
    /* A scene is on and it is not this one. It gets the machine to itself:
       four skies a second is a clock on the wall, and it covers most of them. */
    const aside = going === "rest" && isOccupied();
    if (!aside && (busy() || watching || fall)) {
      frame = requestAnimationFrame(tick);
      return;
    }
    const idle = performance.now() - stirred > 45000;
    nap = window.setTimeout(
      () => {
        nap = 0;
        frame = requestAnimationFrame(tick);
      },
      aside ? 250 : idle ? 4000 : 50,
    );
  };
  const wake = (): void => {
    stirred = performance.now();
    window.clearTimeout(nap);
    nap = 0;
    next();
  };
  const redraw = (): void => {
    if (!machine || !seen || frame) return;
    frame = requestAnimationFrame(tick);
  };

  /** Full screen has to keep up on whatever it lands on. Clouds get coarser
   * first, then everything does. */
  const measure = (ms: number): void => {
    if (going !== "open") return;
    pace.push(ms);
    if (pace.length < 24) return;
    const mid = pace.sort((a, b) => a - b)[12];
    pace.length = 0;
    if (mid < 19) return;
    /* A battery being saved is thirty frames a second whatever is drawn, so
       it costs the clouds their edges and not the window its. */
    if (coarse < 5) coarse++;
    else if (mid > 40 && quality > 0.5) quality *= 0.8;
    else return;
    spread();
  };

  /* ---- opening and shutting ---- */

  const roll = (t: number): void => {
    film = cut();
    hand = "film";
    handAt = t;
  };

  const lift = (): void => {
    if (!machine || going !== "rest") return;
    release = occupy();
    going = "opening";
    openFrom = 0;
    openAt = performance.now();
    scrollAt = scrollY;
    coarse = Math.max(3, coarse);
    pace.length = 0;
    eye[0] = eye[1] = 0;
    readout.hidden = false;
    box.setAttribute("data-open", "");
    handle.setAttribute("aria-expanded", "true");
    if (reduced.matches) {
      going = "open";
      open = 1;
      handAt = Infinity;
    }
    spread();
    /* Escape, Tab, printing, and whatever the friend adds next. Every press
       is claimed, because a press here may be a hand on the clock: `unhand`
       decides whether it was a tap, and a tap is the way out. */
    outs = easyOut(shut, () => true);
    addEventListener("pointerdown", grab, true);
    addEventListener("keydown", key, true);
    addEventListener("wheel", shut, { passive: true });
    addEventListener("scroll", scrolled, { passive: true });
    window.clearTimeout(nap);
    nap = 0;
    if (!frame) frame = requestAnimationFrame(tick);
  };

  /** The page is live from this moment; the picture catches up. */
  const letGo = (): void => {
    outs?.();
    release?.();
    outs = release = undefined;
    readout.hidden = true;
    box.removeAttribute("data-open");
    handle.setAttribute("aria-expanded", "false");
    removeEventListener("pointerdown", grab, true);
    removeEventListener("keydown", key, true);
    removeEventListener("wheel", shut);
    removeEventListener("scroll", scrolled);
    end();
  };
  const shut = (): void => {
    if (going === "rest" || going === "shutting") return;
    letGo();
    if (reduced.matches) {
      put();
      paint(performance.now());
      return;
    }
    going = "shutting";
    openFrom = open;
    openAt = performance.now();
    if (offset) windHome(openAt);
  };
  /** Back in the wall. */
  const put = (): void => {
    going = "rest";
    open = 0;
    offset = loop = speed = 0;
    hand = "home";
    settle();
  };
  /** For exits that cannot wait for a picture: a scroll, a hidden tab. */
  const drop = (): void => {
    if (going === "rest") return;
    if (going !== "shutting") letGo();
    put();
    if (machine && !document.hidden) paint(performance.now());
    next();
  };

  /* A page still gliding from the flick that brought the reader here must not
     count as them leaving. */
  let scrollAt = 0;
  const scrolled = (): void => {
    if (Math.abs(scrollY - scrollAt) > 6) drop();
  };

  /* ---- the hand on the clock ---- */

  let grip = -1;
  let gripX = 0;
  let gripOff = 0;
  let moved = false;
  let swallow = 0;
  let lastX = 0;
  let lastT = 0;

  const reach = (): number =>
    DAY / (going === "rest" ? REACH : Math.max(420, innerWidth));

  function grab(e: PointerEvent): void {
    if (!e.isPrimary || e.button || !machine) return;
    if (going === "shutting" || !(going !== "rest" || free(e))) return;
    grip = e.pointerId;
    gripX = lastX = e.clientX;
    lastT = e.timeStamp;
    gripOff = offset;
    moved = false;
    addEventListener("pointermove", pull);
    addEventListener("pointerup", unhand);
    addEventListener("pointercancel", end);
    if (going !== "rest") e.preventDefault();
  }
  function pull(e: PointerEvent): void {
    if (e.pointerId !== grip) return;
    const dx = e.clientX - gripX;
    if (!moved && Math.abs(dx) < 6) return;
    if (reduced.matches) return;
    if (!moved) {
      moved = true;
      gripX = e.clientX;
      gripOff = offset;
      return;
    }
    hand = "held";
    offset = gripOff + (e.clientX - gripX) * reach();
    const gap = Math.max(1, e.timeStamp - lastT);
    speed = mix(speed, ((e.clientX - lastX) * reach()) / gap, 0.4);
    lastX = e.clientX;
    lastT = e.timeStamp;
    wake();
  }
  function unhand(e: PointerEvent): void {
    if (e.pointerId !== grip) return;
    const was = moved;
    if (was && e.timeStamp - lastT > 90) speed = 0;
    end();
    if (was) {
      swallow = e.timeStamp;
      return;
    }
    if (going === "open" || going === "opening") {
      /* A tap anywhere is the way out, and it is only that. The page is live
         again before the click it turns into arrives, so that click is caught
         here or it would land on whatever link was underneath. */
      addEventListener("click", eat, { capture: true, once: true });
      window.setTimeout(() => removeEventListener("click", eat, true), 500);
      shut();
    }
  }
  function eat(e: Event): void {
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  function end(): void {
    if (grip < 0) return;
    grip = -1;
    removeEventListener("pointermove", pull);
    removeEventListener("pointerup", unhand);
    removeEventListener("pointercancel", end);
    if (hand === "held") {
      hand = "loose";
      handAt = performance.now();
      wake();
    }
  }
  function key(e: KeyboardEvent): void {
    if (e.key === "Escape" && offset) windHome(performance.now());
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step || reduced.matches || !machine) return;
    e.preventDefault();
    hand = "loose";
    speed = 0;
    handAt = performance.now();
    offset += step * (e.shiftKey ? HOUR : HOUR / 6);
    wake();
  }

  handle.addEventListener("pointerdown", (e) => {
    if (going === "rest") grab(e);
  });
  handle.addEventListener("keydown", (e) => {
    if (going === "rest") key(e);
  });
  /* A mouse leaves no focus behind, or the space bar would press this again
     instead of moving the page. */
  handle.addEventListener("mousedown", (e) => e.preventDefault());
  handle.addEventListener("click", (e) => {
    if (e.detail) handle.blur();
    /* Enter opens it and Enter shuts it. While it is up the stage is ours, so
       that has to be asked before whether the stage is free. */
    if (going !== "rest") {
      if (!e.detail) shut();
    } else if (e.timeStamp - swallow >= 400 && free(e)) lift();
  });

  /* Lean, and what is outside moves against the frame. */
  handle.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse" || reduced.matches || going !== "rest")
      return;
    const b = handle.getBoundingClientRect();
    eye[0] = clamp(((e.clientX - b.left) / b.width) * 2 - 1, -1, 1);
    eye[1] = clamp(1 - ((e.clientY - b.top) / b.height) * 2, -1, 1);
    wake();
  });
  handle.addEventListener("pointerleave", () => {
    eye[0] = eye[1] = 0;
    wake();
  });

  /* ---- coming and going ---- */

  /* 21:15 tonight, by the reader's clock. */
  const t0 = time.now();
  const home = homeOf(skyAt(t0 + (21.25 - localHour(t0)) * HOUR, place));

  /** No glass to be had here, ever. If nobody can see the gap, close it. */
  const wall = (): void => {
    broken = true;
    handle.remove();
    if (box.getBoundingClientRect().top > innerHeight) box.hidden = true;
  };

  let away = 0;
  let lost = 0;
  const strip = (): void => {
    machine?.dispose();
    machine = undefined;
    canvas?.remove();
    canvas = undefined;
  };
  const glaze = async (): Promise<void> => {
    if (canvas || broken) return;
    const c = document.createElement("canvas");
    c.setAttribute("aria-hidden", "true");
    c.style.opacity = "0";
    canvas = c;
    /* Its size first. Afterwards it waits for the card, and the page with it. */
    settle();
    const m = build(c);
    if (!m) {
      canvas = undefined;
      return wall();
    }
    box.prepend(c);
    c.addEventListener("webglcontextlost", () => {
      /* Taken from us, not handed back. Phones do this to a tab in the
         background. Leave the wall bare, then ask for another, twice at most
         while anyone is looking. After that there is no window, and no button
         that says there is. */
      if (canvas !== c) return;
      if (going !== "rest") {
        letGo();
        going = "rest";
        open = 0;
      }
      machine = undefined;
      c.remove();
      canvas = undefined;
      /* In a tab put away it is only routine, and there's no hurry. */
      if (document.hidden)
        document.addEventListener(
          "visibilitychange",
          () => seen && void glaze(),
          { once: true },
        );
      else if (lost++ < 2) window.setTimeout(() => seen && void glaze(), 900);
      else wall();
    });
    const ok = await m.ready;
    if (canvas !== c) return;
    if (!ok) {
      strip();
      return wall();
    }
    machine = m;
    handle.hidden = false;
    settle();
    paint(performance.now());
    c.style.opacity = "";
    if (!reduced.matches)
      c.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 900,
        easing: "ease-out",
      });
    void m.face.then(redraw);
    next();
  };

  /* Someone is already on their way down here or this file would not have been
     asked for, and shaders take a moment to build. Start now, so the glass is
     in before they arrive. If they never do, the 30 seconds below still run. */
  void glaze();
  new IntersectionObserver(
    ([e]) => {
      seen = e.isIntersecting;
      window.clearTimeout(away);
      if (seen) {
        void glaze();
        wake();
        if (reduced.matches) redraw();
      } else if (going === "rest") away = window.setTimeout(strip, 30000);
    },
    { rootMargin: "240px 0px" },
  ).observe(box);

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) drop();
    else {
      last = 0;
      if (seen) void glaze();
      redraw();
    }
  });
  addEventListener("scroll", () => seen && wake(), { passive: true });
  /* A phone's address bar sliding away is a resize too, and it is not a reason
     to lose the sky. Only a new width is a new page. */
  let wide = innerWidth;
  addEventListener("resize", () => {
    const turned = innerWidth !== wide;
    wide = innerWidth;
    if (turned) drop();
    if (going === "rest") settle();
    else spread();
    redraw();
  });
  darkness.addEventListener("change", () => {
    if (going === "rest") settle();
    redraw();
  });
  reduced.addEventListener("change", () => {
    drop();
    redraw();
  });
}
