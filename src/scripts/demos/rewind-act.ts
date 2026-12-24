/**
 * TIME, BY THE DATE. The whole site is a pad of paper with today on top, and
 * the date in the footer is the corner you lift it by.
 *
 * One number runs everything: `p`, how many versions back. A hand, a film, a
 * wheel or an arrow key moves the place it wants to be; a spring gets it there;
 * the sheets, the camera, the blur, the drums and the sound all read it. So
 * nothing here can disagree with anything else, and p = 0 is the page.
 *
 *   hand   held by the date. The pull is the distance, whichever way
 *   film   pressed: the whole trip by itself, until it is touched
 *   held   taken over: drag anywhere, scroll, arrows. Stays where it is put
 *   home   let go: one rush back to today
 *   gone   the page is the reader's again; a last flick of paper over it
 */
import {
  easyOut,
  free,
  isOccupied,
  occupy,
  say,
  scenery,
  spend,
  takeKeys,
} from "@/scripts/friend";
import { Pace, coarser, fitting } from "@/scripts/gl-rig";
import { swallow } from "@/scripts/let-go";
import {
  pageCanvas,
  paintPage,
  readColor,
  readPage,
} from "@/scripts/page-capture";
import { Dial } from "./rewind-date";
import { Flat } from "./rewind-flat";
import { DARK, Pad, warm as warmPad } from "./rewind-gl";
import type { Rgb, Sheet } from "./rewind-gl";
import book from "./rewind-pages.json";
import { Riffle } from "./rewind-sound";

const still = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (v: number, lo = 0, hi = 1): number =>
  Math.min(hi, Math.max(lo, v));
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** How far a value gets in `dt` when it closes the gap in about `tau`. */
const near = (dt: number, tau: number): number => 1 - Math.exp(-dt / tau);

/* JASS'S KNOBS. */
/** The film: out, a look at the first page there ever was, and back. */
const FILM = 7;
const LOOK = 1.7;
/** Nobody has touched it for this long: put the page back. */
const IDLE_MS = 20_000;
/** The spring between the hand and the paper. */
const PULL = 15;
const EASE = 0.86;
/** Sheets a second, at most. Faster than this is only noise. */
const TOP = 30;
/** Between two passes over a sheet that is black on one side and white under
 * it. Not a matter of taste: see `barred`. */
const SEAM = 950;
/** Two versions closer together than this and the hour is worth saying. */
const CLOSE = 36 * 36e5;

const LAST = book.pages.length;

/* ---- the pictures ---- */

type Kind = "wide" | "tall";
const got = new Map<string, Promise<Blob | undefined>>();
/** Asked for once a visit, and kept as they came: small. */
const fetched = (name: string): Promise<Blob | undefined> => {
  let blob = got.get(name);
  if (!blob) {
    blob = fetch(`/demos/rewind/${name}.avif`)
      .then((r) => (r.ok ? r.blob() : undefined))
      .catch(() => undefined);
    got.set(name, blob);
    void blob.then((b) => b || got.delete(name));
  }
  return blob;
};

/* ---- one trip ---- */

let trip: Trip | undefined;
let slipping: (() => void) | undefined;

class Trip {
  mode: "hand" | "film" | "held" | "home" | "gone" = "hand";
  private readonly dial: Dial;
  private readonly riffle = new Riffle();
  private readonly times: number[];
  private readonly hours: number[];
  /** How firmly each version holds on: the ones that changed the most. */
  private readonly stick: number[];
  private readonly reel: number[];
  private readonly sheets: Sheet[];
  /** Where a dark page lies on a light one, or the other way about. */
  private readonly turns: number[];
  private readonly picture: HTMLCanvasElement | undefined;
  private readonly kind: Kind;
  private readonly text;
  private pad: Pad | Flat | undefined;
  private readonly calm = still.matches;
  private readonly release: () => void;
  private readonly outs: () => void;
  /** What the reader's hands are wired to, and what only the picture is. */
  private readonly hands = new AbortController();
  private readonly eyes = new AbortController();
  private readonly W = document.documentElement.clientWidth;
  private readonly H = innerHeight;
  private scale = fitting(innerWidth, innerHeight, 2);
  private readonly pace = new Pace();
  private frame = 0;
  private last = 0;

