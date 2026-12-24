/**
 * THE DICTATION. See ../andrew-dictate-song.ts for what this act is and why.
 * Everything here arrives on the first sign of interest and nothing before.
 */
import { easyOut, say, scenery } from "@/scripts/friend";
import { drop } from "@/scripts/gl-rig";
import { inkNodes, readInk, type Line, type Word } from "@/scripts/page-ink";
import { load, play, stopAll } from "@/scripts/sound";
import type { Ask } from "../doors";
import { cast, Lamp, rigs, SINK, type Box, type Cast, type Pose } from "./lamp";
import { CHIME, HEARD, levels, PHRASES, SHORT, SONG } from "./take";

/**
 * JASS'S KNOBS. `song` is the number he set by ear ("even less volume") and
 * both doors keep it. `chime` is the app's own two switch sounds, against the
 * song.
 */
const LOUD = { song: 0.4, chime: 0.8 };
/** Seconds. The lamp lights, the song starts; the key comes up; the words
 * stay long enough to be read. */
const LEAD = 0.42;
const KEY_UP = { row: 4.16, page: 4.66 };
const READ = { row: 1.5, page: 2.6 };

let running: ((silence: boolean) => void) | undefined;

export function end(silence = true): void {
  running?.(silence);
}

/** Have the lamp ready, and the recording once somebody means it. */
export function warm(sounds: boolean): void {
  if (running) return;
  /* The still form is the song and its words: no lamp to light, no chimes. */
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!calm) rigs.warm();
  if (!sounds) return;
  void load(SONG);
  if (!calm) for (const url of [CHIME.on, CHIME.off]) void load(url);
}

/* ---- the app's poses (`HUDView.swift`), stretched by `k` for a bigger lamp ---- */

const ease = (t: number): number => t * t * (3 - 2 * t);
const unit = (t: number): number => Math.max(0, Math.min(1, t));

function lampAt(
  t: number,
  up: number,
  k: number,
): { heat: number; alpha: number; extent: number; dot: number } {
  if (t < up) {
    const q = unit((t + LEAD) / (0.14 * k));
    return {
      heat:
        q < 0.75 ? ease(q / 0.75) * 1.12 : 1.12 - 0.12 * ((q - 0.75) / 0.25),
      alpha: Math.min(q / 0.6, 1),
      extent: 1 - (1 - q) ** 3,
      dot: 0,
    };
  }
  const q = unit((t - up) / (0.3 * k));
  return {
    heat: (1 - q) ** 1.6,
    alpha: 1 - ease(q),
    extent: (1 - Math.min(q / 0.6, 1)) ** 2,
    dot: Math.max(0, (q - 0.35) / 0.65),
  };
}

/**
 * By day the lamp brings its own evening. It comes up from the foot of the
 * window a little slower than the lamp lights, stays put however loud the
 * song gets, and has gone back down by the time the text is there to be read
 * on white paper.
 */
const evening = (t: number): number =>
  (1 - (1 - unit((t + LEAD) / 0.6)) ** 2.4) *
  (1 - ease(unit((t - KEY_UP.page) / 1.15)));

/* ---- typing: the text lands where the cursor is ---- */

/** Everything in one paragraph, row or link, in the order it is read. */
interface Block {
  words: Word[];
  /** Where a wrapped line starts, and where the one at `base` has to stop. */
  x0: number;
  x1: (base: number) => number;
  step: number;
}

function blocks(words: Word[]): Block[] {
  const of = new Map<Element, Word[]>();
  for (const w of words) {
    const parent = w.node.parentElement!;
    const el = parent.closest("li, p, h1, h2, h3, div") ?? parent;
    const list = of.get(el);
    if (list) list.push(w);
    else of.set(el, [w]);
  }
  return [...of].map(([el, list]) => {
    const r = el.getBoundingClientRect();
    /* Six links on a line are six blocks and none has room to grow, so the
       room is the list's. */
    const wide = el.parentElement!.getBoundingClientRect();
    const x1 = Math.max(r.right, wide.right) + scrollX;
    return {
      words: list,
      x0: r.left + scrollX,
      x1: () => x1,
      step: parseFloat(getComputedStyle(el).lineHeight) || list[0]!.h * 1.2,
    };
  });
}

interface Caret {
  block: Block;
  /** Typed before this word. */
  i: number;
  x: number;
  y: number;
  h: number;
}

