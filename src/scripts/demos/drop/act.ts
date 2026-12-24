/**
 * WHO IS DOING WHAT, AND WHEN IT IS OVER. The reader holds something over the
 * page, or lets go of it, or takes it away again, or pastes, or picks one with
 * the keyboard, and any of those can happen while the last one is still
 * loading. This file turns all of that into one stage at a time.
 *
 * A thing dropped while another act is up is an ask like any other, so the
 * other act is shown out the way a reader would do it, with Escape, and only
 * then is the stage taken.
 *
 * WHO ENDS IT. Escape, Tab, printing, a click, a scroll, a hidden tab, a
 * changed window, a lost context: at once. Leaving the window, or leaving it
 * alone: the letters walk home. A press that moves or stays is the reader
 * pushing the thing about, and only a plain click is "give me the page back".
 */
import {
  easyOut,
  isOccupied,
  occupy,
  say,
  scenery,
  spend,
} from "@/scripts/friend";
import { coarser, drop, Pace, type Rig, Rigs } from "@/scripts/gl-rig";
import { swallow } from "@/scripts/let-go";

import { hush } from "./foley";
import { type Given, type Kind, kindOf, open, type Thing } from "./intake";
import { SOURCES } from "./shaders";
import { openStage, type Stage } from "./stage";

export { kindOf };

const rigs = new Rigs(SOURCES);
export const warm = (): void => rigs.warm();

/** A browser says "still here" many times a second while something is held. */
const HELD_MS = 1500;
/** Nobody has touched it for this long, and they have had their look. */
const LEFT_MS = 9000;
/** Each picture of an armful is up for this long. */
const TURN_MS = 4200;
/** A press shorter and stiller than this was a click. */
const CLICK_MS = 260;
const CLICK_PX = 6;

interface Visit {
  stage?: Stage;
  /** What it is holding: nothing yet, or something still being read. */
  coming?: Promise<Thing>;
  at: { x: number; y: number };
  seen: number;
  wanted: boolean;
  /** It has said a name out loud, so it has one to take back. */
  said?: boolean;
  /** Pictures waiting for their turn. */
  more?: Given[];
  end(): void;
}
let visit: Visit | undefined;

const reduced = matchMedia("(prefers-reduced-motion: reduce)");

interface Bench {
  hold?: boolean;
  run?: (s: number) => void;
  stage?: Stage;
}
const bench: Bench | undefined = import.meta.env.DEV
  ? ((globalThis as { __drop?: Bench }).__drop ??= {})
  : undefined;