  private p = 0;
  private v = 0;
  private goal = 0;
  private spread = 1;
  private open = 0;
  private rush = 0;
  private dir: [number, number] = [0.34, 0.94];
  private want: [number, number] = [0.34, 0.94];
  private lean: [number, number] = [0, 0];
  private eye: [number, number] = [0, 0];
  private at = 0;
  private from = 0;
  private stirred = 0;
  private quiet = 0;
  private busy = 0;
  private lit = 0;
  private told = 0;
  private soft = false;

  /* The date, in the hand. */
  private readonly grab = { x: 0, y: 0 };
  private readonly start = { x: 0, y: 0 };
  private readonly hand = { x: 0, y: 0 };
  /** Where it last stood still, and since when. */
  private rest = { x: 0, y: 0, at: 0 };
  private touch = false;
  private reach = 700;
  private size = 1;
  private grip = 0;
  private x = 0;
  private y = 0;

  /* For looking at one frame for as long as it takes. Not in the build. */
  static {
    if (import.meta.env.DEV)
      Object.assign(globalThis, {
        rewind: {
          trip: () => trip,
          pose(s: Partial<Parameters<Pad["draw"]>[0]>) {
            if (!trip) return;
            cancelAnimationFrame(trip.frame);
            Object.assign(trip, { ...s, v: s.speed ?? 0, mode: "held" });
            const now = performance.now();
            for (let i = 0; i < 40; i++) trip.carry(now + i * 16, 0.016);
            for (let i = 0; i < 4; i++)
              trip.pad?.draw(trip.shot(0.016), now + 1e5);
          },
        },
      });
  }

  constructor(
    private readonly date: HTMLElement,
    keyed: boolean,
  ) {
    slipping?.();
    trip?.end();
    this.release = occupy();
    const page = readPage();
    this.kind = this.W < 640 ? "tall" : "wide";
    this.text = book[this.kind];
    const now = Date.parse(date.getAttribute("datetime") ?? "") || Date.now();
    const whens = book.pages.map((b) => Date.parse(b.at));
    this.times = [now, ...whens];
    this.hours = this.times.map((t, i) => {
      if (!i) return 0;
      const next = i < LAST ? t - this.times[i + 1] : Infinity;
      return Math.min(this.times[i - 1] - t, next) < CLOSE ? 1 : 0;
    });
    const jump = [0.25, ...book.pages.map((b) => b.jump)];
    this.stick = jump.map((j, i) =>
      clamp(0.5 + 2.4 * Math.max(j, i ? jump[i - 1] : 0), 0, 0.96),
    );
    /* The film slows down for whatever changed the most. */
    this.reel = [0];
    for (let i = 0; i < LAST; i++)
      this.reel.push(
        this.reel[i] + 1 + 7 * Math.min(0.5, jump[i]) + (i > LAST - 3 ? 5 : 0),
      );

    const paper = readColor(page.background).slice(0, 3) as unknown as Rgb;
    const ink = readColor(getComputedStyle(document.body).color).slice(
      0,
      3,
    ) as unknown as Rgb;
    const night: Rgb = [10 / 255, 10 / 255, 10 / 255];
    const chalk: Rgb = [0.98, 0.98, 0.98];
    const span = now - whens[LAST - 1];
    this.sheets = [
      { paper, ink, foot: 0, age: 0, above: 0 },
      ...book.pages.map((b, i): Sheet => {
        const turned = b.both && !page.dark;
        const lines = this.text.pages[i];
        return {
          paper: b.light ? [1, 1, 1] : turned ? paper : night,
          ink: b.light ? night : turned ? ink : chalk,
          negative: turned ? { paper: night, ink: chalk } : undefined,
          lines: lines.length ? lines : undefined,
          foot: b.foot,
          age: (now - whens[i]) / span,
          above: book.commits - b.n,
        };
      }),
    ];
    const bright = (i: number): number => this.sheets[i].paper[1];
    this.turns = this.sheets
      .map((_, i) => i)
      .filter((i) => i < LAST && Math.abs(bright(i) - bright(i + 1)) > 0.3);
    const shot = pageCanvas(this.W * this.scale, this.H * this.scale);
    if (shot)
      paintPage(shot.ctx, page, {
        x: scrollX,
        y: scrollY,
        scale: this.scale,
        omit: (w) => date.contains(w.node),
      });
    this.picture = shot?.canvas;

    this.dial = new Dial(date);
    ({ x: this.x, y: this.y } = this.dial.home);
    this.dial.place(this.x, this.y, 1, 0);

    /* Before the friend's own, so Escape is known from the other ways out. */
    addEventListener("keydown", (e) => this.key(e), {
      capture: true,
      signal: this.hands.signal,
    });
    this.outs = easyOut(
      () => (this.soft ? this.leave() : this.end()),
      () => this.mode === "film" || this.mode === "held",
    );
    this.listen();
    this.last = this.stirred = performance.now();
    void this.unroll(page.dark, keyed);
    this.frame = requestAnimationFrame((t) => this.tick(t));
  }

