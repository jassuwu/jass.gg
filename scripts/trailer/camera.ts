/**
 * THE CAMERA. Runs on the production page behind `clock.js`. It holds the
 * clock, moves a hand that nobody sees, and after every frame puts together
 * what the browser would have: the page's own words, then every canvas and
 * every piece of overlay in the order they lie. The pixels go home raw.
 *
 * `roll()` returns at once and the take shoots itself; read `film.take` to see
 * how far it has got.
 */
import { paintPage, readPage, type PageWord } from "@/scripts/page-capture";

interface Film {
  real: {
    set: (cb: () => void, ms: number) => number;
    now: () => number;
  };
  hold(): void;
  step(ms: number, sound?: number): void;
  breathe(ms?: number): Promise<void>;
  now: number;
  heard: number;
  held: boolean;
  errors: string[];
  sounds: OfflineAudioContext[];
  take?: Take;
  roll?: (s: Shot) => void;
  settle?: (ms: number) => Promise<void>;
  hand?: typeof hand;
  warm?: typeof warm;
  handle?: typeof handle;
  still?: (name: string, o?: Paint) => Promise<unknown>;
}
const film = (window as unknown as { film: Film }).film;

export interface Paint {
  /** Leave the page's own words out: the act draws them, or hides them. */
  bare?: boolean;
  /** Words that lie over the canvases, by their element. */
  over?: string;
  /** Things that must not be in the picture. */
  skip?: string;
  /** Drawn last, by the shot itself. */
  extra?: (ctx: CanvasRenderingContext2D, scale: number) => void;
  /** See-through where the act is: for a take that another shot shows through. */
  clear?: boolean;
}

export interface Shot extends Paint {
  name: string;
  /** Seconds of film. */
  length: number;
  /** Seconds of the act that pass before the camera is on. */
  before?: number;
  /** How fast the act's clock runs, 1 is life. A function of film seconds. */
  speed?: number | ((t: number) => number);
  /** Things that happen once, at a second of the act. */
  cues?: [number, () => void][];
  /** What the hand does. Called before each frame with the act's own seconds. */
  play?: (t: number) => void;
  /** Real milliseconds given to the card and the workers between frames. */
  rest?: number;
  /** This act takes its time from its own recording, so the sound has to run
   * at the act's speed. What it says is then no use to the film. */
  led?: boolean;
  /** How many moments go into one frame, by the second of film: what is thrown
   * past a lens is smeared, and does not flicker. */
  blur?: (t: number) => number;
  /** Save the sound of it. Default true. */
  sound?: boolean;
  /** Every nth frame only, for a look. */
  every?: number;
}

interface Take {
  name: string;
  frame: number;
  of: number;
  done: boolean;
  error?: string;
  hand: [number, number, number][];
  ms: number;
}

/* ---- the hand ---- */

let inside: Element[] = [];
const at = { x: -10, y: -10, down: 0 };
const chain = (el: Element | null): Element[] => {
  const out: Element[] = [];
  for (let e = el; e; e = e.parentElement) out.push(e);
  return out;
};
const send = (
  el: EventTarget,
  type: string,
  more: PointerEventInit & { detail?: number } = {},
): boolean => {
  const init: PointerEventInit = {
    clientX: at.x,
    clientY: at.y,
    screenX: at.x,
    screenY: at.y,
    pointerId: 1,
    pointerType: "mouse",
    isPrimary: true,
    bubbles: !/enter|leave/.test(type),
    cancelable: true,
    composed: true,
    button: more.button ?? (type === "pointermove" ? -1 : 0),
    buttons: at.down,
    pressure: at.down ? 0.5 : 0,
    view: window,
    ...more,
  };
  const mouse = /^mouse|^click/.test(type);
  return el.dispatchEvent(
    mouse ? new MouseEvent(type, init) : new PointerEvent(type, init),
  );
};
const under = (): Element =>
  document.elementFromPoint(at.x, at.y) ?? document.documentElement;
