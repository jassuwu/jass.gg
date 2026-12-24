import type { Gesture, Instrument, Note, Pack, Player, Zone } from "./types";
import { Hall } from "./hall";
import { clamp, db, fall, flush, pole } from "./util";

/**
 * The orchestra, from recordings. Held notes go round a loop for as long as
 * they're wanted and can grow or fade while they're held. A desk plays one note
 * at a time, so a new one takes over from the last instead of piling on top.
 * Everyone shares one hall, and sits where they'd sit.
 */

/** dBFS a note at full strength comes to, by who and how. Balanced in lab/balance.ts. */
const LOUD: Record<string, number> = {
  "violins sus": -23,
  "violas sus": -24,
  "celli sus": -23.5,
  "basses sus": -21,
  "violins spic": -20.5,
  "violas spic": -19.5,
  "celli spic": -19.5,
  "basses spic": -20,
  "violins pizz": -18,
  "violas pizz": -17,
  "celli pizz": -16.5,
  "basses pizz": -17,
  "flute sus": -23,
  "oboe sus": -24.5,
  "clarinet sus": -23,
  "bassoon sus": -23,
  "flute stac": -19,
  "oboe stac": -20,
  "clarinet stac": -18,
  "bassoon stac": -18,
  "horn sus": -22,
  "trumpet sus": -24.5,
  "trombone sus": -24,
  "tuba sus": -24,
  "harp pluck": -19,
  "timpani hit": -17,
  "timpani roll": -21,
  "cymbal hit": -27,
  "cymbal swell": -27,
  "glock hit": -30,
};
/** dB between a whisper and everything they've got. */
const RANGE = 12;
/** The whole room, up or down. */
const ALL = -6;
/** Whoever has the tune, over everybody else, dB: a note that's held, and a short one, which cuts through by itself. */
const TUNE = { held: 7, short: 4 };
/** And how far everybody else keeps under it. */
const UNDER = 3.5;
/** What the tune skips to: this long before a recording speaks, seconds. */
const EDGE = 0.006;

/** Share sent to the hall. The further back you sit, the more of you is hall. */
const BACK: Record<Player, number> = {
  violins: 0.3,
  violas: 0.32,
  celli: 0.28,
  basses: 0.3,
  flute: 0.42,
  oboe: 0.4,
  clarinet: 0.42,
  bassoon: 0.42,
  horn: 0.56,
  trumpet: 0.5,
  trombone: 0.52,
  tuba: 0.5,
  harp: 0.36,
  timpani: 0.55,
  cymbal: 0.55,
  glock: 0.55,
};

/** Seconds to fall 60 dB once they stop: bow off the string, breath, or fingers that let it ring. */
const LETS_GO: Record<string, number> = {
  sus: 0.7,
  spic: 0.6,
  pizz: 1.6,
  stac: 0.5,
  pluck: 3,
  hit: 5,
  roll: 0.9,
  swell: 2.5,
};
/** Lowpass at a whisper and at full strength, Hz. */
const TONE: Record<string, readonly [number, number]> = {
  sus: [1900, 15000],
  spic: [2600, 15000],
  pizz: [2200, 12000],
  stac: [2600, 14000],
  pluck: [2600, 13000],
  hit: [1500, 14000],
  roll: [900, 7000],
  swell: [5000, 15000],
};

const VOICES = 72;

/** Five milliseconds into the end of a loop from just before its start, so a decoder that's a few samples out can't make it tick. */
function seal(z: Zone, rate: number): void {
  const [s, e] = z.loop!.map((t) => Math.round(t * rate)) as [number, number];
  const n = Math.min(240, s - 1);
  for (const x of z.channels)
    for (let i = 1; i <= n && e - i < x.length; i++)
      x[e - i]! += (x[s - i]! - x[e - i]!) * (1 - (i - 1) / n);
}