  /** Put the pad where the page was. */
  private async unroll(dark: boolean, keyed: boolean): Promise<void> {
    const desk: Rgb = dark ? DARK : [0.96, 0.95, 0.932];
    let pad: Pad | Flat | undefined;
    if (!this.calm) pad = await Pad.open(this.sheets, this.text, desk);
    if (this.eyes.signal.aborted) return pad?.end();
    pad ??= new Flat(this.sheets, this.text);
    const now = performance.now();
    pad.resize(this.W, this.H, this.scale);
    if (this.picture) pad.picture(0, this.picture, now);
    const { canvas } = pad;
    canvas.style.cssText = `position:fixed;left:0;top:0;width:${this.W}px;height:${this.H}px;z-index:60;cursor:grab;touch-action:pan-y pinch-zoom`;
    canvas.setAttribute("data-capture", "skip");
    scenery(canvas, true);
    this.pad = pad;
    pad.draw(this.shot(0), now);
    document.body.append(canvas);
    if (this.mode === "hand") canvas.style.pointerEvents = "none";
    /* The line it was lifted from is its name: no new words. */
    if (keyed)
      takeKeys(canvas, this.date.parentElement?.textContent?.trim() ?? "");
    if (this.mode === "gone") canvas.style.pointerEvents = "none";
    this.at = this.last = now;
    void this.fill(pad);
  }

  /** Nearest first, two at a time, and the first page of all after the third:
   * a short pull never asks for the far ones before it needs them. */
  private async fill(pad: Pad | Flat): Promise<void> {
    const names: Array<string | number> = Array.from(
      { length: this.text.files },
      (_, i) => i,
    );
    names.splice(3, 0, "first");
    /* Decoded away from here, and handed to the card one a frame. */
    let turn = Promise.resolve();
    const frame = (): Promise<void> =>
      (turn = turn.then(
        () => new Promise((r) => requestAnimationFrame(() => r())),
      ));
    const { width, rows } = this.text;
    const one = async (): Promise<void> => {
      for (;;) {
        const n = names.shift();
        if (n === undefined) return;
        const blob = await fetched(`${this.kind}-${n}`);
        if (!blob || this.eyes.signal.aborted) continue;
        const sizes = n === "first" || pad instanceof Flat ? [1] : [1, 2, 4];
        const bmps = await Promise.all(
          sizes.map((by) =>
            by === 1
              ? createImageBitmap(blob)
              : createImageBitmap(blob, {
                  resizeWidth: width / by,
                  resizeHeight: rows / by,
                  resizeQuality: "medium",
                }),
          ),
        ).catch(() => undefined);
        if (!bmps) continue;
        await frame();
        const now = performance.now();
        const live = !this.eyes.signal.aborted;
        if (live) {
          if (n === "first") pad.picture(LAST, bmps[0], now);
          else if (pad instanceof Flat) pad.file(Number(n), bmps[0]);
          else pad.file(Number(n), bmps, now);
          this.busy = Math.max(this.busy, now + 260);
        }
        if (!live || pad instanceof Pad) for (const b of bmps) b.close();
      }
    };
    await Promise.all([one(), one()]);
  }

  /* ---- hands ---- */

