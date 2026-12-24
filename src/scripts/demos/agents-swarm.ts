/**
 * THE SWARM (ticket 16, taken further). "im excited & scared by my agents,
 * mostly the former" is a sentence with a ratio in it, so the page now shows
 * the ratio: four ghost cursors climb out of the word "agents", each wearing
 * the kind of name tag a multiplayer editor hangs on a stranger, and three of
 * the tags say `excited` and one says `scared`. Three to one is "mostly the
 * former". Nobody on the page explains that.
 *
 * What they do, in about fourteen seconds:
 *
 *   the work    three excited ones get on with things, unasked. One swaps
 *               "toys" and "useful things" in the first sentence, which is an
 *               agent flattering the boss. One draws every underline in the
 *               socials row. One picks up the row about agents and files it
 *               first in the list.
 *   the panic   the scared one comes out late, thinks better of it, comes out
 *               again, checks who is looking, and then swaps "excited" and
 *               "scared". Every word is still jass's and the sentence now
 *               says the opposite.
 *   the freeze  the other three stop dead, mid-hop, and turn to look at it.
 *   the call    then they do what agents do, which is get more agents. Seventy
 *               pour out of the word, every one of them excited, and make one
 *               enormous cursor out of themselves, over the one small scared
 *               one. They all look at you. Then they click.
 *   the rush    they put the sentence right, and one of them drags a selection
 *               across "mostly the former" to make sure it sticks. That drag is
 *               the whole of what this gag used to be, kept as its punchline.
 *   the tidying each undoes its own mess, they file back into the word, and the
 *               scared one, stuck at the door, gets nudged in.
 *
 * NO NEW WORDS. The tags are cut from the sentence, the swaps only move what is
 * already there, and the page ends the way it began.
 *
 * THE REAL PAGE IS HARDLY TOUCHED. The paragraph stays in the document at
 * `opacity: 0`, so assistive tech still reads jass's sentence and never the
 * swapped one, and an aria-hidden layer over it carries each word as its own
 * element. The three settings the paragraph passes through are not guessed at:
 * each is laid out for real, once, in an invisible copy, and every word is then
 * moved between the places the browser actually put it. That is why it survives
 * a 390px column, where the swap changes the line breaks, and why nothing below
 * the paragraph moves. Outside the layer the act only ever borrows inline styles
 * (the paragraph's opacity, the links' background-size, the rows' transforms),
 * and `giveBack` returns every one it took.
 *
 * EVERYTHING IS A FUNCTION OF ONE NUMBER. `draw(t)` places the whole cast for
 * any millisecond with no memory of the last frame. The swing of a carried word
 * would normally want state, and gets by without it by looking back along the
 * hand's own path. It buys two things. An exit has nothing to unwind, so it is
 * instant at any moment. And the act can be held still and looked at: in dev,
 * `__swarm.seek(ms)`.
 *
 * The layer is positioned against the document rather than the viewport, so a
 * scroll mid-act carries the ghosts with the words they are holding.
 *
 * The exits are the shared ones, a press anywhere or Escape, plus a hidden tab
 * and a change of width. Leaving the word is NOT an exit, which makes this act
 * the exception: the word is fifty pixels wide and the show is the whole page,
 * so the first thing any reader does is move their hand to see better.
 */
import { easyOut, scenery } from "@/scripts/friend";
import * as sound from "@/scripts/sound";

/* ---- the words ---- */

const TOYS = "toys";
const USEFUL = "useful things";
const EXCITED = "excited";
const SCARED = "scared";
const HOME = "agents";
const PHRASE = "mostly the former";
/* The only optional one: what the third cursor does on a screen too short to
   show it any rows. */
const THANKS = "devs come thank you for";

/* ---- the score ---- */

/* The four beats everything else is timed against, in ms. The first act runs
   on its own clock (three cursors, staggered so their finishes land at 1.8s,
   2.2s and 2.4s, top of the page to bottom, which is the order an eye falls
   in). After that the page waits for each beat. FREEZE is the moment the
   evicted word lands: the others cannot react to a sentence that has not
   finished being wrong. The gap from there to RUSH is deliberately most of a
   second of nothing, because that is the reader's chance to read it. */
const FREEZE = 5250;
const CALL = 6010;
/* The call, counted from its start: the last of them is in place, they all
   turn to look, the click lands, and the word has them all back. */
const FORMED = 1900;
const LOOK = 2280;
const PRESS = 3320;
const BACK = 4420;
const RUSH = CALL + BACK;
const UNDO = RUSH + 1360;
const END = UNDO + 1880;
/* From UNDO on, how much of a second a second is. The tidying is scored to be
   brisk and was over before an eye had picked one of them to watch. */
const SLOW = 0.6;

/* ---- easing ---- */

interface P {
  x: number;
  y: number;
}
type Ease = (k: number) => number;

const clamp = (v: number, lo = 0, hi = 1): number =>
  Math.min(hi, Math.max(lo, v));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const ramp = (t: number, a: number, b: number): number =>
  clamp((t - a) / (b - a));

/* Minimum jerk: the curve a real hand moves on, and the default here. */
const glide: Ease = (k) => k * k * k * (k * (6 * k - 15) + 10);
/* Overshoots a few percent and settles. For things landing, not travelling. */
const back: Ease = (k) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2;
/* How the excited ones travel: quick off the mark, five percent too far, then
   a small correction. People do this with a mouse and tweens don't. */
const reach: Ease = (k) => {
  const j = k ** 0.85;
  return j < 0.74
    ? glide(j / 0.74) * 1.045
    : mix(1.045, 1, glide((j - 0.74) / 0.26));
};
/* The hurry: a step back first, then faster than is wise, then past it. */
const dash: Ease = (k) => {
  const c = 1.35;
  return k < 0.5
    ? ((2 * k) ** 2 * ((c + 1) * 2 * k - c)) / 2
    : ((2 * k - 2) ** 2 * ((c + 1) * (2 * k - 2) + c) + 2) / 2;
};
/* How the scared one travels: in `n` short rushes with a stop after each. */
const creep =
  (n: number): Ease =>
  (k) => {
    const s = Math.min(k * n, n - 1e-6);
    const i = Math.floor(s);
    return (i + glide(clamp((s - i) * 1.5))) / n;
  };

/* ---- the cast ---- */

/* A cursor's whole life is a list of moves, each from wherever the last one
   ended. `bow` bends the path into an arc, as a fraction of its length and with
   its sign picking the side. `via` replaces the arc with a rail to follow. */
interface Move {
  a: number;
  b: number;
  to: P;
  ease: Ease;
  bow: number;
  via?: (k: number) => P;
}

interface Agent {
  scared: boolean;
  /** What it leaves on everything it touches. */
  hue: string;
  /** `el` rides the hotspot; the arrow and the tag hang off it separately. */
  el: HTMLElement;
  arrow: SVGElement;
  tag: HTMLElement;
  tagW: number;
  home: P;
  path: Move[];
  /** Button down, button up: the arrow dips, and the mouse clicks. */
  holds: Array<[down: number, up: number]>;
  /** Stretches where the arrow turns to point at something. */
  gazes: Array<[a: number, b: number, at: (t: number) => P]>;
  born: number;
  gone: number;
  phase: number;
  /** Four mice, four slightly different switches. */
  hz: number;
}

interface Box extends P {
  w: number;
  h: number;
}
/** A phrase, or as much of one as fits on a line. */
interface Frag extends Box {
  text: string;
}
/** Which setting of the paragraph: as written, flattered, panicked. */
type State = 0 | 1 | 2;

/* ---- rails ---- */