function begin(kind: Kind, x: number, y: number): Visit | undefined {
  if (isOccupied())
    dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  if (isOccupied()) return undefined;
  const release = occupy();
  const root = document.createElement("div");
  root.setAttribute("data-capture", "skip");
  root.style.cssText =
    "position:fixed;inset:0;z-index:50;touch-action:none;user-select:none;-webkit-user-select:none";
  scenery(root, true);

  const off = new AbortController();
  const { signal } = off;
  const pace = new Pace();
  let raf = 0;
  let over = false;
  let scale = 0;
  let shownAt = 0;
  let quiet = performance.now();
  let leaving: number | undefined;
  let down:
    | { x: number; y: number; at: number; far: boolean; own: boolean }
    | undefined;

  const me: Visit = {
    at: { x, y },
    seen: performance.now(),
    wanted: false,
    end() {
      if (over) return;
      over = true;
      if (visit === me) visit = undefined;
      cancelAnimationFrame(raf);
      clearTimeout(leaving);
      off.abort();
      shut();
      release();
      root.remove();
      hush();
      if (me.said) say("");
      me.stage?.end();
      void me.coming?.then((t) => t.close());
      if (bench) (delete bench.run, delete bench.stage);
    },
  };
  visit = me;

  const shut = easyOut(
    () => me.end(),
    (e) => {
      const { stage } = me;
      if (!stage || e.button || !e.isPrimary) return false;
      if (stage.act !== "play" && stage.act !== "take") return false;
      const { clientX: x_, clientY: y_ } = e;
      const own = stage.grip(x_, y_, "down");
      down = { x: x_, y: y_, at: e.timeStamp, far: false, own };
      quiet = performance.now();
      stage.hand(x_, y_, !own);
      return true;
    },
  );
  const on = <K extends keyof WindowEventMap>(
    type: K,
    f: (e: WindowEventMap[K]) => void,
  ): void =>
    addEventListener(type, f, { signal, capture: true, passive: true });
  on("pointermove", (e) => {
    if (!e.isPrimary || (e.pointerType === "touch" && !down)) return;
    if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > CLICK_PX)
      down.far = true;
    quiet = performance.now();
    clearTimeout(leaving);
    if (down) me.stage?.grip(e.clientX, e.clientY, "move");
    me.stage?.hand(e.clientX, e.clientY, !!down && !down.own);
  });
  const up = (e: PointerEvent): void => {
    if (!down || !e.isPrimary) return;
    const click = !down.far && !down.own && e.timeStamp - down.at < CLICK_MS;
    down = undefined;
    me.stage?.grip(e.clientX, e.clientY, "up");
    me.stage?.hand(e.clientX, e.clientY, false);
    if (!click || e.type === "pointercancel") return;
    spend();
    swallow();
    me.end();
  };
  on("pointerup", up);
  on("pointercancel", up);
  addEventListener(
    "keydown",
    (e) => {
      const way = { ArrowLeft: -5, ArrowRight: 5 }[e.key];
      const skip = me.stage?.act === "play" && me.stage.thing?.skip;
      if (!way || !skip || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      skip(way);
    },
    { signal, capture: true },
  );
  on("wheel", () => me.end());
  on("resize", () => me.end());
  const from = scrollY;
  on("scroll", () => Math.abs(scrollY - from) > 4 && me.end());
  document.addEventListener(
    "visibilitychange",
    () => document.hidden && me.end(),
    { signal },
  );
  document.documentElement.addEventListener(
    "pointerleave",
    (e) => {
      if (e.pointerType === "touch" || down) return;
      clearTimeout(leaving);
      leaving = window.setTimeout(() => me.stage?.home(), 500);
    },
    { signal },
  );

  let rig: Rig | undefined;
  /** It cannot be shown, or nobody is here any more. */
  const give = (): void => {
    drop(rig);
    me.end();
  };
  const stand = async (): Promise<void> => {
    /* A slow card is still busy with the one it was asked for, and somebody is
       standing there with a file. */
    for (let n = 0; n < 3 && !rig && !over; n++) rig = await rigs.take();
    if (!rig || over) return give();
    rig.canvas.style.cssText = "display:block;width:100%;height:100%";
    root.append(rig.canvas);
    document.body.append(root);
    const stage = openStage(rig, root, kind, me.at);
    if (!stage) return give();
    me.stage = stage;
    scale = rig.canvas.width / root.clientWidth;
    rig.canvas.addEventListener("webglcontextlost", () => me.end(), { signal });
    if (bench) {
      bench.stage = stage;
      bench.run = (s) => {
        for (let n = Math.round(s * 60); n > 0 && !over; n--)
          if (!stage.frame(1 / 60, n > 1)) me.end();
      };
    }
    let last = performance.now();
    const loop = (now: number): void => {
      if (over) return;
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (dt <= 0) return;
      if (stage.act === "near") {
        stage.hold(me.at.x, me.at.y);
        if (!me.wanted && now - me.seen > HELD_MS) stage.back();
      }
      if (stage.act === "play" && !shownAt) shownAt = now;
      if (stage.act === "play" && now - shownAt > TURN_MS && me.more?.length) {
        shownAt = now;
        const n = me.more.shift()!;
        void open(n).then((t) => {
          if (over || t.moves || t.flat) t.close();
          else {
            tell(me, t);
            stage.next(t);
          }
        });
      }
      /* Everybody gets one look at everything they brought, and a song is not
         over until it is over. */
      const { state } = stage.thing ?? {};
      if (stage.act === "play" && state === "over") stage.home();
      if (
        stage.act === "play" &&
        state !== "playing" &&
        now - quiet > LEFT_MS &&
        now - shownAt > LEFT_MS / 2 &&
        !me.more?.length &&
        !down
      )
        stage.home();
      if (stage.act !== "play") quiet = Math.max(quiet, now - LEFT_MS / 3);
      if (pace.late()) {
        const next = coarser(scale);
        if (next < scale) stage.coarser((scale = next));
      }
      if (!stage.frame(dt)) me.end();
    };
    if (!bench?.hold) raf = requestAnimationFrame(loop);
    else stage.frame(1 / 60);
  };
  void stand().catch(give);
  return me;
}

/** Something is held over the page. */
export function near(type: string, x: number, y: number): void {
  if (visit) return over(x, y);
  /* Held over another act is not yet an ask. Let go of over it is. */
  if (reduced.matches || isOccupied()) return;
  begin(kindOf(type), x, y);
}

export function over(x: number, y: number): void {
  if (!visit) return;
  visit.at.x = x;
  visit.at.y = y;
  visit.seen = performance.now();
}

/** It went away again. */
export function away(): void {
  if (!visit || visit.wanted) return;
  if (visit.stage) visit.stage.back();
  else visit.end();
}

/** The most things anybody gets to see from one armful. */
const ARMFUL = 12;

/** It was let go of. */
export async function take(
  given: Given[],
  x: number,
  y: number,
): Promise<void> {
  if (!given.length) return away();
  const first = given[0]!;
  /* Whatever is up has been looked at: a new thing is a new ask. */
  if (visit && (visit.wanted || visit.stage?.act === "back")) visit.end();
  const me =
    visit ??
    begin(
      first.text ? "words" : kindOf(first.file?.type ?? "", first.file?.name),
      x,
      y,
    );
  if (!me) return;
  me.wanted = true;
  me.at.x = x;
  me.at.y = y;
  const thing = await (me.coming = open(first));
  while (visit === me && !me.stage) await new Promise((r) => setTimeout(r, 16));
  if (visit !== me || !me.stage) return;
  me.coming = undefined;
  tell(me, thing);
  /* The rest of the armful, if it is pictures: they take turns on the bed. */
  const rest = given
    .slice(1, ARMFUL)
    .filter((g) => !g.folder && g.file && !g.text && isStill(g.file));
  const turns = !thing.moves && !thing.flat && rest.length > 0;
  try {
    me.stage.take(thing, x, y, reduced.matches, turns);
  } catch {
    /* Better the page than a stage with nothing on it. */
    thing.close();
    return me.end();
  }
  if (turns) me.more = [...rest, first];
}

function tell(me: Visit, thing: Thing): void {
  me.said = true;
  say(thing.name);
}

const isStill = (f: File): boolean =>
  kindOf(f.type, f.name) === "picture" && f.type !== "image/gif";