  private listen(): void {
    const { signal } = this.hands;
    const eyes = this.eyes.signal;
    const cut = (): void => this.end();
    addEventListener("resize", cut, { signal: eyes });
    addEventListener("scroll", cut, { signal: eyes, passive: true });
    document.addEventListener("visibilitychange", cut, { signal: eyes });
    addEventListener("wheel", (e) => this.wheel(e), {
      signal,
      passive: false,
      capture: true,
    });
    addEventListener("pointermove", (e) => this.move(e), {
      signal,
      capture: true,
    });
    addEventListener("pointerdown", (e) => this.down(e), {
      signal,
      capture: true,
    });
    addEventListener("pointerup", (e) => this.up(e), { signal, capture: true });
    addEventListener("pointercancel", () => this.id !== undefined && cut(), {
      signal,
      capture: true,
    });
  }

  private id: number | undefined;
  private dragged = false;
  private base = 0;

  /** The date is in someone's hand. `e` is where they are with it now, and
   * `from` where they took it. */
  hold(e: PointerEvent, from: { x: number; y: number }): void {
    this.mode = "hand";
    this.id = e.pointerId;
    this.touch = e.pointerType === "touch";
    this.grab.x = clamp(from.x - this.dial.home.x, 0, this.dial.width);
    this.grab.y = clamp(from.y - this.dial.home.y, 0, this.dial.height);
    this.start.x = from.x;
    this.start.y = from.y;
    this.hand.x = e.clientX;
    this.hand.y = e.clientY;
    /* The first commit is a long pull and not an impossible one. */
    const far = Math.hypot(
      Math.max(from.x, this.W - from.x),
      Math.max(from.y, this.H - from.y),
    );
    this.reach = this.touch ? Math.min(far * 0.8, 350) : far * 0.78;
    this.date.style.cursor = "grabbing";
    try {
      this.date.setPointerCapture(e.pointerId);
    } catch {
      /* It has already let go; `up` will say so. */
    }
  }

  private move(e: PointerEvent): void {
    this.eye = [(e.clientX / this.W) * 2 - 1, 1 - (e.clientY / this.H) * 2];
    if (e.pointerId !== this.id) return;
    this.hand.x = e.clientX;
    this.hand.y = e.clientY;
    this.stirred = performance.now();
    if (this.mode !== "held" && this.mode !== "film") return;
    const [dx, dy] = [e.clientX - this.start.x, e.clientY - this.start.y];
    if (!this.dragged) {
      if (Math.hypot(dx, dy) < 6) return;
      this.dragged = true;
      this.take();
    }
    /* Up and left is back, the way the date was first pulled. */
    const s = -(dx * 0.8 + dy);
    this.goal = clamp(
      this.base + (s / 58) * (1 + Math.abs(s) / 420),
      -0.4,
      LAST,
    );
    if (s > 0) this.aim(dx, dy);
  }

  private down(e: PointerEvent): void {
    if (this.mode !== "film" && this.mode !== "held") return;
    if (e.button || this.id !== undefined) return;
    this.id = e.pointerId;
    this.dragged = false;
    this.base = this.p;
    this.start.x = this.hand.x = e.clientX;
    this.start.y = this.hand.y = e.clientY;
  }

  private up(e: PointerEvent): void {
    if (e.pointerId !== this.id) return;
    this.id = undefined;
    if (this.mode === "hand") {
      /* The click that follows is the end of this, and not a new ask. */
      spend();
      this.home();
    } else if (!this.dragged) {
      spend();
      swallow();
      this.leave();
    } else {
      /* Thrown, it runs on, and stops on a page. */
      this.goal = Math.round(clamp(this.p + this.v * 0.22, 0, LAST));
      this.stirred = performance.now();
      if (this.goal === 0) this.home();
    }
  }

  private wheel(e: WheelEvent): void {
    if (e.ctrlKey || (this.mode !== "film" && this.mode !== "held")) return;
    e.preventDefault();
    this.take();
    const unit = e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? this.H : 1;
    const d =
      (Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * unit;
    /* Down the page is back through it. */
    this.goal = clamp(this.goal + clamp(d, -160, 160) / 90, -2, LAST);
    this.quiet = performance.now() + 170;
    if (this.goal <= -2) this.leave();
  }

  private key(e: KeyboardEvent): void {
    this.soft = e.key === "Escape";
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (this.mode !== "film" && this.mode !== "held") return;
    const by: Record<string, number> = {
      ArrowLeft: 1,
      ArrowDown: 1,
      ArrowRight: -1,
      ArrowUp: -1,
      PageDown: 5,
      PageUp: -5,
      Home: -LAST,
      End: LAST,
    };
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (!e.repeat) this.leave();
    } else if (e.key in by) {
      e.preventDefault();
      this.step(by[e.key]);
    }
  }