/* A line of boxes a cursor can be dragged along, and how much of each box it
   has covered by then. Selecting a phrase and underlining the socials are the
   same gesture, so they are the same code. Where the boxes wrap, the hand makes
   the return sweep to the next line, the way an eye does, a little faster than
   it draws. */
interface Rail {
  at: (k: number) => P;
  lit: (k: number) => number[];
}

function rail(boxes: Box[], drop: number): Rail {
  const legs = boxes.map((b, i) => {
    const n = boxes[i + 1];
    const wrap = !!n && Math.abs(n.y - b.y) > 4;
    const sweep = wrap ? Math.hypot(b.x + b.w - n.x, n.y - b.y) * 0.7 : 0;
    return { b, n, sweep, span: wrap || !n ? b.w : n.x - b.x };
  });
  const len = legs.reduce((sum, l) => sum + l.span + l.sweep, 0);
  const walk = (k: number): { p: P; lit: number[] } => {
    let d = clamp(k) * len;
    const lit = boxes.map(() => 0);
    let p: P = { x: 0, y: 0 };
    for (const [i, { b, n, sweep, span }] of legs.entries()) {
      lit[i] = clamp(d, 0, b.w);
      p = { x: b.x + Math.min(d, span), y: b.y + drop };
      if (d <= span) break;
      d -= span;
      if (!n || !sweep) continue;
      if (d <= sweep) {
        const e = glide(d / sweep);
        p = { x: mix(p.x, n.x, e), y: mix(p.y, n.y + drop, e) };
        break;
      }
      d -= sweep;
    }
    return { p, lit };
  };
  return { at: (k) => walk(k).p, lit: (k) => walk(k).lit };
}

/* ---- the act ---- */

export function swarm(word: HTMLElement, over: () => void): void {
  const p = word.closest("p");
  const layer = document.createElement("div");
  try {
    if (p) return play(p, layer, over);
  } catch (error) {
    console.error(error);
  }
  layer.remove();
  over();
}

