/**
 * ONE ROUND OF HABOKU, on whatever page it's lying on. This is its app/app.ts
 * with one stage, no menus and no netcode: its simulation, its bots, its ink.
 * What's new is that the sheet soaks into the page at the start, and dries off
 * it at the end.
 */
import { DT, PAPER, SHEET } from "./shared/constants.ts";
import { LEVELS } from "./shared/levels/index.ts";
import { KANJIVG } from "./shared/kanji/index.ts";
import { INTRO_TICKS } from "./shared/sim/tuning.ts";
import {
  Ev,
  Phase,
  type Input,
  type RoomInfo,
  type SimEvent,
  type World,
} from "./shared/types.ts";
import type { Audio, MusicState } from "./client/audio/api.ts";
import { createCamera, wide } from "./client/app/camera.ts";
import { createDirector } from "./client/app/director.ts";
import type { Hands } from "./client/app/input.ts";
import type { Labels } from "./client/app/labels.ts";
import { View } from "./client/app/view.ts";
import { createActors } from "./client/fighter/index.ts";
import type { Soak } from "./client/gfx/api.ts";
import type { GL } from "./client/gfx/gl.ts";
import { createStage } from "./client/stage/index.ts";

/**
 * THE ROUND. Picked out of a thousand by playing them all with nobody looking.
 * Five fighters, and four kills at least a second and a half apart: a sword, the sword
 * again, a crossbow, and then thunder. It plays the same every time, until
 * somebody picks up a fighter.
 */
const SEED = 239;
const SKILL = 2;
/** haboku's own bots, and their seals. */
const BOTS = [
  ["Sumi", 1],
  ["Kuro", 2],
  ["Kasure", 5],
  ["Washi", 3],
  ["Suzuri", 4],
] as const;

/** Slower than it is in haboku, so the writing can be watched. */
const WRITING = 0.55;
/** Seconds from the water landing to the brush. */
const WRITE_AT = 0.35;
/** Seconds the water takes to the far corner. */
const SOAK = 1.5;
/** Seconds for the words to come back up, and for the paper to dry away. */
const RISE = 0.6;
const DRY = 0.95;
/** Ticks after the last blow. The seal comes down at 66, and haboku turns the page at 200. */
const LOOK = 190;
/** Seconds a press is still a blow after the fighter has died, or won: whoever was hammering the button hasn't seen it yet. */
const SINK_IN = 1.5;
/** Ticks the keys are up for, from 始め. */
const KEYS = 270;
/** The noise in the wet edge, in world units: it's this far ahead or behind. */
const RAGGED = 260;

const room: RoomInfo = {
  code: "",
  host: -1,
  settings: { target: 5, isPublic: false },
  members: BOTS.map(([name, seal], slot) => ({
    slot,
    name,
    seal,
    bot: true,
    skill: SKILL,
    ready: true,
    connected: true,
    ping: 0,
  })),
};

export interface Owner {
  /** How much of the page's words is still there once they've sunk. */
  sunk: number;
  /** Seconds after which it's over, whatever is going on. */
  until: number;
  hands?: Hands;
  /** The round is over, or was called off, and the page is back. */
  done(): void;
}
export interface Opening extends Owner {
  /** Where the water lands, in the window. */
  x: number;
  y: number;
  /** The page's words. */
  words: HTMLCanvasElement | null;
  labels: Labels;
}

export interface Game {
  readonly canvas: HTMLCanvasElement;
  /** Told apart from another by the window it was made for. */
  readonly size: string;
  /** Whose strokes these are. It goes on the sheet with them. */
  readonly notice: string;
  hear(audio: Audio | undefined): void;
  open(o: Opening): void;
  /** Whether there's a round on that somebody else could take over, and that. */
  readonly on: boolean;
  adopt(o: Owner): void;
  frame(now: number): void;
  /** Give the page back, the long way: the words come up and the paper dries. */
  leave(): void;
  /** Pick up a fighter. */
  join(): boolean;
  /** Whether somebody is still fighting, so a press is a blow and not a way out. */
  readonly fighting: boolean;
  /** Fresh paper with the next round's backdrop on it. */
  ready(): void;
  /** Reduced motion: work out the painting as it is when the round is over, and put it on the sheet. Until it's
   *  there the sheet has the kanji on clean paper, and then the stains come up. */
  finish(): Promise<void>;
  show(labels: Labels): void;
  scale: number;
}

