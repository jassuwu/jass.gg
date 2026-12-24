/**
 * THE CARD, as it is on quilt's own page: what it adds up to, the RTX switch,
 * and the one graph, drawn by quilt's own renderer. The grass lies under it,
 * showing no more than the card does, until the switch goes over. Then the
 * squares leave the card and the picture opens out to the whole window.
 *
 * It's a dark card on a white page too. quilt has no light one: a white card is
 * a thing you ask it for, and this is what it looks like when you don't.
 */
import { scenery } from "@/scripts/friend";
import { mergeContributions } from "./lib/merge";
import { renderQuiltSvg } from "./lib/svg";
import type { AccountContributions } from "./lib/types";
import type { Flat } from "./place/camera";

/** quilt's own colours and typefaces. */
const PAGE = "#0d1117";
const SEAM = "#21262d";
const TEXT = "#e6edf3";
const MUTED = "#7d8590";
const SANS = "Inter,ui-sans-serif,system-ui,-apple-system,sans-serif";
const MONO =
  '"JetBrains Mono",ui-monospace,SFMono-Regular,"SF Mono",Menlo,monospace';

/** The switch: how big it is, and how far from the corner it ends up. */
const SWITCH = { w: 61.2, h: 36, in: 24 };
/** From the edge of the window, round the card, and between its two lines. */
const EDGE = 16;
const GAP = 12;
/** The card's own size, and how wide quilt's column lets it be. */
const CARD = { w: 800, h: 172, column: 728 };
/** Narrower than this a square is a speck, so it's only the last half year. */
const NARROW = 560;
const NARROWED = 0.8;

const CSS = `
[data-quilt]{--move:.9s cubic-bezier(.65,0,.2,1);position:fixed;inset:0;z-index:50;overflow:hidden;color-scheme:dark;pointer-events:none;user-select:none;-webkit-user-select:none;font:14px/20px ${SANS};color:${MUTED}}
[data-quilt][data-yours]{pointer-events:auto;touch-action:none}
[data-quilt] [data-stage]{position:absolute;inset:0;visibility:hidden;clip-path:inset(var(--clip) round 10px);transition:visibility 0s .2s}
[data-quilt] canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
[data-quilt] [data-card]{position:absolute;border-radius:10px;overflow:hidden;background:${PAGE};box-shadow:0 0 0 1px ${SEAM};transition:opacity .2s,background .15s,box-shadow .15s}
[data-quilt] [data-card] p{position:absolute;margin:0;display:flex;flex-wrap:wrap}
[data-quilt] [data-card] p span{white-space:pre}
[data-quilt] [data-card] b{font:400 1em/1 ${MONO};font-variant-numeric:tabular-nums;color:${TEXT}}
[data-quilt] [data-card] svg{position:absolute;display:block;transition:opacity .15s}
[data-quilt] [data-switch]{position:absolute;left:0;top:0;cursor:pointer;transform:translate(var(--at))}
[data-quilt] [data-switch] svg{display:block}
[data-quilt] [data-green]{transform:scaleX(.055);transform-box:fill-box;transform-origin:right;transition:transform .25s cubic-bezier(.65,0,.2,1)}
[data-quilt] [data-no],[data-quilt] [data-yes]{transition:opacity .12s .06s}
[data-quilt] [data-yes],[data-quilt][data-on] [data-no]{opacity:0}
[data-quilt][data-on] [data-yes]{opacity:1}
[data-quilt][data-on] [data-green]{transform:none}
[data-quilt][data-lit] [data-stage]{visibility:visible;transition:clip-path var(--move)}
[data-quilt][data-lit] [data-switch]{transition:transform var(--move)}
[data-quilt][data-lit] [data-card]{background:none;box-shadow:none}
[data-quilt][data-lit] [data-card] svg{opacity:0}
[data-quilt][data-lit]:not([data-open]) [data-card]{transition-delay:.6s,0s,0s}
[data-quilt][data-open] [data-stage]{clip-path:inset(0 round 0)}
[data-quilt][data-open] [data-card]{opacity:0}
[data-quilt][data-open] [data-switch]{transform:translate(var(--corner))}
[data-quilt] [data-day]{position:absolute;left:0;top:0;pointer-events:none;border:1px solid ${SEAM};border-radius:6px;background:#161b22;padding:3px 8px;color:${TEXT};font-size:12px;line-height:16px;white-space:nowrap}
[data-quilt][data-calm] *{transition:none!important}`;

