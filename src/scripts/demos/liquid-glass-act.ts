/**
 * THE GLASS, IN SOMEONE'S HAND. liquid-glass.ts waits by the row; this is what
 * it wakes. The pointer becomes a piece of liquid glass over a live copy of the
 * page, and everything about being handed one of those is decided here: where
 * it can go, how it is put down, what is hidden for it to find.
 *
 * WHERE. The column of words, all of it, and a little margin. There is nothing
 * to refract beyond them. Cross the edge and the cursor is yours again on the
 * spot; the glass clings to where you left it for a third of a second in case
 * that was a wide swing and not a goodbye.
 *
 * WHAT FOR. Mostly for itself. But three of the package's own arrows are lying
 * under the page, painted on the copy and not on the page, so nothing shows
 * them except this glass (and, faintly, the light it throws). Hold it over one
 * and the arrow turns to glass and is swallowed, and there is more of you. All
 * three, and the row's name keeps the underline a hover draws. No words, no
 * score.
 *
 * A PHONE has no cursor to replace, so there it is a thing on the page: it
 * wanders along the words by itself until a finger picks it up by the tail.
 * Touching anything else ends it, the way it ends everything. A KEYBOARD gets
 * the same wanderer, and the arrow keys take hold of it.
 */
import { easyOut, occupy, scenery } from "../friend";
import {
  pageCanvas,
  paintPage,
  readPage,
  type PagePicture,
} from "../page-capture";
import { play } from "../sound";
import { ARROW, GlassBody } from "./liquid-glass-body";
import { createLens, type Lens, type Quality } from "./liquid-glass-gl";

const MARGIN = 56;
const GRACE_MS = 340;
/** The fade once it is over. */
const OUT_MS = 120;
/** Held still this long, it dries up and hands the cursor back. */
const IDLE_S = 10;
const TOUCH_IDLE_S = 9;
/** An arrow key held down, px a second: enough to stretch it. */
const KEY_SPEED = 620;
/** A find is a pause, not a graze. */
const HOLD_S = 0.22;
const REACH = 42;
const APART = 110;
const DISPERSION = 0.15;

/* ---- the sound of it ---- */

/* One soft drop, synthesised: a sine that bends up a fifth as it rings, which
   is what a bubble closing does, through a filter that shuts behind it. */
function drip(ctx: AudioContext, out: GainNode, pitch: number, t: number) {
  const osc = ctx.createOscillator();
  osc.frequency.setValueAtTime(pitch, t);
  osc.frequency.exponentialRampToValueAtTime(pitch * 1.5, t + 0.1);
  const lp = ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.Q.value = 5;
  lp.frequency.setValueAtTime(pitch * 4, t);
  lp.frequency.exponentialRampToValueAtTime(pitch, t + 0.16);
  const env = ctx.createGain();
  env.gain.setValueAtTime(0, t);
  env.gain.linearRampToValueAtTime(1, t + 0.005);
  env.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
  env.gain.linearRampToValueAtTime(0, t + 0.22);
  osc.connect(lp).connect(env).connect(out);
  osc.start(t);
  osc.stop(t + 0.22);
  osc.onended = () => env.disconnect();
}
const drips = (pitches: number[], level = 1): void =>
  play({
    tier: "whisper",
    level,
    synth: (ctx, out) =>
      pitches.forEach((p, i) => drip(ctx, out, p, ctx.currentTime + i * 0.13)),
  });

const ARRIVE = [660];
const LEAVE = [494];
const FOUND = [587, 740];
const WON = [880, 1175, 1480];

/* ---- what is hidden ---- */

interface Mark {
  /** Document coordinates of its middle. */
  x: number;
  y: number;
  turn: number;
  held: number;
}