export const hand = {
  at,
  move(x: number, y: number): void {
    const [dx, dy] = [x - at.x, y - at.y];
    at.x = x;
    at.y = y;
    const el = under();
    const now = chain(el);
    for (const e of inside)
      if (!now.includes(e)) {
        send(e, "pointerleave");
        send(e, "mouseleave");
      }
    for (const e of [...now].reverse())
      if (!inside.includes(e)) {
        send(e, "pointerenter");
        send(e, "mouseenter");
      }
    if (inside[0] !== el) {
      if (inside[0]?.isConnected) send(inside[0], "pointerout");
      send(el, "pointerover");
    }
    inside = now;
    if (dx || dy) {
      send(el, "pointermove", { movementX: dx, movementY: dy });
      send(el, "mousemove", { movementX: dx, movementY: dy });
    }
  },
  down(): void {
    at.down = 1;
    send(under(), "pointerdown", { detail: 1 });
    send(under(), "mousedown", { detail: 1 });
  },
  up(): void {
    at.down = 0;
    const el = under();
    send(el, "pointerup", { detail: 1 });
    send(el, "mouseup", { detail: 1 });
  },
  click(el: Element = under()): void {
    at.down = 1;
    send(el, "pointerdown", { detail: 1 });
    at.down = 0;
    send(el, "pointerup", { detail: 1 });
    send(el, "click", { detail: 1 });
  },
  key(key: string, type = "keydown", code = key): void {
    (document.activeElement ?? document.body).dispatchEvent(
      new KeyboardEvent(type, { key, code, bubbles: true, cancelable: true }),
    );
  },
  /** The middle of a row's description, or of anything else. */
  of(sel: string, fx = 0.5, fy = 0.5): [number, number] {
    const el = document.querySelector(sel)!;
    const r = el.getClientRects()[0] ?? el.getBoundingClientRect();
    return [r.left + r.width * fx, r.top + r.height * fy];
  },
};

/* ---- the picture ---- */

const scale = devicePixelRatio;
const W = Math.round(innerWidth * scale);
const H = Math.round(innerHeight * scale);
const canvas = document.createElement("canvas");
canvas.width = W;
canvas.height = H;
/* in memory: reading it back is then a copy and not a wait */
const ctx = canvas.getContext("2d", {
  alpha: true,
  willReadFrequently: true,
})!;

/** How high something lies: the outermost z-index above it that counts. */
function height(el: Element): number {
  let z = 0;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const c = getComputedStyle(e);
    if (c.position !== "static" && c.zIndex !== "auto") z = +c.zIndex;
  }
  return z;
}
const seen = (el: Element): number => {
  let a = 1;
  for (let e: Element | null = el; e; e = e.parentElement) {
    const c = getComputedStyle(e);
    if (c.display === "none") return 0;
    a *= +c.opacity;
  }
  return getComputedStyle(el).visibility === "hidden" ? 0 : a;
};

const BLENDS: Record<string, GlobalCompositeOperation> = {
  normal: "source-over",
  "plus-lighter": "lighter",
};

/* ---- things that are turned ---- */

/**
 * The page's own reader measures boxes, and a box does not know it is tilted.
 * So for one breath every transform on the page is taken off, everything is
 * measured lying straight, and each thing is then drawn through the turns of
 * whatever it sits in.
 */
interface Turns {
  of(el: Element): DOMMatrix | undefined;
  undo(): void;
}
function straighten(): Turns {
  const turned = new Map<Element, DOMMatrix>();
  const undo: (() => void)[] = [];
  const found: [HTMLElement, string][] = [];
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    if (!(el instanceof HTMLElement)) continue;
    const t = getComputedStyle(el).transform;
    if (t !== "none") found.push([el, t]);
  }
  for (const [el] of found) {
    const { style } = el;
    const was = ["transform", "transition"].map(
      (k) =>
        [k, style.getPropertyValue(k), style.getPropertyPriority(k)] as const,
    );
    style.setProperty("transition", "none", "important");
    style.setProperty("transform", "none", "important");
    undo.push(() => {
      const [[k, v, p], [k2, v2, p2]] = was;
      style.setProperty(k, v, p);
      void el.offsetWidth;
      style.setProperty(k2, v2, p2);
    });
  }
  for (const [el, t] of found) {
    const r = el.getBoundingClientRect();
    const [ox, oy] = getComputedStyle(el)
      .transformOrigin.split(" ")
      .map(parseFloat);
    turned.set(
      el,
      new DOMMatrix()
        .translate(r.left + ox, r.top + oy)
        .multiply(new DOMMatrix(t))
        .translate(-r.left - ox, -r.top - oy),
    );
  }
  return {
    of(el) {
      let m: DOMMatrix | undefined;
      for (let e: Element | null = el; e; e = e.parentElement) {
        const t = turned.get(e);
        if (t) m = m ? t.multiply(m) : t;
      }
      return m;
    },
    undo: () => undo.forEach((f) => f()),
  };
}