/** The gap between words nearest to a point, as a text cursor finds it. */
function caretAt(all: Block[], x: number, y: number): Caret | undefined {
  let best: Caret | undefined;
  let near = Infinity;
  for (const block of all)
    block.words.forEach((w, k) => {
      const dy = Math.max(w.y - y, y - w.y - w.h, 0);
      const dx = Math.max(w.x - x, x - w.x - w.w, 0);
      const d = dy * 6 + dx;
      if (d >= near) return;
      near = d;
      const after = x > w.x + w.w / 2;
      best = {
        block,
        i: k + (after ? 1 : 0),
        x: after ? w.x + w.w + 1.5 : w.x - 2,
        y: w.y + 2,
        h: w.h - 4,
      };
    });
  return best;
}

/**
 * Type `text` in at the caret, the way any text box would: what follows it
 * moves along, wraps, and pushes the page down. Nothing is typed into the
 * page itself; this is where the words would be.
 */
function type(
  words: Word[],
  { block, i }: Caret,
  text: string[],
): { page: Word[]; typed: Word[] } {
  const pen = document.createElement("canvas").getContext("2d")!;
  const before = block.words[i - 1];
  const model = before ?? block.words[i]!;
  pen.font = model.font;
  const space = pen.measureText(" ").width;
  let x = before ? before.x + before.w + space : model.x;
  let base = model.base;
  const put = (w: Word, wide: number): Word => {
    if (x + wide > block.x1(base) && x > block.x0) {
      x = block.x0;
      base += block.step;
    }
    const at = { ...w, x, base, y: base - (w.base - w.y), w: wide };
    x += wide + space;
    return at;
  };
  const typed = text.map((t) =>
    put({ ...model, text: t }, pen.measureText(t).width),
  );
  const rest = block.words.slice(i);
  const foot = Math.max(...block.words.map((w) => w.base));
  const moved = new Map<Word, Word>();
  for (const w of rest) moved.set(w, put(w, w.w));
  const push = Math.max(0, base - foot);
  const page = words.map(
    (w) =>
      moved.get(w) ??
      (w.base > foot + 5 && push
        ? { ...w, y: w.y + push, base: w.base + push }
        : w),
  );
  return { page, typed };
}

/* ---- the act ---- */

/**
 * `ask.at` is the deliberate door: where the reader pressed. Without it this
 * is the whisper, and it happens inside the row.
 */