/** Somewhere blank: no arrow under a word, so finding one is unmistakable. */
function deal(
  page: PagePicture,
  row: HTMLElement,
  x0: number,
  y0: number,
): Mark[] {
  const r = row.getBoundingClientRect();
  const main = (row.closest("main") ?? row).getBoundingClientRect();
  const line = row.querySelector("span")?.getBoundingClientRect();
  const left = Math.max(12, main.left + 8) + scrollX;
  const right = Math.min(innerWidth - 12, main.right - 8) + scrollX;
  const top = Math.max(24, r.top - 260) + scrollY;
  const foot = Math.min(innerHeight - 24, r.bottom + 260) + scrollY;
  /* The murmur may be there before it can be seen, and so before it is read. */
  const aside = [...row.querySelectorAll("[data-murmur]")].flatMap((el) =>
    [...el.getClientRects()].map((q) => ({
      x: q.left + scrollX,
      width: q.width,
      top: q.top + scrollY,
      bottom: q.bottom + scrollY,
    })),
  );
  const taken = [...page.words, ...aside];
  const blank: Mark[] = [];
  for (let y = top; y < foot; y += 17)
    for (let x = left; x < right; x += 23) {
      const clear = taken.every(
        (w) =>
          x + 15 < w.x ||
          x - 15 > w.x + w.width ||
          y + 13 < w.top ||
          y - 13 > w.bottom,
      );
      if (clear) blank.push({ x, y, turn: Math.random() * 1.2 - 0.6, held: 0 });
    }
  const from = (m: Mark, x: number, y: number): number =>
    Math.hypot(m.x - x, m.y - y);
  /* Nor under the spot where the glass appears (it hangs down and right of
     the hand): that one would be found by nobody. */
  const born = blank.filter(
    (b) => from(b, x0 + 34 + scrollX, y0 + 50 + scrollY) > APART,
  );
  if (born.length === 0) return [];
  /* The first lies just past the end of the row's own line, where the hand
     already is. It teaches; the other two are anywhere. */
  const sx = Math.min((line?.right ?? r.left) + 40 + scrollX, right);
  const sy = (r.top + r.bottom) / 2 + scrollY;
  const hand = [
    born.reduce((a, b) => (from(b, sx, sy) < from(a, sx, sy) ? b : a)),
  ];
  while (hand.length < 3) {
    const far = born.filter((b) =>
      hand.every((h) => from(b, h.x, h.y) > APART),
    );
    if (far.length === 0) break;
    hand.push(far[Math.floor(Math.random() * far.length)]);
  }
  return hand;
}

/* ---- the act ---- */

/** What it was asked for with, which is what will hold it. */
export type Hand = "mouse" | "finger" | "keys";

export interface Prepared {
  begin: (row: HTMLElement, x: number, y: number, hand: Hand) => boolean;
  /** Never begun: give the GPU its memory back. */
  discard: () => void;
}

const live = new Set<() => void>();
/** There is one of these at a time, so nobody should be making another. */
export const playing = (): boolean => live.size > 0;

/**
 * Compile, and draw one frame nobody sees, so that the first one anybody does
 * see is on time. The page keeps running meanwhile. Null if this browser
 * can't.
 */
export async function prepare(touch: boolean): Promise<Prepared | null> {
  const canvas = scenery(document.createElement("canvas"));
  canvas.dataset.capture = "skip";
  canvas.style.cssText +=
    ";position:fixed;left:0;top:0;pointer-events:none;z-index:2147483646";
  const quality: Quality = touch
    ? { spectrum: 6, bands: 8, rays: 72, dpr: 2 }
    : { spectrum: 10, bands: 10, rays: 112, dpr: 2 };
  const lens = await createLens(canvas, quality, {
    dark: false,
    ior: 1.42,
    spread: DISPERSION,
    fat: 0.72,
    belly: 0.4,
    lift: 26,
    throw: 46,
  });
  if (!lens) return null;
  const blank = pageCanvas(64, 64);
  if (blank) lens.page(blank.canvas);
  lens.size(64, 64);
  lens.draw(new GlassBody(32, 32), 0, 0, 0);
  await lens.settled();
  let used = false;
  return {
    begin: (row, x, y, hand) => {
      if (used || playing() || document.hidden || lens.lost()) return false;
      used = true;
      perform(row, canvas, lens, quality, x, y, hand);
      return true;
    },
    discard: () => {
      if (!used) lens.dispose();
      used = true;
    },
  };
}

