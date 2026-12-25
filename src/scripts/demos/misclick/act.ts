/**
 * THE FIGHT ON THIS PAGE. See ../misclick.ts for what this act is and why. The
 * game itself is in ./sim, ./render and ./audio; this is the page around it.
 */
import { easyOut, spend } from "@/scripts/friend";
import { Pace, snug } from "@/scripts/gl-rig";
import { swallow } from "@/scripts/let-go";
import { isMuted, play, stopAll } from "@/scripts/sound";
import type { Ask } from "../doors";
import { develop, ink, read, type Plate } from "../page-photo";
import { FRAME } from "./desktop";
import { stands, windows } from "./page";
import { SKINS } from "./render/bitmaps";
import { paint, PLAYER, PLAYER_NAMES, THEMES } from "./render/palette";
import { bodyOffset, type Roster, type View } from "./render/scene";
import type { Place, Share } from "./render/stage";
import { drop, hold, hopeless, sharp, warm as warmRig, type Rig } from "./rig";
import { createHand, type Bot } from "./sim/body";
import { DT, H, W, type Input, type Mode, type State } from "./sim/types";
import { clone, createRound, step } from "./sim/world";
import type { Heard } from "./sound";

/** JASS'S KNOBS. `full` is the game's own mix, which ends near full scale. */
const LOUD = { tier: "full", level: 0.42 } as const;
const MODE: Mode = "flail";
/** The desktop: misclick's own first one. */
const THEME = THEMES[0];
/** The room a little darker than the game's own. A swing of the light is a flash
    by how much brighter it makes the wallpaper, whatever it's next to. */
const CALM = 0.7;
/** The page's words, printed on it. */
const PRINT = "#3a3d45";

/** misclick's arena, which is how many of the game's pixels a window gets. */
const PIXELS = 640 * 360;

/* The lights going down, in ms from the press. */
const COARSE_MS = 280;
const DIM = [120, 700] as const;
const TAKE = [230, 860] as const;
/** The round's clock starts while the page is still going. */
const BELL_MS = 330;
/** What the page is left with when its lights are down. */
const DARK = 0.5;

/** The winner is looked at for this long, and then it's a page again. */
const WON_S = 2.75;
const BACK_MS = 820;
/** Asked for, it comes back at once. */
const GONE_MS = 170;

/** A whisper, with the dark coming down and lifting inside it. */
const DUEL_MS = 5000;
const DUSK_MS = 420;
/** How much of the light is left in it. */
const HUSH = 0.24;
/** How tall the pool is, in the page's pixels. */
const POOL = 330;

/** This far with a finger is a drag, and not the way out. */
const DRAG = 10;
/** This far with a mouse and somebody is there. */
const STIR = 3;

const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const ease = (v: number): number => v * v * (3 - 2 * v);
const ramp = (t: number, [a, b]: readonly [number, number]): number =>
  ease(clamp((t - a) / (b - a)));

let running: (() => void) | undefined;
let leaving: Animation | undefined;

/** Start everything towards us, once a pointer is on the row. */
export function warm(sounds: boolean): void {
  if (running) return;
  void warmRig();
  if (sounds && !calm && !isMuted())
    void import("./sound").then((m) => m.prepare()).catch(() => {});
}

/** Ends whatever is on. Safe when nothing is. */
export function end(): void {
  running?.();
}

/* The game writes nothing but numbers and a cursor, so one is enough to say
   what everybody is called: visitors are their colour, as in the game. */
const seats = (bots: Bot[], me: number): Roster => {
  const out: Roster = [null, null, null, null];
  if (me === 0) out[0] = { name: PLAYER_NAMES[0], skin: 0 };
  bots.forEach((b, i) => {
    out[i + 1] = { name: b.name, skin: i + 1 };
  });
  return out;
};

export async function perform(row: HTMLElement, ask: Ask): Promise<void> {
  let rig = await warmRig();
  if (rig?.gl.isContextLost()) {
    drop();
    rig = await warmRig();
  }
  if (!rig) {
    /* No card, or one that can't. The row is a row again. If it only went wrong
       this once, there's nothing to see and the row can still be pressed. */
    if (hopeless) row.removeAttribute("data-acts");
    return;
  }
  const release = ask.stage();
  if (!release) return hold(false);
  hold(true);
  leaving?.cancel();
  leaving = undefined;
  if (ask.at) round(row, rig, ask, release);
  else duel(row, rig, ask, release);
}

/* ---- what both doors need ---- */