export async function perform(
  row: HTMLElement,
  main: HTMLElement,
  ask: Ask,
): Promise<void> {
  const { at } = ask;
  /* Everything it needs, but not for long: a picture without its song is
     still the act, and a song that comes late is worse than none. */
  const [rig, [song, up, down]] = await Promise.all([
    rigs.take(),
    Promise.race([
      Promise.all([load(SONG), load(CHIME.on), load(CHIME.off)]),
      new Promise<null[]>((r) => setTimeout(() => r([null, null, null]), 900)),
    ]),
  ]);
  if (!rig) return still(row, ask);
  const release = ask.stage();
  if (!release) return drop(rig);

  let live = true;
  let frame = 0;
  let sheet: HTMLElement | undefined;
  const offs: Array<() => void> = [release];
  const stop = (silence: boolean): void => {
    if (!live) return;
    live = false;
    running = undefined;
    cancelAnimationFrame(frame);
    for (const off of offs) off();
    sheet?.remove();
    drop(rig);
    if (silence) stopAll();
  };
  running = stop;
  const quit = (): void => stop(true);
  const on = (to: EventTarget, type: string, f: (e: Event) => void): void => {
    to.addEventListener(type, f, { passive: true });
    offs.push(() => to.removeEventListener(type, f));
  };
  offs.push(easyOut(quit, ask.louder));
  on(window, "resize", quit);
  on(rig.canvas, "webglcontextlost", quit);
  on(document, "visibilitychange", () => {
    if (document.hidden) quit();
  });
  if (at) {
    on(window, "scroll", quit);
    on(document.documentElement, "pointerleave", (e) => {
      if ((e as PointerEvent).pointerType === "mouse") quit();
    });
  }

  const desc = row.querySelector<HTMLElement>(":scope > a + span")!;
  const loud = levels(song ?? null, KEY_UP.page + 0.4);
  const paper = getComputedStyle(document.body).backgroundColor;
  const text = HEARD.map(([, w]) => w);
  const { words } = readInk(inkNodes(main));
  const mine = words.filter((w) => desc.contains(w.node));
  const first = mine[0];
  if (!first) return stop(false);

  let box: Box;
  let page = words;
  let typed: Word[] = [];
  let keepOff: Line[] = [];
  if (at) {
    const mark = main.querySelector("h1")?.getBoundingClientRect();
    const top = Math.max(scrollY, (mark?.bottom ?? 0) + scrollY + 8);
    box = {
      x: scrollX,
      y: top,
      w: document.documentElement.clientWidth,
      h: scrollY + innerHeight - top,
    };
  } else {
    /* The row, room for its light, and the murmur if the friend had one: it
       stays where it was said, and the lamp keeps off it. */
    const r = row.getBoundingClientRect();
    const own = desc.getBoundingClientRect();
    const aside = row.querySelector("[data-murmur]")?.firstChild;
    const psst = aside ? readInk([aside as Text]) : undefined;
    keepOff = psst?.lines ?? [];
    box = {
      x: r.left + scrollX - 72,
      y: r.top + scrollY - 72,
      w: r.width + 144,
      h: r.height + 144,
    };
    page = [...words.filter((w) => !mine.includes(w)), ...(psst?.words ?? [])];
    ({ typed } = fit(
      first,
      r.left + scrollX,
      (base) => (beside(keepOff, base)?.x0 ?? r.right + scrollX + 10) - 10,
      own.bottom + scrollY,
      text,
    ));
  }

  sheet = scenery(document.createElement("div"));
  sheet.style.cssText = `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;z-index:1;overflow:hidden;background:${paper};pointer-events:none`;
  const lamp = new Lamp(rig, box, page, paper, loud, !!at);
  sheet.append(lamp.canvas);

  /* Before the sound: cutting glass takes a moment. */
  const frameAt = at
    ? onPage(lamp, box, words, text, at, on)
    : inRow(lamp, first, typed, keepOff);

  /* ---- the sound ---- */

  const keyUp = at ? KEY_UP.page : KEY_UP.row;
  const wall = performance.now() / 1000;
  let zero: number | undefined;
  let ctx: AudioContext | undefined;
  play({
    tier: "whisper",
    level: LOUD.song,
    synth: (c, mouth) => {
      ctx = c;
      zero = c.currentTime + LEAD + 0.02;
      const say = (b: AudioBuffer | null | undefined, t: number, g = 1) => {
        if (!b) return;
        const s = c.createBufferSource();
        const v = c.createGain();
        v.gain.value = g;
        s.buffer = b;
        s.connect(v).connect(mouth);
        s.start(t);
      };
      say(up, zero - LEAD, LOUD.chime);
      say(song, zero);
      say(down, zero + keyUp, LOUD.chime);
    },
  });
  const clock = (): number =>
    ctx && zero !== undefined && ctx.state === "running"
      ? ctx.currentTime - zero - (ctx.outputLatency || ctx.baseLatency || 0)
      : performance.now() / 1000 - wall - LEAD;

  /* ---- the picture ---- */

  const over = keyUp + (at ? READ.page + 0.45 : READ.row + 0.25);
  let shown = false;
  const tick = (): void => {
    frame = requestAnimationFrame(tick);
    const t = clock();
    if (t > over) return stop(false);
    try {
      frameAt(t);
    } catch (e) {
      stop(true);
      throw e;
    }
    if (!shown) document.body.append(sheet!);
    shown = true;
  };
  tick();
}

/** What the friend is saying on the line at `base`, if anything. */
const beside = (aside: Line[], base: number): Line | undefined =>
  aside.find((l) => Math.abs(l.base - base) < 8);

/** Set the transcript where the description was, a little smaller if that is
 * what it takes to stay on the lines the row already has. */
function fit(
  first: Word,
  x0: number,
  x1: (base: number) => number,
  foot: number,
  text: string[],
): { typed: Word[] } {
  const size = parseFloat(first.font.match(/([\d.]+)px/)![1]!);
  const step = 25.2 * (size / 18);
  for (let k = 1; ; k -= 0.04) {
    const font = first.font.replace(/[\d.]+px/, `${size * k}px`);
    const model = { ...first, font };
    const block: Block = { words: [model], x0, x1, step };
    const { typed } = type([], { block, i: 0, x: 0, y: 0, h: 0 }, text);
    if (k < 0.6 || typed.at(-1)!.base < foot) return { typed };
  }
}

/**
 * THE WHISPER. The description's line is the lamp's: the app's tube, at the
 * app's own six points, filling whatever the words have not. Each word the
 * app heard takes its place as it is sung and the tube gives way to it, so
 * the line turns from sound into text from left to right.
 */