class Voice {
  on = false;
  stream = "";
  line = -1;
  zone: Zone | null = null;
  who: Player = "violins";
  art = "";
  pos = 0;
  rate = 1;
  start = 0;
  letGo = Infinity;
  gone = false;
  drop = 1;
  env = 1;
  rise = 0;
  climb = 1;
  /** Strength now, where it's heading, and how much of the way each frame. */
  vel = 0;
  to = 0;
  slope = 0;
  base = 0;
  near = 1;
  lift = 0;
  gain = 0;
  pl = 1;
  pr = 1;
  a = 1;
  wet = 0;
  z1l = 0;
  z2l = 0;
  z1r = 0;
  z2r = 0;
}

export class Orchestra implements Instrument {
  private readonly voices = Array.from({ length: VOICES }, () => new Voice());
  private readonly lines = new Map<number, Voice>();
  private readonly shelves = new Map<string, Zone[]>();
  private readonly turns = new Map<string, number>();
  private readonly hall: Hall;
  private readonly wl = new Float32Array(2048);
  private readonly wr = new Float32Array(2048);
  private frame = 0;

  constructor(
    private readonly rate: number,
    private readonly pack: Pack,
  ) {
    for (const z of pack.zones) {
      if (z.loop) seal(z, pack.rate);
      const key = `${z.inst} ${z.art}`;
      const shelf = this.shelves.get(key);
      if (shelf) shelf.push(z);
      else this.shelves.set(key, [z]);
    }
    this.hall = new Hall(rate, {
      tail: 2.3,
      high: 0.42,
      low: 1.15,
      size: 1.6,
      gap: 0.021,
      cut: 90,
    });
  }

  play(g: Gesture): void {
    if (g.type === "damp") {
      for (const v of this.voices)
        if (v.on && v.stream === g.stream)
          this.release(v, g.at * this.rate, g.over * 1.7);
      return;
    }
    const line = g.hint?.["line"] ?? -1;
    if (g.art === "off" || g.art === "lean") {
      const v = this.lines.get(line);
      if (!v?.on) return;
      if (g.art === "off") {
        this.release(v, g.at * this.rate, 0.9);
        this.lines.delete(line);
      } else this.head(v, g.vel, g.hint?.["over"] ?? 1);
      return;
    }
    if (!g.who || !g.art) return;
    const was = line >= 0 ? this.lines.get(line) : undefined;
    const at = Math.max(this.frame, Math.round(g.at * this.rate));
    if (was?.on && was.letGo > at + this.rate * 0.05) {
      // The same note again: they keep the bow going and change how hard they lean on it.
      if (
        was.who === g.who &&
        was.art === g.art &&
        Math.abs(was.base - g.midi) < 0.01 &&
        g.role !== "lead"
      ) {
        this.head(was, g.vel, 0.25);
        this.head(was, g.hint?.["to"] ?? g.vel, g.hint?.["over"] ?? 1);
        was.letGo = at + g.hold * this.rate;
        was.stream = g.stream;
        return;
      }
      this.release(was, at + this.rate * 0.03, 0.55);
    }
    const zone = this.choose(g);
    if (!zone) return;
    const v = this.free();
    this.begin(v, g, zone, at, was?.on ?? false);
    v.line = line;
    if (line >= 0) this.lines.set(line, v);
  }

