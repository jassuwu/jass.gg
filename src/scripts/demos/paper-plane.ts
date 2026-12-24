/**
 * PICK UP A LINK AND IT IS A PAPER PLANE. The browser's own ghost for a
 * dragged link is a grey label. Here it is the dart this page prints as, and
 * letting go of it anywhere on the page throws it, with the speed your hand
 * had. It lands, lies there for a moment, and can be picked up and thrown
 * again. Dropped anywhere else (a tab bar, a chat, the desktop) the link is
 * the link, untouched.
 *
 * THE SHAPE is the printed one: the numbers are the panels of
 * `src/styles/print/sheet.css`, in the same units, with the balance point at
 * the origin and the nose at +y. So the name on the wings is the right way up
 * when it is coming at you.
 *
 * THE FLIGHT is a glider's, seen from above, with the page for a floor. Two
 * lines do nearly all of it (Lanchester, 1908):
 *
 *   dv/dt = -g sin(climb) - drag       up costs speed, down pays it back
 *   dc/dt = g/v (lift - cos(climb))    lift goes with speed squared
 *
 * Thrown gently that is a long glide with a swell in it. Thrown hard, the lift
 * is several times the weight, the nose keeps coming up, and it loops, right
 * up towards the glass and back. Nothing in here knows what a loop is.
 */
import { easyOut, isOccupied, occupy, scenery } from "@/scripts/friend";

const SPAN = 83;
const TAIL = -138;
const NOSE = 106;
const TIP = -94.5; /* where the front edge meets the side of the sheet */
const KEEL = 22;
const FLAT = 0.6; /* css px per unit, lying on the page */
const FLOOR = KEEL * FLAT;
const DIHEDRAL = 9;
const LEAN = 15; /* what it leans at on the floor: atan(KEEL / SPAN) */

const G = 1900;
const TRIM = 560; /* the speed at which lift is weight */
const GLIDE = 6.5;
const EYE = 1150;
const REST_MS = 3200;
const BANK = 2.4; /* the hardest it turns, radians a second */
const AWAY = 110; /* this far past the edge there is nothing left to see */

/* His letters, from the wordmark on this page, at the size the sheet has them.
   The grey is the lists, too small to read, which is how they look on it. */
const letters = (left: boolean): string => {
  const set = left
    ? '<use href="#wm-js"/><use href="#wm-jd"/><use href="#wm-a"/>'
    : '<use href="#wm-s" x="904"/><use href="#wm-s" x="1447"/>';
  const rows = [48, 58, 55, 52, 0, 50, 46, 40, 0, 41, 36, 0, 33, 30, 24]
    .map((w, i) => w && `M${left ? -3 : 3} ${i * 5 - 58}h${left ? -w : w}`)
    .filter(Boolean)
    .join("");
  return `<g fill="#0a0a0a" transform="translate(-59.7 -91)scale(.066)">${set}</g><path d="${rows}" stroke="#0a0a0a" stroke-opacity=".34" stroke-width="1.3" fill="none"/>`;
};
const outline = (s: number): string =>
  `0 ${TAIL} ${s * SPAN} ${TAIL} ${s * SPAN} ${TIP} 0 ${NOSE}`;

/** Flat and from above, for the hand: the browser takes a still of this. */
function ghost(): HTMLElement {
  const el = document.createElement("div");
  el.style.cssText =
    "position:fixed;left:0;top:-400px;width:190px;height:190px;pointer-events:none";
  el.innerHTML = `<svg viewBox="-158 -158 316 316" width="190" height="190"><g transform="rotate(38)"><polygon points="-3 ${NOSE} 3 ${NOSE} 0 159" fill="#bbb"/>${[
    -1, 1,
  ]
    .map(
      (s) =>
        `<polygon points="${outline(s)}" fill="${s < 0 ? "#fff" : "#e9e9e6"}" stroke="#0a0a0a" stroke-opacity=".28" stroke-width=".8"/>${letters(s < 0)}`,
    )
    .join("")}</g></svg>`;
  return scenery(el);
}

interface Panel {
  el: HTMLElement;
  shade: HTMLElement;
  /** Which way it faces, on the plane. */
  n: [number, number, number];
}

/** One face of paper, seen only from its own side, with a shadow it can wear. */
function face(
  points: [number, number][],
  place: string,
  n: Panel["n"],
  inside = "",
): Panel {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x, Math.max(...ys) - y];
  const el = document.createElement("div");
  const cut = points.map(([a, b]) => `${a - x}px ${b - y}px`).join();
  el.style.cssText = `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;transform-origin:${-x}px ${-y}px;transform:${place};clip-path:polygon(${cut});background:#fff;backface-visibility:hidden;pointer-events:auto`;
  el.innerHTML = `<svg viewBox="${x} ${y} ${w} ${h}" width="${w}" height="${h}" style="display:block">${inside}<polygon points="${points.join(" ")}" fill="none" stroke="#0a0a0a" stroke-opacity=".3"/></svg><i style="position:absolute;inset:0;background:#0b0f1c"></i>`;
  return { el, shade: el.lastElementChild as HTMLElement, n };
}

