/**
 * THE FACE. The live emoji gets a box of its own so it can act, and its eyes
 * are found by looking: every platform draws 😔 differently, so the glyph is
 * rasterised once and searched for the two dark lids. Everything below speaks
 * in "face" coordinates, px from the middle of the face at rest, y down.
 */

type Pt = readonly [number, number];

export interface Eye {
  inner: Pt;
  /** Lowest point of the closed lid. */
  low: Pt;
  outer: Pt;
  /** Where a tear that ran straight down from `outer` leaves the face. */
  jaw: Pt;
}

/** How the face is held. `squash` is taller above 0 and flatter below. */
export interface Pose {
  x: number;
  y: number;
  turn: number;
  squash: number;
  zoom: number;
}

/** Water on the skin, 0 … 1, per eye: along the lid, and down the cheek. */
export interface Wet {
  lid: number;
  cheek: number;
}

/** The one thing a sticker of a face cannot do is hold its lip still, so the
 * mouth is lifted off the glyph and redrawn in its own colour when it moves.
 * At rest (both 0) the platform's own drawing shows. */
export interface Mouth {
  /** 0 the flat line it was drawn with … 1 a full wail. */
  open: number;
  /** 0 … 1, how badly it trembles. */
  quiver: number;
  /** Any running clock, seconds. */
  t: number;
}

export interface Face {
  /** Radius of the face. */
  readonly r: number;
  /** Left, right, as the reader sees them. */
  readonly eyes: readonly [Eye, Eye];
  readonly text: Text;
  /** Reads where the line has put the face now. */
  locate(): void;
  pose(p: Pose): void;
  /** Face point to viewport px, under the current pose. */
  at(p: Pt, out: [number, number]): [number, number];
  dress(wet: readonly [Wet, Wet], glint: number, mouth: Mouth): void;
  paint(ctx: CanvasRenderingContext2D): void;
  destroy(): void;
}

/** Apple's drawing, in radii; what the search falls back on. */
const APPLE = { inner: 0.14, outer: 0.67, top: 0.13, low: 0.33 };

interface Glyph {
  /** Middle of the face from the text origin (left edge, baseline). */
  x: number;
  y: number;
  r: number;
  eyes: [Eye, Eye];
  mouth: Lips | null;
}

/** The drawn mouth, and the skin that would be under it. */
interface Lips {
  y: number;
  hw: number;
  hh: number;
  ink: string;
  bare: HTMLCanvasElement;
  /** Where `bare` goes, face px. */
  box: [number, number, number, number];
}

