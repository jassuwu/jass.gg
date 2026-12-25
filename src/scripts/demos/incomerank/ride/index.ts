/**
 * The ride. Everyone alive on one small planet, each hanging as many metres up as the
 * dollars they make in a day, and a way up past nearly all of them.
 *
 *   const ride = await openRide(canvas, { onFrame, onMoment });
 *   ride.begin(19.6); ride.lantern(3.8); ride.letGo();
 *
 * Ported whole from incomerank, src/ride (5b10453). Five things are different here. Where everybody sits is mostly
 * worked out beforehand (seats.bin, 107 KB, and seated.ts), and it's the same evening to the last bit. The second file, everybody again but
 * finer (people-fine.bin, 1.3 MB), is only the car (car.bin, 32 KB: unpacked, everything but `who` 52 left out, and packed
 * again with bake/pack.ts). A canvas is given back the way this page does it. `keep` in render.ts copies RGB. And the shaders are handed over one a frame.
 *
 * This is the only file to import. It knows no words and touches nothing but the canvas.
 * `daily` everywhere is US dollars a day, and so also metres. See docs/the-ride.md.
 *
 * Opening it never holds the page up: the long work is done in a worker, the graphics driver
 * compiles by itself, and what has to happen here happens a few milliseconds a frame.
 */
import { FACTS, peopled, type Crowd } from "./world";
import { Renderer } from "./render";
import { Scene, type Options, type Ride } from "./scene";
import { gather, type Errand, type News } from "./gather";
import { breath, gently } from "./gently";
import type { Unpacked } from "./unpack";
import carUrl from "./car.bin?url";
import peopleUrl from "./people.bin?url";
import seatsUrl from "./seats.bin?url";

export type { Moment, Now, Options, Person, Phase, Ride, Spot } from "./scene";

/** How many shaders the driver gets at a time. The browser paints the dusk with little programs of its own, and on a Mac they wait in the same queue: with all 21 of these in front of them, the sun stood still for up to a second */
const FEW = 2;
const at = (u: string) => new URL(u, location.href).href;

/** somebody sent on an errand, on a thread of their own; and if there can't be one, it is done from here. `hear` says whether that was all */
function send(errand: Errand, hear: (n: News) => boolean): Promise<void> {
  return new Promise((yes, no) => {
    let there = false,
      over = false,
      w: Worker | null = null,
      late: ReturnType<typeof setTimeout> | undefined;
    const end = () => {
      clearTimeout(late);
      w?.terminate();
      w = null;
    };
    const news = (n: News) => {
      if (over) return;
      if (n.kind !== "failed" && !hear(n)) return;
      over = true;
      end();
      if (n.kind === "failed") no(new Error(n.why));
      else yes();
    };
    const here = () => {
      if (there) return;
      there = true;
      end();
      void gather(errand, news);
    };
    try {
      w = new Worker(new URL("./crowd.worker.ts", import.meta.url), {
        type: "module",
      });
      w.onmessage = (e: MessageEvent<News | { kind: "here" }>) => {
        if (e.data.kind === "here") {
          there = true;
          clearTimeout(late);
        } else news(e.data);
      };
      w.onerror = (e) => {
        e.preventDefault();
        if (there)
          news({ kind: "failed", why: `the crowd got lost: ${e.message}` });
        else here();
      };
      late = setTimeout(here, 8000);
      w.postMessage(errand);
    } catch {
      here();
    }
  });
}
/** the crowd, and what they look like, side by side. Whatever comes after the first of those, finer, goes to `later` */
function gathered(
  along: (done: number) => void,
  later: (finer: Unpacked) => void,
): { crowd: Promise<Crowd>; people: Promise<Unpacked> } {
  const far = { seats: 0, people: 0 },
    heard = (n: News) => {
      if (n.kind !== "along") return;
      far[n.what] = n.done;
      along(far.seats * 0.6 + far.people * 0.4);
    };
  return {
    crowd: new Promise((yes, no) => {
      send({ facts: FACTS, seats: at(seatsUrl) }, (n) => {
        heard(n);
        if (n.kind !== "seats") return false;
        yes(peopled(n.seats));
        return true;
      }).catch(no);
    }),
    people: new Promise((yes, no) => {
      let first = true;
      send({ people: [peopleUrl, carUrl].map(at) }, (n) => {
        heard(n);
        if (n.kind === "people") {
          if (first) yes(n.people);
          else later(n.people);
          first = false;
        }
        return n.kind === "enough" || (n.kind === "people" && n.last);
      }).catch(no);
    }),
  };
}

/** rejects if there is no webgl2, or not enough of it */
export async function openRide(
  canvas: HTMLCanvasElement,
  o: Options = {},
): Promise<Ride> {
  const done = (x: number) => o.onProgress?.(x);
  done(0);
  let scene: Scene | null = null;
  const early: Unpacked[] = [],
    come = gathered(
      (x) => done(x * 0.8),
      (u) => {
        if (scene) scene.finer(u);
        else early.push(u);
      },
    ),
    rd = new Renderer(canvas),
    /* The shaders and what everybody looks like are seen to while they are still sitting down. */
    ready = (async () => {
      for (const _ of rd.hand())
        do await breath();
        while (rd.compiling() >= FEW);
      const people = await come.people;
      await gently(rd.looks(people), 8);
      while (!rd.compiled()) await breath();
      await gently(rd.right());
      return people;
    })();
  // whichever of them doesn't come, it is said once, below
  for (const p of [ready, come.people, come.crowd]) p.catch(() => {});
  const crowd = await come.crowd;
  await gently(rd.sit(crowd), 8);
  const people = await ready;
  done(0.88);
  scene = new Scene(canvas, rd, crowd, o, people);
  for (const u of early) scene.finer(u);
  await gently(rd.paintPools());
  done(0.92);
  // once through every kind of brush stroke where nobody sees it, so the first time isn't in the middle of the evening
  for (const _ of scene.practice()) {
    const wet = rd.mark();
    do await breath();
    while (!rd.dry(wet));
  }
  done(1);
  scene.resume();
  return scene;
}
