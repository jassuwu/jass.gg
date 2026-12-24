/**
 * THE BILL (better-splitwise's receipt, the numbers and the printing).
 *
 * The dinner is the one better-splitwise's own launch reel tells, the
 * published cut: seven people, seven lines, 7400 rupees. Nothing here is
 * worked out by hand. The shares come from `allocateByWeights`, copied from
 * the product's split-core package, integer paise in and integer paise out,
 * so every tear on this receipt adds back up to the total.
 *
 * The type is a real printer's type. A thermal head has one font, and the
 * only thing the ESC/POS set lets you do to it is stretch it, one to eight
 * times each way. So each item gets one line of height for every 300 rupees
 * it cost, which is why the biryani is enormous and the raita is not, and
 * why the paper each person ends up holding is about the size of what they
 * owe.
 */

export type Cents = number;

export interface Person {
  readonly id: string;
  readonly name: string;
  /** Their highlighter: how each of them marks what was theirs. */
  readonly hue: string;
}

export interface Item {
  readonly label: string;
  readonly cents: Cents;
  readonly who: readonly string[];
}

/* The reel's cast and its bill, in the reel's order. */
export const PEOPLE: readonly Person[] = [
  { id: "HL", name: "homelander", hue: "#ff6a55" },
  { id: "BB", name: "butcher", hue: "#4db4ff" },
  { id: "HU", name: "hughie", hue: "#ffdf3a" },
  { id: "AN", name: "annie", hue: "#ff8fd6" },
  { id: "MM", name: "mm", hue: "#46dd8a" },
  { id: "FR", name: "frenchie", hue: "#ffa63d" },
  { id: "KM", name: "kimiko", hue: "#ac86ff" },
];

export const ITEMS: readonly Item[] = [
  { label: "mutton biryani ×2", cents: 240000, who: ["HL"] },
  { label: "the beers ×6", cents: 180000, who: ["BB", "MM", "FR"] },
  { label: "the good whisky", cents: 120000, who: ["BB", "FR"] },
  { label: "paneer tikka", cents: 90000, who: ["AN", "MM"] },
  { label: "side raita", cents: 20000, who: ["HU"] },
  { label: "crab masala", cents: 69000, who: ["KM"] },
  {
    label: "GST & service",
    cents: 21000,
    who: ["HL", "BB", "HU", "AN", "MM", "FR", "KM"],
  },
];

/* Every other word on the paper, and where it was said first. */
const TITLE = "the boys · dinner"; /* the reel's settle card */
const QUOTE = ["let’s just split it evenly.", "1,057 each "]; /* its chat */
const COMMENT = "split by item · better splitwise · INR"; /* itemization.ts */