/* The label off the pictures the joke is from, as quilt draws it. */
const LABEL = `<svg viewBox="0 0 68 40" width="${SWITCH.w}" height="${SWITCH.h}">
<defs><linearGradient id="quilt-rtx-dark"><stop stop-color="#21262d"/><stop offset="1" stop-color="#363c45"/></linearGradient>
<linearGradient id="quilt-rtx-green"><stop stop-color="#6aa800"/><stop offset="1" stop-color="#82cb00"/></linearGradient></defs>
<g transform="translate(8.5) skewX(-12)"><rect width="59.5" height="40" fill="url(#quilt-rtx-dark)"/><rect data-green width="59.5" height="40" fill="url(#quilt-rtx-green)"/></g>
<g fill="none" stroke="#fff">
<path stroke-width="1.25" d="M22 16.4V6.6h4a2.8 2.8 0 0 1 0 5.6h-4m4 0 3 4.2M30.7 6.6h7.6m-3.8 0v9.8M40 6l6.6 10.4M46.6 6 40 16.4"/>
<g data-no stroke-width="2.7" transform="translate(-1.2)"><rect x="18.9" y="21.35" width="7.4" height="11.3" rx="3.5"/><path d="M31.4 34V21.35H39M31.4 27.4h6.6M42.5 34V21.35h7.6M42.5 27.4h6.6"/></g>
<g data-yes stroke-width="2.7" transform="translate(-1)"><rect x="24" y="21.35" width="7.4" height="11.3" rx="3.5"/><path fill="#fff" stroke="none" d="M35.2 34V20h2.7l4.9 8.7V20h2.6v14h-2.6L37.8 25.2V34z"/></g>
</g></svg>`;

export class Card {
  readonly sheet = document.createElement("div");
  readonly stage = document.createElement("div");
  readonly switch = document.createElement("div");
  readonly card = document.createElement("div");
  private readonly day = document.createElement("div");
  private readonly graph: SVGSVGElement;
  /** When it came up, on the page's clock. */
  readonly since = performance.now();

  constructor(
    private readonly row: Element,
    sources: AccountContributions[],
    calm: boolean,
  ) {
    const quilt = mergeContributions(sources);
    const { sheet, stage, card, day } = this;
    const style = document.createElement("style");
    style.textContent = CSS;
    sheet.dataset.quilt = "";
    if (calm) sheet.dataset.calm = "";
    stage.dataset.stage = "";
    card.dataset.card = "";
    /* Its names are links on quilt's page. Here they're part of the picture. */
    card.inert = true;
    day.dataset.day = "";
    day.hidden = true;
    this.switch.dataset.switch = "";
    this.switch.innerHTML = LABEL;

    const n = (v: number): string => `<b>${v.toLocaleString("en-US")}</b>`;
    const says = [`${n(quilt.total)} contributions`];
    if (quilt.longestStreak)
      says.push(`${n(quilt.longestStreak)}-day longest streak`);
    if (quilt.currentStreak)
      says.push(`${n(quilt.currentStreak)}-day current streak`);
    card.innerHTML = `<p>${says.map((s, i) => `<span>${i ? " · " : ""}${s}</span>`).join("")}</p>${renderQuiltSvg(quilt, { embed: true })}`;
    this.graph = card.querySelector("svg")!;

    stage.append(day);
    sheet.append(style, stage, card, this.switch);
    document.body.append(scenery(sheet, true));
    this.lay();
    if (!calm)
      for (const el of [card, this.switch])
        el.animate({ opacity: [0, 1] }, { duration: 140, easing: "ease-out" });
  }

