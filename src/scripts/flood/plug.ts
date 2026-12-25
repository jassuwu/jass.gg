/**
 * THE PLUG. A bath stopper on a bead chain, seated in the floor. It is the
 * reader's way to stop the rise (WCAG 2.2.2), and the end of the joke: pull it
 * and the page drains.
 *
 * It is one real button that travels with the ring on the end of the chain,
 * so a mouse, a thumb and a keyboard all find it. The ring floats, so it is
 * wherever the water is, up to the length of the chain, and it waits for a
 * hand on its way to it: the way to stop the water can't be a moving target.
 * What the button shows
 * is an SVG under the water canvas; `paint` draws the same thing into the page
 * texture, for the part the water covers.
 */
import type { Painter } from "./stage";
import { sampleView, type Drain, type FluidView } from "./types";

export interface PlugEnv {
  w: number;
  h: number;
  gx: number;
  gy: number;
  /** A throw, px/s: the chain gets it too. */
  kick: { readonly x: number; readonly y: number };
  view: FluidView;
  /** Mean depth of the water, px. */
  depth: number;
}

export interface Plug extends Painter {
  /** Set from the moment it is pulled. */
  readonly drain: Drain | null;
  readonly held: boolean;
  /** The middle of the ring, while there is one to press. */
  readonly ring: readonly [number, number] | null;
  step(dt: number, env: PlugEnv): void;
  pull(): void;
  destroy(): void;
}

const N = 22;
/** Bead pitch, px. */
const BEAD = 4.6;
const RING = 7;
/** A mouse this close to the ring is coming for it, px. */
const REACH = 70;
const NS = "http://www.w3.org/2000/svg";