function perform(
  row: HTMLElement,
  canvas: HTMLCanvasElement,
  lens: Lens,
  quality: Quality,
  x0: number,
  y0: number,
  hand: Hand,
): void {
  const touch = hand === "finger";
  const off = new AbortController();
  const on = { signal: off.signal, passive: true } as const;
  const main = row.closest("main") ?? row;
  const link = row.querySelector<HTMLAnchorElement>("a");

  let page = readPage();
  let marks = deal(page, row, x0, y0);
  /* After the reading, so a page that cannot be read leaves the stage free. */
  const release = occupy();
  const total = marks.length;
  const wide = innerWidth;

  /* The picture the glass looks at: the page, plus what is not on the page. */
  let picture = pageCanvas(1, 1);
  const lime = getComputedStyle(row).getPropertyValue("--color-accent-mark");
  const paint = (): void => {
    const s = Math.min(devicePixelRatio || 1, quality.dpr);
    const [w, h] = [Math.round(innerWidth * s), Math.round(innerHeight * s)];
    if (!picture || picture.canvas.width !== w || picture.canvas.height !== h)
      picture = pageCanvas(w, h);
    if (!picture) return;
    const { ctx } = picture;
    paintPage(ctx, page, { x: scrollX, y: scrollY, scale: s });
    for (const m of marks) {
      ctx.setTransform(s, 0, 0, s, (m.x - scrollX) * s, (m.y - scrollY) * s);
      ctx.rotate(m.turn);
      ctx.beginPath();
      for (const [ax, ay] of ARROW) ctx.lineTo(ax - 7.5, ay - 15);
      ctx.closePath();
      ctx.fillStyle = lime;
      ctx.fill();
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    lens.page(picture.canvas);
  };
  const size = (): void => {
    lens.size(innerWidth, innerHeight);
    canvas.style.width = `${innerWidth}px`;
    canvas.style.height = `${innerHeight}px`;
  };

  const sharpen = (to: number): void => {
    resigned = to > quality.dpr;
    quality.dpr = to;
    size();
    stale = true;
  };

  /* The cursor is what turned to glass, so it is not also still here. */
  const veil = document.createElement("style");
  veil.textContent = "*{cursor:none!important}";

  const body = new GlassBody(
    x0 + scrollX,
    y0 + scrollY,
    Math.floor(Math.random() * 1e9),
  );
  let px = x0;
  let py = y0;
  let moved = 0;
  let clock = 0;
  let stale = true;
  /* From the start, for as long as the friend's murmur takes to fade in. */
  let paintUntil = 0.45;
  let left = 0;
  let frame = 0;
  let last = 0;
  let peek = 0;
  let glances = 2;
  let flash = 0;
  /* It goes the colour of what it drinks, for a moment. With all three in it,
     it stays that way. Anything between is only a rainbow gone muddy. */
  let green = 0;
  let quiet = 0;
  let slow = 0;
  let pace = 1 / 60;
  let before = 0;
  let sharp = 0;
  let trial = 0;
  let resigned = false;
  let drying = false;
  let paper = false;

  const end = (): void => {
    if (!live.delete(end)) return;
    cancelAnimationFrame(frame);
    window.clearTimeout(left);
    off.abort();
    out();
    release();
    veil.remove();
    handle?.remove();
    if (link) {
      link.style.backgroundSize = "";
      if (!link.style.length) link.removeAttribute("style");
    }
    drips(LEAVE);
    /* The hand is free already. This is only the light going out. */
    const gone = (): void => {
      lens.dispose();
      canvas.remove();
    };
    if (document.hidden || paper) return gone();
    canvas.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: OUT_MS,
      easing: "ease-out",
      fill: "forwards",
    });
    /* By the clock. An animation only ends on a frame, and a busy card can be
       seconds from its next one. */
    window.setTimeout(gone, OUT_MS);
  };

  /* ---- a finger ---- */

  let handle: HTMLDivElement | undefined;
  let holding: number | undefined;
  if (touch) {
    /* The one part of the page that answers a touch with something other than
       "the end": the glass itself. */
    handle = scenery(document.createElement("div"), true);
    handle.dataset.capture = "skip";
    handle.style.cssText +=
      ";position:fixed;left:0;top:0;width:150px;height:190px;" +
      "touch-action:none;-webkit-user-select:none;user-select:none;" +
      "-webkit-touch-callout:none;z-index:2147483647";
    handle.addEventListener(
      "pointerdown",
      (e) => {
        holding = e.pointerId;
        handle?.setPointerCapture(e.pointerId);
      },
      on,
    );
    const drop = (e: PointerEvent): void => {
      if (e.pointerId === holding) holding = undefined;
      moved = clock;
    };
    handle.addEventListener("pointerup", drop, on);
    handle.addEventListener("pointercancel", drop, on);
    document.body.append(handle);
  }
  addEventListener("beforeprint", () => (paper = true), on);
  const out = easyOut(end, (e) => !!handle && e.target === handle);
  live.add(end);

  /* ---- a hand ---- */

  const inside = (x: number, y: number): boolean => {
    const r = main.getBoundingClientRect();
    return (
      x > r.left - MARGIN &&
      x < r.right + MARGIN &&
      y > r.top - MARGIN &&
      y < r.bottom + MARGIN
    );
  };
  const part = (): void => {
    /* A mouse lying forgotten beside the keyboard has nothing to leave. */
    if (left || hand !== "mouse") return;
    veil.remove();
    left = window.setTimeout(end, GRACE_MS);
  };
  const back = (): void => {
    if (!left) return;
    window.clearTimeout(left);
    left = 0;
    document.head.append(veil);
  };
  addEventListener(
    "pointermove",
    (e) => {
      if (touch) {
        if (e.pointerId !== holding) return;
        /* Held by the tail, so the glass is above the finger and not under
           it. */
        px = e.clientX - 44;
        py = e.clientY - 132;
        moved = clock;
        return;
      }
      if (!inside(e.clientX, e.clientY)) {
        part();
        return;
      }
      if (hand === "keys") {
        hand = "mouse";
        document.head.append(veil);
      }
      back();
      px = e.clientX;
      py = e.clientY;
      moved = clock;
    },
    on,
  );
  /* The root element, not the document: only Chromium tells the document. */
  document.documentElement.addEventListener(
    "mouseleave",
    () => {
      if (hand === "mouse") end();
    },
    on,
  );

  /* ---- a keyboard ---- */

  /* Which arrows are down. Focus stays on the row's handle, so Enter there,
     Tab and Escape go on meaning what they mean everywhere. */
  const keys = new Set<string>();
  let steered = false;
  const arrow = (e: KeyboardEvent): boolean =>
    hand === "keys" &&
    /^Arrow(Up|Down|Left|Right)$/.test(e.key) &&
    !(e.ctrlKey || e.metaKey || e.altKey);
  addEventListener(
    "keydown",
    (e) => {
      if (!arrow(e)) return;
      e.preventDefault();
      keys.add(e.key);
      steered = true;
    },
    { signal: off.signal },
  );
  addEventListener("keyup", (e) => keys.delete(e.key), on);
  addEventListener("blur", () => keys.clear(), on);
  const steer = (dt: number): void => {
    if (keys.size === 0) return;
    const way = (plus: string, minus: string): number =>
      Number(keys.has(plus)) - Number(keys.has(minus));
    const r = main.getBoundingClientRect();
    const go = KEY_SPEED * dt;
    const dx = way("ArrowRight", "ArrowLeft") * go;
    const dy = way("ArrowDown", "ArrowUp") * go;
    px = Math.min(Math.max(px + dx, r.left), Math.min(r.right, innerWidth) - 8);
    py = Math.min(Math.max(py + dy, 0), innerHeight - 24);
    moved = clock;
  };
  document.addEventListener(
    "visibilitychange",
    () => {
      if (document.hidden) end();
    },
    on,
  );
  addEventListener("pagehide", end, on);
  addEventListener(
    "resize",
    () => {
      /* A phone's address bar sliding away is not someone resizing. */
      if (innerWidth !== wide) end();
      else {
        size();
        stale = true;
      }
    },
    on,
  );
  addEventListener(
    "scroll",
    () => {
      stale = true;
      if (!inside(px, py)) part();
    },
    on,
  );
  canvas.addEventListener("webglcontextlost", end, on);
  /* A link under the glass still draws its underline when pointed at, and the
     copy has to draw it too: watch closely for as long as that takes. */
  const wake = (): void => {
    paintUntil = clock + 0.24;
  };
  document.addEventListener("pointerover", wake, on);
  document.addEventListener("pointerout", wake, on);
  matchMedia("(prefers-color-scheme: dark)").addEventListener(
    "change",
    wake,
    on,
  );

  /* What lights it. By night there is one lamp on this page, the window in the
     footer, so the light comes from there: it falls away from the window, long
     when the glass is far off and short when it is close, and it swings round
     as the glass is carried past. By day the sun is where it always was. */
  const DAY = [0.4, 0.5, -0.768] as const;
  const pane = document.querySelector<HTMLElement>("[data-window]");
  let sunX = 0;
  let sunY = 0;
  const shine = (dt: number): void => {
    if (!page.dark) {
      lens.look.sun = DAY;
      return;
    }
    const r = pane?.getBoundingClientRect();
    const [gx, gy] = body.middle;
    let dx = r?.width ? gx - scrollX - (r.left + r.width / 2) : DAY[0];
    let dy = r?.width ? gy - scrollY - (r.top + r.height / 2) : DAY[1];
    const far = Math.hypot(dx, dy) || 1;
    const slant = r?.width ? 0.3 + 0.32 * Math.min(1, far / 420) : 0.64;
    dx *= slant / far;
    dy *= slant / far;
    /* A lamp does not jump, even when the glass is flung across it. */
    const near = sunX || sunY ? 1 - Math.exp(-6 * dt) : 1;
    sunX += (dx - sunX) * near;
    sunY += (dy - sunY) * near;
    lens.look.pane =
      r?.width && r.top > 0 && r.bottom < innerHeight
        ? [r.left, r.top, r.width, r.height]
        : undefined;
    lens.look.sun = [
      sunX,
      sunY,
      -Math.sqrt(Math.max(0.2, 1 - sunX * sunX - sunY * sunY)),
    ];
  };

  /** Is the glass anywhere near a thing that moves on its own? */
  const lively = (): boolean => {
    const [gx, gy] = body.middle;
    return [...main.querySelectorAll("canvas,video")].some((el) => {
      const r = el.getBoundingClientRect();
      const x = gx - scrollX;
      const y = gy - scrollY;
      return (
        Math.hypot(
          Math.max(r.left - x, x - r.right, 0),
          Math.max(r.top - y, y - r.bottom, 0),
        ) < 170
      );
    });
  };

  /* ---- finding ---- */

  /** Nobody has hold of it. */
  const loose = (): boolean =>
    touch ? holding === undefined : hand === "keys" && !steered;

  const search = (dt: number): void => {
    /* Wandering by itself, it is only showing you where they are. */
    if (loose()) return;
    const [gx, gy] = body.middle;
    for (const m of marks) {
      const near =
        Math.hypot(gx - m.x, gy - m.y) < REACH ||
        Math.hypot(body.x[0] - m.x, body.y[0] - m.y) < REACH * 0.6;
      m.held = near && body.speed < 420 ? m.held + dt : 0;
    }
    const found = marks.find((m) => m.held > HOLD_S);
    if (!found) return;
    marks = marks.filter((m) => m !== found);
    body.gain(found.x, found.y, 17, 0.28);
    stale = true;
    quiet = clock + 0.5;
    if (marks.length > 0) {
      drips(FOUND.slice(total - marks.length - 1, total - marks.length));
      /* Down in one, and you can see it go. */
      flash = 0.8;
      body.knock(0.45, Math.random() * 6.28);
      return;
    }
    drips(WON);
    flash = 1;
    body.knock(0.5, Math.random() * 6.28);
    if (link) link.style.backgroundSize = "100% 2px";
    wake();
  };

  /** Where it goes when nobody is holding it. */
  const wander = (dt: number): void => {
    if (!loose()) return;
    const r = row.getBoundingClientRect();
    const t = clock - moved;
    const span = Math.min(innerWidth, r.width + 60) / 2;
    const ease = Math.min(1, t / 1.2);
    const wx = (r.left + r.right) / 2 - 40 + Math.sin(t * 1.15) * (span - 62);
    const wy = r.top - 46 + Math.sin(t * 0.62) * 62;
    const near = (1 - Math.exp(-7.7 * dt)) * ease;
    px += (wx - px) * near;
    py += (wy - py) * near;
  };

  const tick = (now: number): void => {
    frame = requestAnimationFrame(tick);
    const gap = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    /* The liquid may run slow on a slow machine. The clock may not. */
    const dt = Math.min(gap, 1 / 24);
    clock += Math.min(gap, 0.25);

    /* Falling behind, it loses sharpness before it loses frames. But a phone
       saving its battery draws thirty a second whatever it is asked to draw,
       so each cut is on trial: no faster for it, and it is taken back. */
    slow = slow * 0.94 + (gap > 1 / 45 ? 0.06 : 0);
    pace = pace * 0.88 + Math.min(gap, 0.1) * 0.12;
    if (trial && clock > trial) {
      trial = 0;
      if (pace > before * 0.9) lens.lull.first(() => sharpen(sharp));
      else slow = 0;
    } else if (!trial && slow > 0.6 && !resigned) {
      /* From what is really being drawn: half the laptops in the world are
         at 1.25 or 1.5, and a cut from 2 to 1.5 is no cut there. */
      sharp = Math.min(devicePixelRatio || 1, quality.dpr);
      if (sharp > 1) {
        before = pace;
        trial = clock + 0.8;
        lens.lull.first(() => sharpen(Math.max(1, sharp - 0.5)));
      }
    }

    wander(dt);
    steer(dt);
    if (
      holding === undefined &&
      clock - moved > (touch ? TOUCH_IDLE_S : IDLE_S)
    )
      drying = true;
    else if (drying) drying = false;
    body.size = drying ? 0.2 : 1;
    if (drying && body.grown < 0.24) {
      end();
      return;
    }

    body.step(dt, px + scrollX, py + scrollY);
    search(dt);
    for (const s of body.splashes.splice(0))
      if (clock > quiet && s.r > 5) {
        quiet = clock + 0.085;
        const pitch = 5200 / (s.r + 6);
        drips([s.kind === "in" ? pitch * 1.3 : pitch], 0.45);
      }

    let look = clock < paintUntil;
    if (clock > peek) {
      peek = clock + 1 / 15;
      look ||= lively();
    }
    /* The window can still be fading up when the glass is handed over, and it
       is mirrored in the glass from wherever on the page that is. */
    if (glances > 0 && clock > 3.2 - glances) {
      glances--;
      look ||= page.dark;
    }
    if (look) {
      page = readPage();
      lens.look.dark = page.dark;
      stale = true;
    }
    const drunk = flash > 0.3 || (total > 0 && marks.length === 0) ? 1 : 0;
    if (Math.abs(drunk - green) < 0.004) green = drunk;
    if (lens.lull.on) return;
    if (body.still && !stale && flash === 0 && green === drunk) return;
    if (stale) paint();
    stale = false;
    flash = Math.max(0, flash - dt / 1.6);
    lens.look.spread = DISPERSION + 0.34 * flash * flash;
    green += (drunk - green) * (1 - Math.exp(-(drunk > green ? 7 : 2.6) * dt));
    lens.look.lime = green;
    lens.look.marks = marks;
    shine(dt);
    lens.draw(body, scrollX, scrollY, clock);

    if (handle) {
      const [gx, gy] = body.middle;
      handle.style.transform = `translate(${gx - scrollX - 75}px,${gy - scrollY - 95}px)`;
    }
  };

  lens.look.dark = page.dark;
  size();
  if (hand === "mouse") document.head.append(veil);
  document.body.append(canvas);
  drips(ARRIVE);
  frame = requestAnimationFrame(tick);
}