function inRow(
  lamp: Lamp,
  first: Word,
  typed: Word[],
  aside: Line[],
): (t: number) => void {
  lamp.print(1, typed);
  const lands = typed.map((_, i) =>
    i < typed.length - 1 ? HEARD[i]![0] + 0.12 : KEY_UP.row,
  );
  lamp.lands(typed.map((word, i) => ({ word, at: lands[i]! })));
  const right = Math.max(...typed.map((w) => w.x + w.w));
  let a = first.x + 6;
  let y = first.base - 6;
  let was = 0;
  return (t) => {
    /* It steps aside a moment before the word comes, or it would be standing
       in its light. The last word is what the lamp turns into, so it waits
       for that one. */
    const n = Math.min(
      lands.filter((s) => s <= t + 0.09).length,
      typed.length - 1,
    );
    const last = typed[n - 1];
    const next = typed[n]!;
    /* It starts wherever the next word will, and never gets so short that it
       stops being a lamp. */
    const clear = (beside(aside, next.base)?.x1 ?? -14) + 14;
    const to = Math.max(
      clear,
      last?.base === next.base ? last.x + last.w + 14 : next.x + 6,
    );
    const line = next.base - 6;
    if (Math.abs(line - y) > 4) [a, y] = [to, line];
    a += (to - a) * (1 - Math.exp(-(t - was) * 28));
    was = t;
    const b = Math.max(a + 24, right - 2);
    const p = lampAt(t, KEY_UP.row, 1);
    const mid = (a + b) / 2;
    const half = ((b - a) / 2) * p.extent;
    lamp.draw({
      t,
      a: mid - half,
      b: mid + half,
      y,
      r: 3,
      amp: 7.5 * Math.min(1, (b - a) / 112),
      heat: p.heat,
      alpha: p.alpha,
      dot: { x: mid, y, k: Math.sin(Math.PI * p.dot) },
      said: unit((KEY_UP.row + READ.row + 0.25 - t) / 0.25),
      lag: 0.12,
      room: 0,
    });
  };
}

/**
 * THE LAMP AT THE FOOT OF THE WINDOW, where the app keeps it, and as wide as
 * the window. The song runs out along it from the middle and the words stand
 * up out of the glass as they are sung. All the while there is a caret in the
 * page and it follows the reader's hand, because of what the readme promises:
 * the text lands where your cursor is.
 */