/** What a canvas has on it right now. */
const photo = (of: HTMLCanvasElement): HTMLCanvasElement => {
  const copy = document.createElement("canvas");
  copy.width = of.width;
  copy.height = of.height;
  copy.getContext("2d")!.drawImage(of, 0, 0);
  return copy;
};

const ease = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};

/** These two arrive on their own, so nothing here is one big lump. */
export interface Parts {
  createInk: typeof import("./client/gfx/index.ts").createInk;
  sim: typeof import("./shared/play.ts");
}

export async function start(
  { createInk, sim }: Parts,
  canvas: HTMLCanvasElement,
  gl: GL,
  o: {
    w: number;
    h: number;
    scale: number;
    phone: boolean;
    calm: boolean;
    mayFlash(): boolean;
    breathe(): Promise<void>;
  },
): Promise<Game> {
  const { addPlayer, cloneWorld, copyWorld, createWorld } = sim;
  const { makeBot, startMatch, step } = sim;
  /* The sheet is as big as the window needs, so there's never any desk round
     it: on this page there isn't one. */
  const shot = wide(0, o.w, o.h);
  const tall = o.h > o.w * 1.1;
  const w = Math.max(o.w / shot.zoom + 120, tall ? 0 : SHEET.w);
  const h = Math.max(o.h / shot.zoom + 120, tall ? 0 : SHEET.h);
  Object.assign(PAPER, { x: shot.x - w / 2, y: shot.y - h / 2, w, h });
  if (!tall) {
    /* Where haboku has it, unless that wouldn't cover. */
    PAPER.x = Math.min(SHEET.x, shot.x - o.w / shot.zoom / 2 - 40);
    PAPER.y = Math.min(SHEET.y, shot.y - o.h / shot.zoom / 2 - 40);
    PAPER.w =
      Math.max(SHEET.x + SHEET.w, shot.x + o.w / shot.zoom / 2 + 40) - PAPER.x;
    PAPER.h =
      Math.max(SHEET.y + SHEET.h, shot.y + o.h / shot.zoom / 2 + 40) - PAPER.y;
  }

  const ink = await createInk(canvas, gl, {
    w: o.w,
    h: o.h,
    scale: o.scale,
    dense: Math.min(o.phone ? 1.2 : 1.5, shot.zoom * o.scale * 1.25),
    breathe: o.breathe,
  });
  const actors = createActors();
  const stage = createStage();
  const camera = createCamera();

  /* The sound may turn up in the middle of it. */
  let heard: Audio | undefined;
  let tune: MusicState | undefined;
  const audio: Audio = {
    play: (...a) => heard?.play(...a),
    loop: (...a) => heard?.loop(...a),
    voice: (...a) => heard?.voice(...a),
    music: (s) => {
      tune = s;
      heard?.music(s);
    },
    slowmo: (a) => heard?.slowmo(a),
  };
  let labels: Labels | undefined;
  let practising = false;
  const director = createDirector({
    r: ink,
    audio,
    actors,
    camera,
    mayFlash: () => !practising && o.mayFlash(),
    note: (line) => labels?.note(line),
  });

  let cur!: World;
  let prev!: World;
  let view!: View;
  let bots: ReturnType<Parts["sim"]["makeBot"]>[] = [];
  let inputs: Input[] = [];
  let events: SimEvent[] = [];
  let me = -1;
  /** Seconds since they died. */
  let dead = 0;
  let aim = NaN;
  let hands: Hands | undefined;
  let now: Opening | undefined;
  let soak: Soak | undefined;
  let full = 0;
  let clock = 0;
  let last = 0;
  let acc = 0;
  let gate = 0;
  let leaving = -1;
  let phase = -1;
  let set = false;
  /* Reduced motion: the paper before the fight, whether that's over, and how to lay them on the sheet. */
  let clean: HTMLCanvasElement | undefined;
  let finished = false;
  let lay: (() => void) | undefined;

  const ready = (): void => {
    if (set) return;
    set = true;
    cur = createWorld({ seed: SEED, target: 5 });
    BOTS.forEach((_, i) => addPlayer(cur, i));
    startMatch(cur);
    prev = cloneWorld(cur);
    view = new View(cur, cloneWorld);
    bots = BOTS.map((_, i) => makeBot(i, SKILL, SEED * 131 + i));
    inputs = [];
    events = [];
    me = -1;
    dead = 0;
    aim = NaN;
    acc = gate = clock = 0;
    leaving = -1;
    phase = -1;
    director.reset();
    actors.reset();
    ink.newPaper();
    ink.setTone({ dark: 0, warm: 0 });
    stage.enter(ink, view.world);
    camera.home(false);
    camera.cut();
    camera.update(view.world, o.w, o.h, 0);
  };

  const tick = (): void => {
    copyWorld(prev, cur);
    for (const [i, bot] of bots.entries())
      if (i !== me) inputs[i] = bot.think(cur);
    if (me >= 0 && hands) {
      const at = ink.toScreen(cur.players[me]!.x, cur.players[me]!.y);
      inputs[me] = hands.sample(performance.now(), at);
    }
    step(cur, inputs, events);
  };

  const written = (w: World): number =>
    w.phase === Phase.Intro
      ? Math.min(1, Math.max(0, (w.phaseT - 6) / (INTRO_TICKS - 26)))
      : 1;

  /** Everything after the simulation, up to the picture. */
  const tell = (dt: number, time: number): number => {
    const w = view.build(prev, cur, Math.min(1, acc), me, aim);
    if (w.phase !== phase) {
      phase = w.phase;
      labels?.caption(
        phase === Phase.Intro && !o.calm ? (LEVELS[w.level] ?? null) : null,
      );
      if (phase === Phase.Fight) labels?.keys(!!hands && me < 0);
      else if (phase === Phase.RoundEnd) labels?.keys(false);
      director.onPhase(w, me, room);
    }
    actors.update(w, dt, time);
    for (const e of events) {
      actors.onEvent(e, w);
      stage.onEvent(e, w, ink);
      if (e.t !== Ev.Phase) director.onEvent(e, w, me);
    }
    events.length = 0;
    stage.update(w, dt, time);
    camera.update(w, ink.width, ink.height, dt);
    director.update(w, me, dt);
    const k = written(w);
    if (w.phase === Phase.Intro) {
      const tip = stage.brushTip(w, k);
      const drawing = tip !== null && (tip.down ?? 1) > 0;
      const pan = tip ? Math.max(-0.7, Math.min(0.7, (tip.x - 960) / 960)) : 0;
      audio.loop("paint", "writing", drawing, { pan, gain: 0.7, rate: 0.85 });
      if (drawing && gate <= 0) {
        gate = 0.32;
        audio.play("brush_stroke", { pan, gain: 0.55 });
      }
      gate -= dt;
    }
    return k;
  };

  const paint = (dt: number, time: number, k: number): void => {
    const w = view.world;
    ink.begin(camera.cam, time, dt);
    stage.draw(ink, w, k);
    actors.draw(ink, w);
    director.draw(w, me);
    ink.end();
  };

  const game: Game = {
    canvas,
    size: `${o.w}x${o.h}`,
    notice: KANJIVG,
    get scale() {
      return ink.scale;
    },
    set scale(s) {
      ink.scale = s;
    },
    ready,
    hear(a) {
      heard = a;
      if (a && tune) a.music(tune);
    },
    open(opening) {
      ready();
      now = opening;
      ({ labels, hands } = opening);
      labels.reset();
      set = false;
      last = 0;
      tune = undefined;
      const { cam } = camera;
      const [ww, wh] = [o.w / cam.zoom, o.h / cam.zoom];
      const window = { x: cam.x - ww / 2, y: cam.y - wh / 2, w: ww, h: wh };
      const x = window.x + opening.x / cam.zoom;
      const y = window.y + opening.y / cam.zoom;
      full =
        RAGGED +
        Math.max(
          ...[0, ww].flatMap((dx) =>
            [0, wh].map((dy) =>
              Math.hypot(window.x + dx - x, window.y + dy - y),
            ),
          ),
        );
      ink.page(opening.words);
      soak = { x, y, reach: 0, sunk: opening.sunk, risen: 0, window };
      ink.soak(soak);
    },
    get on() {
      return !!now && leaving < 0;
    },
    adopt(owner) {
      now = { ...now!, ...owner };
      hands = owner.hands;
      last = 0;
      if (cur.phase === Phase.Fight) labels?.keys(!!hands && me < 0);
    },
    frame(t) {
      if (!now || !soak) return;
      const dt = last ? Math.min(0.05, Math.max(0, (t - last) / 1000)) : 1 / 60;
      last = t;
      clock += dt;
      soak.sunk += (now.sunk - soak.sunk) * (1 - Math.exp(-3 * dt));
      if (leaving >= 0) {
        leaving += dt;
        soak.risen = ease(leaving / RISE);
        const k = Math.min(1, Math.max(0, (leaving - RISE * 0.8) / DRY));
        soak.reach = full * (1 - k * k * (1.6 - 0.6 * k)) - RAGGED * k;
        if (k >= 1) {
          const { done } = now;
          now = undefined;
          ink.page(null);
          return done();
        }
      } else {
        const k = Math.min(1, clock / SOAK);
        soak.reach = (full + 200) * (1 - (1 - k) ** 1.7);
        /* It wets the words first, and lets them sink after. */
        if (k >= 1) soak.reach = full + 200 + 700 * (clock - SOAK);
      }
      if (clock > WRITE_AT) {
        const over = cur.phase === Phase.RoundEnd && cur.phaseT >= LOOK;
        acc += (dt / DT) * (cur.phase === Phase.Intro ? WRITING : 1);
        for (let n = 0; acc >= 1 && n < 4; n++) {
          if (cur.phase !== Phase.RoundEnd || cur.phaseT < LOOK) tick();
          acc--;
        }
        if (acc > 1) acc = 1;
        if (leaving < 0 && (over || clock > now.until)) game.leave();
      }
      if (me >= 0 && !cur.players[me]!.alive) dead += dt;
      if (me >= 0 && hands) {
        const h = actors.anchor(me, "chest");
        aim = hands.sample(t, ink.toScreen(h.x, h.y)).aim;
      }
      if (cur.phase === Phase.Fight && cur.phaseT > KEYS) labels?.keys(false);
      const k = tell(dt, t / 1000);
      paint(dt, t / 1000, k);
      labels?.update(view.world, room, ink, actors);
    },
    leave() {
      if (leaving >= 0 || !now) return;
      leaving = 0;
      labels?.hush();
      camera.home(true);
    },
    join() {
      if (me >= 0) return true;
      if (!now || !hands || leaving >= 0 || cur.phase === Phase.RoundEnd)
        return false;
      const alive = cur.players.filter((p) => p.active && p.alive);
      if (!alive.length) return false;
      me = alive.reduce((a, b) => (b.hp > a.hp ? b : a)).slot;
      inputs[me] = { buttons: 0, aim: cur.players[me]!.aim };
      director.point();
      labels?.keys(false);
      return true;
    },
    get fighting() {
      if (me < 0 || dead >= SINK_IN) return false;
      return cur.phase !== Phase.RoundEnd || cur.phaseT * DT < SINK_IN;
    },
    async finish() {
      ready();
      /* Clean paper with the kanji on it, for whoever is already looking. The
         fight goes by behind it, unseen, and leaves its stains. A frame of no
         time at all stamps whatever is still waiting to be, the poem too. */
      const write = (dt: number): void => {
        ink.begin(camera.cam, 0, dt);
        stage.draw(ink, view.world, 1);
        ink.end();
      };
      do {
        write(DT);
        await o.breathe();
      } while (stage.busy());
      write(0);
      clean = photo(canvas);
      lay?.();
      practising = true;
      /* Asked every time: a few ticks later the next round begins. */
      const going = (): boolean =>
        cur.phase !== Phase.RoundEnd || cur.phaseT < LOOK;
      while (going()) {
        const slice = performance.now() + 9;
        while (going() && performance.now() < slice) {
          for (let n = 0; n < 4; n++) tick();
          acc = 1;
          clock += 4 * DT;
          paint(4 * DT, clock, tell(4 * DT, clock));
        }
        await o.breathe();
      }
      practising = false;
      finished = true;
      lay?.();
    },
    show(on) {
      labels = on;
      on.reset();
      const box = canvas.parentElement!;
      let under: HTMLCanvasElement | undefined;
      lay = () => {
        if (!finished) {
          if (clean && !under)
            box.insertBefore((under = clean), canvas.nextSibling);
          return;
        }
        lay = undefined;
        paint(0, clock, tell(0, clock));
        under?.animate({ opacity: 0 }, { duration: 700, fill: "forwards" });
      };
      lay();
    },
  };

  /* The first of anything is slow: the driver's pipelines, the bots learning
     their way about the stage. So it's all been done once before it's seen. */
  await ink.rehearse();
  /* Reduced motion never sees it move. */
  if (o.calm) return game;
  practising = true;
  ready();
  for (let i = 1; i <= 16; i++) {
    await o.breathe();
    let slice = performance.now() + 5;
    for (let n = 0; n < 8; n++) {
      tick();
      if (performance.now() < slice) continue;
      await o.breathe();
      slice = performance.now() + 5;
    }
    acc = 1;
    paint(DT, i * DT, tell(DT, i * DT));
    await o.breathe();
  }
  practising = set = false;
  return game;
}
