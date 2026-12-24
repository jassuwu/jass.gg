/**
 * THE SHOT LIST, camera side. How to get one act going and what the hand does
 * in it, on the act's own clock. Which seconds of it are used, and how fast,
 * is in `cuts.ts`. `stage.html` loads the page and calls `film.shoot(id)`.
 *
 * To look an act over from end to end first:
 * `set.run([{ shot: "blade", scout: { before: 0, length: 14, every: 42 } }])`.
 */
import type { Shot } from "./camera";

import { hand, handle, pass, settle, warm } from "./camera";
import { CUTS, FPS, framesOf, speedOf } from "./cuts";

const film = (
  window as unknown as {
    film: {
      hold(): void;
      step(ms: number): void;
      breathe(ms: number): Promise<void>;
      real: { now(): number };
      take?: { done: boolean; error?: string; name: string };
      roll(s: Shot): void;
      shoot?: (name: string, more?: Partial<Shot>) => Promise<void>;
    };
  }
).film;

interface Plan extends Omit<Shot, "name" | "length"> {
  /** Before the clock is held, or with it held; the act is not up yet. */
  ready?: () => Promise<void> | void;
}

/** A row's act by its description, the way a click does it. */
const row = (id: string, more: Partial<Plan> = {}): Plan => ({
  ready: async () => {
    const el = handle(id);
    const y = el.getBoundingClientRect().top + scrollY;
    scrollTo(0, Math.max(0, y - innerHeight * 0.55));
    await film.breathe(200);
    /* in the margin: a hand at rest on a row starts what is in it */
    hand.move(6, innerHeight * 0.6);
    await warm(id, 2000);
  },
  cues: [[0, () => hand.click(handle(id))]],
  ...more,
});

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const top = (sel: string): number => {
  const y = document.querySelector(sel)!.getBoundingClientRect().top;
  return y + scrollY;
};

/** Some acts take the whole window, and have to be led on: with the clock
 * already held, a frame at a time and slowly enough for the network, until
 * they are up. There it stops, so a second of theirs is a second. */
async function enter(call: () => void): Promise<void> {
  const up = (): boolean =>
    [...document.querySelectorAll("canvas, canvas + *, div, section")].some(
      (c) => Number(getComputedStyle(c).zIndex) > 2e9,
    );
  film.hold();
  call();
  for (let i = 0; !up(); i++) {
    if (i > 500) throw new Error("it never came on");
    film.step(1000 / 60);
    await film.breathe(20);
  }
}

/** The curtain call is called by its address. */
const BOW: Partial<Plan> = {
  ready: async () => {
    hand.move(6, H * 0.6);
    await settle(1500);
    await enter(() => (location.hash = "bow"));
  },
};

/** A path through points, [seconds, x, y], smooth and never stopping dead. */
const path =
  (points: [number, number, number][]) =>
  (t: number): [number, number] => {
    const n = points.length - 1;
    let i = 0;
    while (i < n - 1 && t > points[i + 1][0]) i++;
    const p = (k: number): [number, number, number] =>
      points[Math.max(0, Math.min(n, k))];
    const [a, b, c, d] = [p(i - 1), p(i), p(i + 1), p(i + 2)];
    const u = Math.max(0, Math.min(1, (t - b[0]) / (c[0] - b[0] || 1)));
    const at = (k: 1 | 2): number => {
      const m0 = ((c[k] - a[k]) / (c[0] - a[0] || 1)) * (c[0] - b[0]);
      const m1 = ((d[k] - b[k]) / (d[0] - b[0] || 1)) * (c[0] - b[0]);
      const [u2, u3] = [u * u, u * u * u];
      return (
        (2 * u3 - 3 * u2 + 1) * b[k] +
        (u3 - 2 * u2 + u) * m0 +
        (3 * u2 - 2 * u3) * c[k] +
        (u3 - u2) * m1
      );
    };
    return [at(1), at(2)];
  };

const W = innerWidth;
const H = innerHeight;
const tall = H > W;
const ASS = 'li[data-entry="ass"] > a + span';

/** When the hand presses and when it lets go, in seconds. The slap is a fifth
 * of a second over one after that, and it is the first beat of the music. */
const PRESS = 2.4;
const DROP = 3.6;

/** What comes in on the cursor, and the second it is let go of. It lands a
 * third of a second later, and that knock is on the beat. */
const LET_GO = 1;
const FALL = 0.34;
let moon: { file: File; look: ImageBitmap } | undefined;
/** How long ago it was let go of, in seconds: below nothing, it still hangs. */
let loose = -1;
const drag = (type: string, x: number, y: number): void => {
  const dataTransfer = new DataTransfer();
  dataTransfer.items.add(moon!.file);
  hand.at.x = x;
  hand.at.y = y;
  document.body.dispatchEvent(
    new DragEvent(type, {
      ...{ bubbles: true, cancelable: true, dataTransfer },
      ...{ clientX: x, clientY: y },
    }),
  );
};
/** When the page is strung, in its own seconds after the click. */
const TUNED = 4.7;
/** When the lamp is asked for. */
const LIT = 0.3;
const LETTERS = tall ? [0.56, 0.36] : [0.52, 0.42];