/** split-core's `allocateByWeights`: largest remainder, ties by index. */
export function allocateByWeights(
  amount: Cents,
  weights: readonly number[],
): Cents[] {
  const total = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (amount * w) / total);
  const shares = exact.map((x) => Math.floor(x));
  let left = amount - shares.reduce((a, b) => a + b, 0);
  const order = exact
    .map((x, i) => ({ i, frac: x - Math.floor(x) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (const { i } of order) {
    if (left <= 0) break;
    shares[i] = (shares[i] ?? 0) + 1;
    left -= 1;
  }
  return shares;
}

/** split-core's `fromCents`. */
export const fromCents = (c: Cents): string =>
  `${Math.floor(c / 100)}.${String(c % 100).padStart(2, "0")}`;

export const TOTAL: Cents = ITEMS.reduce((a, it) => a + it.cents, 0);

/** What each person pays on each line, in the line's own order. */
export const SHARES: readonly (readonly Cents[])[] = ITEMS.map((it) =>
  allocateByWeights(
    it.cents,
    it.who.map(() => 1),
  ),
);

/* ---- the layout, in paper units: 300 of them across the roll ---- */

export const WIDTH = 300;
const PAD = 14;
const LINE = 12;
const BAR = 12;

export interface Block {
  readonly kind: "head" | "item" | "foot";
  readonly item: number;
  readonly v0: number;
  readonly v1: number;
}

/** The printer's mode for each item, name and price alike: [wide, high, and
    whether the price gets a line to itself]. */
const STRETCH: readonly (readonly [number, number, boolean])[] = [
  [2, 4, true],
  [2, 3, true],
  [2, 2, true],
  [2, 3, false],
  [1, 1, false],
  [2, 2, false],
  [1, 1, false],
];
const lines = (i: number): number => {
  const s = STRETCH[i];
  return s ? s[1] * (s[2] ? 2 : 1) : 1;
};

const HEAD = 66;
/* Blank before the first line. Little enough that the line ends up on the
   inside of the roll, where it can be read backwards through the paper. */
export const TAIL = 6;
const FOOT = 170 + TAIL;

export const BLOCKS: readonly Block[] = (() => {
  const out: Block[] = [{ kind: "head", item: -1, v0: 0, v1: HEAD }];
  let v = HEAD;
  ITEMS.forEach((_, i) => {
    const h = lines(i) * LINE + BAR + 8;
    out.push({ kind: "item", item: i, v0: v, v1: v + h });
    v += h;
  });
  out.push({ kind: "foot", item: -1, v0: v, v1: v + FOOT });
  return out;
})();

export const LENGTH = BLOCKS[BLOCKS.length - 1]?.v1 ?? 0;

/** Where one item's strip comes apart, in paper units across the roll. */
export function cuts(item: number): number[] {
  const s = SHARES[item] ?? [];
  const sum = s.reduce((a, b) => a + b, 0);
  const out = [0];
  let at = 0;
  for (const c of s) {
    at += c;
    out.push((at / sum) * WIDTH);
  }
  return out;
}

/* ---- the print head ---- */

/** Every character the paper needs, so the font files that hold them load. */
export const GLYPHS = [
  ...new Set(
    [
      TITLE,
      ...QUOTE,
      COMMENT,
      ...ITEMS.map((i) => i.label),
      ...PEOPLE.map((p) => p.name + p.id),
      "total 0123456789-:.,",
    ].join(""),
  ),
].join("");

export const HUES = 30;

/**
 * Prints the whole roll into one canvas. Red is what the printer laid down.
 * Green is what heat adds later: who had what, burnt in as the scan goes by.
 * Blue is nobody's to see: whose each bit of paper is, as a number, HUES a step.
 */
export function print(
  font: string,
  scale: number,
  now: Date,
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.round(WIDTH * scale);
  c.height = Math.round(LENGTH * scale);
  const g = c.getContext("2d");
  if (!g) return c;
  g.scale(scale, scale);
  g.fillStyle = "#000";
  g.fillRect(0, 0, WIDTH, LENGTH);
  g.globalCompositeOperation = "lighter";
  g.textBaseline = "alphabetic";

  const RED = "#f00";
  const put = (
    text: string,
    x: number,
    top: number,
    wide: number,
    high: number,
    align: "left" | "right" | "center" = "left",
    weight = 400,
    size = 12,
  ): void => {
    g.save();
    g.font = `${weight} ${size}px ${font}`;
    const w = g.measureText(text).width * wide;
    const x0 = align === "left" ? x : align === "right" ? x - w : x - w / 2;
    g.translate(x0, top + high * LINE * 0.78);
    g.scale(wide, high);
    g.fillStyle = g.strokeStyle = RED;
    g.lineWidth = 0.42 / Math.sqrt(wide * high);
    g.fillText(text, 0, 0);
    g.strokeText(text, 0, 0);
    g.restore();
  };
  const rule = (y: number): void => {
    g.fillStyle = RED;
    for (let x = PAD; x < WIDTH - PAD - 2; x += 7.2) g.fillRect(x, y, 4.4, 1.1);
  };

  const R = WIDTH - PAD;
  const two = (n: number): string => String(n).padStart(2, "0");
  put(TITLE, WIDTH / 2, 15, 2, 2, "center");
  put(
    `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`,
    WIDTH / 2,
    42,
    1,
    1,
    "center",
  );
  rule(60);

  for (const b of BLOCKS) {
    const it = ITEMS[b.item];
    const s = STRETCH[b.item];
    if (!it || !s) continue;
    const top = b.v0 + 4;
    const [wide, high, own] = s;
    put(it.label, PAD, top, wide, high);
    put(
      fromCents(it.cents),
      R,
      own ? top + high * LINE : top,
      wide,
      high,
      "right",
    );

    /* The burnt layer. A bar per share with the name left white in it, and a
       dotted line where that share will come off. */
    const at = cuts(b.item);
    const y = b.v1 - BAR - 2.5;
    it.who.forEach((id, k) => {
      const n = PEOPLE.findIndex((p) => p.id === id) + 1;
      g.fillStyle = `rgb(0 0 ${n * HUES})`;
      g.fillRect(
        at[k] ?? 0,
        b.v0,
        (at[k + 1] ?? 0) - (at[k] ?? 0),
        b.v1 - b.v0,
      );
      const x0 = (at[k] ?? 0) + 5.5;
      const x1 = (at[k + 1] ?? 0) - 5.5;
      const w = x1 - x0;
      g.fillStyle = "#0f0";
      g.fillRect(x0, y, w, BAR - 1);
      g.save();
      g.globalCompositeOperation = "source-over";
      g.font = `700 9px ${font}`;
      g.fillStyle = `rgb(0 0 ${n * HUES})`;
      const who = PEOPLE.find((p) => p.id === id)?.name ?? id;
      const amount = fromCents(SHARES[b.item]?.[k] ?? 0);
      const wn = g.measureText(who).width;
      const wa = g.measureText(amount).width;
      if (wn + wa + 10 < w) {
        g.fillText(who, x0 + 4, y + 8.4);
        g.fillText(amount, x1 - wa - 4, y + 8.4);
      } else {
        const wi = g.measureText(id).width;
        g.fillText(id, x0 + (w - wi) / 2, y + 8.4);
      }
      g.restore();
      if (k > 0) {
        g.fillStyle = "#0f0";
        for (let yy = b.v0 + 3; yy < b.v1 - 2; yy += 4)
          g.fillRect((at[k] ?? 0) - 0.5, yy, 1, 2);
      }
    });
  }

  const f = LENGTH - FOOT;
  rule(f + 6);
  put("total", PAD, f + 13, 2, 2, "left", 700);
  put(fromCents(TOTAL), R, f + 13, 2, 2, "right", 700);
  rule(f + 43);
  put(PEOPLE[0]?.name ?? "", WIDTH / 2, f + 54, 1, 1, "center", 700);
  put(QUOTE[0] ?? "", WIDTH / 2, f + 69, 1, 1, "center");
  const tail = QUOTE[1] ?? "";
  put(tail, WIDTH / 2 - 2, f + 84, 1, 1, "center");
  g.font = `400 12px ${font}`;
  const half = g.measureText(tail).width / 2;
  /* No ₹ in this typeface, and none on most printers either: the shop has to
     teach it one. Same cell, same pen, so it is never the system's guess. */
  const rx = WIDTH / 2 - 2 - half - 7.2;
  const ry = f + 84 + LINE * 0.78;
  g.strokeStyle = g.fillStyle = RED;
  g.lineWidth = 1.05;
  g.beginPath();
  g.moveTo(rx + 0.9, ry - 8.2);
  g.lineTo(rx + 6.4, ry - 8.2);
  g.moveTo(rx + 0.9, ry - 5.8);
  g.lineTo(rx + 6.4, ry - 5.8);
  g.moveTo(rx + 0.9, ry - 8.2);
  g.bezierCurveTo(rx + 6.2, ry - 8.4, rx + 6.2, ry - 3.3, rx + 1.2, ry - 3.4);
  g.lineTo(rx + 5.4, ry);
  g.stroke();
  /* The reel's 🙂, the way a head with no emoji in it would print one. */
  const fx = WIDTH / 2 - 2 + half + 5;
  const fy = f + 89.6;
  g.lineWidth = 1;
  g.beginPath();
  g.arc(fx, fy, 5.2, 0, 7);
  g.stroke();
  g.beginPath();
  g.arc(fx, fy + 0.3, 2.9, 0.35, Math.PI - 0.35);
  g.stroke();
  g.fillRect(fx - 2.4, fy - 2.4, 1.3, 1.9);
  g.fillRect(fx + 1.1, fy - 2.4, 1.3, 1.9);
  /* A gap, so the roll takes the last line and leaves him his. */
  rule(f + 128);
  put(COMMENT, WIDTH / 2, f + 137, 1, 1, "center", 400, 11);
  return c;
}