interface Sheet {
  live: boolean;
  /** Everything it listens to goes with it. */
  over: AbortController;
  stop(): void;
  /** The page is back already, so there's nothing to fade. */
  done(): void;
}

function raise(rig: Rig, ask: Ask, release: () => void, bye: () => void) {
  const { canvas } = rig;
  const w = document.documentElement.clientWidth;
  const h = innerHeight;
  const per = sharp(w, h);
  snug(canvas, w * per, h * per);
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = `position:fixed;left:0;top:0;width:${w}px;height:${h}px;z-index:60;touch-action:none;forced-color-adjust:none;user-select:none;-webkit-user-select:none`;
  const over = new AbortController();
  const lay = (fade: boolean): void => {
    if (!sheet.live) return;
    sheet.live = false;
    running = undefined;
    release();
    over.abort();
    off();
    bye();
    canvas.style.pointerEvents = "none";
    canvas.style.cursor = "";
    const away = (): void => {
      if (leaving === gone) leaving = undefined;
      canvas.remove();
      rig.stage.setPhoto();
      hold(false);
    };
    const gone = canvas.animate(
      { opacity: 0 },
      { duration: fade && !calm ? GONE_MS : 0, fill: "forwards" },
    );
    leaving = gone;
    gone.onfinish = () => {
      away();
      gone.cancel();
    };
  };
  const sheet: Sheet = {
    live: true,
    over,
    stop: () => lay(true),
    done: () => lay(false),
  };
  running = sheet.stop;
  const off = easyOut(
    () => {
      if (ask.at) swallow();
      sheet.stop();
    },
    ask.at ? (e) => e.pointerType === "touch" : ask.louder,
  );
  const y0 = scrollY;
  const { signal } = over;
  addEventListener("scroll", () => Math.abs(scrollY - y0) > 4 && sheet.stop(), {
    signal,
    passive: true,
  });
  addEventListener("resize", sheet.stop, { signal });
  document.addEventListener(
    "visibilitychange",
    () => document.hidden && sheet.stop(),
    { signal },
  );
  canvas.addEventListener(
    "webglcontextlost",
    () => {
      sheet.done();
      drop();
    },
    { signal },
  );
  return { sheet, w, h, per };
}

/** The page's words where they are, printed on the wallpaper. */
const printed =
  (plate: Plate, place: Place, per: number) =>
  (c: CanvasRenderingContext2D): void => {
    c.save();
    c.translate(-place.left / place.fat, -place.top / place.fat);
    c.scale(per / place.fat, per / place.fat);
    ink(c, plate, PRINT);
    c.restore();
  };

/** misclick's clock: sixty ticks a second whatever the screen does. */
class Clock {
  prev: State;
  private spare = 0;
  constructor(public s: State) {
    this.prev = s;
  }
  run(
    dt: number,
    hands: (s: State) => (Input | undefined)[],
    heard: (e: ReturnType<typeof step>[number]) => void,
  ): void {
    this.spare += Math.min(dt, 0.1);
    while (this.spare >= DT) {
      this.spare -= DT;
      this.prev = clone(this.s);
      for (const e of step(this.s, hands(this.s))) heard(e);
    }
  }
  get blend(): number {
    return this.spare / DT;
  }
}

/** `bright` is a room lit up for a winner, `dim` one turned down to a whisper. */
function paintFrame(
  rig: Rig,
  view: View,
  share: Share,
  bright: number,
  dim = 1,
): void {
  const { stage, scene } = rig;
  const [r, g, b] = THEME.ambient;
  stage.render(
    {
      camera: scene.camera,
      sky: THEME.sky,
      night: THEME.night,
      ambient: [r + bright, g + bright, b + bright],
      exposure: THEME.exposure * CALM * dim * scene.level,
      time: view.now,
      crumble: 0.012,
      glitch: scene.glitch,
      torn: scene.torn,
    },
    share,
  );
}

/** Four tenths of a second for the lamps to come up, in a still picture. In as
    few frames as that takes: all of them are handed over at once, and the page
    stood still for a quarter of a second behind twenty-four. */
const warmed = (draw: (now: number, dt: number) => void): void => {
  for (let k = 0; k < 4; k++) draw(1000 + k * 100, 0.1);
};

/* ---- the press: a round in the whole window ---- */