  step(by: number): void {
    this.take();
    const to = Math.round(this.goal) + by;
    if (to <= 0) return this.home();
    this.goal = Math.min(LAST, to);
  }

  /** The reader has it now, from wherever it had got to. */
  private take(): void {
    this.stirred = performance.now();
    if (this.mode === "held") return;
    this.mode = "held";
    this.goal = this.p + this.v * 0.12;
  }

  private aim(dx: number, dy: number): void {
    const d = Math.hypot(dx, dy);
    if (d < 8) return;
    const up = Math.max(0.22, -dy / d);
    const n = Math.hypot(dx / d, up);
    this.want = [dx / d / n, up / n];
  }

  /* ---- time ---- */

  film(): void {
    this.mode = "film";
    this.at = performance.now();
  }

  private home(): void {
    if (this.mode === "home" || this.mode === "gone") return;
    this.date.style.cursor = "grab";
    this.mode = "home";
    /* Let go on a heavy sheet, it hangs a moment before it falls. */
    this.at = Math.max(
      performance.now(),
      this.heavy(this.p) ? this.crossed + 600 : 0,
    );
    this.from = this.p;
    if (this.calm || !this.pad) this.end();
    else if (this.pad) this.pad.canvas.style.pointerEvents = "none";
  }

  /** The page is theirs from this very press. What is left is a flick of paper
   * over it that nobody can touch. */
  private leave(): void {
    if (this.mode === "gone") return;
    this.free();
    if (this.calm || !this.pad || this.p < 0.02) return this.end();
    this.mode = "gone";
    this.at = performance.now();
    this.from = this.p;
    const { canvas } = this.pad;
    scenery(canvas);
    canvas.style.pointerEvents = "none";
    /* By the clock on the wall as well, for a machine too busy to draw it. */
    setTimeout(() => this.end(), 400);
  }

  private free(): void {
    if (this.hands.signal.aborted) return;
    this.hands.abort();
    this.outs();
    this.release();
    this.date.style.cursor = "grab";
  }

  end(): void {
    if (this.eyes.signal.aborted) return;
    cancelAnimationFrame(this.frame);
    this.eyes.abort();
    this.pad?.end();
    this.dial.end();
    this.free();
    if (trip === this) trip = undefined;
  }

  /** Where a pull of so many sheets settles: every version has a dip. */
  private dip(g: number): number {
    const i = Math.min(LAST - 1, Math.floor(g));
    const u = g - i;
    const s = this.stick[i] + (this.stick[i + 1] - this.stick[i]) * u;
    return i + u - (s * Math.sin(2 * Math.PI * u)) / (2 * Math.PI);
  }

  private wish(now: number): void {
    const t = (now - this.at) / 1000;
    if (this.mode === "hand") {
      const [dx, dy] = [this.hand.x - this.start.x, this.hand.y - this.start.y];
      const d = Math.max(0, Math.hypot(dx, dy) - 5);
      const first = this.reach / 95;
      const g = d / 95 + (d / this.reach) ** 2 * Math.max(1, LAST - first);
      this.goal = this.dip(clamp(g, 0, LAST));
      /* A hand that has stopped near a page means that page. */
      const [ax, ay] = [this.hand.x - this.rest.x, this.hand.y - this.rest.y];
      if (Math.hypot(ax, ay) > 3)
        this.rest = { x: this.hand.x, y: this.hand.y, at: now };
      const whole = Math.round(this.goal);
      if (now - this.rest.at > 90 && Math.abs(whole - this.goal) < 0.36)
        this.goal = whole;
      this.aim(dx, dy);
    } else if (this.mode === "film") {
      const u = clamp(t / FILM);
      const w = (u * 0.7 + 0.3 * u * u * (3 - 2 * u)) * this.reel[LAST];
      let i = 0;
      while (i < LAST - 1 && this.reel[i + 1] < w) i++;
      this.goal = i + (w - this.reel[i]) / (this.reel[i + 1] - this.reel[i]);
      this.want = [0.34 * Math.cos(t * 1.1), 0.94];
      if (t > FILM + LOOK) this.home();
    } else if (this.mode === "held" && this.id === undefined) {
      if (this.quiet && now > this.quiet) {
        this.quiet = 0;
        this.goal = Math.round(clamp(this.goal, 0, LAST));
        if (!this.goal) this.home();
      }
      if (now - this.stirred > IDLE_MS) this.home();
    }
  }