  private begin(
    v: Voice,
    g: Note,
    zone: Zone,
    at: number,
    handed: boolean,
  ): void {
    const { rate } = this;
    const art = g.art!;
    v.on = true;
    v.stream = g.stream;
    v.zone = zone;
    v.who = g.who!;
    v.art = art;
    v.base = g.midi;
    // Pitch is a matter of opinion for a cymbal.
    v.rate =
      ((v.who === "cymbal" ? 1 : Math.pow(2, (g.midi - zone.root) / 12)) *
        this.pack.rate) /
      rate;
    v.start = at;
    v.pos = 0;
    v.rise = 0;
    v.climb = 1 / (0.002 * rate);
    if (zone.loop) {
      // Start far enough into the bow stroke that it speaks on the beat.
      const skip = Math.max(0, (zone.ready ?? 0) - (handed ? 0.05 : 0.08));
      v.pos = skip * this.pack.rate;
      v.climb = 1 / ((handed ? 0.07 : 0.05) * rate);
    }
    if (g.role === "lead") {
      /* This is what some words sound like, so it's heard when they're seen. */
      v.pos = Math.max(0, (zone.ready ?? 0) - EDGE) * this.pack.rate;
      v.climb = 1 / ((zone.loop ? 0.012 : 0.002) * rate);
    }
    v.lift = g.role === "lead" ? TUNE[zone.loop ? "held" : "short"] : -UNDER;
    const meet = g.hint?.["meet"];
    if (meet !== undefined && zone.peak) {
      const room = meet - g.at;
      if (zone.peak > room) {
        v.pos = (zone.peak - room) * this.pack.rate;
        v.climb = 1 / (0.35 * rate);
      } else v.start = at + Math.round((room - zone.peak) * rate);
    }
    v.letGo = at + g.hold * rate;
    v.gone = false;
    v.env = 1;
    v.drop = fall(LETS_GO[art] ?? 0.6, rate);
    v.near = clamp(g.near, 0, 1);
    v.vel = clamp(g.vel, 0, 1);
    this.head(v, g.hint?.["to"] ?? g.vel, g.hint?.["over"] ?? 0);
    v.gain = 0;
    const p = (clamp(g.pan, -1, 1) * 0.72 + 1) * (Math.PI / 4);
    v.pl = Math.cos(p) * Math.SQRT2;
    v.pr = Math.sin(p) * Math.SQRT2;
    v.wet = clamp(BACK[v.who] + 0.3 * (1 - v.near), 0, 0.9);
    v.z1l = v.z2l = v.z1r = v.z2r = 0;
    this.tone(v, true);
  }

  private head(v: Voice, to: number, over: number): void {
    v.to = clamp(to, 0, 1);
    if (over <= 0) v.vel = v.to;
    v.slope = over > 0 ? (v.to - v.vel) / (over * this.rate) : 0;
  }

  private release(v: Voice, at: number, seconds: number): void {
    if (v.letGo > at || !v.gone) {
      v.letGo = Math.min(v.letGo, at);
      v.drop = fall(Math.min(seconds, 60), this.rate);
    }
  }

  /** What this strength sounds like: how loud and how bright, together. */
  private tone(v: Voice, now = false): number {
    const loud =
      ALL +
      (LOUD[`${v.who} ${v.art}`] ?? -24) -
      RANGE * (1 - v.vel) -
      8 * (1 - v.near) +
      v.lift;
    const to = db(loud - v.zone!.level);
    const [dark, bright] = TONE[v.art] ?? [2500, 14000];
    v.a = pole(
      dark *
        Math.pow(bright / dark, clamp(v.vel * 1.15, 0, 1)) *
        (0.4 + 0.6 * v.near),
      this.rate,
    );
    if (now) v.gain = to;
    return to;
  }

  private choose(g: Note): Zone | null {
    const shelf =
      this.shelves.get(`${g.who} ${g.art}`) ?? this.shelves.get(`${g.who} sus`);
    if (!shelf) return null;
    const key = `${g.who} ${g.art} ${Math.round(g.midi)}`;
    const turn = (this.turns.get(key) ?? -1) + 1;
    this.turns.set(key, turn);
    let best: Zone | null = null;
    let cost = Infinity;
    // A note that's going to grow starts on the take it'll grow into.
    const vel = Math.max(g.vel, g.hint?.["to"] ?? 0);
    for (const z of shelf) {
      const d = g.who === "cymbal" ? 0 : Math.abs(z.root - g.midi);
      const c =
        d +
        (d > 4 ? d * 2 : 0) +
        Math.abs(z.vel - vel) * 9 +
        ((z.take + turn) % 5) * 0.4;
      if (c < cost) {
        cost = c;
        best = z;
      }
    }
    return best;
  }