function model(name: string): { body: HTMLElement; panels: Panel[] } {
  const body = document.createElement("div");
  body.style.cssText =
    "position:absolute;left:0;top:0;width:0;height:0;transform-style:preserve-3d;will-change:transform;cursor:grab";
  const panels: Panel[] = [];
  const a = (DIHEDRAL * Math.PI) / 180;
  for (const s of [-1, 1]) {
    const wing: [number, number][] = [
      [0, TAIL],
      [s * SPAN, TAIL],
      [s * SPAN, TIP],
      [0, NOSE],
    ];
    const lift = `rotateY(${-s * DIHEDRAL}deg)`;
    panels.push(
      face(wing, lift, [-s * Math.sin(a), 0, Math.cos(a)], letters(s < 0)),
      /* From below: the flap's edge, and no letters. Turned over in place. */
      face(
        wing.map(([x, y]) => [-x, y]),
        `${lift} rotateY(180deg)`,
        [s * Math.sin(a), 0, -Math.cos(a)],
        `<path d="M0 -11.5L${-s * SPAN} ${TIP}" stroke="#0a0a0a" stroke-opacity=".3"/>`,
      ),
      /* The side of the fuselage, with the link it is carrying written on it.
         Turned to face outwards, one of them runs nose first and the other
         tail first, so the name is the right way up on both. */
      face(
        [
          [-s * TAIL, 0],
          [-s * TAIL, KEEL],
          [-s * 159, KEEL],
          [-s * NOSE, 0],
        ],
        `rotateZ(${-s * 90}deg) rotateX(-90deg)`,
        [s, 0, 0],
        `<text x="${-s * 84}" y="15.5" text-anchor="${s > 0 ? "start" : "end"}" font-size="13" fill="#0a0a0a" style="font-family:var(--font-ioskeley)"></text>`,
      ),
    );
  }
  for (const p of panels) {
    const t = p.el.querySelector("text");
    if (t) t.textContent = name;
    body.append(p.el);
  }
  return { body, panels };
}