export function createPlug(onPull: () => void): Plug {
  /* chain points, floor end first; `o` are last step's positions (Verlet) */
  const x = new Float32Array(N);
  const y = new Float32Array(N);
  const ox = new Float32Array(N);
  const oy = new Float32Array(N);
  let seg = 8;
  let baseX = 0;
  let floor = 0;
  let wide = 0;
  /** 0 hidden under the floor … 1 seated. */
  let up = 0;
  let shown = false;
  let drain: Drain | null = null;
  let hold: {
    id: number;
    x: number;
    y: number;
    x0: number;
    y0: number;
    far: number;
  } | null = null;
  let yank = 0;
  /** Where the ring stands still while somebody reaches for it. */
  let berth: { x: number; y: number } | null = null;
  let mx = NaN;
  let my = 0;
  let idle = 0;
  const s: [number, number, number] = [0, 0, 0];

  const button = document.createElement("button");
  button.type = "button";
  /* z-index 1 in the styles below: over the page and its words, under a link */
  /* AGENT DRAFT — jass rewrites. Spoken only, never on screen. */
  button.setAttribute("aria-label", "pull the plug");
  button.hidden = true;
  button.style.cssText =
    "position:fixed;left:-22px;top:-22px;width:44px;height:44px;padding:0;" +
    "border:0;background:none;cursor:grab;touch-action:none;z-index:1;" +
    "color:var(--color-foreground);-webkit-tap-highlight-color:transparent";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("width", "44");
  svg.setAttribute("height", "44");
  svg.style.cssText = "overflow:visible;display:block;pointer-events:none";
  const path = (width: number, dash = ""): SVGPathElement => {
    const p = document.createElementNS(NS, "path");
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", String(width));
    p.setAttribute("stroke-linecap", "round");
    if (dash) p.setAttribute("stroke-dasharray", dash);
    svg.append(p);
    return p;
  };
  /* a dash of no length with round caps is a bead */
  const beads = path(2.8, `0 ${BEAD}`);
  const ring = path(2.4);
  const body = path(0);
  body.setAttribute("fill", "currentColor");
  button.append(svg);
  document.body.append(button);

  const chain = (dx: number, dy: number): string => {
    let d = `M${(x[0] + dx).toFixed(1)} ${(y[0] + dy).toFixed(1)}`;
    for (let i = 1; i < N; i++)
      d += `L${(x[i] + dx).toFixed(1)} ${(y[i] + dy).toFixed(1)}`;
    return d;
  };
  /** The stopper, side on: a wedge with a lip, its neck at the first bead. */
  const wedge = (cx: number, cy: number, a: number): string => {
    const c = Math.cos(a);
    const n = Math.sin(a);
    return (
      [
        [-2, 0],
        [2, 0],
        [2.6, 3],
        [15, 3.6],
        [15, 7],
        [11.5, 7.6],
        [9.5, 15],
        [-9.5, 15],
        [-11.5, 7.6],
        [-15, 7],
        [-15, 3.6],
        [-2.6, 3],
      ]
        .map(
          ([u, v], i) =>
            `${i ? "L" : "M"}${(cx + u * c - v * n).toFixed(1)} ${(cy + u * n + v * c).toFixed(1)}`,
        )
        .join("") + "Z"
    );
  };
  const hoop = (cx: number, cy: number): string =>
    `M${cx - RING} ${cy}a${RING} ${RING} 0 1 0 ${RING * 2} 0a${RING} ${RING} 0 1 0 ${-RING * 2} 0`;

  let lean = 0;
  const shapes = (dx: number, dy: number): [string, string, string] => {
    const l = N - 1;
    const k = Math.hypot(x[l] - x[l - 1], y[l] - y[l - 1]) || 1;
    return [
      chain(dx, dy),
      hoop(
        x[l] + ((x[l] - x[l - 1]) / k) * RING + dx,
        y[l] + ((y[l] - y[l - 1]) / k) * RING + dy,
      ),
      wedge(x[0] + dx, y[0] + dy, lean),
    ];
  };

  const place = (env: { w: number; h: number }): void => {
    baseX = Math.round(env.w * (env.w < 640 ? 0.84 : 0.8));
    floor = env.h;
    wide = env.w;
    /* and never so short, in a tall window, that a full tank hides the ring */
    const long = Math.max(Math.min(280, env.h * 0.36), env.h * 0.9 - 430);
    seg = long / (N - 1);
  };

  /** Where the hole is. The water runs out at the lowest place it can get to:
   * in a phone that leans to the other side that is the other corner. */
  const hole = (gx: number, gy: number): number => {
    const lean = Math.atan2(gx, Math.max(gy, 0));
    const t = Math.max(0, Math.min(1, (Math.abs(lean) - 0.2) / 0.6));
    const in_ = Math.min(60, wide * 0.1);
    return baseX + ((lean < 0 ? in_ : wide - in_) - baseX) * t;
  };

  const pull = (): void => {
    if (drain || !shown) return;
    drain = { x: baseX, y: floor, r: Math.max(34, Math.min(84, wide * 0.055)) };
    yank = 0.22;
    /* out of the way: it has done what it does */
    button.style.pointerEvents = "none";
    onPull();
  };

  const onDown = (e: PointerEvent): void => {
    if (e.button !== 0 || drain) return;
    const { clientX: x, clientY: y } = e;
    hold = { id: e.pointerId, x, y, x0: x, y0: y, far: 0 };
    try {
      button.setPointerCapture(e.pointerId);
    } catch {
      /* a pointer that is already gone */
    }
    button.style.cursor = "grabbing";
  };
  const onMove = (e: PointerEvent): void => {
    if (!hold || e.pointerId !== hold.id) return;
    hold.x = e.clientX;
    hold.y = e.clientY;
    /* how far it got, not how far it went: a hand that shakes is not a drag */
    const far = Math.hypot(hold.x - hold.x0, hold.y - hold.y0);
    hold.far = Math.max(hold.far, far);
    /* out it comes once the chain is tight and still being pulled */
    const reach = Math.hypot(hold.x - baseX, hold.y - floor);
    if (reach > seg * (N - 1) + 26 && hold.y < floor - 60) pull();
  };
  const onUp = (): void => {
    hold = null;
    button.style.cursor = "grab";
  };
  /* a plain press pulls too; a drag that never got it out is not a press.
     A key has no pointer behind it and always means it */
  let dragged = false;
  const onClick = (e: MouseEvent): void => {
    if (!dragged || e.detail === 0) pull();
    dragged = false;
  };
  const noteDrag = (e: PointerEvent): void => {
    dragged = !!hold && hold.far > (e.pointerType === "mouse" ? 10 : 22);
  };
  /* The button goes when the water has, and focus would go with it: back to
     where it came from, or to the last link if nobody can say. */
  let from: EventTarget | null = null;
  const onFocus = (e: FocusEvent): void => {
    from = e.relatedTarget;
  };
  const handBack = (): void => {
    if (document.activeElement !== button) return;
    const keys = button.matches(":focus-visible");
    const last = keys ? [...document.querySelectorAll("main a")].pop() : null;
    const to = from instanceof HTMLElement && from.isConnected ? from : last;
    if (to instanceof HTMLElement) to.focus({ preventScroll: true });
  };
  const onNear = (e: PointerEvent): void => {
    if (e.pointerType === "touch") return;
    mx = e.clientX;
    my = e.clientY;
    idle = 0;
  };
  const onGone = (): void => {
    mx = NaN;
  };
  addEventListener("pointermove", onNear, { passive: true });
  document.documentElement.addEventListener("pointerleave", onGone);
  button.addEventListener("pointerdown", onDown);
  button.addEventListener("pointermove", onMove);
  button.addEventListener("pointerup", noteDrag);
  button.addEventListener("pointerup", onUp);
  button.addEventListener("pointercancel", onUp);
  button.addEventListener("click", onClick);
  button.addEventListener("focus", onFocus);

  return {
    get drain() {
      return drain;
    },
    get held() {
      return hold !== null;
    },
    get ring(): [number, number] | null {
      return shown && !drain ? [x[N - 1], y[N - 1]] : null;
    },
    owns: () => false,
    pull,
    step(dt, env) {
      if (env.h !== floor || env.w !== wide) {
        const dy = env.h - floor;
        const had = baseX;
        place(env);
        for (let i = 0; i < N; i++) {
          if (!had) {
            x[i] = ox[i] = baseX + Math.sin(i * 0.9) * 5;
            y[i] = oy[i] = floor + 24 - i * 0.6;
          } else {
            x[i] += baseX - had;
            ox[i] += baseX - had;
            y[i] += dy;
            oy[i] += dy;
          }
        }
        if (drain) drain = { ...drain, x: baseX, y: floor };
      }
      if (!shown) {
        if (env.depth < 24) return;
        shown = true;
        button.hidden = false;
      }
      /* the hole opens up as it runs: the last inch would take all day */
      if (drain) {
        const x =
          drain.x + (hole(env.gx, env.gy) - drain.x) * Math.min(1, dt * 5);
        drain = { x, y: floor, r: Math.min(drain.r + dt * 14, 150) };
      }
      up = Math.min(1, up + dt * 1.6);
      yank = Math.max(0, yank - dt);

      idle += dt;
      const e = N - 1;
      const near = Math.hypot(mx - x[e], my - y[e]);
      const wanted = near < 22 || (near < REACH && idle < 3);
      if (drain || hold || !wanted) berth = null;
      else berth ??= { x: x[e], y: y[e] };

      /* two passes a frame is plenty for twenty-two beads */
      const h = dt / 2;
      for (let pass = 0; pass < 2 && h > 0; pass++) {
        for (let i = drain ? 0 : 1; i < N; i++) {
          sampleView(env.view, x[i], y[i], s);
          const wet = Math.min(1, s[0]);
          const end = i === N - 1;
          const stopper = i === 0;
          let vx = (x[i] - ox[i]) / h + (pass ? 0 : env.kick.x);
          let vy = (y[i] - oy[i]) / h + (pass ? 0 : env.kick.y);
          /* the ring floats, the beads all but do, the stopper sinks: the
             ring has to lift the lot, or it stops short in the dark */
          const float = end ? 1.9 : stopper ? 0.55 : 0.985;
          vx += env.gx * (1 - wet * float) * h;
          vy += env.gy * (1 - wet * float) * h;
          const k = 1 - Math.exp(-(wet * (end ? 5 : 9) + 0.6) * h);
          vx += (s[1] * wet - vx) * k;
          vy += (s[2] * wet - vy) * k;
          if (yank > 0 && end) vy -= 9000 * h;
          const cap = 1600;
          vx = Math.max(-cap, Math.min(cap, vx));
          vy = Math.max(-cap, Math.min(cap, vy));
          ox[i] = x[i];
          oy[i] = y[i];
          x[i] += vx * h;
          y[i] += vy * h;
        }
        const pin = hold ?? berth;
        if (pin) {
          x[N - 1] = pin.x;
          y[N - 1] = pin.y;
        }
        for (let it = 0; it < 14; it++) {
          if (!drain) {
            x[0] = ox[0] = baseX;
            y[0] = oy[0] = floor - 5 + (1 - up) * 30;
          }
          for (let i = 1; i < N; i++) {
            const dx = x[i] - x[i - 1];
            const dy = y[i] - y[i - 1];
            const d = Math.hypot(dx, dy) || 1e-3;
            if (d <= seg) continue; /* a chain pulls and never pushes */
            const a = !drain && i === 1 ? 0 : i === 1 ? 0.2 : 0.5;
            const b = pin && i === N - 1 ? 0 : 1 - a;
            const c = (d - seg) / d;
            x[i - 1] += dx * c * a;
            y[i - 1] += dy * c * a;
            x[i] -= dx * c * b;
            y[i] -= dy * c * b;
          }
          for (let i = 1; i < N; i++) {
            const lim = floor - (i === N - 1 ? RING : 2) + (1 - up) * 30;
            if (y[i] > lim) y[i] = lim;
            x[i] = Math.max(6, Math.min(env.w - 6, x[i]));
          }
          if (drain) y[0] = Math.min(y[0], floor - 15);
        }
      }
      const tip = drain ? Math.atan2(x[1] - x[0], y[0] - y[1]) : 0;
      lean += (Math.max(-1.4, Math.min(1.4, tip)) - lean) * Math.min(1, dt * 9);

      const bx = x[N - 1];
      const by = y[N - 1];
      button.style.transform = `translate(${bx.toFixed(1)}px,${by.toFixed(1)}px)`;
      const [c, r, b] = shapes(22 - bx, 22 - by);
      beads.setAttribute("d", c);
      ring.setAttribute("d", r);
      body.setAttribute("d", b);
    },
    paint(ctx) {
      if (!shown) return;
      const [c, r, b] = shapes(0, 0);
      const ink = getComputedStyle(button).color;
      ctx.save();
      ctx.strokeStyle = ctx.fillStyle = ink;
      ctx.lineCap = "round";
      ctx.lineWidth = 2.8;
      ctx.setLineDash([0, BEAD]);
      ctx.stroke(new Path2D(c));
      ctx.setLineDash([]);
      ctx.lineWidth = 2.4;
      ctx.stroke(new Path2D(r));
      ctx.fill(new Path2D(b));
      /* the browser's own ring is under the water with the button */
      if (button.matches(":focus-visible")) {
        ctx.strokeStyle = getComputedStyle(button).outlineColor;
        ctx.lineWidth = 2;
        ctx.strokeRect(x[N - 1] - 26, y[N - 1] - 26, 52, 52);
      }
      ctx.restore();
    },
    destroy() {
      removeEventListener("pointermove", onNear);
      document.documentElement.removeEventListener("pointerleave", onGone);
      handBack();
      button.remove();
    },
  };
}