  /** 0 where black lies on white or white on black .. 1 well away from it.
   * Those are heavy sheets: they turn slowly, and one at a time, because three
   * white ones in the air over a black one are three flashes. */
  private get loose(): number {
    const d = Math.min(...this.turns.map((i) => Math.abs(this.p - i - 0.5)));
    return smooth(1, 3.5, d);
  }

  /** Where such a sheet is in the air. */
  private heavy(p: number): boolean {
    return this.turns.some((i) => p > i - 0.5 && p < i + 2.2);
  }

  /* FLASHES. One pass over a heavy sheet is a flash and a half to the eye, so
     a hand that shakes it back and forth would be a strobe. It may set out
     over one, or turn round on it, once in SEAM ms and no more. Until then the
     paper waits where it is, however hard it is pulled. */
  private crossed = -1e9;
  private way = 0;
  private shaken = -1e9;
  private barred(next: number, now: number): boolean {
    const way = Math.sign(next - this.p);
    if (!way || !this.heavy(next)) return false;
    const turning = way !== this.way && Math.abs(this.goal - this.p) > 0.08;
    if (this.heavy(this.p) && !turning) return false;
    if (now - this.crossed < SEAM) {
      this.shaken = now;
      return true;
    }
    this.crossed = now;
    this.way = way;
    return false;
  }

  private run(now: number, dt: number): void {
    const was = this.p;
    if (this.mode === "home" || this.mode === "gone") {
      const T =
        this.mode === "gone" ? 0.3 : clamp(0.55 + this.from * 0.028, 0, 1.65);
      const u = clamp((now - this.at) / 1000 / T);
      this.p = this.from * (1 - u ** 1.7) ** 1.75;
      if (u >= 1) this.p = 0;
      this.v = (this.p - was) / dt;
    } else if (this.calm) {
      const to = Math.round(clamp(this.goal, 0, LAST));
      const over = this.turns.some((i) => this.p > i !== to > i);
      if (!over || now - this.crossed > SEAM) this.p = to;
      if (over && this.p === to) this.crossed = now;
      this.v = 0;
    } else {
      const n = Math.ceil(dt / 0.004);
      const h = dt / n;
      for (let i = 0; i < n; i++) {
        const top = 4.5 + (TOP - 4.5) * this.loose;
        const a = PULL * PULL * (this.goal - this.p) - 2 * EASE * PULL * this.v;
        this.v = clamp(this.v + a * h, -top, top);
        if (this.barred(this.p + this.v * h, now)) this.v = 0;
        this.p += this.v * h;
        if (this.p < 0) [this.p, this.v] = [0, Math.max(0, this.v)];
        if (this.p > LAST) [this.p, this.v] = [LAST, Math.min(0, this.v)];
      }
      if (
        Math.abs(this.goal - this.p) < 0.0015 &&
        Math.abs(this.v) < 0.02 &&
        this.goal >= 0
      )
        [this.p, this.v] = [this.goal, 0];
    }
    if (!this.calm && Math.floor(was) !== Math.floor(this.p))
      this.riffle.flick(Math.abs(this.v));
  }

  private shot(dt: number): Parameters<Pad["draw"]>[0] {
    const { p, spread, open, rush, dir, lean, v } = this;
    return { p, spread, open, rush, dir, lean, speed: v, dt };
  }