function look(text: string, font: string, size: number): Glyph {
  const k = 5;
  const n = Math.ceil(size * 2.4);
  const ox = Math.round(size * 0.5);
  const oy = Math.round(size * 1.6);
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const c = document.createElement("canvas");
  c.width = c.height = n * k;
  const g = c.getContext("2d", { willReadFrequently: true });
  let px: Uint8ClampedArray | null = null;
  if (g) {
    g.scale(k, k);
    g.font = font;
    g.fillText(text, ox, oy);
    px = g.getImageData(0, 0, n * k, n * k).data;
    for (let y = 0; y < n * k; y++)
      for (let x = 0; x < n * k; x++)
        if (px[(y * n * k + x) * 4 + 3] > 128) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x + 1);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y + 1);
        }
  }
  /* a browser that guards against fingerprinting hands back a blank sheet or
     noise; a face is roundish and about as big as its type */
  const fits = (d: number): boolean => d > size * k * 0.6 && d < size * k * 1.6;
  const found =
    fits(x1 - x0) &&
    fits(y1 - y0) &&
    Math.abs(x1 - x0 - y1 + y0) < size * k * 0.3;
  const cx = found ? (x0 + x1) / 2 : (ox + size / 2) * k;
  const cy = found ? (y0 + y1) / 2 : (oy - size * 0.35) * k;
  const r = found ? (x1 - x0 + y1 - y0) / 4 : size * 0.45 * k;

  const eye = (side: -1 | 1): Eye => {
    let { inner, outer, top, low } = APPLE;
    if (found && px) {
      /* skin, sampled between the lids and the mouth */
      const luma = (x: number, y: number): number => {
        const i = ((y | 0) * n * k + (x | 0)) * 4;
        const d = px as Uint8ClampedArray;
        return d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
      };
      const skin = luma(cx, cy + r * 0.2);
      /* bands of dark rows: a brow, the lid, perhaps the top of a mouth. The
         lid is the band with the most ink in it */
      interface Band {
        a: number;
        b: number;
        t: number;
        l: number;
        ink: number;
      }
      let best: Band | null = null;
      let band: Band | null = null;
      for (let y = -0.04; y < 0.5; y += 0.02) {
        let row = 0;
        for (let x = 0.06; x < 0.84; x += 0.02)
          if (luma(cx + side * x * r, cy + y * r) < skin * 0.6) {
            band ??= { a: x, b: x, t: y, l: y, ink: 0 };
            band.a = Math.min(band.a, x);
            band.b = Math.max(band.b, x);
            band.l = y;
            row++;
          }
        if (band) {
          band.ink += row;
          if (!best || band.ink > best.ink) best = band;
          if (!row) band = null;
        }
      }
      const w = best ? best.b - best.a : 0;
      if (best && w > 0.2 && w < 0.75 && best.l > best.t) {
        inner = best.a;
        outer = best.b;
        top = best.t;
        low = best.l;
      }
    }
    const s = r / k;
    const jx = Math.min(0.8, outer + 0.03);
    return {
      inner: [side * inner * s, top * s],
      low: [(side * (inner + outer) * s) / 2, low * s],
      outer: [side * outer * s, (top + 0.05) * s],
      jaw: [side * jx * s, Math.sqrt(1 - jx * jx) * s],
    };
  };

  const lips = (): Lips | null => {
    if (!found || !px || !g) return null;
    const d = px;
    const row = n * k;
    const luma = (x: number, y: number): number => {
      const i = (y * row + x) * 4;
      return d[i] * 0.3 + d[i + 1] * 0.6 + d[i + 2] * 0.1;
    };
    const lim = luma(Math.round(cx), Math.round(cy + r * 0.42)) * 0.6;
    let a = Infinity;
    let b = -Infinity;
    let t = Infinity;
    let l = -Infinity;
    const ink = [0, 0, 0, 0];
    for (let y = Math.round(cy + r * 0.44); y < cy + r * 0.82; y++)
      for (let x = Math.round(cx - r * 0.45); x < cx + r * 0.45; x++)
        if (d[(y * row + x) * 4 + 3] > 250 && luma(x, y) < lim) {
          a = Math.min(a, x);
          b = Math.max(b, x + 1);
          t = Math.min(t, y);
          l = Math.max(l, y + 1);
          const i = (y * row + x) * 4;
          for (let c = 0; c < 3; c++) ink[c] += d[i + c];
          ink[3]++;
        }
    if (!(b - a > r * 0.15) || l - t > r * 0.4) return null;
    /* heal it: every column fades from the skin above to the skin below */
    const pad = Math.ceil(r * 0.09);
    const x0 = a - pad;
    const y0 = t - pad;
    const bare = document.createElement("canvas");
    const w = (bare.width = b - a + pad * 2);
    const h = (bare.height = l - t + pad * 2);
    const img = g.createImageData(w, h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const u = (y0 * row + x0 + x) * 4;
        const v = ((y0 + h - 1) * row + x0 + x) * 4;
        const f = y / (h - 1);
        const o = (y * w + x) * 4;
        for (let c = 0; c < 3; c++)
          img.data[o + c] = d[u + c] * (1 - f) + d[v + c] * f;
        img.data[o + 3] = 255;
      }
    bare.getContext("2d")?.putImageData(img, 0, 0);
    return {
      y: ((t + l) / 2 - cy) / k,
      hw: (b - a) / 2 / k,
      hh: (l - t) / 2 / k,
      ink: `rgb(${ink
        .slice(0, 3)
        .map((c) => Math.round(c / ink[3]))
        .join(",")})`,
      bare,
      box: [(x0 - cx) / k, (y0 - cy) / k, w / k, h / k],
    };
  };
  return {
    x: cx / k - ox,
    y: cy / k - oy,
    r: r / k,
    eyes: [eye(-1), eye(1)],
    mouth: lips(),
  };
}

