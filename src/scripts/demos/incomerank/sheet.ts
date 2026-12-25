/**
 * THE WORDS ON TOP OF THE EVENING: incomerank's src/components/Evening.astro
 * and the half of src/scripts/evening.ts that writes. The ride (./ride) knows
 * where everybody is and nothing else, and this puts the words on it. The lines
 * are ride-words.ts's, and every number in them is worked out from the
 * project's data (./data).
 */
import { scenery } from "@/scripts/friend";
import { world } from "./data/facts";
import india from "./data/IND.json";
import { below, incomeAt } from "./lib/crowd";
import { formatCurrency } from "./lib/format";
import { toDailyNominal } from "./lib/ppp";
import { height, rideWords, type Line } from "./lib/ride-words";
import { layout } from "./lib/scale";
import { FAMOUS } from "./lib/tower";
import type { Now, Spot } from "./ride";

import { CSS, DISPLAY, TEXT } from "./sheet.css";
import displayUrl from "./type/display.woff2?url";
import mediumUrl from "./type/text-500.woff2?url";
import semiUrl from "./type/text-600.woff2?url";

/** What incomerank's own film and README place: ₹50,000 a month. */
const EXAMPLE = 50_000;
export const DAILY = toDailyNominal(EXAMPLE, "monthly", india.fx)!;
const SUM = formatCurrency(EXAMPLE, india.currency, "en-IN");

/** A guess can be anywhere from nearly nothing to the top 0.05%. */
export const LOW = 0.3;
export const HIGH = 1500;
/** Where the lantern starts, with half of everybody under it. */
export const MIDDLE = incomeAt(world.cdfNom, 0.5);
/** The guess in the project's film, top 41%, for whoever makes none. */
export const WRONG = incomeAt(world.cdfNom, 0.59);
export const TOP = FAMOUS[FAMOUS.length - 1].daily;
/** From here up everyone is one light, 5 km. */
const FAR = 5000;

const say = rideWords(world);
/** The project's own line. A finger drags, and a mouse only has to move. */
const ASK: Line = matchMedia("(hover: hover)").matches
  ? [say.ask[0], `${say.ask[1]!.split(". ")[0]}.`]
  : say.ask;

/** What the still says: one number, whose it is, and nobody's guess. */
export const STILL: Line = [
  say.here(DAILY, WRONG)[0],
  `${say.here(DAILY, WRONG)[1]!.split(". ")[0]}.`,
];
/** For whoever pressed and can't see it. All of it is what the act writes. */
export const TELL = `${SUM} a month. ${say.here(DAILY, WRONG)[0]} ${STILL[1]} you're ${say.top(DAILY)}.`;
/** How many people a height is over, 0 to 1. */
export const under = (daily: number): number => below(world.cdfNom, daily);

let faces: FontFace[] | undefined;
/** incomerank's own type, cut down to what's written here. */
export async function letter(): Promise<void> {
  if (!faces) {
    faces = [
      new FontFace(DISPLAY, `url(${displayUrl})`, { weight: "700" }),
      new FontFace(TEXT, `url(${mediumUrl})`, { weight: "500" }),
      new FontFace(TEXT, `url(${semiUrl})`, { weight: "600" }),
    ];
    for (const f of faces) document.fonts.add(f);
  }
  await Promise.all(faces.map((f) => f.load().catch(() => {})));
}
export function unletter(): void {
  for (const f of faces ?? []) document.fonts.delete(f);
  faces = undefined;
}

/** Which of the two numbers is on, right after the snap. */
export type Stage = "" | "here" | "other";