/** Words an act has made see-through with a highlight: it draws them itself. */
function gone(page: ReturnType<typeof readPage>): Set<PageWord> {
  const out = new Set<PageWord>();
  const all = (CSS as unknown as { highlights?: Map<string, Set<Range>> })
    .highlights;
  if (!all?.size) return out;
  const ranges = [...all.values()].flatMap((h) => [...h]);
  if (ranges.length)
    for (const w of page.words)
      for (const r of ranges) {
        if (!r.intersectsNode(w.node)) continue;
        const from = r.startContainer === w.node ? r.startOffset : 0;
        const to = r.endContainer === w.node ? r.endOffset : Infinity;
        if (from < w.end && to > w.start) {
          /* A digit out of a number leaves the rest of the number behind. */
          if (from <= w.start && to >= w.end) out.add(w);
          else
            w.text =
              w.text.slice(0, Math.max(0, from - w.start)) +
              w.text
                .slice(Math.max(0, from - w.start), to - w.start)
                .replace(/./g, "\u2007") +
              w.text.slice(to - w.start);
        }
      }
  return out;
}

function compose(o: Paint): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  const turns = straighten();
  try {
    put(o, turns);
  } finally {
    turns.undo();
  }
}

function put(o: Paint, turns: Turns): void {
  const words = new Map<number, PageWord[]>();
  const page = readPage(document.body);
  const absent = gone(page);
  for (const w of page.words) {
    if (absent.has(w) || (o.skip && w.el.closest(o.skip))) continue;
    const z = o.over && w.el.closest(o.over) ? 1e9 : height(w.el);
    /* a turned word is drawn on its own, over the ones that lie straight */
    const at = z || (turns.of(w.el) ? 0.5 : 0);
    if (!words.has(at)) words.set(at, []);
    words.get(at)!.push(w);
  }
  const ground = new Set(words.get(0) ?? []);
  if (o.clear) ctx.clearRect(0, 0, W, H);
  else
    paintPage(ctx, page, {
      x: scrollX,
      y: scrollY,
      scale,
      omit: (w) => !!o.bare || !ground.has(w),
    });
  type Sheet = { z: number; n: number; draw: () => void };
  const sheets: Sheet[] = [];
  let n = 0;
  for (const el of document.querySelectorAll<HTMLElement>("body *")) {
    n++;
    if (o.skip && el.closest(o.skip)) continue;
    const c = getComputedStyle(el);
    const isCanvas = el instanceof HTMLCanvasElement;
    const isVideo = el instanceof HTMLVideoElement;
    const filled =
      !isCanvas &&
      c.position !== "static" &&
      !/^rgba\(0, 0, 0, 0\)$|transparent/.test(c.backgroundColor);
    if (!isCanvas && !isVideo && !filled) continue;
    const a = seen(el);
    if (!a) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) continue;
    const turn = turns.of(el);
    sheets.push({
      z: height(el),
      n,
      draw() {
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        const host = el.parentElement && getComputedStyle(el.parentElement);
        const path = /^path\((?:(evenodd|nonzero), )?"(.*)"\)$/;
        const mask = path.exec(c.clipPath) ?? path.exec(host?.clipPath ?? "");
        if (mask)
          ctx.clip(
            new Path2D(mask[2]),
            (mask[1] as CanvasFillRule) ?? "nonzero",
          );
        if (turn) ctx.transform(turn.a, turn.b, turn.c, turn.d, turn.e, turn.f);
        ctx.globalAlpha = a;
        ctx.globalCompositeOperation =
          BLENDS[c.mixBlendMode] ??
          (c.mixBlendMode as GlobalCompositeOperation);
        if (isCanvas || isVideo) {
          if (c.filter !== "none") ctx.filter = c.filter;
          ctx.drawImage(el, r.x, r.y, r.width, r.height);
        } else {
          ctx.fillStyle = c.backgroundColor;
          ctx.fillRect(r.x, r.y, r.width, r.height);
        }
        ctx.restore();
      },
    });
  }
  for (const [z, list] of words)
    if (z !== 0 && !(o.bare && z < 1))
      sheets.push({
        z,
        n: 1e6,
        draw() {
          for (const w of list) {
            const t = turns.of(w.el);
            ctx.setTransform(scale, 0, 0, scale, 0, 0);
            if (t) ctx.transform(t.a, t.b, t.c, t.d, t.e, t.f);
            ctx.font = w.font;
            ctx.fillStyle = w.color;
            ctx.letterSpacing = w.letterSpacing;
            ctx.globalAlpha = w.alpha;
            ctx.fillText(w.text, w.x - scrollX, w.y - scrollY);
          }
        },
      });
  sheets.sort((a, b) => a.z - b.z || a.n - b.n);
  for (const s of sheets) s.draw();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  o.extra?.(ctx, scale);
}