  private tick(now: number): void {
    this.frame = requestAnimationFrame((t) => this.tick(t));
    const dt = clamp((now - this.last) / 1000, 0.001, 0.05);
    this.last = now;
    const { pad } = this;
    const before = [
      this.p,
      this.open,
      this.spread,
      this.rush,
      ...this.lean,
      ...this.dir,
    ];
    if (pad) {
      this.wish(now);
      this.run(now, dt);
    }
    const speed = Math.abs(this.v);
    this.spread +=
      (1 + 4.6 * smooth(0, 11, speed) * this.loose - this.spread) *
      near(dt, 0.12);
    if (speed < 0.05 && this.spread < 1.004) this.spread = 1;
    /* Held back, it is still being shaken: neither the light nor the camera
       comes and goes. */
    const shaken = now - this.shaken < 700;
    const fast = shaken ? 1 : smooth(0.5, 2, speed);
    this.rush += (fast - this.rush) * near(dt, fast > this.rush ? 0.04 : 0.4);
    /* It never quite sits down while it is on its way. */
    const away =
      Math.max(
        smooth(0, 9, speed),
        0.3 * smooth(0, 1.2, speed),
        shaken ? this.open : 0,
      ) * smooth(0, 1.6, this.p);
    this.open += (away - this.open) * near(dt, away > this.open ? 0.16 : 0.34);
    if (this.mode === "home" || this.mode === "gone")
      this.open = Math.min(this.open, smooth(0, 3.2, this.p));
    if (this.open < 0.0008) this.open = 0;
    for (const k of [0, 1] as const) {
      this.dir[k] += (this.want[k] - this.dir[k]) * near(dt, 0.14);
      this.lean[k] += (this.eye[k] - this.lean[k]) * near(dt, 0.2);
    }

    this.carry(now, dt);

    const homing = this.mode === "home" || this.mode === "gone";
    if (homing && this.p === 0) {
      if (this.mode === "home") this.riffle.land();
      return this.end();
    }
    if (!pad) return;
    if (this.mode === "gone")
      pad.canvas.style.opacity = String(
        1 - smooth(0.12, 0.3, (now - this.at) / 1000),
      );
    /* Nothing has moved, so there is nothing to draw. */
    const after = [
      this.p,
      this.open,
      this.spread,
      this.rush,
      ...this.lean,
      ...this.dir,
    ];
    const stays = this.open === 0 ? 4 : after.length;
    if (after.some((v, i) => i < stays && Math.abs(v - before[i]) > 1e-4))
      this.busy = Math.max(this.busy, now + 160);
    if (now < this.busy) {
      pad.draw(this.shot(dt), now);
      if (this.lit++ > 4 && pad instanceof Pad && this.pace.late()) {
        const next = coarser(this.scale);
        if (next < this.scale) {
          pad.lull.first(() => pad.resize(this.W, this.H, (this.scale = next)));
          /* The frames it leaves out are drawn again afterwards. */
          this.busy = Math.max(this.busy, now + 1200);
        }
      }
    }
    this.speak(now);
  }

  /** The date: where it is, how big, and what it says. */
  private carry(now: number, dt: number): void {
    const { home, width, height } = this.dial;
    const homing = this.mode === "home" || this.mode === "gone";
    const i = Math.min(LAST - 1, Math.floor(this.p));
    const f = this.p - i;
    const mix = (a: number[]): number => a[i] + (a[i + 1] - a[i]) * f;
    this.dial.show(
      mix(this.times),
      i < LAST ? smooth(0, 1, mix(this.hours)) : 0,
      now,
      this.calm,
    );
    /* Big enough to read over anything, and no wider than the window. */
    const wide = width * 1.6;
    const big = Math.min(this.touch ? 2 : 1.9, (this.W - 32) / wide);
    let to = big;
    let hold = 1;
    if (homing) {
      const u = clamp(
        (now - this.at) / 1000 / (this.mode === "gone" ? 0.3 : 0.55),
      );
      to = 1;
      hold = 0;
      this.size += (to - this.size) * near(dt, 0.09);
      this.grip += (0 - this.grip) * near(dt, 0.09);
      if (u >= 1) [this.size, this.grip] = [1, 0];
      const k = u >= 1 ? 1 : near(dt, 0.085);
      this.x += (home.x - this.x) * k;
      this.y += (home.y - this.y) * k;
      this.dial.place(this.x, this.y, this.size, this.grip);
      return;
    }
    const k = this.calm ? 1 : near(dt, 0.075);
    this.size += (to - this.size) * k;
    this.grip += (hold - this.grip) * k;
    if (this.mode === "hand") {
      this.x = this.hand.x - this.grab.x * this.size;
      this.y =
        this.hand.y -
        this.grab.y * this.size -
        (this.touch ? 58 * this.grip : 0);
    } else {
      this.x += (home.x - this.x) * k;
      this.y += (home.y - (this.size - 1) * height - this.y) * k;
    }
    const pad = 12;
    const w = width * this.size * (1 + 0.55 * mix(this.hours));
    this.dial.place(
      clamp(this.x, pad, Math.max(pad, this.W - w - pad)),
      clamp(this.y, pad, this.H - height * this.size - pad),
      this.size,
      this.grip,
    );
  }