/** A line with a lip in it, or a hole with a voice in it. */
function say(
  g: CanvasRenderingContext2D,
  m: Lips,
  { open, quiver, t }: Mouth,
  r: number,
): void {
  g.drawImage(m.bare, ...m.box);
  const o = Math.max(0, Math.min(1.3, open));
  const hw = m.hw * (1 + 0.12 * quiver) + r * 0.1 * o;
  const tall = r * 0.2 * o;
  const y = m.y + r * 0.035 * o;
  const amp = r * (0.055 * quiver + 0.02 * o);
  /* corners pulled down, the middle not managing to stay up */
  const lip = (x: number, dir: number): number => {
    const u = x / hw;
    const arch = r * (0.05 * quiver + 0.06 * o) * (u * u - 0.4);
    return (
      y +
      arch +
      dir * tall * Math.sqrt(Math.max(0, 1 - u * u * u * u)) +
      amp * Math.sin(u * 5.2 + t * 31) * (dir > 0 ? 1 : 0.6)
    );
  };
  const n = 14;
  g.beginPath();
  for (let i = 0; i <= n; i++) {
    const x = -hw + (2 * hw * i) / n;
    if (i) g.lineTo(x, lip(x, -1));
    else g.moveTo(x, lip(x, -1));
  }
  if (tall > 0.05) {
    for (let i = n; i >= 0; i--) {
      const x = -hw + (2 * hw * i) / n;
      g.lineTo(x, lip(x, 1));
    }
    g.closePath();
    g.fillStyle = m.ink;
    g.fill();
  }
  g.strokeStyle = m.ink;
  g.lineWidth = m.hh * 2 * (1 - 0.35 * Math.min(1, o));
  g.stroke();
}

/** Takes the emoji at `at` out of its text node and into a box of its own.
 * The sentence keeps its order, its words and its width. */
