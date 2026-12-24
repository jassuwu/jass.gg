/**
 * THE DATE, ON WHEELS. The page's own words in the page's own type, lifted off
 * it and put on five little drums that can be anywhere between one number and
 * the next. Set in lime because that is how this page says "you have hold of
 * this": it is the selection's colour, and nothing else about it is new.
 */
import { scenery } from "@/scripts/friend";

const DAY = 864e5;
const MONTHS = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ");
const two = (n: number): string => String(n).padStart(2, "0");

/** jass's clock, whoever is reading: the day a commit was made is the day it
 * was where he made it. */
const IST = 330 * 6e4;

/** One wheel: what is showing, what is coming up, and how far it has rolled. */
class Drum {
  readonly el = document.createElement("span");
  private readonly now = document.createElement("span");
  private readonly next = document.createElement("span");
  private a = "";
  private b = "";
  private at = -1;

  constructor() {
    this.el.style.cssText =
      "display:inline-block;position:relative;overflow:hidden;vertical-align:bottom;height:1lh";
    this.now.style.cssText = "display:block";
    this.next.style.cssText =
      "display:block;position:absolute;inset:0;white-space:pre";
    this.el.append(this.now, this.next);
  }

  turn(a: string, b: string, f: number, letter: number): void {
    if (a !== this.a) this.now.textContent = this.a = a;
    if (b !== this.b) this.next.textContent = this.b = b;
    const at = a === b ? 0 : f;
    if (at === this.at) return;
    this.at = at;
    /* 9 is narrower than 10, and the words beside it slide over. */
    this.el.style.width = `${(a.length + (b.length - a.length) * at) * letter}px`;
    this.now.style.transform = `translateY(${-at * 100}%)`;
    this.next.style.transform = `translateY(${(1 - at) * 100}%)`;
  }
}

/** The last bit of a day is when its number rolls over, like any counter. */
const roll = (f: number): number => {
  const t = Math.min(1, Math.max(0, (f - 0.7) / 0.3));
  return t * t * (3 - 2 * t);
};

export class Dial {
  readonly el = document.createElement("span");
  /** Where the page has the words: the corner of this, viewport px. */
  readonly home: { x: number; y: number };
  readonly width: number;
  readonly height: number;
  private readonly day = new Drum();
  private readonly month = new Drum();
  private readonly year = new Drum();
  private readonly hour = new Drum();
  private readonly minute = new Drum();
  private readonly clock = document.createElement("span");
  private readonly letter: number;
  private readonly ink: string;
  private last = NaN;
  private lasted = 0;
  private loose = 0;

  constructor(private readonly from: HTMLElement) {
    const cs = getComputedStyle(from);
    this.el.style.cssText =
      `position:fixed;left:0;top:0;white-space:pre;pointer-events:none;z-index:61;` +
      `font:${cs.font};letter-spacing:${cs.letterSpacing};line-height:${cs.lineHeight};` +
      `color:${cs.color};transform-origin:0 0`;
    this.ink = cs.color;
    const range = document.createRange();
    range.selectNodeContents(from);
    const box = range.getBoundingClientRect();
    const line = parseFloat(cs.lineHeight) || box.height;
    this.home = { x: box.left, y: box.top - (line - box.height) / 2 };
    this.width = box.width;
    this.height = line;
    this.letter = box.width / Math.max(1, from.textContent!.trim().length);
    const gap = (s: string): Text => document.createTextNode(s);
    this.clock.style.cssText =
      "display:inline-block;overflow:hidden;vertical-align:bottom;height:1lh;width:0";
    this.clock.append(gap(" "), this.hour.el, gap(":"), this.minute.el);
    this.el.append(
      this.day.el,
      gap(" "),
      this.month.el,
      gap(" "),
      this.year.el,
      this.clock,
    );
    scenery(this.el);
    this.el.setAttribute("data-capture", "skip");
    document.body.append(this.el);
    /* It is off the page and in a hand now, and the page still says it to
       anyone who listens instead of looking. */
    from.style.color = "transparent";
  }

  /** Any number of days after the epoch, and any part of one. */
  private turn(days: number, f: number, spin: number): void {
    const day = Math.floor(days);
    const [a, b] = [new Date(day * DAY), new Date((day + 1) * DAY)];
    const w = this.letter;
    this.day.turn(String(a.getUTCDate()), String(b.getUTCDate()), spin || f, w);
    this.month.turn(MONTHS[a.getUTCMonth()], MONTHS[b.getUTCMonth()], f, w);
    this.year.turn(
      String(a.getUTCFullYear()),
      String(b.getUTCFullYear()),
      f,
      w,
    );
  }

  /** A day or two before `ms`, as if it had slipped. */
  slip(ms: number, days: number): void {
    const at = Math.floor((ms + IST) / DAY) - days;
    this.turn(at, at - Math.floor(at), 0);
  }

  /** Show an instant, and the hour too, as far as `hours` lets it out. `calm`
   * is numbers that are simply there. */
  show(ms: number, hours: number, now: number, calm = false): void {
    const t = ms + IST;
    const gap = Math.max(1, now - this.lasted);
    const speed = Number.isNaN(this.last) ? 0 : Math.abs(ms - this.last) / gap;
    this.last = ms;
    this.lasted = now;
    /* A number stands between two only while it is moving. At rest it is the
       day it was. */
    const want = calm || speed < 30 ? 0 : 1;
    this.loose += (want - this.loose) * (1 - Math.exp(-gap / 90));
    if (!want && this.loose < 0.01) this.loose = 0;
    const days = t / DAY;
    /* Faster than a number can be read, two of them are shown at once: that
       is what a spinning wheel looks like. */
    const spin = !calm && speed * 1000 > DAY * 18;
    this.turn(
      days,
      roll(days - Math.floor(days)) * this.loose,
      spin ? 0.25 + ((now * 0.031) % 0.5) : 0,
    );
    this.clock.style.width =
      hours > 0.01 ? `${hours * 6 * this.letter}px` : "0";
    this.clock.style.opacity = String(hours);
    if (hours <= 0.01) return;
    const mins = (t % DAY) / 6e4;
    const m = Math.floor(mins);
    const h = Math.floor(m / 60);
    const quick = !calm && speed > 60 * 9;
    this.minute.turn(
      two(m % 60),
      two((m + 1) % 60),
      quick ? 0.25 + ((now * 0.029) % 0.5) : roll(mins - m) * this.loose,
      this.letter,
    );
    this.hour.turn(
      two(h),
      two((h + 1) % 24),
      roll(mins / 60 - h) * this.loose,
      this.letter,
    );
  }

  /** `grip` is how held it looks: nothing, up to all the way. */
  place(x: number, y: number, size: number, grip: number): void {
    const { style } = this.el;
    style.transform = `translate(${x}px,${y}px) scale(${size})`;
    const g = Math.round(grip * 100);
    const lime = `color-mix(in srgb, var(--color-accent-mark) ${g}%, transparent)`;
    style.color = g
      ? `color-mix(in srgb, var(--color-on-accent) ${g}%, ${this.ink})`
      : this.ink;
    style.background = g ? lime : "none";
    style.boxShadow = g
      ? `0 0 0 ${3 * grip}px ${lime}, 0 ${8 * grip}px ${20 * grip}px rgb(0 0 0 / ${0.35 * grip})`
      : "none";
  }

  end(): void {
    this.el.remove();
    this.from.style.color = "";
  }
}