function round(
  row: HTMLElement,
  rig: Rig,
  ask: Ask,
  release: () => void,
): void {
  const { stage, scene, desk, canvas } = rig;
  const handle = row.querySelector(":scope > a + span");
  /* A key presses nowhere, and whoever pressed it has no cursor in this. */
  const keyed = document.activeElement === handle;
  const me = keyed || calm ? -1 : 0;
  let heard: Heard | undefined;
  let sounding = false;
  let raf = 0;

  const { sheet, per } = raise(rig, ask, release, () => {
    cancelAnimationFrame(raf);
    if (sounding) stopAll();
    setTimeout(() => heard?.stop(), 150);
  });
  const { signal } = sheet.over;

  /* ---- the arena, set in this window ---- */

  const plate = read();
  const fat = Math.max(
    2,
    Math.round(Math.sqrt((canvas.width * canvas.height) / PIXELS)),
  );
  const place: Place = {
    fat,
    left: FRAME.side * fat,
    top: FRAME.top * fat,
    w: Math.floor(canvas.width / fat) - FRAME.side * 2,
    h: Math.floor(canvas.height / fat) - FRAME.top - FRAME.bottom,
  };
  const mouse = { x: ask.at!.x - scrollX, y: ask.at!.y - scrollY };
  const from = { ...mouse };
  let stirred = false;
  const hot = bodyOffset(0);
  const hand = (): { x: number; y: number } => {
    const [x, y] = stage.toWorld(mouse.x * per, mouse.y * per);
    return { x: x + hot[0], y: y + hot[1] };
  };

  stage.size(place);
  stage.setPhoto(develop(plate, per));
  const { panes, pages } = windows(
    place,
    per,
    hand(),
    stage.atlas.smallWidth,
    row,
  );
  stage.atlas.setPages(pages);
  scene.framed = true;
  scene.clear();
  scene.ground(THEME, printed(plate, place, per));
  stage.clearSmear();

  /* ---- who is in it ---- */

  const seed = Math.floor(Math.random() * 1e9);
  const kind = seed % 7;
  const bots = [createHand(kind, seed), createHand(kind + 3, seed + 1)];
  const [one, two] = stands(place, panes, hand());
  const at = hand();
  const clock = new Clock(
    createRound(
      seed,
      MODE,
      [
        me === 0
          ? [
              Math.min(W - 8, Math.max(8, at.x)),
              Math.min(H - 8, Math.max(8, at.y)),
            ]
          : null,
        one,
        two,
      ],
      panes,
    ),
  );
  if (me === 0) clock.s.players[0].away = 1;
  const roster = seats(bots, me);
  const hands = (s: State): (Input | undefined)[] => [
    me === 0 ? { ...hand(), b: 0 } : undefined,
    ...bots.map((b, i) => b.think(s, i + 1)),
  ];

  /* ---- the hand ---- */

  const moved = (e: PointerEvent): void => {
    if (!e.isPrimary) return;
    /* Under a finger the cursor would be invisible, so it rides above it, less
       and less towards the bottom edge. */
    const y = (e.clientY * per - place.top) / fat;
    const lift = e.pointerType === "touch" ? 46 * clamp((H - y) / 80) : 0;
    mouse.x = e.clientX - lift * 0.6;
    mouse.y = e.clientY - lift;
    if (stirred || me < 0) return;
    if (Math.hypot(mouse.x - from.x, mouse.y - from.y) < STIR) return;
    stirred = true;
    const p = clock.s.players[0];
    p.away = 0;
    p.safe = 0.6;
  };
  addEventListener("pointermove", moved, { signal, passive: true });
  let down: { x: number; y: number; far: number } | undefined;
  addEventListener(
    "pointerdown",
    (e) => {
      if (e.pointerType !== "touch" || !e.isPrimary) return;
      down = { x: e.clientX, y: e.clientY, far: 0 };
      if (stirred) moved(e);
    },
    { signal },
  );
  addEventListener(
    "pointermove",
    (e) => {
      if (down && e.isPrimary)
        down.far = Math.max(
          down.far,
          Math.hypot(e.clientX - down.x, e.clientY - down.y),
        );
    },
    { signal, passive: true },
  );
  addEventListener(
    "pointerup",
    (e) => {
      if (!down || !e.isPrimary) return;
      const { far } = down;
      down = undefined;
      if (far > DRAG) return;
      spend();
      swallow();
      sheet.stop();
    },
    { signal },
  );
  for (const type of ["touchmove", "contextmenu"] as const)
    canvas.addEventListener(type, (e) => e.preventDefault(), {
      signal,
      passive: false,
    });

  /* ---- the sound ---- */

  /* The count-in, for sound that turned up after it began. */
  const opening = {
    type: "intro",
    tick: 0,
    x: 0,
    y: 0,
    a: -1,
    b: -1,
    v: 1,
    vx: 0,
    vy: 0,
  } as const;
  if (!calm && !isMuted())
    play({
      ...LOUD,
      /* It has a room of its own. */
      room: 0,
      synth: (c, out) => {
        sounding = true;
        void import("./sound")
          .then(async (m) => {
            const tape = await m.prepare();
            if (!sheet.live) return;
            heard = m.start(c, out, tape);
            if (clock.s.phase !== "outro") heard.event(opening, me);
          })
          .catch(() => {});
      },
    });
  /* ---- the frames ---- */

  const share: Share = {
    shown: 0,
    block: 1,
    lights: 1,
    spot: [mouse.x * per, mouse.y * per, 1],
  };
  const reach = (x: number, y: number): number =>
    Math.max(
      ...[
        [0, 0],
        [canvas.width, 0],
        [0, canvas.height],
        [canvas.width, canvas.height],
      ].map(([a, b]) => Math.hypot(a - x, b - y)),
    );
  share.spot[2] = reach(share.spot[0], share.spot[1]);
  const pace = new Pace();
  let last = 0;
  let t0 = 0;
  /** When the page started coming back. */
  let dawn = 0;

  const draw = (now: number, dt: number): void => {
    const view: View = {
      s: clock.s,
      prev: clock.prev,
      blend: clock.blend,
      me,
      hand: hand(),
      roster,
      now: now / 1000,
      dt,
    };
    scene.draw(view);
    desk.draw(view);
    /* Out of the fight, you still have a pointer. */
    if (me === 0 && !clock.s.players[0].alive) {
      const { x, y } = view.hand;
      stage.over(stage.atlas.cursor(SKINS[0]), x, y, { alpha: 0.55 });
    }
    const { s } = clock;
    const won = s.phase === "outro" ? ease(clamp((s.time - 0.7) / 1.6)) : 0;
    paintFrame(rig, view, share, won * 0.13);
  };

  const frame = (now: number): void => {
    if (!sheet.live) return;
    raf = requestAnimationFrame(frame);
    t0 ||= now;
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0);
    last = now;
    const t = now - t0;
    if (dawn) {
      const u = (now - dawn) / BACK_MS;
      if (u >= 1) return sheet.done();
      share.shown = 1 - ease(clamp(u / 0.62));
      share.gone = clamp(u / 0.55);
      if (u > 0.5) canvas.style.cursor = "";
      share.lights = DARK + (1 - DARK) * ease(clamp((u - 0.1) / 0.6));
      share.block = Math.max(
        1,
        Math.round(fat * (1 - clamp((u - 0.55) / 0.4))),
      );
    } else {
      share.shown = ramp(t, TAKE);
      share.lights = 1 - (1 - DARK) * ramp(t, DIM);
      share.block = Math.max(
        1,
        Math.round(1 + (fat - 1) * clamp(t / COARSE_MS)),
      );
    }
    if (t < BELL_MS) {
      if (me === 0) {
        const { x, y } = hand();
        stage.over(stage.atlas.cursor(SKINS[0]), x, y, {
          tint: paint(PLAYER[0]),
        });
      }
      scene.camera.x = stage.home.x;
      scene.camera.y = stage.home.y;
      paintFrame(rig, { now: now / 1000 } as View, share, 0);
      return;
    }
    clock.run(dt, hands, (e) => {
      const view = { s: clock.s, roster, now: now / 1000 } as View;
      scene.event(e, view);
      if (e.type !== "intro") heard?.event(e, me);
    });
    draw(now, dt);
    heard?.frame(clock.s, me, dt);
    if (!dawn && clock.s.phase === "outro" && clock.s.time > WON_S) {
      dawn = now;
      const w = clock.s.players[clock.s.winners[0] ?? 0];
      const x = place.left + w.x * fat;
      const y = place.top + w.y * fat;
      share.spot = [x, y, reach(x, y)];
    }
    if (pace.late()) stage.setCoarse(true);
  };

  if (calm) {
    /* One moment, a few seconds in, and it stays until it's sent away. */
    for (let k = 0; k < 260; k++) {
      clock.prev = clone(clock.s);
      step(clock.s, hands(clock.s));
    }
    share.shown = 1;
    share.block = fat;
    warmed(draw);
  } else raf = requestAnimationFrame(frame);
  /* Whoever has no cursor in there keeps their own. */
  if (me === 0) canvas.style.cursor = "none";
  document.body.append(canvas);
}