interface Throw {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Where a hand has been lately, for the speed it had when it let go. */
function tracker(): {
  see(x: number, y: number, t: number): void;
  toss(): Throw;
} {
  let trail: [number, number, number][] = [];
  return {
    see(x, y, t) {
      if (!x && !y) return; /* what some browsers send on the way out */
      trail.push([x, y, t]);
      /* A slow machine may send fewer than one of these in that time. */
      trail = trail.filter((p, i) => t - p[2] < 90 || i > trail.length - 3);
    },
    toss() {
      const [a, b] = [trail[0], trail.at(-1)];
      if (!a || !b)
        return { x: innerWidth / 2, y: innerHeight / 2, vx: 0, vy: 0 };
      const dt = Math.max(16, performance.now() - a[2]) / 1000;
      return {
        x: b[0],
        y: b[1],
        vx: (b[0] - a[0]) / dt,
        vy: (b[1] - a[1]) / dt,
      };
    },
  };
}

let clear: (() => void) | undefined;

function fly(name: string, first: Throw, from: { x: number; y: number }): void {
  clear?.();
  const sky = document.createElement("div");
  sky.style.cssText = `position:fixed;inset:0;overflow:hidden;pointer-events:none;z-index:2147483000;perspective:${EYE}px`;
  const shadow = document.createElement("div");
  shadow.style.cssText = `position:absolute;left:${-SPAN}px;top:${TAIL}px;width:${2 * SPAN}px;height:${NOSE - TAIL}px;transform-origin:${SPAN}px ${-TAIL}px;filter:blur(7px);will-change:transform,opacity`;
  shadow.innerHTML = `<svg viewBox="${-SPAN} ${TAIL} ${2 * SPAN} ${NOSE - TAIL}" style="display:block"><polygon points="${outline(-1)}"/><polygon points="${outline(1)}"/></svg>`;
  const { body, panels } = model(name);
  sky.append(shadow, body);
  scenery(sky, true);

  const release = occupy();
  let frame = 0;
  let rest = 0;
  const off = easyOut(end, (e) => body.contains(e.target as Node));
  function end(): void {
    cancelAnimationFrame(frame);
    clearTimeout(rest);
    off();
    removeEventListener("scroll", end);
    document.removeEventListener("visibilitychange", end);
    sky.remove();
    clear = undefined;
    release();
  }
  clear = end;
  addEventListener("scroll", end, { passive: true, once: true });
  document.addEventListener("visibilitychange", end);

  /* where it is, how fast, how steeply, which way, and how far over */
  let { x, y } = first;
  let z = 0;
  let v = 0;
  let climb = 0;
  let head = (38 * Math.PI) / 180;
  let turn = 0;
  let own = 0;
  let bank = 0;
  let nod = 0;
  let held = false;
  let down = false;

  const launch = (t: Throw, dx: number, dy: number): void => {
    const speed = Math.hypot(t.vx, t.vy);
    /* Let go without a throw and it is given a push, the way it was going. */
    if (speed > 140) [dx, dy] = [t.vx, t.vy];
    else if (Math.hypot(dx, dy) < 8) [dx, dy] = [-0.5, 1];
    v = Math.min(1650, Math.max(450, speed * 0.8));
    const want = Math.atan2(-dx, dy);
    /* the short way round, and quickly: a wrist, not a jump */
    head += Math.round((want - head) / (2 * Math.PI)) * 2 * Math.PI;
    aim = want;
    climb = 0.12;
    z = Math.max(z, 46);
    /* No two folds are the same, so no plane flies quite straight. */
    turn = own = (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.3);
    held = down = false;
  };
  let aim = head;
  /* It comes to rest on its keel and one wing. */
  const lean = (): number => ((turn < 0 ? 1 : -1) * LEAN * Math.PI) / 180;

  const LIGHT = [-0.42, -0.5, 0.76];
  const draw = (): void => {
    const [ch, sh] = [Math.cos(head), Math.sin(head)];
    const [cp, sp] = [Math.cos(nod), Math.sin(nod)];
    const [cb, sb] = [Math.cos(bank), Math.sin(bank)];
    body.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,${(z + FLOOR).toFixed(2)}px) rotateZ(${head.toFixed(4)}rad) rotateX(${nod.toFixed(4)}rad) rotateY(${bank.toFixed(4)}rad) scale3d(${FLAT},${FLAT},${FLAT})`;
    for (const { shade, n } of panels) {
      const ax = n[0] * cb + n[2] * sb;
      const az = n[2] * cb - n[0] * sb;
      const by = n[1] * cp - az * sp;
      const bz = n[1] * sp + az * cp;
      const lit =
        (ax * ch - by * sh) * LIGHT[0] +
        (ax * sh + by * ch) * LIGHT[1] +
        bz * LIGHT[2];
      shade.style.opacity = (0.44 - 0.42 * Math.max(-0.15, lit)).toFixed(3);
    }
    /* The light is up and to the left, so the shadow runs down and right, and
       the higher the plane the further off and the fainter. */
    const far = z + 6;
    shadow.style.transform = `translate(${(x + far * 0.5).toFixed(1)}px,${(y + far * 0.6).toFixed(1)}px) rotate(${head.toFixed(4)}rad) scale(${(FLAT * (1 + z / 900) * Math.max(0.25, Math.abs(cb))).toFixed(3)},${(FLAT * (1 + z / 900) * Math.max(0.3, Math.abs(cp))).toFixed(3)})`;
    shadow.style.opacity = (0.42 / (1 + z / 130)).toFixed(3);
  };

  const step = (dt: number): void => {
    head += (aim - head) * Math.min(1, dt * 16);
    if (down) {
      v = Math.max(0, v - 1050 * dt);
      nod += (0 - nod) * Math.min(1, dt * 14);
      bank += (lean() - bank) * Math.min(1, dt * 7);
      aim += Math.max(-0.5, Math.min(0.5, turn)) * dt * (v / TRIM) * 2;
      x += -Math.sin(head) * v * dt;
      y += Math.cos(head) * v * dt;
      return;
    }
    const lift = (v / TRIM) ** 2;
    /* Left alone it flies straight, give or take. When it has more flight in
       it than page ahead of it, it leans over and comes round, so most throws
       end where they can be seen. Not in a loop: that has the wings busy. */
    const [ax, ay] = [-Math.sin(aim), Math.cos(aim)];
    const room = Math.min(
      ((ax > 0 ? innerWidth : 0) - x) / (ax || 1e-9),
      ((ay > 0 ? innerHeight : 0) - y) / (ay || 1e-9),
    );
    const far = ((v * v) / (2 * G) + z) * GLIDE * 0.75 + 90;
    const need =
      lift > 2.2 ? 0 : Math.min(1, Math.max(0, far / Math.max(50, room) - 0.8));
    const inward =
      ax * (innerHeight / 2 - y) > ay * (innerWidth / 2 - x) ? BANK : -BANK;
    turn += (own + (inward - own) * need - turn) * Math.min(1, dt * 5);
    v += (-G * Math.sin(climb) - (G * lift) / GLIDE) * dt;
    v = Math.max(60, v);
    climb += (G / v) * (lift * Math.cos(bank) - Math.cos(climb)) * dt;
    aim += turn * Math.min(1.3, v / TRIM) * dt;
    const over = Math.max(-0.95, Math.min(0.95, turn * 0.62));
    bank += (-over - bank) * Math.min(1, dt * 4);
    nod = climb + 0.06;
    const flat = v * Math.cos(climb) * dt;
    x += -Math.sin(head) * flat;
    y += Math.cos(head) * flat;
    z += v * Math.sin(climb) * dt;
    if (z <= 0 && Math.sin(climb) < 0) {
      z = 0;
      down = true;
      v *= Math.max(0.25, Math.cos(climb));
    }
  };

  let last = 0;
  const tick = (now: number): void => {
    const dt = Math.min(0.034, last ? (now - last) / 1000 : 0.008);
    last = now;
    if (!held) for (let i = 0; i < 6; i++) step(dt / 6);
    draw();
    if (Math.max(-x, -y, x - innerWidth, y - innerHeight) > AWAY) return end();
    if (down && !v && Math.abs(nod) + Math.abs(bank - lean()) < 0.02) {
      last = 0;
      /* Down behind the edge of the window: nobody is waiting for it. */
      if (Math.max(-x, -y, x - innerWidth, y - innerHeight) > 20) return end();
      rest = window.setTimeout(() => {
        const gone = sky.animate([{ opacity: 1 }, { opacity: 0 }], 500);
        gone.onfinish = end;
      }, REST_MS);
      return;
    }
    frame = requestAnimationFrame(tick);
  };

  /* And it can be picked up again, by a finger too. */
  body.addEventListener("pointerdown", (e) => {
    if (e.button) return;
    e.preventDefault();
    clearTimeout(rest);
    cancelAnimationFrame(frame);
    for (const a of sky.getAnimations()) a.cancel();
    const grip = tracker();
    const [ox, oy] = [x - e.clientX, y - e.clientY];
    const [sx, sy] = [e.clientX, e.clientY];
    held = true;
    z = 40;
    v = 0;
    nod = 0.1;
    body.style.cursor = "grabbing";
    body.setPointerCapture(e.pointerId);
    grip.see(e.clientX, e.clientY, e.timeStamp);
    const move = (m: PointerEvent): void => {
      grip.see(m.clientX, m.clientY, m.timeStamp);
      x = m.clientX + ox;
      y = m.clientY + oy;
    };
    const drop = (u: PointerEvent): void => {
      body.removeEventListener("pointermove", move);
      body.removeEventListener("pointerup", drop);
      body.removeEventListener("pointercancel", drop);
      body.style.cursor = "grab";
      const t = grip.toss();
      launch({ ...t, x, y }, u.clientX - sx, u.clientY - sy);
    };
    body.addEventListener("pointermove", move);
    body.addEventListener("pointerup", drop);
    body.addEventListener("pointercancel", drop);
    last = 0;
    frame = requestAnimationFrame(tick);
  });
  body.style.touchAction = "none";

  launch(first, first.x - from.x, first.y - from.y);
  draw();
  document.body.append(sky);
  frame = requestAnimationFrame(tick);
}

let set = false;

export function ready(): void {
  if (set) return;
  set = true;
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  addEventListener("dragstart", (e) => {
    const link = e.target;
    if (
      e.defaultPrevented ||
      !(link instanceof HTMLAnchorElement) ||
      !link.closest("main") ||
      !e.dataTransfer ||
      isOccupied()
    )
      return;
    const picture = ghost();
    document.body.append(picture);
    e.dataTransfer.setDragImage(picture, 95, 95);
    setTimeout(() => picture.remove());
    if (still.matches) return;

    const hand = tracker();
    const from = { x: e.clientX, y: e.clientY };
    const over = (m: DragEvent): void => {
      m.preventDefault();
      hand.see(m.clientX, m.clientY, m.timeStamp);
    };
    const drop = (m: DragEvent): void => {
      m.preventDefault();
      over(m);
      const t = hand.toss();
      /* Put back down where it was picked up: a shaky click, or a change of
         mind. Neither was a throw. */
      if (
        Math.hypot(t.vx, t.vy) < 140 &&
        Math.hypot(t.x - from.x, t.y - from.y) < 32
      )
        return;
      fly(link.textContent?.trim() ?? "", t, from);
    };
    const stop = (): void => {
      removeEventListener("dragover", over);
      removeEventListener("drop", drop);
      removeEventListener("dragend", stop);
    };
    addEventListener("dragover", over);
    addEventListener("drop", drop);
    addEventListener("dragend", stop);
  });
}