export const PLANS: Record<string, Plan> = {
  /* The page, then a hand, then the slap. One take, so nothing jumps. */
  slap: {
    ready: async () => {
      await settle(1500);
      await warm("ass", 2500);
      hand.move(W + 40, H * 0.7);
      /* the signature has to have dried: nothing on this page may move */
      await pass(9);
    },
    cues: [
      [PRESS, () => hand.down()],
      [
        DROP,
        () => {
          hand.up();
          handle("ass").dispatchEvent(
            new MouseEvent("click", { detail: 1, bubbles: true }),
          );
        },
      ],
    ],
    play: (t) => {
      const [x, y] = hand.of(ASS, 0.62, 0.55);
      if (t <= DROP)
        hand.move(
          ...path([
            [1.2, W * 1.03, H * 0.42],
            [1.55, W * 0.84, H * 0.5],
            [2.0, x + 60, y - 44],
            [2.3, x, y],
            [9, x, y],
          ])(t),
        );
    },
  },
  /* The page plays its piece to itself and strings itself from the foot up, and
     then a hand comes down it once, across every line there is. That act is
     gone: this row brings an orchestra now, so a new cut needs a new shot. */
  strings: row("music-to-my-ai", {
    play: (t) => {
      if (t < TUNED - 0.3) return;
      const x = W * (tall ? 0.46 : 0.42);
      const u = Math.min(1, Math.max(0, (t - TUNED) / 1.15));
      const e = u * u * (3 - 2 * u) * 0.45 + u * 0.55;
      hand.move(x + Math.sin(e * 6.5) * W * 0.07, lerp(H * -0.05, H * 1.02, e));
    },
  }),
  /* By day. The page is white, the hand goes to the row and presses, and the
     row brings its own evening. Nothing here lets the row's sound out: it is a
     clip of a record, and this film has its own music. */
  lamp: {
    sound: false,
    /* its lamp burns by the record's clock */
    led: true,
    ready: async () => {
      document.documentElement.style.colorScheme = "light";
      hand.move(W + 40, H * 0.8);
      await settle(1500);
      await warm("andrew-dictate", 3000);
      /* the signature has to have dried */
      await pass(9);
    },
    cues: [[LIT, () => hand.click()]],
    play: (t) => {
      const r = handle("andrew-dictate").getClientRects()[0];
      if (t <= LIT)
        hand.move(
          ...path([
            [-0.1, W * 1.12, H * 0.84],
            [0, W * 1.02, H * 0.8],
            [LIT * 0.8, r.left + r.width * 0.46, r.top + r.height * 0.6],
            [9, r.left + r.width * 0.46, r.top + r.height * 0.6],
          ])(t),
        );
    },
  },
  board: row("aula-f75-max-playground"),
  ink: {
    cues: [[0.03, () => hand.down()]],
    ready: async () => {
      hand.move(...hand.of("h1 > span", 0.5, 0.6));
      await settle(3000);
      hand.click();
      await settle(500);
    },
    play: (t) => {
      const w = tall ? 0.16 : 0.27;
      const u = t * 1.25;
      hand.move(
        W * (w + 0.13 * u) + W * 0.055 * Math.sin(u * 9),
        H * (tall ? 0.3 : 0.42) + H * 0.17 * Math.sin(u * 9 + 1.1) + 14 * u,
      );
    },
  },
  receipt: row("better-splitwise", { blur: () => 4 }),
  situation: {
    ready: async () => {
      const words = [...document.querySelectorAll("header p span")].find((el) =>
        el.textContent?.startsWith("monitoring"),
      )!;
      await settle(800);
      words.dispatchEvent(
        new PointerEvent("pointerenter", { pointerType: "mouse" }),
      );
      await settle(2000);
      await enter(() => hand.click(words));
    },
    play: (t) => {
      hand.move(
        W * (0.5 + 0.33 * Math.sin(t * 1.9)),
        H * (0.45 + 0.25 * Math.sin(t * 2.7 + 1)),
      );
    },
  },
  /* Somebody drags the moon onto the page. The browser would draw it hanging
     from the cursor, so the shot does; once it is let go it is the act's. */
  drop: {
    ready: async () => {
      const blob = await (await fetch("/__film/take/moon.png")).blob();
      moon = {
        file: new File([blob], "moon.png", { type: "image/png" }),
        look: await createImageBitmap(blob),
      };
      hand.move(W + 40, H * 0.2);
      await settle(1500);
      /* the words that open it, so that it is here before it is asked for */
      for (const el of document.querySelectorAll("header p span"))
        if (el.textContent === "what you ship")
          el.dispatchEvent(new PointerEvent("pointerenter"));
      await settle(3000);
      film.hold();
      loose = -1;
      drag("dragenter", W * 0.98, H * 0.16);
      for (let i = 0; !document.querySelector("body > div > canvas"); i++) {
        if (i > 500) throw new Error("it never came on");
        film.step(1000 / 60);
        await film.breathe(20);
      }
    },
    cues: [
      [
        LET_GO,
        () => {
          loose = 0;
          drag("drop", hand.at.x, hand.at.y);
        },
      ],
    ],
    play: (t) => {
      const [x, y] = [W * LETTERS[0], H * LETTERS[1]];
      if (loose >= 0) loose = t - LET_GO;
      if (t < LET_GO)
        return drag(
          "dragover",
          ...path([
            [0, W * 0.98, H * 0.16],
            [0.45, x + W * 0.12, y - H * 0.08],
            [0.8, x + 6, y],
            [2, x, y],
          ])(t),
        );
      /* and then it is a lamp, going round what it brought */
      const u = Math.max(0, t - LET_GO - FALL);
      const a = -0.3 - 1.45 * u;
      const k = Math.min(1, u / 1.2) ** 2 * (3 - 2 * Math.min(1, u / 1.2));
      const R = Math.min(W, H) * 0.47;
      hand.move(
        lerp(x, W / 2 + Math.cos(a) * R * 1.15, k),
        lerp(y, H / 2 + Math.sin(a) * R, k),
      );
    },
    extra: (ctx, k) => {
      if (!moon || loose > 0.13) return;
      /* and in the hand over to the act it grows into what falls */
      const u = Math.max(0, loose) / 0.13;
      const s = lerp(180, 330, u);
      ctx.globalAlpha = 0.94 * (1 - u);
      ctx.drawImage(
        moon.look,
        (hand.at.x - s * 0.5) * k,
        (hand.at.y - s * 0.5) * k,
        s * k,
        s * k,
      );
      ctx.globalAlpha = 1;
    },
  },
  /* On nothing: it falls over whatever the shot before it was. That act is
     gone: this row turns into grass now, so a new cut needs a new shot. */
  quilt: row("quilt", {
    clear: true,
    bare: true,
    skip: "main, input, footer",
    blur: (t) => (t < 1.3 ? 4 : 1),
  }),
  mojify: row("mojify", { skip: "button, [data-mojify-door]" }),
  tower: row("incomerank"),
  sky: {
    ready: async () => {
      scrollTo(0, 1e5);
      while (!document.querySelector("[data-window] button")) await settle(200);
      await settle(2500);
    },
    cues: [
      [0, () => hand.click(document.querySelector("[data-window] button")!)],
    ],
  },
  blade: row("savemefrom", {
    led: true,
    ready: async () => {
      scrollTo(0, 0);
      hand.move(6, H * 0.5);
      await warm("savemefrom", 2500);
    },
  }),
  subway: row("subway-cursors", { skip: "#nothing" }),
  collapse: row("skills"),
  curtain: BOW,
  company: BOW,
  flood: {
    rest: 6,
    cues: [
      [0.5, () => hand.down()],
      [4.6, () => hand.up()],
    ],
    ready: () => settle(4000),
    play: (t) => {
      const go = path([
        [-1, W * 1.02, H * 0.3],
        [0.4, W * 0.8, H * 0.32],
        [0.9, W * 0.6, H * 0.62],
        [1.4, W * 0.24, H * 0.56],
        [1.9, W * 0.3, H * 0.34],
        [2.4, W * 0.62, H * 0.66],
        [2.9, W * 0.86, H * 0.5],
        [3.6, W * 0.5, H * 0.6],
        [4.2, W * 0.2, H * 0.4],
        [6, W * 0.7, H * 0.6],
      ]);
      hand.move(...go(t));
    },
  },
  still: {
    sound: false,
    ready: async () => {
      hand.move(W + 40, H * 0.7);
      await settle(1500);
      await pass(9);
    },
  },
};

film.shoot = async (name, more = {}) => {
  const { ready, ...plan } = PLANS[name];
  hand.move(4, 4);
  /* any key is the gesture that wakes the sound */
  hand.key("F13");
  await settle(200);
  await ready?.();
  film.hold();
  const { as, ...rest } = more as Partial<Shot> & { as?: string };
  /* how long, from where and how fast is the cut's business */
  const cut = CUTS.find((c) => c.id === name)!;
  film.roll({
    length: framesOf(cut) / FPS,
    before: cut.map ? cut.map[0][1] : (cut.from ?? 0),
    speed: (t) => speedOf(cut, t),
    ...plan,
    ...rest,
    name: as ?? name,
  });
};
