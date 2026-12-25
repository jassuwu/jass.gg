// Building blocks for one-shot sounds. A Voice is one sound: any number of sources into one gain, one position and one
// lifetime. It cleans up after itself, and gives way when too much is going on.

import { W } from "../sim/types";
import type { Desk } from "./desk";
import type { Tape } from "./tape";
import type { Dice } from "./theory";

export interface Voice {
  in: GainNode;
  /** When it starts, and when its last source ends. */
  at: number;
  end: number;
  name: string;
  rank: number;
  bends: boolean;
  pool: Pool;
  left: number;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
  bent: AudioParam[];
}

type Pool = "world" | "music";

export interface Place {
  /** World x. Left out: dead centre and no panner. */
  x?: number;
  gain?: number;
  at?: number;
  /** Who gives way to whom. Higher stays. */
  rank?: number;
  room?: number;
  into?: AudioNode;
  bends?: boolean;
  pool?: Pool;
  /** At most `most` of this name at once, and no two starts within `gap` seconds. */
  most?: number;
  gap?: number;
}

export interface Shape {
  /** Seconds after the voice's start. */
  t?: number;
  g?: number;
  a?: number;
  hold?: number;
  /** Time to fall 60 dB. */
  d?: number;
  into?: AudioNode;
}
export interface Tone extends Shape {
  f: number;
  to?: number;
  glide?: number;
  type?: OscillatorType;
  vib?: number;
}
export interface Fm extends Shape {
  f: number;
  ratio: number;
  index: number;
  fall?: number;
  to?: number;
  glide?: number;
  end?: number;
}
export interface Hiss extends Shape {
  buf?: AudioBuffer;
  kind?: BiquadFilterType;
  f?: number;
  to?: number;
  glide?: number;
  q?: number;
  rate?: number;
}

export interface Kit {
  tape: Tape;
  now(): number;
  open(name: string, p: Place): Voice | null;
  tone(v: Voice, o: Tone): void;
  fm(v: Voice, o: Fm): void;
  hiss(v: Voice, o: Hiss): void;
  /** Partials of a struck thing: [ratio, gain, t60] each. */
  ring(
    v: Voice,
    f: number,
    parts: readonly (readonly [number, number, number])[],
    g: number,
    t?: number,
    into?: AudioNode,
  ): void;
  play(
    v: Voice,
    buf: AudioBuffer,
    o?: Shape & { rate?: number; to?: number },
  ): void;
  /** A saturating stage in front of the voice. */
  drive(v: Voice, amount: number, level?: number): AudioNode;
  filter(
    v: Voice,
    kind: BiquadFilterType,
    f: number,
    q?: number,
    to?: number,
    glide?: number,
  ): BiquadFilterNode;
  count(pool: Pool): number;
  /** Silence every voice of this name, including ones that have yet to start. */
  cut(name: string): void;
  /** Voices not yet taken apart, sounding or not. Should fall back to nothing. */
  held(): number;
}

const MOST: Record<Pool, number> = { world: 26, music: 44 };