const HTML = `
  <div class="dusk"><i class="gold"></i><i class="blue"></i><b></b><i class="ground"></i><canvas class="lamps"></canvas></div>
  <div class="bar"><span class="brand">income rank</span></div>
  <div class="say"><div class="sum" hidden></div><h2></h2><p></p></div>
  <span class="tag red lantern"></span>
  <span class="tag red you-tag"></span>
  <span class="tag red everyone"></span>
  <div class="scale">
    <i class="bar-line"></i><i class="bar-line mine"></i><i class="gap"></i>
    <span class="m rich"><b></b><small></small></span>
    <span class="n over"></span>
    <span class="m now"></span>
    <span class="n under"></span>
    <span class="m poor"><b></b><small></small></span>
    <span class="m you"><b></b><small></small></span>
  </div>
  <div class="edge"></div>`;

const text = (el: Element, t: string): void => {
  if (el.textContent !== t) el.textContent = t;
};

export class Sheet {
  readonly host = scenery(document.createElement("div"), true);
  readonly root = document.createElement("div");
  stage: Stage = "";
  guess = MIDDLE;
  /** Whether they're being asked. A whisper asks nothing. */
  asks = false;
  private key = "";
  private readonly at: Record<string, HTMLElement> = {};

  constructor() {
    const shadow = this.host.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = CSS;
    this.root.className = "evening";
    this.root.innerHTML = HTML;
    shadow.append(style, this.root);
    for (const n of [
      "dusk",
      "say",
      "sum",
      "lantern",
      "you-tag",
      "everyone",
      "scale",
      "gap",
      "rich",
      "over",
      "now",
      "under",
      "poor",
      "you",
      "mine",
      "edge",
    ])
      this.at[n] = this.root.querySelector<HTMLElement>(`.${n}`)!;
    this.at.bar = this.root.querySelector<HTMLElement>(".scale .bar-line")!;
    this.at.big = this.root.querySelector("h2")!;
    this.at.small = this.root.querySelector(".say p")!;
    const { rich, poor, sum } = this.at;
    text(rich.children[0], say.scale.rich);
    text(rich.children[1], say.scale.rich1);
    text(poor.children[0], say.scale.poor);
    text(poor.children[1], say.scale.poor1);
    sum.append(SUM);
    const per = document.createElement("small");
    per.textContent = "per month";
    sum.append(per);
  }

  get dusk(): HTMLElement {
    return this.at.dusk;
  }
  get edge(): HTMLElement {
    return this.at.edge;
  }

  /**
   * `key` is which line this is; the same key can change its numbers without
   * fading. `hard`: there and gone in one picture.
   */
  write(
    key: string,
    line: Line | null,
    how: { huge?: boolean; hard?: boolean; sum?: boolean } = {},
  ): void {
    const { say: el, big, small, sum } = this.at;
    el.classList.toggle("hard", !!how.hard && key !== this.key);
    if (!line) {
      el.classList.remove("on");
      this.key = "";
      return;
    }
    const put = (): void => {
      text(big, line[0]);
      text(small, line[1] ?? "");
    };
    if (key === this.key) {
      if (el.classList.contains("on")) put();
      return;
    }
    const first = this.key === "";
    this.key = key;
    el.classList.remove("on");
    const show = (): void => {
      if (this.key !== key) return;
      put();
      sum.hidden = !how.sum;
      el.classList.toggle("huge", !!how.huge);
      big.style.setProperty("--n", String(line[0].length));
      if (how.huge) this.fit(line[0].length);
      el.classList.add("on");
    };
    /* Let the old line go before the new one is there. */
    if (how.hard) show();
    else setTimeout(show, first ? 0 : 260);
  }

  /** Letters aren't all as wide as each other. */
  private fit(n: number): void {
    const { say: el, big } = this.at;
    const room = this.root.clientWidth - 2 * el.offsetLeft;
    for (let i = 0; i < 3 && big.scrollWidth > room; i++)
      big.style.setProperty(
        "--n",
        (n *= big.scrollWidth / room + 0.01).toFixed(2),
      );
  }