function play(p: HTMLElement, layer: HTMLElement, over: () => void): void {
  /* Everything below is in document coordinates, measured once. `W` is the
     column's world and `wide` is what `resize` is checked against; they differ
     by a scrollbar. */
  const W = document.documentElement.clientWidth;
  const H = innerHeight;
  const ox = scrollX;
  const oy = scrollY;
  const wide = innerWidth;
  const box = (r: DOMRect): Box => ({
    x: r.left + ox,
    y: r.top + oy,
    w: r.width,
    h: r.height,
  });

  /* The layer is scenery, `inert` as well as hidden, because one of the things it
     will hold is a copy of a row, and the row has a link in it. It clips, so a
     ghost near the edge of a phone can't give the page a sideways scroll. The
     colours are the ones a multiplayer editor hands out, one to a stranger:
     whatever an excited agent touches goes its own colour, so a reader can see
     who made which mess and watch the same one clean it up. The scared one gets
     the same shapes with the colour drained out. */
  layer.className = "text-body";
  layer.style.cssText = `position:absolute;left:0;top:0;width:100%;height:${document.documentElement.scrollHeight}px;overflow:hidden;overflow:clip;pointer-events:none;z-index:10`;
  layer.innerHTML = `<style>
.swarm-w,.swarm-chip,.swarm-c,.swarm-c>*{position:absolute;left:0;top:0;white-space:pre}
.swarm-w{transform-origin:50% 100%}
.swarm-c{z-index:1}
.swarm-chip{background:var(--c);color:var(--color-on-accent)}
.swarm-chip *{color:inherit!important}
.swarm-chip.scared{background:var(--color-background);color:var(--color-foreground);outline:1px solid}
.swarm-c>span{padding:2px 7px;font-size:12.5px;line-height:17px;background:var(--c);color:var(--color-on-accent)}
.swarm-c.scared>span{background:var(--color-background);color:var(--color-foreground);outline:1px solid;outline-offset:-1px}
.swarm-c>svg{overflow:visible;transform-origin:8px 12px;fill:var(--c);stroke:var(--color-on-accent)}
.swarm-c.scared>svg{fill:var(--color-background);stroke:var(--color-foreground)}
</style>`;
  const add = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    cls: string,
    text = "",
  ): HTMLElementTagNameMap[K] => {
    const el = document.createElement(tag);
    el.className = cls;
    el.textContent = text;
    layer.append(el);
    return el;
  };
  document.body.append(scenery(layer));

  /* ---- borrowed styles ---- */

  const borrowed = new Map<
    HTMLElement,
    { bare: boolean; props: Set<string> }
  >();
  const lend = (el: HTMLElement, prop: string, value: string): void => {
    let b = borrowed.get(el);
    if (!b) {
      b = { bare: !el.hasAttribute("style"), props: new Set() };
      borrowed.set(el, b);
    }
    b.props.add(prop);
    if (el.style.getPropertyValue(prop) !== value)
      el.style.setProperty(prop, value);
  };
  /* The links' own transition is held off while the pen is on them. It goes
     back last, after a reflow, or handing the underline back would start the
     140ms retract and an exit would trail behind the reader's press. */
  const giveBack = (): void => {
    for (const [el, { props }] of borrowed)
      for (const prop of props)
        if (prop !== "transition") el.style.removeProperty(prop);
    void p.offsetWidth;
    for (const [el, { bare }] of borrowed) {
      el.style.removeProperty("transition");
      if (bare && !el.getAttribute("style")) el.removeAttribute("style");
    }
  };

  /* ---- three settings of one paragraph ---- */

  /* The paragraph is cut into slots (the phrases the act handles) and the
     plain text between them, and a setting is the same cuts with the phrases
     dealt out differently. Every word keeps its key through all three, so
     "where does this word go" is a lookup. */
  const said = p.textContent ?? "";
  const slots = [TOYS, USEFUL, EXCITED, SCARED, HOME, PHRASE, THANKS]
    .map((name) => ({ name, i: said.indexOf(name) }))
    .filter((s) => s.i >= 0)
    .sort((a, b) => a.i - b.i);

  type Spans = Map<string, [from: number, to: number]>;
  const compose = (swap: Record<string, string>): [string, Spans] => {
    const spans: Spans = new Map();
    let out = "";
    const put = (key: string, text: string): void => {
      for (const m of text.matchAll(/\S+/g))
        spans.set(`${key}/${m.index}`, [
          out.length + m.index,
          out.length + m.index + m[0].length,
        ]);
      out += text;
    };
    let last = 0;
    for (const s of slots) {
      put(`${s.i}`, said.slice(last, s.i));
      const name = swap[s.name] ?? s.name;
      put(name, name);
      last = s.i + s.name.length;
    }
    put("end", said.slice(last));
    return [out, spans];
  };

  const measure = (root: Node, spans: Spans): Map<string, Box> => {
    const nodes: Text[] = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) nodes.push(walk.currentNode as Text);
    const range = document.createRange();
    const out = new Map<string, Box>();
    for (const [key, [from, to]] of spans) {
      let at = 0;
      for (const n of nodes) {
        if (from >= at && from < at + n.length) range.setStart(n, from - at);
        if (to > at && to <= at + n.length) range.setEnd(n, to - at);
        at += n.length;
      }
      out.set(key, box(range.getBoundingClientRect()));
    }
    return out;
  };

  const pr = box(p.getBoundingClientRect());
  const set = (swap: Record<string, string>): Map<string, Box> => {
    const [text, spans] = compose(swap);
    const c = add("p", p.className, text);
    /* A swap can cost a line at some widths. There is nowhere for a line to
       go, so the word spaces give way half a pixel at a time until it fits. */
    c.style.cssText = `position:absolute;visibility:hidden;margin:0;left:${pr.x}px;top:${pr.y}px;width:${pr.w}px`;
    for (let s = 0; c.offsetHeight > p.offsetHeight + 1 && s < 8; s++)
      c.style.wordSpacing = `${-0.5 * (s + 1)}px`;
    const m = measure(c, spans);
    c.remove();
    return m;
  };

  const [, spans0] = compose({});
  const flatter = { [TOYS]: USEFUL, [USEFUL]: TOYS };
  const panic = { [EXCITED]: SCARED, [SCARED]: EXCITED };
  const L = [measure(p, spans0), set(flatter), set({ ...flatter, ...panic })];

  const words = [...spans0].map(([key, [from, to]]) => {
    const at = L.map((m) => m.get(key)!);
    const el = add("span", "swarm-w", said.slice(from, to));
    el.style.cssText = `left:${at[0]!.x}px;top:${at[0]!.y}px;line-height:${at[0]!.h}px`;
    return { name: key.split("/")[0]!, el, at };
  });
  const of = (name: string) => words.filter((w) => w.name === name);

  /* A phrase as it sits in one setting: one box for each line it touches, since
     at 390px "useful things" is split across two. */
  const frags = (name: string, s: State): Frag[] => {
    const out: Frag[] = [];
    for (const w of of(name)) {
      const b = w.at[s]!;
      const f = out[out.length - 1];
      if (f && Math.abs(f.y - b.y) < 4) {
        f.text += " " + w.el.textContent;
        f.w = b.x + b.w - f.x;
      } else out.push({ ...b, text: w.el.textContent ?? "" });
    }
    return out;
  };

  /* ---- casting ---- */

  const agent = (
    hue: string,
    born: number,
    home: P,
    phase: number,
    hz: number,
  ): Agent => {
    const scared = !hue;
    const el = add("div", `swarm-c${scared ? " scared" : ""}`);
    el.style.setProperty("--c", hue);
    el.innerHTML = `<svg width="19" height="27" viewBox="0 0 14 20" stroke-width="1.1" stroke-linejoin="round"><path d="M2 1 L2 16 L6 12.4 L8.4 18 L10.8 17 L8.4 11.6 L13 11.3 Z"/></svg><span class="font-machine text-micro">${scared ? SCARED : EXCITED}</span>`;
    const [arrow, tag] = [...el.children] as [SVGElement, HTMLElement];
    return {
      scared,
      hue,
      el,
      arrow,
      tag,
      tagW: tag.offsetWidth,
      home,
      path: [],
      holds: [],
      gazes: [],
      born,
      gone: 0,
      phase,
      hz,
    };
  };
  const go = (
    g: Agent,
    a: number,
    b: number,
    to: P,
    ease: Ease = reach,
    bow = 0.12,
  ): void => {
    g.path.push({ a, b, to, ease, bow });
  };
  const run = (
    g: Agent,
    a: number,
    b: number,
    via: (k: number) => P,
    ease: Ease = glide,
  ): void => {
    g.path.push({ a, b, to: via(1), ease, bow: 0, via });
  };
  /* A resting place: on screen, and with room for the tag. */
  const near = (x: number, y: number): P => ({
    x: clamp(x, ox + 8, ox + W - 86),
    y: clamp(y, oy + 12, oy + H - 40),
  });

  /* ---- picking words up ---- */

  const homeAt = (s: State): P => {
    const b = of(HOME)[0]!.at[s]!;
    return { x: b.x + b.w / 2, y: b.y + b.h * 0.6 };
  };
  const gate = homeAt(0);

  /* One trade of two phrases. `held` is carried, as a chip hanging from the
     cursor by the grip; `hit` is the one it lands on, which gets knocked out
     and flies to the place that was left. `glow` is how long the chip stays lit
     after landing, so the reader sees what changed. */
  interface Turn {
    a: number;
    b: number;
    from: State;
    to: State;
    held: string;
    hit: string;
    who: Agent;
    chip: HTMLElement;
    off: P;
    dest: P;
    glow: number;
  }
  const turns: Turn[] = [];
  const GRIP = 0.72;
  /** Pick `held` up at `a` where `who` already is; put it down at `b`. */
  const carry = (
    who: Agent,
    a: number,
    b: number,
    from: State,
    to: State,
    held: string,
    hit: string,
    ease: Ease,
    bow: number,
    glow: number,
  ): void => {
    const src = frags(held, from);
    const last = src[src.length - 1]!;
    const chip = add("span", `swarm-chip${who.scared ? " scared" : ""}`, held);
    chip.style.cssText = `--c:${who.hue};line-height:${last.h}px;visibility:hidden`;
    const w = chip.offsetWidth;
    const hand = grip(held, from);
    /* A phrase split over two lines is picked up by the end of its second, and
       in one piece it can be longer than the room to the left of that. */
    const off = {
      x: Math.max(last.x + last.w - w, ox + 8) - hand.x,
      y: last.y - hand.y,
    };
    const first = frags(held, to)[0]!;
    const dest = { x: Math.min(first.x, ox + W - 8 - w), y: first.y };
    chip.style.transformOrigin = `${-off.x}px ${-off.y}px`;
    turns.push({
      a,
      b,
      from,
      to,
      held,
      hit,
      who,
      chip,
      off,
      dest,
      glow,
    });
    who.holds.push([a, b]);
    go(who, a + 50, b, { x: dest.x - off.x, y: dest.y - off.y }, ease, bow);
  };
  const grip = (name: string, s: State): P => {
    const f = frags(name, s);
    const e = f[f.length - 1]!;
    return { x: e.x + e.w - 1, y: e.y + e.h * GRIP };
  };

  /* A selection, painted: a lit copy of the phrase, uncovered by a clip that
     follows the cursor. It is not the Selection API, though the old gag's was.
     There is one real selection on a page, and it is the reader's; and the real
     paragraph is at `opacity: 0`, where a highlight wouldn't show. */
  interface Mark {
    els: HTMLElement[];
    boxes: Frag[];
    rail: Rail;
    a: number;
    b: number;
    off: number;
  }
  const marks: Mark[] = [];
  const mark = (
    who: Agent,
    name: string,
    s: State,
    a: number,
    b: number,
    off: number,
  ): void => {
    const boxes = frags(name, s);
    const r = rail(boxes, boxes[0]!.h * GRIP);
    const els = boxes.map((f) => {
      const el = add(
        "span",
        `swarm-chip${who.scared ? " scared" : ""}`,
        f.text,
      );
      el.style.cssText = `--c:${who.hue};left:${f.x}px;top:${f.y}px;line-height:${f.h}px;visibility:hidden`;
      return el;
    });
    marks.push({ els, boxes, rail: r, a, b, off });
    who.holds.push([a, b]);
    run(who, a, b, r.at);
  };

  /* The socials, as the lines their underlines are drawn on. The padding is
     the thumb-sized tap target, which the underline sits inside of. */
  const links = [
    ...(p.closest("header") ?? document).querySelectorAll<HTMLElement>("ul a"),
  ];
  const lines = links.map((a) => {
    const b = box(a.getBoundingClientRect());
    const pad = parseFloat(getComputedStyle(a).paddingBottom) || 0;
    return { ...b, y: b.y + b.h - pad - 1 };
  });
  const under = rail(lines, 0);

  /* The rows: the first list with at least two of them whole on screen. If the
     one about coding agents is among them it is the one that gets promoted,
     because of course it is. */
  const seen = (r: DOMRect): boolean => r.top > 8 && r.bottom < H - 8;
  let rows: HTMLElement[] = [];
  for (const ul of document.querySelectorAll("section ul")) {
    const vis = [...ul.children].filter((li) =>
      seen(li.getBoundingClientRect()),
    ) as HTMLElement[];
    if (vis.length < 2) continue;
    const pick = vis.findIndex((li) => li.dataset.entry === "skills");
    rows = vis.slice(0, pick > 0 ? pick + 1 : Math.min(vis.length, 3));
    break;
  }

  /* ---- the staging ---- */

  /* The second one's is the page's own lime, because the lines it draws are
     the links' own underlines and those are lime already. */
  const A = agent("oklch(0.76 0.19 352)", 0, gate, 0, 1);
  const B = agent("var(--color-accent-mark)", 320, gate, 2.1, 1.14);
  const C = agent("oklch(0.77 0.15 232)", 700, gate, 4.4, 0.9);
  const D = agent("", 2660, homeAt(1), 0, 1.32);
  const cast = [A, B, C, D];

  /* One: the flattery. It then steps up into the gap over the paragraph to
     admire it, which also gets its tag off the words. */
  const useful0 = rail(frags(USEFUL, 0), frags(USEFUL, 0)[0]!.h * GRIP).at(0);
  go(A, 90, 720, useful0, reach, -0.16);
  mark(A, USEFUL, 0, 770, 1080, 1230);
  carry(A, 1230, 1830, 0, 1, USEFUL, TOYS, glide, 0.1, 420);
  {
    const g = grip(USEFUL, 1);
    go(A, 1960, 2280, near(g.x + 14, pr.y - 36), reach, 0.2);
  }

  /* Two: the underlines, one drag. */
  go(B, 390, 1040, under.at(0), reach, 0.2);
  const DRAW = [1120, 2160] as const;
  B.holds.push([DRAW[0], DRAW[1]]);
  run(B, DRAW[0], DRAW[1], under.at);
  {
    const e = under.at(1);
    go(B, 2260, 2540, near(e.x + 20, e.y + 8), reach, 0.2);
  }

  /* Three: the row. Gripped by its right-hand end, so the tag hangs in empty
     space and the row can be read while it moves. On a screen too short for
     rows it selects "devs come thank you for" instead, and drops it when it
     gets a fright, so that the sentence is clear for the ending. */
  interface Lift {
    a: number;
    b: number;
    down: boolean;
  }
  const lifts: Lift[] = [];
  let slab: HTMLElement | undefined;
  let slabOff: P = { x: 0, y: 0 };
  let rowX = 0;
  const tops0: number[] = [];
  const tops1: number[] = [];
  if (rows.length > 1) {
    const rb = rows.map((r) => box(r.getBoundingClientRect()));
    const n = rows.length - 1;
    const gap = rb[1]!.y - rb[0]!.y - rb[0]!.h;
    rb.forEach((b, i) => {
      tops0.push(b.y);
      tops1.push(i === n ? rb[0]!.y : b.y + rb[n]!.h + gap);
    });
    const row = rows[n]!;
    rowX = rb[n]!.x;
    const cs = getComputedStyle(row);
    slab = add("div", "swarm-chip");
    slab.innerHTML = row.innerHTML;
    slab.style.cssText = `--c:${C.hue};visibility:hidden;white-space:normal;width:max-content;max-width:${rb[n]!.w}px;font-size:${cs.fontSize};line-height:${cs.lineHeight}`;
    const w = Math.min(slab.offsetWidth, rb[n]!.w);
    const tipX = Math.min(rb[n]!.x + w - 3, ox + W - 86);
    const tipY = (i: number[]): number => i[n]! + rb[n]!.h * 0.6;
    slabOff = { x: rb[n]!.x - tipX, y: -rb[n]!.h * 0.6 };
    slab.style.transformOrigin = `${-slabOff.x}px ${-slabOff.y}px`;
    const hold = (a: number, b: number, down: boolean, to: number[]): void => {
      lifts.push({ a, b, down });
      C.holds.push([a, b]);
      go(C, a + 110, b, { x: tipX, y: tipY(to) }, glide, down ? -0.12 : 0.12);
    };
    go(C, 770, 1460, { x: tipX, y: tipY(tops0) }, reach, 0.14);
    hold(1540, 2440, false, tops1);
    go(C, 2560, 2840, near(tipX + 22, tops1[n]! - 5), reach, 0.2);
    go(C, UNDO - 40, UNDO + 280, { x: tipX, y: tipY(tops1) }, dash, 0.15);
    hold(UNDO + 300, UNDO + 750, true, tops0);
  } else if (of(THANKS).length) {
    const s = rail(frags(THANKS, 1), frags(THANKS, 1)[0]!.h * GRIP);
    go(C, 770, 1460, s.at(0), reach, 0.14);
    mark(C, THANKS, 1, 1980, 2440, RUSH + 60);
    const e = s.at(1);
    go(C, 2560, 2840, near(e.x + 20, e.y + 12), reach, 0.2);
  }

  /* Four: the panic. Out below the word, a look up at one of them, a look down
     at another, and then two rushes to the far end of the line. It takes its
     own word and puts it first. The tag and the thing it is carrying say the
     same thing, and that is the whole explanation the reader gets. */
  {
    const start = rail(frags(SCARED, 1), frags(SCARED, 1)[0]!.h * GRIP).at(0);
    const door = homeAt(1);
    go(D, 3040, 3220, near(door.x - 4, door.y + 22), glide, 0.1);
    D.gazes.push([3190, 3380, (t) => pos(A, t)]);
    D.gazes.push([3390, 3560, (t) => pos(B, t)]);
    go(D, 3590, 3930, start, creep(2), 0.16);
    mark(D, SCARED, 1, 3970, 4140, 4220);
    carry(D, 4220, 4960, 1, 2, SCARED, EXCITED, creep(2), -0.06, 1200);
  }
  const spot = grip(SCARED, 2);
  const flee = near(spot.x + 84, spot.y + 58);

  for (const [i, g] of [A, B, C].entries())
    g.gazes.push([FREEZE + 230 + i * 80, RUSH + 60, (t) => pos(D, t)]);

  /* Five: the rush. Same rhyme, other colour: an `excited` puts "excited" back.
     The second one selects the phrase that says so, and the third goes to stand
     next to the scared one. In a narrow column the first one's tag would land
     on the second one's phrase, so there it gets out of the way. */
  go(D, RUSH + 60, RUSH + 420, flee, reach, -0.25);
  go(A, RUSH, RUSH + 360, grip(EXCITED, 2), dash, -0.12);
  carry(A, RUSH + 380, RUSH + 860, 2, 1, EXCITED, SCARED, glide, 0.08, 520);
  {
    const s = rail(frags(PHRASE, 1), frags(PHRASE, 1)[0]!.h * GRIP);
    go(B, RUSH + 40, RUSH + 520, s.at(0), dash, 0.14);
    mark(B, PHRASE, 1, RUSH + 600, RUSH + 960, UNDO + 240);
    go(C, RUSH + 80, RUSH + 560, near(flee.x - 72, flee.y + 18), dash, 0.14);
    C.gazes.push([RUSH + 500, UNDO, (t) => pos(D, t)]);
    const g = grip(EXCITED, 1);
    const tagX = Math.min(g.x + 15, ox + W - 6 - A.tagW);
    const hides = frags(PHRASE, 1).some(
      (f) => f.y < g.y + 44 && f.y + f.h > g.y + 23 && f.x + f.w > tagX,
    );
    if (hides) go(A, RUSH + 900, RUSH + 1120, near(g.x + 14, g.y - 66));
  }

  /* Six: the tidying, at about twice the speed of the mess, on a clock that
     runs slow (see SLOW), so that each colour can be seen putting back exactly
     what that colour moved. */
  go(A, UNDO, UNDO + 300, grip(USEFUL, 1), dash, 0.14);
  carry(A, UNDO + 320, UNDO + 710, 1, 0, USEFUL, TOYS, glide, -0.1, 160);
  go(B, UNDO + 50, UNDO + 370, under.at(1), dash, -0.14);
  const ERASE = [UNDO + 390, UNDO + 770] as const;
  B.holds.push([ERASE[0], ERASE[1]]);
  run(B, ERASE[0], ERASE[1], (k) => under.at(1 - k));

  /* Seven: home. The scared one sets off first and arrives last, and stops at
     the door, on whichever side of the word has the room. The nudge is aimed at
     its tag: a cursor has no shoulder. */
  const side = gate.x > ox + W / 2 ? -1 : 1;
  const wb = of(HOME)[0]!.at[0]!;
  const step = near(gate.x + side * (wb.w / 2 + 26), gate.y + 18);
  const behind = near(step.x + side * 104, step.y + 12);
  A.gone = UNDO + 1070;
  go(A, UNDO + 740, A.gone, gate, reach, 0.12);
  B.gone = UNDO + 1190;
  go(B, UNDO + 800, B.gone, gate, reach, 0.14);
  go(D, UNDO + 340, UNDO + 1210, step, creep(3), 0.14);
  go(C, UNDO + 810, UNDO + 1210, behind, reach, side * 0.14);
  C.gazes.push([UNDO + 1130, UNDO + 1560, () => gate]);
  go(
    C,
    UNDO + 1370,
    UNDO + 1500,
    { x: step.x + side * 66, y: step.y + 12 },
    (k) => k * k,
    0,
  );
  D.gone = UNDO + 1660;
  go(D, UNDO + 1490, D.gone, gate, (k) => 1 - (1 - k) ** 2, 0);
  C.gone = UNDO + 1810;
  go(C, UNDO + 1560, C.gone, gate, reach, 0.1);

  /* Written above by scene, read below by time. */
  for (const g of cast) g.path.sort((a, b) => a.a - b.a);

  /* ---- where everyone is, at any moment ---- */

  const along = (g: Agent, t: number): P => {
    let from = g.home;
    for (const m of g.path) {
      if (t <= m.a) break;
      if (t >= m.b) {
        from = m.to;
        continue;
      }
      const e = m.ease(ramp(t, m.a, m.b));
      if (m.via) return m.via(e);
      const dx = m.to.x - from.x;
      const dy = m.to.y - from.y;
      const s = Math.sin(Math.PI * clamp(e)) * m.bow;
      return { x: from.x + dx * e - dy * s, y: from.y + dy * e + dx * s };
    }
    return from;
  };

  /* How idle a hand is: 1 once its last move is a moment behind it, 0 while
     it is doing anything or has a button down. */
  const idle = (g: Agent, t: number): number => {
    let last = g.born;
    let next = Infinity;
    for (const [a, b] of [...g.path.map((m) => [m.a, m.b]), ...g.holds] as [
      number,
      number,
    ][]) {
      if (t >= a && t <= b) return 0;
      if (b < t) last = Math.max(last, b);
      if (a > t) next = Math.min(next, a);
    }
    return Math.min(ramp(t, last + 60, last + 300), ramp(t, next, next - 120));
  };

  const pos = (g: Agent, t: number): P => {
    const q = along(g, t);
    if (g.scared) {
      /* It trembles always, holds its breath when the others stop, jumps when
         it sees they are looking, and shakes worst while they come for it. It
         steadies when one of them arrives and just stands there. */
      const froze = t > FREEZE && t < FREEZE + 520;
      const amp = froze ? 0.4 : t > FREEZE && t < RUSH + 620 ? 2.2 : 1.1;
      const jolt = Math.exp(-Math.max(0, t - FREEZE - 620) / 90);
      const j = t > FREEZE + 620 ? jolt * 9 : 0;
      /* Being clicked on by something that size sends it up in the air. */
      const k = ramp(t, CALL + PRESS, CALL + PRESS + 760);
      const up = 4 * k * (1 - k) * 74;
      return {
        x: q.x + (Math.sin(t / 15.5) + Math.sin(t / 9.7 + 1)) * amp * 0.6 + j,
        y: q.y + Math.sin(t / 12.3 + 2) * amp * 0.6 - j * 0.8 - up,
      };
    }
    /* The excited can't keep still: with nothing to do they hop, and higher
       once the sentence is right again. Holding the clock at FREEZE is what
       stops them dead in the air rather than setting them down first. */
    const u = t > FREEZE && t < CALL ? FREEZE : t;
    const cheer =
      (g !== C && t > RUSH + 860 && t < UNDO) || (t > CALL && t < RUSH);
    const w = idle(g, u) * (cheer ? 1.8 : 1);
    return {
      x: q.x + Math.sin(u / 310 + g.phase) * 1.6 * w,
      y: q.y - Math.abs(Math.sin(u / 165 + g.phase)) * 4 * w,
    };
  };

  /* What anything hanging from this hand is doing about where the hand has just
     been: a damped pendulum, answering the last half second of the hand's own
     acceleration. The arrow leans by it, the tag trails by it, and a carried
     word swings by it and keeps swinging a little after the hand has stopped. */
  const DT = 24;
  const swing = (g: Agent, t: number): number => {
    let th = 0;
    let p2 = along(g, t);
    let p1 = along(g, t - DT);
    for (let i = 0; i < 20; i++) {
      const p0 = along(g, t - (i + 2) * DT);
      const tau = (i + 0.5) * DT;
      th +=
        (p2.x - 2 * p1.x + p0.x) * Math.exp(-tau / 130) * Math.sin(tau / 62);
      p2 = p1;
      p1 = p0;
    }
    return th;
  };

  /* How long the scared one's first try at coming out lasts. */
  const PEEK = 340;
  const out = (g: Agent): number => (g.scared ? g.born + PEEK : g.born);

  const size = (g: Agent, t: number): number => {
    if (t < g.born || t >= g.gone) return 0;
    if (t < out(g))
      return 0.6 * Math.sin(Math.PI * ramp(t, g.born, out(g) - 20)) ** 0.6;
    return (
      back(ramp(t, out(g), out(g) + 240)) *
      (1 - 0.85 * glide(ramp(t, g.gone - 170, g.gone)))
    );
  };

  /* Every trip through the word knocks it: up on the way out, down on the
     way back in. */
  const knocks = cast.flatMap((g): Array<[at: number, dir: number]> => [
    [g.born, -1],
    ...(g.scared ? ([[out(g), -1]] as Array<[number, number]>) : []),
    [g.gone - 60, 1],
  ]);
  /* Seventy of them go through it a good deal harder. */
  for (let i = 0; i < 6; i++) {
    knocks.push([CALL + 60 + i * 130, -1.7]);
    knocks.push([CALL + PRESS + 720 + i * 75, 1.5]);
  }

  /* ---- the call ---- */

  /* The same arrow the four of them wear, tip first, and as a big one it is
     filled with little ones. They are drawn on a canvas because there are
     seventy, and only for as long as they are out. */
  const ARROW: Array<[number, number]> = [
    [0, 0],
    [0, 15],
    [4, 11.4],
    [6.4, 17],
    [8.8, 16],
    [6.4, 10.6],
    [11, 10.3],
  ];
  const inside = (x: number, y: number): boolean => {
    let hit = false;
    for (let i = 0, j = ARROW.length - 1; i < ARROW.length; j = i++) {
      const [ax, ay] = ARROW[i]!;
      const [bx, by] = ARROW[j]!;
      if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax)
        hit = !hit;
    }
    return hit;
  };
  const outline = new Path2D();
  for (const [x, y] of ARROW) outline.lineTo(x, y);
  outline.closePath();

  interface Extra {
    /** Its place in the big one, from the tip, in arrow units. */
    u: P;
    hue: string;
    /** 0 at the tip, 1 at the tail. */
    deep: number;
    born: number;
    there: number;
    bow: number;
    fling: P;
    leave: number;
    tag: boolean;
  }
  const small = W < 640;
  /* How big a unit is, and which way round it fits: it hangs down and to the
     right of its tip like any cursor, unless the page ends there. */
  const prey = along(D, CALL);
  /* Under its name tag, so you can still read who is being called on. */
  const aim = near(prey.x + (small ? 8 : 26), prey.y + 47);
  const unit = Math.min(small ? 13 : 20.5, (oy + H - aim.y - 20) / 17, W / 15);
  const lean = aim.x + 12 * unit > ox + W ? 0.95 : 0;
  const crowd: Extra[] = [];
  {
    let n = 7;
    const rnd = (): number => (n = (n * 16807) % 2147483647) / 2147483647;
    const want = small ? 48 : 74;
    let gap = 2.4;
    let at: P[] = [];
    while (at.length < want && gap > 0.8) {
      at = [];
      for (let j = 0, y = gap * 0.6; y < 17; y += gap * 0.87, j++)
        for (let x = gap * (j % 2 ? 0.35 : 0.85); x < 11; x += gap)
          if (inside(x, y)) at.push({ x, y });
      gap -= 0.04;
    }
    at.forEach((u, i) => {
      const deep = clamp(Math.hypot(u.x, u.y) / 17);
      const a = Math.atan2(u.y - 8, u.x - 4) + (rnd() - 0.5) * 0.9;
      const far = (small ? 60 : 110) + rnd() * (small ? 90 : 190);
      /* Every one its own way out, all round the fan, and evenly spaced. Down
         one lane they flash the same patch of a white page as they pass. */
      const way = ((i * 0.618) % 1) * 2 - 1;
      const born = CALL + 40 + (((i * 0.414) % 1) + rnd() * 0.08) * 800;
      crowd.push({
        u,
        /* Round the wheel from pink to blue the long way, past everything but
           the lime, which is spoken for. */
        hue: `oklch(0.77 0.17 ${deep < 0.45 ? 352 + (deep / 0.45) * 98 : 165 + ((deep - 0.45) / 0.55) * 140})`,
        deep,
        born,
        there: born + 800 + rnd() * 190,
        bow: Math.sign(way) * way * way * 1.15 + way * 0.1,
        fling: { x: Math.cos(a) * far, y: Math.sin(a) * far },
        leave: CALL + PRESS + 330 + rnd() * 330,
        tag: i % 7 === 3,
      });
    });
  }
  let screen: CanvasRenderingContext2D | null | undefined;
  /** What the page writes in, which is what shows up on it. */
  let pen = "";
  /* Where the reader is, for being looked at. A finger has no such place, and
     then they look at the one they came for. */
  let eye: P | undefined;
  const mouse = (e: PointerEvent): void => {
    if (e.pointerType !== "touch")
      eye = { x: e.clientX + scrollX, y: e.clientY + scrollY };
  };

  /** The big one winds up, comes down on its tip, and gives a little. */
  const heft = (t: number): { far: number; size: number } => {
    const wind = glide(ramp(t, CALL + PRESS - 330, CALL + PRESS - 90));
    const hit = ramp(t, CALL + PRESS - 90, CALL + PRESS) ** 2;
    return { far: 3.2 * wind * (1 - hit), size: 1 + 0.1 * wind - 0.16 * hit };
  };
  const cs = Math.cos(lean);
  const sn = Math.sin(lean);
  const place = (c: Extra, t: number): P => {
    const { far, size } = heft(t);
    /* A hop runs down it from the tip, over and over. It is made of them. */
    const hop =
      Math.max(0, Math.sin(t / 95 - c.deep * 5)) *
      5 *
      ramp(t, CALL + FORMED - 300, CALL + FORMED) *
      (1 - ramp(t, CALL + LOOK - 80, CALL + LOOK + 60));
    const x = (c.u.x * size + far * 0.45) * unit;
    const y = (c.u.y * size + far) * unit;
    return { x: aim.x + x * cs - y * sn, y: aim.y + x * sn + y * cs - hop };
  };
  const door = homeAt(2);
  const fly = (c: Extra, t: number): P => {
    if (t < c.there) {
      const e = glide(ramp(t, c.born, c.there));
      const to = place(c, t);
      const dx = to.x - door.x;
      const dy = to.y - door.y;
      const s = Math.sin(Math.PI * e) * c.bow;
      return { x: door.x + dx * e - dy * s, y: door.y + dy * e + dx * s };
    }
    if (t < CALL + PRESS) return place(c, t);
    const from = place(c, CALL + PRESS);
    const o = 1 - (1 - ramp(t, CALL + PRESS, CALL + PRESS + 620)) ** 3;
    const b = { x: from.x + c.fling.x * o, y: from.y + c.fling.y * o };
    const k = ramp(t, c.leave, c.leave + 430) ** 2;
    return { x: mix(b.x, door.x, k), y: mix(b.y, door.y, k) };
  };
  const shortest = (a: number, b: number): number =>
    ((((b - a) % 360) + 540) % 360) - 180;

  const drawCrowd = (t: number): void => {
    if (t < CALL || t >= RUSH) {
      if (screen) {
        screen.canvas.remove();
        screen.canvas.width = 0;
        screen = undefined;
      }
      return;
    }
    if (screen === undefined) {
      const canvas = add("canvas", "");
      const d = Math.min(devicePixelRatio || 1, 2);
      canvas.width = W * d;
      canvas.height = H * d;
      canvas.style.cssText = `position:absolute;left:${ox}px;top:${oy}px;width:${W}px;height:${H}px`;
      screen = canvas.getContext("2d");
      screen?.scale(d, d);
      if (screen) {
        pen = getComputedStyle(p).color;
        const f = getComputedStyle(A.tag);
        screen.font = `${f.fontSize} ${f.fontFamily}`;
        screen.textBaseline = "middle";
        screen.lineJoin = "round";
      }
    }
    if (!screen) return;
    const g = screen;
    g.clearRect(0, 0, W, H);
    const ink = "#0a0a0a";
    /* The click, going outwards: its own shape, and not a ring. */
    for (const [i, wait] of [0, 110].entries()) {
      const k = ramp(t, CALL + PRESS + wait, CALL + PRESS + wait + 460);
      if (k <= 0 || k >= 1) continue;
      const s = unit * (0.85 + (1 - (1 - k) ** 3) * 0.75);
      g.save();
      g.translate(aim.x - ox, aim.y - oy);
      g.rotate(lean);
      g.translate((unit - s) * 4, (unit - s) * 7);
      g.scale(s, s);
      g.globalAlpha = (1 - k) * 0.9;
      g.strokeStyle = i ? pen : A.hue;
      g.lineWidth = 3 / s;
      g.stroke(outline);
      g.restore();
    }
    const at = eye ?? pos(D, t);
    for (const c of crowd) {
      if (t < c.born || t > c.leave + 430) continue;
      const q = fly(c, t);
      const was = fly(c, t - 16);
      const speed = Math.hypot(q.x - was.x, q.y - was.y);
      const heading =
        (Math.atan2(q.y - was.y, q.x - was.x) * 180) / Math.PI + 113;
      const flat = (lean * 180) / Math.PI;
      let r = flat + shortest(flat, heading) * clamp((speed - 1.5) / 5);
      if (t > CALL + PRESS) r = heading;
      /* A beat of being looked at, passed back from the tip. */
      const l0 = CALL + LOOK + c.deep * 170;
      const k =
        back(ramp(t, l0, l0 + 200)) *
        (1 - glide(ramp(t, CALL + PRESS - 420, CALL + PRESS - 280)));
      if (k) {
        const to = (Math.atan2(at.y - q.y, at.x - q.x) * 180) / Math.PI + 113;
        r += shortest(r, to) * k;
      }
      /* They travel light and fill out as they take their place. At full size
         in their black outlines, each one passing dims a white page enough to
         be a flash. */
      const full =
        glide(ramp(t, c.there - 280, c.there + 40)) *
        (1 - ramp(t, CALL + PRESS + 40, CALL + PRESS + 300));
      const s =
        mix(0.86, small ? 0.95 : 1.38, full) *
        back(ramp(t, c.born, c.born + 200)) *
        (1 - 0.8 * ramp(t, c.leave + 280, c.leave + 430));
      g.save();
      g.translate(q.x - ox, q.y - oy);
      if (c.tag) {
        const a = Math.min(
          ramp(t, c.born + 300, c.born + 440),
          ramp(t, c.there - 60, c.there - 260),
        );
        if (a > 0) {
          g.globalAlpha = a;
          g.fillStyle = c.hue;
          g.fillRect(9, 10, A.tagW, 17);
          g.fillStyle = ink;
          g.fillText(EXCITED, 16, 19);
          g.globalAlpha = 1;
        }
      }
      g.rotate((r * Math.PI) / 180);
      g.scale(s, s);
      g.translate(-4.4, -8);
      g.fillStyle = c.hue;
      g.fill(outline);
      g.strokeStyle = ink;
      g.lineWidth = mix(0.7, 1.1, full);
      g.stroke(outline);
      g.restore();
    }
  };

  /* ---- drawing ---- */

  const wrote = new WeakMap<Element, string>();
  const write = (el: HTMLElement | SVGElement, css: string): void => {
    if (wrote.get(el) === css) return;
    wrote.set(el, css);
    const at = css.indexOf("|");
    el.style.transform = css.slice(0, at);
    el.style.visibility = css.slice(at + 1) ? "" : "hidden";
  };
  const tf = (x: number, y: number, r = 0, s = 1): string =>
    `translate(${x.toFixed(2)}px,${y.toFixed(2)}px)` +
    (r ? ` rotate(${r.toFixed(2)}deg)` : "") +
    (s === 1 ? "" : ` scale(${s.toFixed(3)})`);

  const SETTLE = 170;
  const order = (name: string): number =>
    words.findIndex((w) => w.name === name);

  const drawWord = (
    w: (typeof words)[number],
    n: number,
    t: number,
  ): string => {
    let s: State = 0;
    const o = w.at[0]!;
    for (const u of turns) {
      if (t < u.a) break;
      const a = w.at[u.from]!;
      const b = w.at[u.to]!;
      if (w.name === u.held) {
        if (t < u.b + u.glow) return "|";
        s = u.to;
        continue;
      }
      if (w.name === u.hit) {
        const far = Math.hypot(b.x - a.x, b.y - a.y);
        const k = ramp(t, u.b - 110, u.b + clamp(150 + far * 0.28, 210, 300));
        if (k > 0 && k < 1) {
          const e = glide(k);
          const h = Math.sin(Math.PI * e) * clamp(8 + far * 0.05, 10, 26);
          return (
            tf(
              mix(a.x, b.x, e) - o.x,
              mix(a.y, b.y, e) - o.y - h,
              Math.sin(Math.PI * 2 * e) * -9,
            ) + "|1"
          );
        }
        s = k < 1 ? u.from : u.to;
        if (k < 1) break;
        continue;
      }
      /* Everything between the two makes room, each word as the carried one
         goes over it. On the way back the carried one sets out from the other
         one's place; run that wave the wrong way and words land on words that
         haven't left yet. */
      const [i0, i1] = (u.from < u.to ? [u.held, u.hit] : [u.hit, u.held]).map(
        order,
      ) as [number, number];
      const f = 0.5 + (clamp((n - i0) / (i1 - i0)) - 0.5) * 0.6;
      const at = u.a + (u.b - u.a) * f;
      const k = ramp(t, at - 40, at + 200);
      if (k >= 1) {
        s = u.to;
        continue;
      }
      if (Math.abs(a.y - b.y) > 4) {
        /* This one changes lines, which happens at 390px. It isn't being
           carried, so it doesn't fly: it is set again, as text is. It is
           out of the way while its neighbours shift, because for a tenth of a
           second a gap reads as a gap and two words in one place read as a
           bug. */
        const q = k <= 0 ? a : b;
        return `${tf(q.x - o.x, q.y - o.y)}|${k <= 0 || k > 0.45 ? 1 : ""}`;
      }
      return tf(mix(a.x, b.x, back(k)) - o.x, a.y - o.y) + "|1";
    }
    const b = w.at[s]!;
    const x = b.x - o.x;
    let y = b.y - o.y;
    if (w.name === HOME) {
      let sc = 1;
      for (const [at, dir] of knocks) {
        const e = t - at;
        if (e < 0 || e > 380) continue;
        const d = Math.exp(-e / 90) * Math.sin(e / 38);
        y += d * 3.2 * dir;
        sc += d * 0.07;
      }
      return tf(x, y, 0, sc) + "|1";
    }
    if (x === 0 && y === 0) return "none|1";
    return tf(x, y) + "|1";
  };

  const drawAgent = (g: Agent, t: number): void => {
    const s = size(g, t);
    if (s <= 0) return write(g.el, "|");
    const q = pos(g, t);
    write(g.el, tf(q.x, q.y, 0, s) + "|1");
    const v = along(g, t - 40);
    const v0 = along(g, t - 90);
    let r = clamp((v.x - v0.x) * 0.32 + swing(g, t) * 0.7, -24, 24);
    for (const [a, b, at] of g.gazes) {
      const k = back(ramp(t, a, a + 200)) * (1 - glide(ramp(t, b, b + 160)));
      if (t < a || k === 0) continue;
      const look = at(t);
      /* 113 degrees is which way a mouse pointer points when it is at rest. */
      const want =
        (Math.atan2(look.y - q.y - 12, look.x - q.x - 8) * 180) / Math.PI + 113;
      r = mix(r, ((((want + 180) % 360) + 360) % 360) - 180, k);
    }
    if (g.scared) r += 720 * glide(ramp(t, CALL + PRESS, CALL + PRESS + 760));
    /* A pressed button is a slightly smaller arrow. */
    const down = g.holds.reduce(
      (m, [a, b]) =>
        Math.max(m, Math.min(ramp(t, a - 40, a + 30), ramp(t, b + 80, b))),
      0,
    );
    write(g.arrow, tf(-2.7, -1.4, r, 1 - down * 0.16) + "|1");
    /* Near the right edge the tag slides under the arrow instead of leaving. */
    const edge = ox + W - 6 - g.tagW - q.x;
    write(
      g.tag,
      tf(
        Math.min(15 - clamp((q.x - v.x) * 0.5, -8, 8), edge),
        23 - clamp((q.y - v.y) * 0.5, -6, 6),
        clamp(swing(g, t) * 0.5, -10, 10),
      ) + "|1",
    );
  };

  const draw = (t: number): void => {
    words.forEach((w, n) => write(w.el, drawWord(w, n, t)));

    for (const m of marks) {
      const lit = m.rail.lit(glide(ramp(t, m.a, m.b)));
      m.els.forEach((el, i) => {
        const on = t >= m.a && t < m.off && lit[i]! > 0.5;
        write(el, on ? "none|1" : "|");
        if (on)
          el.style.clipPath = `inset(-2px ${(m.boxes[i]!.w - lit[i]!).toFixed(1)}px -2px -1px)`;
      });
    }

    for (const u of turns) {
      if (t < u.a || t >= u.b + u.glow) {
        write(u.chip, "|");
        continue;
      }
      const c = pos(u.who, Math.min(t, u.b));
      const up = back(ramp(t, u.a, u.a + 130));
      const k = back(ramp(t, u.b, u.b + SETTLE));
      const lift = up * (1 - k);
      write(
        u.chip,
        tf(
          mix(c.x + u.off.x, u.dest.x, k),
          mix(c.y + u.off.y - 4 * up, u.dest.y, k),
          clamp(swing(u.who, t) * 0.55, -9, 9) * lift,
          1 + 0.07 * lift,
        ) + "|1",
      );
      u.chip.style.boxShadow = u.who.scared
        ? ""
        : `0 0 0 ${(3 * lift).toFixed(1)}px var(--c)`;
      u.chip.style.outlineOffset = u.who.scared
        ? `${(3 * lift).toFixed(1)}px`
        : "";
    }

    /* The row. What moves is a copy, because it has to be lit and lifted over
       its neighbours; the real one waits, unseen, in whichever slot it is
       headed for. The rows it passes are the real ones, on transforms. */
    if (slab) {
      const l = lifts.find((x) => t >= x.a && t < x.b + SETTLE + 160);
      const moved = lifts.reduce(
        (m, x) => (t >= x.b ? !x.down : m),
        false as boolean,
      );
      const n = rows.length - 1;
      rows.forEach((row, i) => {
        if (i === n) {
          const y = moved ? tops1[n]! - tops0[n]! : 0;
          if (l || moved || borrowed.has(row)) {
            lend(row, "opacity", l ? "0" : "1");
            lend(row, "transform", `translateY(${y.toFixed(2)}px)`);
          }
          return;
        }
        let k = 0;
        for (const x of lifts) {
          const f = x.down ? (i + 0.5) / n : 1 - (i + 0.5) / n;
          const at = x.a + 110 + (x.b - x.a - 110) * (0.5 + (f - 0.5) * 0.55);
          const e = back(ramp(t, at - 90, at + 150));
          if (t >= at - 90) k = x.down ? 1 - e : e;
        }
        if (k || borrowed.has(row))
          lend(
            row,
            "transform",
            `translateY(${((tops1[i]! - tops0[i]!) * k).toFixed(2)}px)`,
          );
      });
      if (l) {
        const c = pos(C, Math.min(t, l.b));
        const up = back(ramp(t, l.a, l.a + 150));
        const k = back(ramp(t, l.b, l.b + SETTLE));
        const lift = up * (1 - k);
        write(
          slab,
          tf(
            mix(c.x + slabOff.x, rowX, k),
            mix(c.y + slabOff.y - 3 * up, (l.down ? tops0 : tops1)[n]!, k),
            lift * (1.1 + clamp(swing(C, t) * 0.1, -1.5, 1.5)),
            1 + 0.015 * lift,
          ) + "|1",
        );
        slab.style.boxShadow = `0 0 0 ${(4 * lift).toFixed(1)}px var(--c)`;
      } else write(slab, "|");
    }

    /* The underlines. */
    const drawn = under.lit(glide(ramp(t, DRAW[0], DRAW[1])));
    const kept = under.lit(1 - glide(ramp(t, ERASE[0], ERASE[1])));
    links.forEach((a, i) => {
      const w = Math.min(drawn[i]!, kept[i]!);
      if (!w && !borrowed.has(a)) return;
      lend(a, "transition", "none");
      lend(a, "background-size", `${w.toFixed(1)}px 2px`);
    });

    for (const g of cast) drawAgent(g, t);
    drawCrowd(t);
  };

  /* ---- the mouse ---- */

  /* The ghosts' mice (ticket 21): 2ms of noise through a bandpass, which is a
     plastic microswitch and not a beep, with the release a little higher and
     lighter than the press because that is what a real button does. Zero
     assets. Each sits left or right of centre by where it is on the page.

     Four mice and one mouth. Every `play()` ducks the one before it, so a cue
     per click would have the swarm cutting itself off; instead the act speaks
     once, on its first click, and keeps the gain it was lent for the rest. If
     the bus is still asleep nothing is lent, and the next click asks again.
     Nothing is ever scheduled ahead, so an exit has no sound left to stop. */
  const mouth: { at?: [AudioContext, GainNode] } = {};
  const click = (hz: number, level: number, x: number): void => {
    if (!mouth.at)
      sound.play({
        tier: "whisper",
        synth: (ctx, out) => {
          mouth.at = [ctx, out];
        },
      });
    if (!mouth.at) return;
    const [ctx, out] = mouth.at;
    const n = Math.max(1, Math.floor(ctx.sampleRate * 0.002));
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < n; i++)
      d[i] = (Math.random() * 2 - 1) * (1 - i / n) * level;
    const s = ctx.createBufferSource();
    s.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = hz;
    f.Q.value = 2;
    const pan = ctx.createStereoPanner();
    pan.pan.value = clamp(((x - ox) / W) * 1.6 - 0.8, -0.8, 0.8);
    s.connect(f).connect(pan).connect(out);
    s.start();
  };

  /* ---- the clock, and the ways out ---- */

  let raf = 0;
  let live = true;
  let heard = -1;
  let held: number | undefined;
  const t0 = performance.now();

  const end = (): void => {
    if (!live) return;
    live = false;
    cancelAnimationFrame(raf);
    off();
    document.removeEventListener("visibilitychange", hide);
    removeEventListener("resize", bent);
    removeEventListener("pointermove", mouse);
    layer.remove();
    giveBack();
    over();
  };
  const hide = (): void => {
    if (document.hidden) end();
  };
  /* Width only. A phone's address bar folding away is a resize too, and it
     changes nothing the act measured. */
  const bent = (): void => {
    if (innerWidth !== wide) end();
  };
  const off = easyOut(end);
  document.addEventListener("visibilitychange", hide);
  addEventListener("resize", bent);
  addEventListener("pointermove", mouse, { passive: true });

  const frame = (now: number): void => {
    const real = Math.max(0, now - t0);
    const t = held ?? (real < UNDO ? real : UNDO + (real - UNDO) * SLOW);
    if (t >= END) return end();
    if (held === undefined)
      for (const g of cast)
        for (const [a, b] of g.holds) {
          const lv = g.scared ? 0.55 : 1;
          if (a > heard && a <= t) click(1700 * g.hz, lv, pos(g, a).x);
          if (b > heard && b <= t) click(2100 * g.hz, lv * 0.75, pos(g, b).x);
        }
    if (held === undefined) {
      const due = (at: number): boolean => at > heard && at <= t;
      /* Small switches as they come, and one enormous one. */
      crowd.forEach((c, i) => {
        if (i % 4 === 0 && due(c.there)) click(2300 + c.deep * 900, 0.3, aim.x);
      });
      if (due(CALL + PRESS)) click(620, 3, aim.x);
      if (due(CALL + PRESS + 130)) click(880, 2, aim.x);
    }
    heard = t;
    draw(t);
    raf = requestAnimationFrame(frame);
  };
  draw(0);
  lend(p, "opacity", "0");
  raf = requestAnimationFrame(frame);

  /* For looking at it: hold the act at a millisecond, or let it go with no
     argument. Compiled out of the build. */
  if (import.meta.env.DEV)
    (window as unknown as { __swarm: unknown }).__swarm = {
      seek: (ms: number | undefined) => {
        held = ms;
        if (ms !== undefined) draw(ms);
      },
      end,
      END,
      cast,
      pos,
      layer,
    };
}