  /** Over the row, or under it, so that what it's called stays in sight. */
  lay(): void {
    const { sheet, card, graph } = this;
    const [W, H] = [innerWidth, innerHeight];
    const narrow = W < NARROW + EDGE * 2;
    const pad = narrow ? 14 : 20;
    const w = Math.min(CARD.column, W - (EDGE + pad) * 2);
    const scale = narrow ? NARROWED : w / CARD.w;
    const high = CARD.h * scale;
    const put = (el: HTMLElement | SVGElement, at: Record<string, number>) => {
      for (const [k, v] of Object.entries(at))
        el.style.setProperty(k, `${v}px`);
    };
    /* On a phone what it adds up to takes more lines than the switch is high. */
    const sums = card.querySelector("p")!;
    put(sums, { "font-size": narrow ? 12 : 14, width: w - SWITCH.w - GAP });
    const head = Math.max(SWITCH.h, sums.offsetHeight);
    const [cw, ch] = [w + pad * 2, head + GAP + high + pad * 2];
    const row = this.row.getBoundingClientRect();
    const over = row.top - EDGE - ch;
    const under = row.bottom + EDGE;
    const most = H - ch - EDGE;
    const x = Math.round((W - cw) / 2);
    const y = Math.round(
      over >= EDGE ? over : Math.max(EDGE, Math.min(under, most)),
    );
    put(card, { left: x, top: y, width: cw, height: ch });
    put(sums, { left: pad, top: pad + head - sums.offsetHeight });
    /* The last weeks are the ones the grass stands at, so they're kept. */
    put(graph, {
      left: pad + w - CARD.w * scale,
      top: pad + head + GAP,
      width: CARD.w * scale,
      height: high,
    });
    const say = (name: string, value: string): void =>
      sheet.style.setProperty(`--${name}`, value);
    say("clip", `${y}px ${W - x - cw}px ${H - y - ch}px ${x}px`);
    say("at", `${x + pad + w - SWITCH.w}px,${y + pad}px`);
    const corner = W < 700 ? EDGE : SWITCH.in;
    say(
      "corner",
      `calc(${W - SWITCH.w - corner}px - env(safe-area-inset-right,0px)),calc(${corner}px + env(safe-area-inset-top,0px))`,
    );
  }

  /** Where the card's own squares are in the window. */
  flat(): Flat | undefined {
    const cell = this.graph.querySelector<SVGRectElement>("rect:has(title)");
    if (!cell?.isConnected) return undefined;
    const box = cell.getBoundingClientRect();
    /* It draws 11 wide squares 14 apart, and the first one is a weekday. */
    const unit = box.width / 11;
    const first = new Date(`${cell.textContent?.slice(-10)}T00:00:00Z`);
    return {
      x: box.x - 1.5 * unit,
      y: box.y - (1.5 + (first.getUTCDay() || 0) * 14) * unit,
      size: 14 * unit,
    };
  }

  /** Whether a spot in the window is on the card. */
  holds(x: number, y: number): boolean {
    const b = this.card.getBoundingClientRect();
    return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom;
  }

  /** It's the reader's now: it can be touched. */
  give(): void {
    this.sheet.dataset.yours = "";
    /* Taken over from a dwell that was already on its way out. */
    this.sheet.style.pointerEvents = "";
  }

  private set(name: string, on: boolean): void {
    this.sheet.toggleAttribute(`data-${name}`, on);
  }

  /** What the switch says. */
  says(on: boolean): void {
    this.set("on", on);
  }

  /** Whether the squares are grass: from the first frame until it's flat. */
  lit(on: boolean): void {
    this.set("lit", on);
  }

  /** Whether the picture is as big as the window, or on its way there. */
  open(on: boolean): void {
    this.set("open", on);
  }

  /** The day under the hand, in quilt's words for one. */
  point(
    at: { count: number; date: string } | null,
    x: number,
    y: number,
  ): void {
    const { day } = this;
    day.hidden = !at;
    if (!at) return;
    day.textContent = `${at.count} ${at.count === 1 ? "contribution" : "contributions"} on ${at.date}`;
    const left = Math.min(x + 18, innerWidth - day.offsetWidth - 8);
    const top = Math.max(8, y - day.offsetHeight - 22);
    day.style.translate = `${Math.round(Math.max(8, left))}px ${Math.round(top)}px`;
  }
}