  private free(): Voice {
    let quiet = this.voices[0]!;
    let least = Infinity;
    for (const v of this.voices) {
      if (!v.on) return v;
      const l =
        v.gain * v.env + (v.line >= 0 && this.lines.get(v.line) === v ? 1 : 0);
      if (l < least) {
        least = l;
        quiet = v;
      }
    }
    return quiet;
  }

  render(l: Float32Array, r: Float32Array, n: number): void {
    const { wl, wr } = this;
    wl.fill(0, 0, n);
    wr.fill(0, 0, n);
    const end = this.frame + n;
    for (const v of this.voices) {
      if (!v.on || v.start >= end) continue;
      const zone = v.zone!;
      const cl = zone.channels[0]!;
      const cr = zone.channels[1] ?? cl;
      const last = cl.length - 3;
      const from = zone.loop ? zone.loop[0] * this.pack.rate : 0;
      const until = zone.loop
        ? Math.min(last - 1, zone.loop[1] * this.pack.rate)
        : Infinity;
      const round = until - from;
      let s = Math.max(0, v.start - this.frame);
      if (v.slope !== 0) {
        v.vel += v.slope * (n - s);
        if ((v.slope > 0 && v.vel >= v.to) || (v.slope < 0 && v.vel <= v.to)) {
          v.vel = v.to;
          v.slope = 0;
        }
      }
      const to = this.tone(v);
      const each = (to - v.gain) / Math.max(1, n - s);
      const { a, pl, pr, wet, climb, drop, letGo } = v;
      const dry = 1 - wet * 0.55;
      let { pos, env, rise, gain, z1l, z2l, z1r, z2r } = v;
      const step = v.rate;
      for (; s < n; s++) {
        if (pos >= until) pos -= round;
        const i = pos | 0;
        if (i >= last || env < 3e-5) {
          v.on = false;
          break;
        }
        const f = pos - i;
        const k = i > 0 ? i - 1 : 0;
        const xl = hermite(cl[k]!, cl[i]!, cl[i + 1]!, cl[i + 2]!, f);
        const xr =
          cr === cl ? xl : hermite(cr[k]!, cr[i]!, cr[i + 1]!, cr[i + 2]!, f);
        z1l += (xl - z1l) * a;
        z2l += (z1l - z2l) * a;
        z1r += (xr - z1r) * a;
        z2r += (z1r - z2r) * a;
        if (rise < 1) rise = Math.min(1, rise + climb);
        if (this.frame + s >= letGo) {
          env *= drop;
          v.gone = true;
        }
        gain += each;
        // The end of any recording fades, however it was cut.
        const tail = zone.loop ? 1440 : last - i;
        const e = gain * env * rise * (tail < 1440 ? tail / 1440 : 1);
        const yl = z2l * e * pl;
        const yr = z2r * e * pr;
        l[s] = l[s]! + yl * dry;
        r[s] = r[s]! + yr * dry;
        wl[s] = wl[s]! + yl * wet;
        wr[s] = wr[s]! + yr * wet;
        pos += step;
      }
      v.pos = pos;
      v.env = env;
      v.rise = rise;
      v.gain = gain;
      v.z1l = flush(z1l);
      v.z2l = flush(z2l);
      v.z1r = flush(z1r);
      v.z2r = flush(z2r);
      if (!v.on && v.line >= 0 && this.lines.get(v.line) === v)
        this.lines.delete(v.line);
    }
    this.hall.render(wl, wr, l, r, n);
    this.frame = end;
  }

  get sounding(): number {
    let c = 0;
    for (const v of this.voices) if (v.on) c++;
    return c;
  }

  get silent(): boolean {
    return this.sounding === 0 && this.hall.level < 1e-9;
  }
}

function hermite(
  a: number,
  b: number,
  c: number,
  d: number,
  f: number,
): number {
  const c1 = 0.5 * (c - a);
  const c2 = a - 2.5 * b + 2 * c - 0.5 * d;
  const c3 = 0.5 * (d - a) + 1.5 * (b - c);
  return ((c3 * f + c2) * f + c1) * f + b;
}