/** Let the page live in real time for a moment: chunks, fonts, shaders. */
export async function settle(ms: number): Promise<void> {
  const until = film.real.now() + ms;
  while (film.real.now() < until) {
    if (film.held) film.step(1000 / 60);
    await film.breathe(12);
  }
}

/** Let the page live for so many of its own seconds, faster than life: until
 * the signature is dry and nothing moves any more. */
export async function pass(seconds: number): Promise<void> {
  film.hold();
  for (let i = 0; i < seconds * 60; i++) {
    film.step(1000 / 60);
    if (i % 4 === 0) await film.breathe(0);
  }
}

/** Show interest in a row the way a passing mouse does, so its code, shaders
 * and sounds are here, and leave before the half second that would start it. */
export async function warm(id: string, ms = 1500): Promise<void> {
  const row = document.querySelector(`li[data-entry="${id}"]`);
  if (!row) throw new Error(`no row ${id}`);
  for (const el of [row.closest("section"), row])
    el?.dispatchEvent(
      new PointerEvent("pointerenter", { pointerType: "mouse" }),
    );
  await film.breathe(60);
  row.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
  await settle(ms);
}
export const handle = (id: string): HTMLElement =>
  document.querySelector<HTMLElement>(`li[data-entry="${id}"] > a + span`)!;

const post = (path: string, body?: BodyInit): Promise<Response> =>
  fetch(`/__film/${path}`, { method: "POST", body });

/* Several moments on one frame. Colour is weighed by how much of it is there,
   or whatever is see-through would come out black at the edges. */
function expose(sum: Uint32Array): void {
  const d = ctx.getImageData(0, 0, W, H).data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    sum[i] += d[i] * a;
    sum[i + 1] += d[i + 1] * a;
    sum[i + 2] += d[i + 2] * a;
    sum[i + 3] += a;
  }
}
function develop(sum: Uint32Array, n: number): Uint8ClampedArray<ArrayBuffer> {
  const out = new Uint8ClampedArray(sum.length);
  for (let i = 0; i < sum.length; i += 4) {
    const a = sum[i + 3] || 1;
    out[i] = sum[i] / a;
    out[i + 1] = sum[i + 1] / a;
    out[i + 2] = sum[i + 2] / a;
    out[i + 3] = sum[i + 3] / n;
  }
  return out;
}