export function createKit(desk: Desk, tape: Tape, d: Dice): Kit {
  const { ctx } = desk;
  const voices: Voice[] = [];
  const curves = new Map<number, Float32Array<ArrayBuffer>>();

  const done = (v: Voice) => {
    for (const p of v.bent) desk.bend.disconnect(p);
    for (const n of v.nodes) n.disconnect();
    v.nodes.length = v.sources.length = v.bent.length = 0;
    const i = voices.indexOf(v);
    if (i >= 0) voices.splice(i, 1);
  };
  const hush = (v: Voice, now: number) => {
    v.in.gain.cancelScheduledValues(now);
    v.in.gain.setTargetAtTime(0, now, 0.005);
    v.end = now;
    for (const s of v.sources) s.stop(Math.max(now, v.at) + 0.05);
  };
  const run = (
    v: Voice,
    s: OscillatorNode | AudioBufferSourceNode,
    t: number,
    end: number,
    from = 0,
  ) => {
    if ("buffer" in s) s.start(t, from);
    else s.start(t);
    s.stop(end);
    v.left++;
    v.sources.push(s);
    v.nodes.push(s);
    v.end = Math.max(v.end, end);
    s.onended = () => {
      if (--v.left === 0) done(v);
    };
  };
  const follow = (v: Voice, p: AudioParam | undefined) => {
    if (v.bends && p) {
      desk.bend.connect(p);
      v.bent.push(p);
    }
  };
  const start = (v: Voice, o: Shape) => v.at + (o.t ?? 0);

  /** Attack, hold, fall. Returns when it is over. */
  const envelope = (v: Voice, o: Shape, t: number): [GainNode, number] => {
    const g = ctx.createGain(),
      a = Math.max(0.0008, o.a ?? 0.0012),
      peak = Math.max(1e-5, o.g ?? 1),
      top = t + a + (o.hold ?? 0),
      end = top + (o.d ?? 0.1);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + a);
    if (o.hold) g.gain.setValueAtTime(peak, top);
    g.gain.exponentialRampToValueAtTime(peak * 0.001, end);
    g.gain.linearRampToValueAtTime(0, end + 0.004);
    g.connect(o.into ?? v.in);
    v.nodes.push(g);
    return [g, end + 0.006];
  };
  const slide = (
    p: AudioParam,
    from: number,
    to: number | undefined,
    t: number,
    glide: number,
  ) => {
    p.setValueAtTime(Math.max(1, from), t);
    if (to !== undefined)
      p.exponentialRampToValueAtTime(Math.max(1, to), t + glide);
  };
  const osc = (
    v: Voice,
    type: OscillatorType,
    f: number,
    to: number | undefined,
    glide: number,
    t: number,
  ) => {
    const o = ctx.createOscillator();
    o.type = type;
    slide(o.frequency, f, to, t, glide);
    follow(v, o.detune);
    return o;
  };

  const kit: Kit = {
    tape,
    now: () => ctx.currentTime,
    count: (pool) => {
      let n = 0;
      const now = ctx.currentTime;
      for (const v of voices) if (v.pool === pool && v.end > now) n++;
      return n;
    },

    held: () => voices.length,
    cut(name) {
      const now = ctx.currentTime;
      for (const v of voices) if (v.name === name && v.end > now) hush(v, now);
    },

    open(name, p) {
      const now = ctx.currentTime,
        at = Math.max(now, p.at ?? now),
        rank = p.rank ?? 2,
        pool = p.pool ?? "world",
        most = p.most ?? 4,
        gap = p.gap ?? 0.012;
      let all = 0,
        same = 0,
        weakest: Voice | null = null,
        eldest: Voice | null = null;
      for (const v of voices) {
        if (v.pool !== pool || v.end <= now) continue;
        all++;
        if (v.name === name) {
          if (Math.abs(v.at - at) < gap) return null;
          same++;
          if (!eldest || v.at < eldest.at) eldest = v;
        }
        if (
          !weakest ||
          v.rank < weakest.rank ||
          (v.rank === weakest.rank && v.at < weakest.at)
        )
          weakest = v;
      }
      if (same >= most && eldest) hush(eldest, now);
      else if (all >= MOST[pool] && weakest) {
        if (weakest.rank > rank) return null;
        hush(weakest, now);
      }

      const out = ctx.createGain();
      out.gain.value = p.gain ?? 1;
      const v: Voice = {
        in: out,
        at,
        end: at,
        name,
        rank,
        bends: p.bends ?? true,
        pool,
        left: 0,
        nodes: [out],
        sources: [],
        bent: [],
      };
      let tail: AudioNode = out;
      if (p.x !== undefined) {
        const pan = ctx.createStereoPanner();
        pan.pan.value =
          Math.max(-1, Math.min(1, (p.x - W / 2) / (W / 2))) * 0.72;
        out.connect(pan);
        v.nodes.push(pan);
        tail = pan;
      }
      tail.connect(p.into ?? (pool === "music" ? desk.music : desk.world));
      if (p.room) {
        const send = ctx.createGain();
        send.gain.value = p.room;
        tail.connect(send).connect(desk.room);
        v.nodes.push(send);
      }
      voices.push(v);
      return v;
    },

    tone(v, o) {
      const t = start(v, o),
        [g, end] = envelope(v, o, t),
        n = osc(v, o.type ?? "sine", o.f, o.to, o.glide ?? o.d ?? 0.1, t);
      n.connect(g);
      if (o.vib) {
        const l = ctx.createOscillator(),
          depth = ctx.createGain();
        l.frequency.value = 5.6;
        depth.gain.setValueAtTime(0, t);
        depth.gain.linearRampToValueAtTime(o.vib, end);
        l.connect(depth).connect(n.detune);
        v.nodes.push(depth);
        run(v, l, t, end);
      }
      run(v, n, t, end);
    },

    fm(v, o) {
      const t = start(v, o),
        [g, end] = envelope(v, o, t),
        glide = o.glide ?? o.d ?? 0.1;
      const car = osc(v, "sine", o.f, o.to, glide, t),
        mod = osc(
          v,
          "sine",
          o.f * o.ratio,
          o.to === undefined ? undefined : o.to * o.ratio,
          glide,
          t,
        );
      const depth = ctx.createGain(),
        full = o.index * o.f * o.ratio;
      depth.gain.setValueAtTime(full, t);
      depth.gain.setTargetAtTime(
        full * (o.end ?? 0.03),
        t,
        (o.fall ?? o.d ?? 0.1) / 3,
      );
      mod.connect(depth).connect(car.frequency);
      car.connect(g);
      v.nodes.push(depth);
      run(v, mod, t, end);
      run(v, car, t, end);
    },

    hiss(v, o) {
      const t = start(v, o),
        [g, end] = envelope(v, o, t),
        s = ctx.createBufferSource(),
        buf = o.buf ?? tape.white;
      s.buffer = buf;
      s.loop = true;
      s.playbackRate.value = o.rate ?? 1;
      follow(v, s.detune);
      if (o.f) {
        const q = ctx.createBiquadFilter();
        q.type = o.kind ?? "bandpass";
        q.Q.value = o.q ?? 0.8;
        slide(q.frequency, o.f, o.to, t, o.glide ?? o.d ?? 0.1);
        s.connect(q).connect(g);
        v.nodes.push(q);
      } else s.connect(g);
      run(v, s, t, end, d() * buf.duration);
    },

    ring(v, f, parts, g, t = 0, into) {
      for (const [ratio, gain, d] of parts)
        if (f * ratio < 15000)
          kit.tone(v, { t, f: f * ratio, g: gain * g, a: 0.0009, d, into });
    },

    play(v, buf, o = {}) {
      const t = start(v, o),
        s = ctx.createBufferSource(),
        g = ctx.createGain(),
        rate = o.rate ?? 1,
        dur = buf.duration / Math.min(rate, o.to ?? rate);
      s.buffer = buf;
      s.playbackRate.setValueAtTime(rate, t);
      if (o.to)
        s.playbackRate.exponentialRampToValueAtTime(
          o.to,
          t + buf.duration / rate,
        );
      follow(v, s.detune);
      g.gain.setValueAtTime(o.g ?? 1, t);
      if (o.d) {
        g.gain.exponentialRampToValueAtTime((o.g ?? 1) * 0.001, t + o.d);
        g.gain.linearRampToValueAtTime(0, t + o.d + 0.004);
      }
      s.connect(g).connect(o.into ?? v.in);
      v.nodes.push(g);
      run(v, s, t, t + (o.d ? Math.min(o.d + 0.006, dur) : dur));
    },

    drive(v, amount, level = 1) {
      let c = curves.get(amount);
      if (!c) {
        c = new Float32Array(1025);
        for (let i = 0; i < 1025; i++)
          c[i] = Math.tanh((i / 512 - 1) * amount) / Math.tanh(amount);
        curves.set(amount, c);
      }
      const s = ctx.createWaveShaper(),
        g = ctx.createGain();
      s.curve = c;
      g.gain.value = level;
      s.connect(g).connect(v.in);
      v.nodes.push(s, g);
      return s;
    },

    filter(v, kind, f, q = 0.7, to, glide = 0.2) {
      const b = ctx.createBiquadFilter();
      b.type = kind;
      b.Q.value = q;
      slide(b.frequency, f, to, v.at, glide);
      b.connect(v.in);
      v.nodes.push(b);
      return b;
    },
  };
  return kit;
}