function onPage(
  lamp: Lamp,
  box: Box,
  words: Word[],
  text: string[],
  at: { x: number; y: number },
  on: (to: EventTarget, type: string, f: (e: Event) => void) => void,
): (t: number) => void {
  const wide = Math.min(box.w - 48, 1500);
  const r = Math.max(11, Math.min(22, wide * 0.019));
  const mid = box.x + box.w / 2;
  const y = box.y + box.h - Math.max(96, Math.min(170, box.h * 0.2));
  const family = getComputedStyle(document.body).fontFamily;

  /* As big as the window lets each line be. One goes down as the next comes
     up, with the shortest gap that still reads as two lines. */
  const font = (px: number): string => `400 ${px}px ${family}`;
  const pen = document.createElement("canvas").getContext("2d")!;
  pen.font = font(100);
  const casts: Array<{ from: number; until: number; glass: () => Cast }> = [];
  let i = 0;
  let clear = 0;
  for (const n of wide < 600 ? SHORT : PHRASES) {
    const line = HEARD.slice(i, i + n).map(([s, text]) => ({
      text,
      at: Math.max(s, clear),
    }));
    i += n;
    const w = pen.measureText(line.map((l) => l.text).join(" ")).width / 100;
    const size = Math.min(150, box.h * 0.22, (wide * 0.94) / w);
    const until = HEARD[i] ? HEARD[i]![0] - 0.05 : KEY_UP.page - SINK + 0.04;
    clear = until + SINK;
    let made: Cast | undefined;
    casts.push({
      from: line[0]!.at - 0.1,
      until: until + SINK,
      glass: () => (made ??= cast(line, font, size, mid, until)),
    });
  }
  /* Blowing the glass for a line takes a frame, and nobody sings for the first
     half second: one line at a time, with a rest between. */
  let blown = 0;
  let frames = 0;

  const all = blocks(words);
  let caret = caretAt(all, at.x, at.y);
  on(window, "pointermove", (e) => {
    const p = e as PointerEvent;
    if (p.pointerType === "mouse")
      caret = caretAt(all, p.pageX, p.pageY) ?? caret;
  });

  let typed: Word[] | undefined;
  let back = false;
  const cool = 0.3 * 1.5;
  const land = KEY_UP.page + cool + 0.14;
  return (t) => {
    const p = lampAt(t, KEY_UP.page, 1.5);
    const half = (wide / 2) * p.extent;
    /* The spark: out of the lamp as it dies, into the page where the caret
       is, and what it leaves there is the text. */
    const fly = unit(
      (t - KEY_UP.page - cool * 0.6) / (land - KEY_UP.page - cool * 0.6),
    );
    if (t >= land && !typed && caret) {
      const set = type(words, caret, text);
      typed = set.typed;
      say(text.join(" "), "fr");
      lamp.print(0, set.page, set.page.at(-1)!.base - words.at(-1)!.base);
      lamp.print(1, typed);
      lamp.lands(typed.map((word) => ({ word, at: land })));
    }
    const left = unit((KEY_UP.page + READ.page + 0.25 - t) / 0.25);
    if (left === 0 && !back) {
      back = true;
      lamp.print(0, words);
    }
    const e = fly * fly * (3 - 2 * fly);
    const to = caret ?? { x: mid, y, h: 0 };
    const pose: Pose = {
      t,
      a: mid - half,
      b: mid + half,
      y,
      r,
      amp: r * 2.1,
      heat: p.heat,
      alpha: p.alpha,
      said: left,
      lag: 0.3,
      room: p.alpha,
      dusk: evening(t),
    };
    if (p.dot > 0 && t < land + 0.3)
      pose.dot = {
        x: mid + (to.x - mid) * e,
        y: y + (to.y + to.h / 2 - y) * e - Math.sin(Math.PI * e) * 40,
        k: t < land ? Math.min(1, p.dot * 3) : (1 - (t - land) / 0.3) ** 2,
      };
    if (caret && t < land)
      pose.caret = { ...caret, on: (t * 1.8) % 1 < 0.6 || t < 0 ? 1 : 0.25 };
    if (++frames % 5 === 0 && blown < casts.length) casts[blown++]!.glass();
    lamp.draw(pose, casts.find((c) => t < c.until && t >= c.from)?.glass());
  };
}

/**
 * The still form, for a reader who asked for less motion and for a browser
 * that cannot draw the lamp: the song plays and the line says what the app
 * heard, which is all of it. Two cuts, nothing moves.
 */
export function still(row: HTMLElement, ask: Ask): void {
  const desc = row.querySelector<HTMLElement>(":scope > a + span");
  const { words } = readInk(desc ? inkNodes(desc) : []);
  const first = words[0];
  const release = first && ask.stage();
  if (!release) return;
  const r = row.getBoundingClientRect();
  const { typed } = fit(
    first,
    r.left + scrollX,
    () => r.right + scrollX,
    r.bottom + scrollY,
    HEARD.map(([, w]) => w),
  );
  const paper = getComputedStyle(document.body).backgroundColor;
  const sheet = scenery(document.createElement("div"));
  sheet.style.cssText =
    "position:absolute;left:0;top:0;z-index:1;pointer-events:none";
  const add = (css: string, t = ""): void => {
    const s = document.createElement("span");
    s.textContent = t;
    s.style.cssText = `position:absolute;white-space:pre;${css}`;
    sheet.append(s);
  };
  for (const w of words)
    add(
      `left:${w.x - 4}px;top:${w.y - 3}px;width:${w.w + 10}px;height:${w.h + 6}px;background:${paper}`,
    );
  for (const w of typed)
    add(
      `left:${w.x}px;top:${w.y}px;font:${w.font};line-height:${w.h}px;color:${w.color}`,
      w.text,
    );
  document.body.append(sheet);
  play({ tier: "whisper", level: LOUD.song, url: SONG });
  if (ask.at) say(typed.map((w) => w.text).join(" "), "fr");

  const quit = (): void => stop(true);
  const hidden = (): void => {
    if (document.hidden) quit();
  };
  const timer = setTimeout(() => stop(false), (KEY_UP.page + READ.row) * 1000);
  const stop = (silence: boolean): void => {
    if (running !== stop) return;
    running = undefined;
    clearTimeout(timer);
    release();
    out();
    removeEventListener("resize", quit);
    document.removeEventListener("visibilitychange", hidden);
    sheet.remove();
    if (silence) stopAll();
  };
  running = stop;
  const out = easyOut(quit, ask.louder);
  addEventListener("resize", quit);
  document.addEventListener("visibilitychange", hidden);
}