/* ---- the rest: a duel in the dark beside the row ---- */

function duel(row: HTMLElement, rig: Rig, ask: Ask, release: () => void): void {
  const { stage, scene, canvas } = rig;
  let raf = 0;
  const { sheet, w, h, per } = raise(rig, ask, release, () =>
    cancelAnimationFrame(raf),
  );
  const { signal } = sheet.over;
  canvas.style.pointerEvents = "none";

  const plate = read();
  const fat = Math.max(
    2,
    Math.round(Math.sqrt((canvas.width * canvas.height) / PIXELS)),
  );
  const r = row.getBoundingClientRect();
  /* Under the row if there's room there, and over it if there isn't. */
  const below = h - r.bottom > POOL * 0.8 || h - r.bottom > r.top;
  const x0 = Math.max(8, r.left - 40);
  const x1 = Math.min(w - 8, r.right + 40);
  const y0 = below ? r.bottom + 14 : Math.max(8, r.top - 14 - POOL);
  const y1 = below ? Math.min(h - 8, r.bottom + 14 + POOL) : r.top - 14;
  const place: Place = {
    fat,
    left: Math.round((x0 * per) / fat) * fat,
    top: Math.round((y0 * per) / fat) * fat,
    w: Math.floor(((x1 - x0) * per) / fat),
    h: Math.floor(((y1 - y0) * per) / fat),
  };
  stage.size(place);
  stage.atlas.setPages([]);
  scene.framed = false;
  scene.clear();
  scene.ground(THEME, printed(plate, place, per));
  stage.clearSmear();

  const seed = Math.floor(Math.random() * 1e9);
  const bots = [
    createHand(seed % 7, seed),
    createHand((seed % 7) + 3, seed + 1),
  ];
  const clock = new Clock(
    createRound(
      seed,
      MODE,
      [null, [W * 0.28, H * 0.55], [W * 0.72, H * 0.5]],
      [],
    ),
  );
  /* Straight in: there are five seconds of it, and the storm is later. */
  clock.s.phase = "fight";
  clock.s.time = 1;
  const roster = seats(bots, -1);
  const mouse = { x: NaN, y: NaN };
  const moved = (e: PointerEvent): void => {
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  };
  addEventListener("pointermove", moved, { signal, passive: true });

  const share: Share = {
    shown: 0,
    block: 1,
    lights: 1,
    spot: [0, 0, 1],
    whisper: {
      pool: [
        x0 * per,
        Math.min(y0, r.top) * per,
        x1 * per,
        Math.max(y1, r.bottom) * per,
      ],
      row: [r.left * per, r.top * per, r.right * per, r.bottom * per],
    },
  };
  let last = 0;
  let t0 = 0;
  const draw = (now: number, dt: number): void => {
    const view: View = {
      s: clock.s,
      prev: clock.prev,
      blend: clock.blend,
      me: -1,
      hand: { x: 0, y: 0 },
      roster,
      now: now / 1000,
      dt,
    };
    scene.draw(view);
    if (mouse.x === mouse.x) {
      const [x, y] = stage.toWorld(mouse.x * per, mouse.y * per);
      scene.lamp(x, y, 1.3);
    }
    paintFrame(rig, view, share, 0, HUSH);
  };
  const frame = (now: number): void => {
    if (!sheet.live) return;
    raf = requestAnimationFrame(frame);
    t0 ||= now;
    const dt = Math.min(0.1, last ? (now - last) / 1000 : 0);
    last = now;
    const t = now - t0;
    if (t > DUEL_MS) return sheet.done();
    share.shown = ease(clamp(t / DUSK_MS) * clamp((DUEL_MS - t) / DUSK_MS));
    clock.run(
      dt,
      (s) => [undefined, ...bots.map((b, i) => b.think(s, i + 1))],
      (e) => {
        if (e.type !== "intro")
          scene.event(e, { s: clock.s, roster, now: now / 1000 } as View);
      },
    );
    draw(now, dt);
  };
  if (calm) {
    for (let k = 0; k < 90; k++) {
      clock.prev = clone(clock.s);
      step(clock.s, [
        undefined,
        ...bots.map((b, i) => b.think(clock.s, i + 1)),
      ]);
    }
    share.shown = 1;
    warmed(draw);
  } else raf = requestAnimationFrame(frame);
  document.body.append(canvas);
}
