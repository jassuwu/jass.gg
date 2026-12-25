/**
 * The sun going down behind the page: incomerank's src/scripts/dusk.ts.
 *
 * There, the button you pressed is the sun and the form is the paper. Here it's
 * the words you pressed and this page. The gold comes up behind the page's
 * words, and the night over them. Lamps come on one at a time while the evening
 * loads: if it was ready already it's two seconds, and if it wasn't more lamps
 * come on, so nobody ever looks at a spinner.
 */
import { develop, read } from "../page-photo";

const HORIZON = 0.64;
const LAMPS = 260;
/** Seconds until it's dark, at the project's own pace. */
export const DARK = 2.15;
/** How big a lamp's glow is drawn once, and then used for all of them: a new
 * gradient for each, every frame, was a good part of what the dusk cost. */
const GLOW = 64;

interface Lamp {
  x: number;
  y: number;
  r: number;
  at: number;
  cool: boolean;
  lit: number;
}

export interface Dusk {
  /** Resolves when it's dark enough to go in. `quick`: how much faster. */
  fall(from: DOMRect, quick: number): Promise<void>;
  /** The real evening is there: get out of its way. */
  lift(): void;
  stop(): void;
}

export function openDusk(root: HTMLElement, done: () => number): Dusk {
  const sun = root.querySelector("b")!;
  const canvas = root.querySelector<HTMLCanvasElement>(".lamps")!;
  const x = canvas.getContext("2d")!;
  /* Thickest just over the grass, the way everybody is. */
  let seed = 7;
  const any = (): number => {
    seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((seed ^ (seed >>> 13)) >>> 0) / 2 ** 32;
  };
  const lamps = Array.from({ length: LAMPS }, (_, i): Lamp => {
    const u = any();
    const v = any();
    const r = any();
    return {
      x: u,
      y: HORIZON + 0.012 - Math.pow(v, 2.6) * 0.6,
      r: 0.7 + 2.1 * r * r,
      at: (i + 0.5) / LAMPS,
      cool: i % 9 === 0,
      lit: 0,
    };
  });
  const glows = ["255,206,130", "190,215,255"].map((c) => {
    const g = document.createElement("canvas");
    g.width = g.height = GLOW * 2;
    const p = g.getContext("2d")!;
    const f = p.createRadialGradient(GLOW, GLOW, 0, GLOW, GLOW, GLOW);
    f.addColorStop(0, `rgb(${c})`);
    f.addColorStop(0.16, `rgba(${c},0.55)`);
    f.addColorStop(1, `rgba(${c},0)`);
    p.fillStyle = f;
    p.fillRect(0, 0, GLOW * 2, GLOW * 2);
    return g;
  });
  let raf = 0;
  let began = 0;
  let quick = 1;
  const k = Math.min(2, devicePixelRatio || 1);
  const W = Math.round(root.clientWidth * k);
  const H = Math.round(root.clientHeight * k);
  canvas.width = W;
  canvas.height = H;

  function draw(t: number): void {
    raf = requestAnimationFrame(draw);
    x.clearRect(0, 0, W, H);
    x.globalCompositeOperation = "lighter";
    const s = ((t - began) / 1000) * quick;
    const most = Math.max(0, (s - 0.9) / 1.6) * 0.45 + done() * 0.55;
    for (const l of lamps) {
      if (s > 0.9 && l.at < most) l.lit = Math.min(1, l.lit + 0.05);
      if (l.lit <= 0) continue;
      const r = l.r * k * 7;
      const a = l.lit * (0.75 + 0.25 * Math.sin(t / 700 + l.at * 40));
      const [px, py] = [l.x * W, l.y * H];
      x.globalAlpha = a;
      x.drawImage(glows[+l.cool], px - r, py - r, r * 2, r * 2);
    }
  }

  return {
    fall(from, faster) {
      quick = faster;
      began = performance.now();
      raf = requestAnimationFrame(draw);
      const print = develop(read(), Math.min(2, devicePixelRatio), false);
      print.className = "print";
      root.querySelector(".gold")!.after(print);
      for (const el of root.querySelectorAll<HTMLElement>("i, .print")) {
        const { transitionDuration: d, transitionDelay: l } =
          getComputedStyle(el);
        el.style.transitionDuration = `${parseFloat(d) / quick}s`;
        el.style.transitionDelay = `${parseFloat(l) / quick}s`;
      }

      const w = root.clientWidth;
      const h = root.clientHeight;
      const D = Math.min(w, h) * 0.3;
      Object.assign(sun.style, {
        width: `${D}px`,
        height: `${D}px`,
        opacity: "1",
      });
      const at = (px: number, py: number, sx: number, sy: number): string =>
        `translate(${px}px,${py}px) scale(${sx},${sy})`;
      const start = at(
        from.left + from.width / 2 - D / 2,
        from.top + from.height / 2 - D / 2,
        from.width / D,
        from.height / D,
      );
      const x1 = w * 0.5 - D / 2;
      /* The project's own keys: it comes up off the page and sinks past the
         grass. */
      sun.animate(
        [
          { transform: start },
          {
            transform: start,
            offset: 0.045,
            easing: "cubic-bezier(.3,.6,.3,1)",
          },
          {
            transform: at(x1, h * (HORIZON - 0.2) - D / 2, 1, 1),
            offset: 0.36,
            easing: "cubic-bezier(.45,0,.8,.7)",
          },
          { transform: at(x1, h * HORIZON + D * 0.12, 1.12, 1.12), offset: 1 },
        ],
        { duration: 2300 / quick, fill: "forwards" },
      );
      /* A pill, then the sun. The corners are worked out in the stretched box,
         so they look round in the real one. */
      const round = `${(from.height / 2 / from.width) * D}px / ${D / 2}px`;
      const whole = `${D / 2}px / ${D / 2}px`;
      sun.animate(
        [{ borderRadius: round, boxShadow: "none" }, { borderRadius: whole }],
        { duration: 720 / quick, easing: "ease-out" },
      );
      sun.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 120 });
      void root.offsetWidth;
      root.classList.add("on");
      return new Promise((r) => setTimeout(r, (DARK * 1000) / quick));
    },
    lift() {
      root.classList.add("gone");
      setTimeout(this.stop, 1300);
    },
    stop() {
      cancelAnimationFrame(raf);
    },
  };
}