  /** Say where it has come to rest, and only there. */
  private speak(now: number): void {
    const at = Math.round(this.p);
    if (this.v || this.mode !== "held" || at === this.told) return;
    if (now - this.stirred < 350) return;
    this.told = at;
    say(
      new Date(this.times[at])
        .toLocaleDateString("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: "Asia/Kolkata",
        })
        .toLowerCase(),
    );
  }
}

/* ---- the ways in ---- */

/** Whatever a hand has just done to the date. Nothing at all: it has rested. */
export function on(date: HTMLElement, e?: Event): void {
  if (!e) return slip(date);
  if (/^pointer(enter|move)$/.test(e.type))
    return still.matches ? undefined : warmPad();
  if (!free(e as MouseEvent)) return;
  if (e instanceof PointerEvent && e.type === "pointerdown") {
    if (!e.button) hold(date, e);
  } else if (e.type === "click") run(date);
  else if (e instanceof KeyboardEvent && /^Arrow[LD]/.test(e.key)) run(date, 1);
}

/** Rested on: it slips a day or two, and catches itself. */
function slip(date: HTMLElement): void {
  if (trip || slipping) return;
  const dial = new Dial(date);
  const now = Date.parse(date.getAttribute("datetime") ?? "") || Date.now();
  const days = 1.25 + Math.random() * 0.9;
  const t0 = performance.now();
  const off = new AbortController();
  let frame = 0;
  const end = (): void => {
    cancelAnimationFrame(frame);
    off.abort();
    dial.end();
    slipping = undefined;
  };
  slipping = end;
  const { x, y } = dial.home;
  const tick = (t: number): void => {
    const s = (t - t0) / 1000;
    /* It gives slowly, hangs, and is snatched back. */
    const out = smooth(0, 0.62, s);
    const back = clamp((s - 0.86) / 0.3);
    const snap = 1 - (1 - back) ** 3;
    if (back >= 1) return end();
    dial.slip(now, days * out * (1 - snap));
    dial.place(x, y, 1, 0);
    frame = requestAnimationFrame(tick);
  };
  tick(t0);
  const o = { signal: off.signal };
  addEventListener("scroll", end, { ...o, passive: true });
  addEventListener("resize", end, o);
  addEventListener("pointerdown", end, { ...o, capture: true });
  addEventListener("keydown", end, { ...o, capture: true });
  addEventListener("beforeprint", end, o);
  document.addEventListener("visibilitychange", end, o);
}

/** Taken hold of. Nothing has happened until it moves. */
function hold(date: HTMLElement, e: PointerEvent): void {
  const from = { x: e.clientX, y: e.clientY };
  const finger = e.pointerType === "touch";
  const off = new AbortController();
  const o = { signal: off.signal, capture: true };
  const done = (): void => {
    off.abort();
    if (finger) date.style.userSelect = "";
  };
  /* A long press would select it. */
  if (finger) date.style.userSelect = "none";
  addEventListener(
    "pointermove",
    (m) => {
      if (m.pointerId !== e.pointerId) return;
      /* It was let go before this had even loaded. */
      if (!m.buttons) return done();
      const [dx, dy] = [m.clientX - from.x, m.clientY - from.y];
      /* A thumb going up or down is scrolling, and always was. */
      if (
        finger
          ? Math.abs(dx) < 9 || Math.abs(dx) < Math.abs(dy)
          : Math.hypot(dx, dy) < 5
      )
        return;
      done();
      if (isOccupied()) return;
      trip = new Trip(date, false);
      trip.hold(m, from);
    },
    o,
  );
  addEventListener("pointerup", done, o);
  addEventListener("pointercancel", done, o);
}

/** Pressed: the film, or with `step` one version at a time. */
function run(date: HTMLElement, step?: number): void {
  if (isOccupied()) return;
  const keyed = document.activeElement === date;
  trip = new Trip(date, keyed);
  if (step) trip.step(step);
  else if (still.matches) trip.step(LAST);
  else trip.film();
}