  /** Everything the evening says about itself, once a picture. */
  frame(n: Now): void {
    this.words(n);
    this.line(n);
    const { lantern: li, you } = n.at;
    const same = !!li && !!you && Math.hypot(li.x - you.x, li.y - you.y) < 46;
    const far = n.h > FAR;
    const narrow = this.root.clientWidth < 700;
    const early = n.phase === "guess" || n.phase === "grass";
    this.tag(
      this.at.lantern,
      n.phase === "grass" ? null : li,
      early
        ? say.top(this.guess)
        : n.phase === "up" || same || far
          ? ""
          : say.guess,
    );
    this.tag(
      this.at["you-tag"],
      you,
      !far && n.phase === "visit" ? say.you : "",
    );
    this.tag(
      this.at.everyone,
      n.at.everyone,
      !far || narrow ? "" : say.you,
      narrow,
    );
    /* Nothing bright behind the words any more. */
    this.root.classList.toggle("space", far);
  }

  private words(n: Now): void {
    if (n.phase === "grass" || (n.phase === "guess" && !this.asks))
      this.write("grass", n.t < 0.3 && n.phase === "grass" ? null : say.grass, {
        sum: true,
      });
    else if (n.phase === "guess") this.write("ask", ASK, { sum: true });
    else if (n.phase === "up") this.write("", null, { hard: true });
    else if (n.phase === "here") {
      if (this.stage === "other")
        this.write("other", say.other(DAILY), { huge: true, sum: true });
      else
        this.write("here", say.here(DAILY, this.guess), {
          huge: true,
          hard: true,
          sum: true,
        });
    } else if (n.stop && n.stop.daily >= TOP * 0.98)
      this.write("top", say.top1());
    else this.write("at", say.at(n.h, DAILY));
  }

  /** The line at the side: the poorest, you, the richest, and to scale. */
  private line(n: Now): void {
    const m = this.at;
    const on =
      this.stage === "other" || n.phase === "visit" || n.phase === "top";
    m.scale.classList.toggle("on", on);
    if (!on) return;
    const h = n.phase === "here" ? DAILY : n.h;
    const l = layout(h, DAILY, TOP, m.scale.clientHeight);
    const put = (el: HTMLElement, y: number | null): void => {
      el.classList.toggle("off", y === null);
      if (y !== null) el.style.transform = `translateY(${(-y).toFixed(1)}px)`;
    };
    m.bar.style.height = `${l.bar.toFixed(1)}px`;
    m.mine.style.height = `${l.you.toFixed(1)}px`;
    m.gap.classList.toggle("off", l.whole);
    m.gap.style.transform = `translateY(${(-l.bar).toFixed(1)}px)`;
    put(m.rich, l.rich);
    put(m.now, l.now);
    put(m.you, l.you);
    put(m.poor, l.both ? null : 0);
    put(m.over, l.over);
    put(m.under, l.under);
    text(m.you.children[0], l.both ? say.scale.both : say.scale.you);
    text(m.you.children[1], l.both ? say.scale.apart(DAILY) : say.yours(DAILY));
    text(m.now, say.near(n.h, DAILY) ? "" : height(n.h));
    text(m.over, say.scale.people(say.left(h)));
    text(m.under, say.scale.people(say.under(h)));
  }

  /** The line on its own, for the still. */
  hold(): void {
    this.stage = "other";
    this.line({ phase: "here", h: DAILY } as Now);
  }

  /** A label that follows something. */
  private tag(el: HTMLElement, at: Spot, words: string, left = false): void {
    const W = this.root.clientWidth;
    const H = this.root.clientHeight;
    const show =
      !!at && !!words && at.x > 8 && at.x < W - 8 && at.y > 8 && at.y < H - 40;
    el.classList.toggle("on", show);
    if (!show) return;
    text(el, words);
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const gap = Math.min(90, Math.max(16, 190 / Math.max(1, at.d)));
    let x = left ? at.x - gap - w : at.x + gap;
    if (!left && x + w > W - 12) x = at.x - gap - w;
    x = Math.max(12, Math.min(W - 12 - w, x));
    const y = Math.max(12, Math.min(H - 60 - h, at.y - h / 2));
    el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  }
}