async function shoot(s: Shot): Promise<void> {
  const total = Math.round(s.length * 60);
  const take: Take = (film.take = {
    name: s.name,
    frame: 0,
    of: total,
    done: false,
    hand: [],
    ms: film.real.now(),
  });
  film.hold();
  const ms = 1000 / 60;
  const began = film.now;
  const speed = (t: number): number =>
    typeof s.speed === "function" ? s.speed(t) : (s.speed ?? 1);
  const before = Math.round((s.before ?? 0) * 60);
  let shutter = 0;
  const cues = [...(s.cues ?? [])].sort((a, b) => a[0] - b[0]);
  let act = 0;
  let sent = 0;
  const flying = new Set<Promise<unknown>>();
  for (let i = -before; i < total; i++) {
    while (cues.length && cues[0][0] <= act + 1e-6) {
      cues.shift()![1]();
      /* Time stands still until what was asked for is here. The site calls off
         an act that takes too long to arrive, by a clock that runs ahead of
         the network in here. */
      for (let k = 0; k < 12; k++) await film.breathe(60);
    }
    s.play?.(act);
    if (i === 0) shutter = film.heard;
    const dt = ms * (i < 0 ? 1 : speed(i / 60));
    act += dt / 1000;
    /* Faster than life is more steps, not longer ones: an act that sees a long
       frame thinks the machine is slow, and draws itself coarser. */
    const shown = i >= 0 && i % (s.every ?? 1) === 0;
    const blur = shown ? (s.blur?.(i / 60) ?? 1) : 1;
    const steps = Math.max(blur, Math.ceil(dt / ms - 0.01), 1);
    const sum = blur > 1 ? new Uint32Array(W * H * 4) : undefined;
    /* Before the step, not after: what WebGPU draws can only be read before
       the browser gets a turn, and waiting for a video gives it one. */
    await reel(dt);
    for (let k = 0; k < steps; k++) {
      film.step(dt / steps, (s.led ? dt : ms) / steps);
      if (sum) {
        await film.breathe(0);
        compose(s);
        expose(sum);
      }
    }
    if (i >= 0) take.hand.push([+at.x.toFixed(2), +at.y.toFixed(2), at.down]);
    if (shown) {
      if (!sum) compose(s);
      const px = sum ? develop(sum, steps) : ctx.getImageData(0, 0, W, H).data;
      const q = `take=${s.name}&w=${W}&h=${H}&i=${sent++}${s.clear ? "&alpha=1" : ""}`;
      const go: Promise<unknown> = post(`frame?${q}`, new Blob([px])).then(() =>
        flying.delete(go),
      );
      flying.add(go);
      while (flying.size > 2) await Promise.race(flying);
    }
    take.frame = i + 1;
    await film.breathe(s.rest ?? (i < 0 ? 3 : 0));
  }
  await Promise.all(flying);
  await post(`cut?take=${s.name}`);
  await post(
    `file?name=${s.name}.json`,
    JSON.stringify({ w: W, h: H, scale, hand: take.hand, began, shutter }),
  );
  if (s.sound !== false && !s.led && film.sounds.length)
    await post(`file?name=${s.name}.wav`, await sound(shutter, s.length));
  take.ms = film.real.now() - take.ms;
  take.done = true;
}

/** A video on the page runs on the film's clock too, a frame at a time. */
async function reel(ms: number): Promise<void> {
  for (const v of document.querySelectorAll("video")) {
    if (!v.dataset.film) {
      v.dataset.film = "1";
      v.pause();
    }
    if (v.readyState < 1 || !v.duration) continue;
    const seeked = new Promise((r) =>
      v.addEventListener("seeked", r, { once: true }),
    );
    v.currentTime = (v.currentTime + ms / 1000) % v.duration;
    await Promise.race([seeked, film.breathe(400)]);
  }
}

/** What the act said while the camera ran, as a wav. */
async function sound(from: number, length: number): Promise<Blob> {
  const c = film.sounds[0];
  const buf = await OfflineAudioContext.prototype.startRendering.call(c);
  const a = Math.round((from / 1000) * 48000);
  const n = Math.min(buf.length - a, Math.round((length + 2) * 48000));
  const out = new DataView(new ArrayBuffer(44 + n * 8));
  const text = (o: number, t: string): void =>
    [...t].forEach((ch, i) => out.setUint8(o + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  out.setUint32(4, 36 + n * 8, true);
  text(8, "WAVEfmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 3, true);
  out.setUint16(22, 2, true);
  out.setUint32(24, 48000, true);
  out.setUint32(28, 48000 * 8, true);
  out.setUint16(32, 8, true);
  out.setUint16(34, 32, true);
  text(36, "data");
  out.setUint32(40, n * 8, true);
  const [l, r] = [buf.getChannelData(0), buf.getChannelData(1)];
  for (let i = 0; i < n; i++) {
    out.setFloat32(44 + i * 8, l[a + i] ?? 0, true);
    out.setFloat32(48 + i * 8, r[a + i] ?? 0, true);
  }
  return new Blob([out]);
}

film.settle = settle;
film.hand = hand;
film.warm = warm;
film.handle = handle;
film.roll = (s) => {
  shoot(s).catch((e: unknown) => {
    if (film.take) {
      film.take.error = String((e as Error)?.stack ?? e);
      film.take.done = true;
    }
  });
};
film.still = async (name, o = {}) => {
  compose(o);
  const px = ctx.getImageData(0, 0, W, H).data;
  await post(`frame?take=${name}&w=${W}&h=${H}`, new Blob([px]));
  return (await post(`cut?take=${name}`)).text();
};