export function createFace(node: Text, at: number): Face {
  const cs = getComputedStyle(node.parentElement ?? document.body);
  const font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  const size = parseFloat(cs.fontSize) || 18;

  const text = node.splitText(at);
  text.splitText(2);
  const seat = document.createElement("span");
  seat.dataset.crier = "";
  seat.style.cssText = "display:inline-block;position:relative";
  const head = document.createElement("span");
  head.style.cssText = "display:inline-block;will-change:transform";
  text.replaceWith(seat);
  head.append(text);
  seat.append(head);

  const glyph = look(text.data, font, size);
  const { r, eyes } = glyph;

  /* an empty inline-block sits on the baseline, which nothing else reports */
  const probe = document.createElement("span");
  probe.style.cssText = "display:inline-block;width:0;height:0";
  seat.append(probe);
  const rest = seat.getBoundingClientRect();
  const base = probe.getBoundingClientRect().bottom - rest.top;
  probe.remove();

  /* the wet skin, a hair larger than the face */
  const half = Math.ceil(r * 1.25);
  const res = Math.min(devicePixelRatio || 1, 2) * 2;
  const skin = document.createElement("canvas");
  skin.width = skin.height = half * 2 * res;
  skin.setAttribute("aria-hidden", "true");
  skin.style.cssText = `position:absolute;pointer-events:none;max-width:none;width:${half * 2}px;height:${half * 2}px;left:${glyph.x - half}px;top:${base + glyph.y - half}px`;
  head.append(skin);
  const g = skin.getContext("2d");
  let dry = true;

  /* it moves about the bottom of its face, the way a head sits on a neck */
  const px = glyph.x;
  const py = base + glyph.y + r * 0.9;
  head.style.transformOrigin = `${px}px ${py}px`;

  let ox = rest.left;
  let oy = rest.top;
  let m: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];

  return {
    r,
    eyes,
    text,
    locate() {
      const b = seat.getBoundingClientRect();
      ox = b.left;
      oy = b.top;
    },
    pose(p) {
      const sx = p.zoom * (1 - p.squash * 0.7);
      const sy = p.zoom * (1 + p.squash);
      const c = Math.cos(p.turn);
      const s = Math.sin(p.turn);
      head.style.transform = `translate(${p.x.toFixed(3)}px,${p.y.toFixed(3)}px) rotate(${p.turn.toFixed(4)}rad) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
      /* the same thing as a matrix on seat coordinates */
      m = [
        c * sx,
        s * sx,
        -s * sy,
        c * sy,
        p.x + px - c * sx * px + s * sy * py,
        p.y + py - s * sx * px - c * sy * py,
      ];
    },
    at(p, out) {
      const x = p[0] + glyph.x;
      const y = p[1] + base + glyph.y;
      out[0] = ox + m[0] * x + m[2] * y + m[4];
      out[1] = oy + m[1] * x + m[3] * y + m[5];
      return out;
    },
    dress(wet, glint, mouth) {
      const speaks =
        glyph.mouth && (mouth.open > 0.02 || mouth.quiver > 0.02)
          ? glyph.mouth
          : null;
      const any =
        speaks !== null || wet.some((w) => w.lid > 0.01 || w.cheek > 0.01);
      if (!g || (!any && dry)) return;
      dry = !any;
      g.setTransform(res, 0, 0, res, half * res, half * res);
      g.clearRect(-half, -half, half * 2, half * 2);
      if (!any) return;
      g.lineCap = g.lineJoin = "round";
      if (speaks) say(g, speaks, mouth, r);
      for (const i of [0, 1] as const) {
        const e = eyes[i];
        const { lid, cheek } = wet[i];
        if (cheek > 0.01) {
          /* a run of wet skin: a darker edge, a bright middle */
          const run = (dx: number, width: number, ink: string): void => {
            g.strokeStyle = ink;
            g.lineWidth = width;
            g.beginPath();
            g.moveTo(e.outer[0] + dx, e.outer[1]);
            g.quadraticCurveTo(
              e.jaw[0] + dx,
              (e.outer[1] + e.jaw[1]) / 2,
              e.jaw[0] + dx,
              e.jaw[1] - 0.4,
            );
            g.stroke();
          };
          run(0, r * 0.26, `rgba(70,190,225,${0.42 * cheek})`);
          run(-r * 0.03, r * 0.1, `rgba(255,255,255,${0.8 * cheek})`);
        }
        if (lid > 0.01) {
          /* the meniscus gathers from the outer corner inward */
          const arc = (from: number, dy: number): void => {
            g.beginPath();
            for (let s = 0; s <= 10; s++) {
              const t = 1 - from * (s / 10);
              const u = 1 - t;
              const cy = e.low[1] * 2 - (e.inner[1] + e.outer[1]) / 2;
              const x =
                u * u * e.inner[0] + 2 * u * t * e.low[0] + t * t * e.outer[0];
              const y =
                u * u * e.inner[1] + 2 * u * t * cy + t * t * e.outer[1];
              if (s) g.lineTo(x, y + dy);
              else g.moveTo(x, y + dy);
            }
          };
          /* it hangs under the lash line, so the lid stays a lid */
          const reach = 0.2 + 0.72 * lid;
          g.strokeStyle = `rgba(48,170,214,${0.85 * lid})`;
          g.lineWidth = r * (0.06 + 0.1 * lid);
          arc(reach, r * 0.085);
          g.stroke();
          g.strokeStyle = `rgba(222,250,255,${lid})`;
          g.lineWidth = r * (0.035 + 0.045 * lid);
          arc(reach * 0.9, r * 0.07);
          g.stroke();
          /* and one hard light, where it is about to spill */
          g.fillStyle = `rgba(255,255,255,${Math.min(1, lid * 1.4)})`;
          g.beginPath();
          g.arc(
            e.outer[0] * 0.86 + e.low[0] * 0.14,
            e.outer[1] * 0.74 + e.low[1] * 0.26 + r * 0.06,
            r * (0.05 + 0.055 * lid * (0.55 + 0.45 * glint)),
            0,
            7,
          );
          g.fill();
        }
      }
    },
    paint(ctx) {
      ctx.save();
      ctx.translate(ox, oy);
      ctx.transform(...m);
      ctx.font = font;
      ctx.letterSpacing = "0px";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = "#000";
      ctx.fillText(text.data, 0, base);
      if (!dry)
        ctx.drawImage(
          skin,
          glyph.x - half,
          base + glyph.y - half,
          half * 2,
          half * 2,
        );
      ctx.restore();
    },
    destroy() {
      const home = seat.parentNode;
      seat.replaceWith(text);
      home?.normalize();
    },
  };
}
