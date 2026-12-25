/** Small vocabulary for building one-shot sounds in an OfflineAudioContext. Times are seconds, decays are t60. */

export interface Kit {
  ctx: BaseAudioContext;
  out: AudioNode;
  /** Seeded, so a variant always renders the same. */
  rnd: () => number;
}

/** A constant, or [seconds, value] breakpoints relative to the start of the sound. */
export type Pts = number | readonly (readonly [number, number])[];
type FilterSpec = readonly [
  type: BiquadFilterType,
  freq: Pts,
  q?: number,
  gain?: number,
];

interface Amp {
  at?: number;
  /** attack, hold, decay to -60 dB */
  a?: number;
  h?: number;
  d: number;
  g?: number;
  to?: AudioNode;
}

export const RATE = 48000;

export function seeded(seed: number): () => number {
  let s = (seed * 2654435761) >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const vary = (k: Kit, amount: number) => 1 + (k.rnd() * 2 - 1) * amount;
export const between = (k: Kit, lo: number, hi: number) =>
  lo + k.rnd() * (hi - lo);

export function automate(
  p: AudioParam,
  at: number,
  v: Pts,
  curve: "exp" | "lin" = "exp",
) {
  if (typeof v === "number") {
    p.setValueAtTime(v, at);
    return;
  }
  p.setValueAtTime(v[0][1], at + v[0][0]);
  for (let i = 1; i < v.length; i++) {
    if (curve === "exp")
      p.exponentialRampToValueAtTime(Math.max(1e-4, v[i][1]), at + v[i][0]);
    else p.linearRampToValueAtTime(v[i][1], at + v[i][0]);
  }
}

export function valueAt(v: Pts, t: number): number {
  if (typeof v === "number") return v;
  if (t <= v[0][0]) return v[0][1];
  for (let i = 1; i < v.length; i++) {
    if (t <= v[i][0])
      return (
        v[i - 1][1] +
        ((v[i][1] - v[i - 1][1]) * (t - v[i - 1][0])) / (v[i][0] - v[i - 1][0])
      );
  }
  return v[v.length - 1][1];
}

/** Attack-hold-decay amplifier. Returns the node and the time it falls silent. */
export function amp(k: Kit, o: Amp): { node: GainNode; end: number } {
  const at = o.at ?? 0;
  const a = o.a ?? 0.0008;
  const node = k.ctx.createGain();
  node.gain.setValueAtTime(0, at);
  node.gain.linearRampToValueAtTime(o.g ?? 1, at + a);
  node.gain.setTargetAtTime(0, at + a + (o.h ?? 0), o.d / 6.9);
  node.connect(o.to ?? k.out);
  return { node, end: at + a + (o.h ?? 0) + o.d * 1.25 };
}

const noiseCache = new Map<string, AudioBuffer>();

export function toBuffer(
  data: Float32Array | Float32Array[],
  rate = RATE,
): AudioBuffer {
  const chans = Array.isArray(data) ? data : [data];
  const b = new AudioBuffer({
    length: chans[0].length,
    numberOfChannels: chans.length,
    sampleRate: rate,
  });
  chans.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
}

export type Color = "white" | "pink" | "brown";
export function noiseBuffer(color: Color): AudioBuffer {
  let b = noiseCache.get(color);
  if (b) return b;
  const r = seeded(color.length * 97);
  const n = RATE * 3;
  const d = new Float32Array(n);
  let p0 = 0;
  let p1 = 0;
  let p2 = 0;
  let last = 0;
  for (let i = 0; i < n; i++) {
    const w = r() * 2 - 1;
    if (color === "white") d[i] = w * 0.6;
    else if (color === "pink") {
      p0 = 0.99765 * p0 + w * 0.099046;
      p1 = 0.963 * p1 + w * 0.2965164;
      p2 = 0.57 * p2 + w * 1.0526913;
      d[i] = (p0 + p1 + p2 + w * 0.1848) * 0.22;
    } else {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 6;
    }
  }
  b = toBuffer(d);
  noiseCache.set(color, b);
  return b;
}

function chain(
  k: Kit,
  at: number,
  src: AudioNode,
  filters: readonly FilterSpec[] = [],
): AudioNode {
  let node = src;
  for (const [type, freq, q, gain] of filters) {
    const f = k.ctx.createBiquadFilter();
    f.type = type;
    automate(f.frequency, at, freq);
    f.Q.value = q ?? 0.7;
    if (gain !== undefined) f.gain.value = gain;
    node.connect(f);
    node = f;
  }
  return node;
}

export function noise(
  k: Kit,
  o: Amp & { f?: readonly FilterSpec[]; color?: Color },
): GainNode {
  const at = o.at ?? 0;
  const { node, end } = amp(k, o);
  const src = k.ctx.createBufferSource();
  src.buffer = noiseBuffer(o.color ?? "white");
  src.loop = true;
  chain(k, at, src, o.f).connect(node);
  src.start(at, k.rnd() * 2.5);
  src.stop(end);
  return node;
}

/** jitter: cents of random pitch wander, for anything with a throat. */
export function tone(
  k: Kit,
  o: Amp & {
    f: Pts;
    type?: OscillatorType;
    filt?: readonly FilterSpec[];
    jitter?: number;
  },
): GainNode {
  const at = o.at ?? 0;
  const { node, end } = amp(k, o);
  const osc = k.ctx.createOscillator();
  osc.type = o.type ?? "sine";
  automate(osc.frequency, at, o.f);
  if (o.jitter) {
    const w = wander(k, 24, o.jitter);
    w.connect(osc.detune);
  }
  chain(k, at, osc, o.filt).connect(node);
  osc.start(at);
  osc.stop(end);
  return node;
}

/** Struck solid: a bank of decaying partials. bend = [extra pitch at the hit, time constant]. */
export function ring(
  k: Kit,
  o: {
    at?: number;
    f: number;
    g?: number;
    modes: readonly (readonly [ratio: number, gain: number, decay: number])[];
    bend?: readonly [number, number];
    a?: number;
    to?: AudioNode;
  },
) {
  const at = o.at ?? 0;
  const nyq = k.ctx.sampleRate / 2.2;
  for (const [ratio, gain, decay] of o.modes) {
    const f = o.f * ratio;
    if (f > nyq) continue;
    const { node, end } = amp(k, {
      at,
      a: o.a ?? 0.0006,
      d: decay,
      g: gain * (o.g ?? 1),
      to: o.to,
    });
    const osc = k.ctx.createOscillator();
    osc.frequency.setValueAtTime(o.bend ? f * (1 + o.bend[0]) : f, at);
    if (o.bend) osc.frequency.setTargetAtTime(f, at, o.bend[1]);
    osc.connect(node);
    osc.start(at);
    osc.stop(end);
  }
}

/** Clouds of tiny events: crackle, creaks, chain links, debris, droplets, crumpling paper. */
export function grains(
  k: Kit,
  o: {
    at?: number;
    dur: number;
    /** Events per second. */
    rate: Pts;
    g?: Pts;
    /** Decay of one grain in seconds, lo..hi. */
    len: readonly [number, number];
    /** Pitch range in Hz. */
    f: readonly [number, number];
    /** 0 = pure pitch, 1 = pure noise. */
    dirt?: number;
    /** Pitch glide over a grain, in octaves. */
    glide?: number;
    /** 0 = random timing, 1 = metronomic. */
    regular?: number;
    filt?: readonly FilterSpec[];
    to?: AudioNode;
  },
): AudioBufferSourceNode {
  const r = k.ctx.sampleRate;
  const buf = new Float32Array(Math.ceil((o.dur + o.len[1] * 5) * r));
  const dirt = o.dirt ?? 0.5;
  const regular = o.regular ?? 0;
  let t = regular ? 0 : -Math.log(1 - k.rnd()) / valueAt(o.rate, 0);
  while (t < o.dur) {
    const len = o.len[0] * Math.pow(o.len[1] / o.len[0], k.rnd());
    const f = o.f[0] * Math.pow(o.f[1] / o.f[0], k.rnd());
    const g =
      valueAt(o.g ?? 1, t) *
      (regular ? 0.6 + 0.4 * k.rnd() : 0.15 + 0.85 * k.rnd() ** 2);
    const i0 = Math.floor(t * r);
    const n = Math.min(buf.length - i0, Math.floor(len * 5 * r));
    let ph = k.rnd() * 6.28;
    const dec = Math.exp(-1 / (len * r));
    const gl = Math.pow(2, (o.glide ?? 0) / (len * 3 * r));
    let e = g;
    let w = (6.2832 * f) / r;
    const att = Math.max(1, Math.min(n, r * 0.0003));
    for (let i = 0; i < n; i++) {
      ph += w;
      w *= gl;
      buf[i0 + i] +=
        e *
        Math.min(1, i / att) *
        (Math.sin(ph) * (1 - dirt) + (k.rnd() * 2 - 1) * dirt);
      e *= dec;
    }
    const step = 1 / Math.max(0.5, valueAt(o.rate, t));
    t += regular * step + (1 - regular) * -Math.log(1 - k.rnd()) * step;
  }
  const src = k.ctx.createBufferSource();
  src.buffer = toBuffer(buf, r);
  chain(k, o.at ?? 0, src, o.filt).connect(o.to ?? k.out);
  src.start(o.at ?? 0);
  return src;
}

/** Soft saturation: glue for impacts. Connect sources to the returned node. */
export function drive(
  k: Kit,
  amount: number,
  level = 1,
  to?: AudioNode,
): GainNode {
  const pre = k.ctx.createGain();
  pre.gain.value = amount;
  const ws = k.ctx.createWaveShaper();
  const c = new Float32Array(1025);
  for (let i = 0; i < c.length; i++) c[i] = Math.tanh((i / 512 - 1) * 3);
  ws.curve = c;
  ws.oversample = "2x";
  const post = k.ctx.createGain();
  post.gain.value = level;
  // The curve spans +-1 and is already steep there, so scale the input into it.
  const fit = k.ctx.createGain();
  fit.gain.value = 1 / 3;
  pre
    .connect(fit)
    .connect(ws)
    .connect(post)
    .connect(to ?? k.out);
  return pre;
}

export function gainTo(k: Kit, g: number, to?: AudioNode): GainNode {
  const n = k.ctx.createGain();
  n.gain.value = g;
  n.connect(to ?? k.out);
  return n;
}

/** Periodic amplitude modulation. Connect sources to the returned node. */
export function tremble(
  k: Kit,
  rate: Pts,
  depth: number,
  to?: AudioNode,
  shape: OscillatorType = "sine",
): GainNode {
  const n = gainTo(k, 1 - depth / 2, to);
  const lfo = k.ctx.createOscillator();
  lfo.type = shape;
  automate(lfo.frequency, 0, rate);
  const d = k.ctx.createGain();
  d.gain.value = depth / 2;
  lfo.connect(d).connect(n.gain);
  lfo.start(0);
  return n;
}

/** Random amplitude modulation: turbulence, bristles, hand pressure. */
export function turbulence(
  k: Kit,
  hz: number,
  depth: number,
  to?: AudioNode,
): GainNode {
  const n = gainTo(k, 1 - depth * 0.45, to);
  wander(k, hz, depth * 0.38).connect(n.gain);
  return n;
}

/** Slow random signal of about +-`depth`, for wiring into any parameter. */
function wander(k: Kit, hz: number, depth: number): GainNode {
  const src = k.ctx.createBufferSource();
  src.buffer = noiseBuffer("white");
  src.loop = true;
  const lp = k.ctx.createBiquadFilter();
  lp.type = "lowpass";
  lp.frequency.value = hz;
  const d = k.ctx.createGain();
  // Low-passed white noise loses level with bandwidth: put it back so depth means the same at any rate.
  d.gain.value = depth * 2.9 * Math.sqrt(k.ctx.sampleRate / 2 / hz);
  src.connect(lp).connect(d);
  src.start(0, k.rnd() * 2.5);
  return d;
}

/** A few dark repeats: walls of a courtyard. Connect sources to the returned node. */
export function echoes(
  k: Kit,
  taps: readonly (readonly [time: number, gain: number, cutoff: number])[],
): GainNode {
  const input = gainTo(k, 1);
  for (const [time, gain, cutoff] of taps) {
    const d = k.ctx.createDelay(1);
    d.delayTime.value = time;
    const f = k.ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = cutoff;
    const g = k.ctx.createGain();
    g.gain.value = gain;
    input.connect(d).connect(f).connect(g).connect(k.out);
  }
  return input;
}

export function pan(k: Kit, p: number, to?: AudioNode): AudioNode {
  const n = k.ctx.createStereoPanner();
  n.pan.value = p;
  n.connect(to ?? k.out);
  return n;
}

export function playBuffer(
  k: Kit,
  b: AudioBuffer,
  o: { at?: number; g?: number; rate?: number; to?: AudioNode } = {},
) {
  const s = k.ctx.createBufferSource();
  s.buffer = b;
  s.playbackRate.value = o.rate ?? 1;
  const g = k.ctx.createGain();
  g.gain.value = o.g ?? 1;
  s.connect(g).connect(o.to ?? k.out);
  s.start(o.at ?? 0);
}

export async function render(
  dur: number,
  channels: 1 | 2,
  seed: number,
  build: (k: Kit) => void,
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(channels, Math.ceil(dur * RATE), RATE);
  // Every recipe is cut at `dur`: fade the last moments so a long tail never ends in a click.
  const out = ctx.createGain();
  const fade = Math.min(0.25, dur * 0.2);
  out.gain.setValueAtTime(1, Math.max(0, dur - fade));
  out.gain.linearRampToValueAtTime(0, dur);
  out.connect(ctx.destination);
  build({ ctx, out, rnd: seeded(seed) });
  return ctx.startRendering();
}
