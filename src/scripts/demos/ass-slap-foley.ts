/**
 * ass's foley (`src/audio/foley.ts` there), through this site's one mouth.
 * Two recordings make a slap: the crack at contact, and the body when the
 * sheet bottoms out. A slap too soft to crack is a pat. Harder is louder and
 * lower, the arc that was hit sets the side it comes from, and no two hits
 * are the same slice at the same pitch.
 *
 * The clips are CC0, sliced by jass from Freesound (his docs/sfx-sources.md):
 *   crack  744622  desiderium_audio
 *   body   866001  Gitzen
 *   pat    235335  apocbot
 *   heart  22440   Lunardrive, re-encoded smaller here
 */
import { play } from "@/scripts/sound";

/** jass's knobs. All of them. */
export const LEVELS = {
  /** Trim under the full tier, for a press. */
  press: 0.6,
  /** Trim under the whisper tier, for a dwell. */
  dwell: 1,
  /** A dwell is a pat, and a pat is quiet; this brings it up to a whisper. */
  dwellLift: 1.9,
  crack: 0.9,
  body: 0.8,
  pat: 0.7,
  room: 0.3,
  heart: 0.5,
  /** The swell under the kill cam. */
  sub: 0.15,
};

const BANKS = { crack: 4, body: 3, pat: 2, heart: 1 };
type Bank = keyof typeof BANKS;

const slices = new Map<Bank, AudioBuffer[]>();
const last = new Map<Bank, number>();
let loading = false;

/** Fetch and decode, once, on intent. An offline context decodes without
    waiting for the gesture the bus is waiting for, and cannot make a sound. */
export function stock(): void {
  if (loading || typeof OfflineAudioContext === "undefined") return;
  loading = true;
  const lab = new OfflineAudioContext(1, 1, 44100);
  for (const [name, count] of Object.entries(BANKS) as [Bank, number][]) {
    const slots: AudioBuffer[] = [];
    slices.set(name, slots);
    for (let i = 1; i <= count; i++)
      fetch(`/sounds/ass/${name}-${i}.mp3`)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject()))
        .then((b) => lab.decodeAudioData(b))
        .then((b) => slots.push(b))
        .catch(() => {
          /* A missing slice only thins the bank. */
        });
  }
}

interface Mouth {
  ctx: AudioContext;
  dry: AudioNode;
  wet: AudioNode;
  tier: "whisper" | "full";
}

const clamp = (v: number): number => Math.min(Math.max(v, 0), 1);

export class Foley {
  private mouth?: Mouth;
  private beat = 0;

  /** One cue for the whole session, so a combo layers instead of ducking
      itself. It reopens once if a press arrives on top of a whisper. */
  private open(tier: "whisper" | "full"): Mouth | undefined {
    const m = this.mouth;
    if (m && (m.tier === tier || m.tier === "full")) return m;
    this.mouth = undefined;
    play({
      tier,
      level: tier === "full" ? LEVELS.press : LEVELS.dwell,
      synth: (ctx, out) => {
        const lid = ctx.createDynamicsCompressor();
        lid.threshold.value = -14;
        lid.knee.value = 12;
        lid.ratio.value = 4;
        lid.attack.value = 0.002;
        lid.release.value = 0.12;
        lid.connect(out);
        const wet = ctx.createConvolver();
        wet.buffer = room(ctx);
        const send = ctx.createGain();
        send.gain.value = 0.22;
        send.connect(wet).connect(lid);
        this.mouth = { ctx, dry: lid, wet: send, tier };
      },
    });
    return this.mouth;
  }

  private hit(
    m: Mouth,
    name: Bank,
    o: {
      gain: number;
      rate: number;
      pan?: number;
      spread?: number;
      lowpass?: number;
      wet?: number;
      when?: number;
    },
  ): boolean {
    const slots = slices.get(name);
    if (!slots?.length) return false;
    let i = Math.floor(Math.random() * slots.length);
    if (slots.length > 1 && i === last.get(name)) i = (i + 1) % slots.length;
    last.set(name, i);
    const { ctx } = m;
    const src = ctx.createBufferSource();
    src.buffer = slots[i];
    src.playbackRate.value =
      o.rate * (1 + (Math.random() * 2 - 1) * (o.spread ?? 0.05));
    const g = ctx.createGain();
    g.gain.value = o.gain * (m.tier === "whisper" ? LEVELS.dwellLift : 1);
    let tail: AudioNode = src;
    if (o.lowpass) {
      const lp = ctx.createBiquadFilter();
      lp.type = "lowpass";
      lp.frequency.value = o.lowpass;
      tail = tail.connect(lp);
    }
    tail.connect(g);
    const pan = ctx.createStereoPanner();
    pan.pan.value = o.pan ?? 0;
    g.connect(pan).connect(m.dry);
    if (o.wet) {
      const w = ctx.createGain();
      w.gain.value = o.wet;
      g.connect(w).connect(m.wet);
    }
    src.start(o.when ?? ctx.currentTime);
    return true;
  }

  /** The palm meets the paper. `stretch` is how slowly time is running. */
  contact(
    tier: "whisper" | "full",
    power: number,
    glance: number,
    pan: number,
    stretch = 1,
  ): void {
    const m = this.open(tier);
    if (!m) return;
    this.beat = 0;
    const p = clamp(power);
    const close = stretch > 1;
    if (p < 0.12) {
      if (
        !this.hit(m, "pat", {
          gain: LEVELS.pat * (0.5 + 2 * p),
          rate: 1 / stretch,
          wet: LEVELS.room * 0.5,
          pan,
        })
      )
        synth(m.ctx, m.dry, 0.8);
      return;
    }
    const heard = this.hit(m, "crack", {
      gain:
        LEVELS.crack *
        (0.22 + 0.78 * p) *
        (1 - 0.45 * glance) *
        (close ? 1.25 : 1),
      rate: (1.06 - 0.1 * p + 0.08 * glance) / stretch,
      wet: LEVELS.room * (close ? 0.35 : 1),
      pan,
    });
    if (!heard) synth(m.ctx, m.dry, 0.3 + 0.5 * p);
  }

  /** The sheet bottoms out. */
  body(depth: number, firmness: number, pan: number, stretch = 1): void {
    const m = this.mouth;
    if (!m) return;
    const level =
      LEVELS.body *
      (0.1 + 0.9 * depth) *
      (1 - 0.4 * firmness) *
      (stretch > 1 ? 1.25 : 1);
    if (level < 0.03) return;
    this.hit(m, "body", {
      gain: level,
      rate: (0.96 - 0.14 * depth + 0.12 * firmness) / stretch,
      spread: 0.04,
      lowpass: firmness > 0.4 ? undefined : 3200 + 3000 * (1 - depth),
      wet: LEVELS.room * (stretch > 1 ? 0.35 : 1),
      pan,
    });
  }

  /** The heart rides a held press, and quickens with it. */
  pulse(charge: number): void {
    if (charge <= 0) {
      this.beat = 0;
      return;
    }
    const m = this.open("full");
    if (!m) return;
    const t = m.ctx.currentTime;
    if (this.beat === 0) this.beat = t + 0.05;
    while (this.beat < t + 0.12) {
      this.hit(m, "heart", {
        gain: LEVELS.heart * (0.25 + 0.75 * charge),
        rate: 0.95 + 0.25 * charge,
        spread: 0.02,
        when: this.beat,
      });
      this.beat += 60 / (52 + 68 * charge);
    }
  }

  /** The held moment: a sub, with an octave a phone can reproduce. */
  swell(seconds: number): void {
    const m = this.mouth;
    if (!m) return;
    const t = m.ctx.currentTime;
    for (const [freq, peak] of [
      [28, LEVELS.sub],
      [56, LEVELS.sub / 2],
    ]) {
      const o = m.ctx.createOscillator();
      o.frequency.value = freq;
      const g = m.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + seconds * 0.4);
      g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      o.connect(g).connect(m.dry);
      o.start(t);
      o.stop(t + seconds + 0.05);
    }
  }
}

/** A small dead room: a few near walls, then a short tail losing its top. */
function room(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 0.36);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (const [ms, gain, pan] of [
      [3.9, 0.62, -0.5],
      [6.8, 0.48, 0.6],
      [10.4, 0.4, -0.2],
      [14.9, 0.31, 0.35],
      [19.6, 0.24, -0.7],
      [31.7, 0.13, 0.5],
    ]) {
      const at = Math.floor((ms / 1000) * sr);
      const side = 1 - Math.max(0, ch === 0 ? pan : -pan);
      for (let i = 0; i < sr * 0.0007; i++)
        d[at + i] +=
          (Math.random() * 2 - 1) * gain * side * Math.exp(-i / (sr * 0.0003));
    }
    let lp = 0;
    for (let i = Math.floor(0.021 * sr); i < len; i++) {
      const t = i / sr - 0.021;
      const k = 1 - Math.exp((-6.283 * (6000 * Math.exp(-t * 6) + 900)) / sr);
      lp += (Math.random() * 2 - 1 - lp) * k;
      d[i] += lp * Math.exp(-t * 19.7) * 0.5;
    }
  }
  return buf;
}

/**
 * The slap this row had before it had recordings: noise for the hand, a
 * falling sine for the body, a wobble for the jiggle. It covers the first
 * press on a slow line, and browsers that cannot draw the sheet.
 */
export function synth(ctx: AudioContext, out: AudioNode, level = 1): void {
  const t = ctx.currentTime;
  const mix = ctx.createGain();
  mix.gain.value = level;
  mix.connect(out);

  const noise = ctx.createBuffer(
    1,
    Math.ceil(ctx.sampleRate * 0.09),
    ctx.sampleRate,
  );
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const crack = ctx.createBufferSource();
  crack.buffer = noise;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 0.9;
  band.frequency.setValueAtTime(1800, t);
  band.frequency.exponentialRampToValueAtTime(500, t + 0.06);
  const crackGain = ctx.createGain();
  crackGain.gain.setValueAtTime(0.7, t);
  crackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.08);
  crack.connect(band).connect(crackGain).connect(mix);
  crack.start(t);

  const thump = ctx.createOscillator();
  thump.frequency.setValueAtTime(190, t);
  thump.frequency.exponentialRampToValueAtTime(52, t + 0.07);
  const thumpGain = ctx.createGain();
  thumpGain.gain.setValueAtTime(1, t);
  thumpGain.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
  thump.connect(thumpGain).connect(mix);
  thump.start(t);
  thump.stop(t + 0.14);

  const wobble = ctx.createOscillator();
  wobble.frequency.value = 68;
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 9;
  const depth = ctx.createGain();
  depth.gain.setValueAtTime(14, t);
  depth.gain.linearRampToValueAtTime(2, t + 0.4);
  lfo.connect(depth).connect(wobble.frequency);
  const tail = ctx.createGain();
  tail.gain.setValueAtTime(0.0001, t);
  tail.gain.exponentialRampToValueAtTime(0.1, t + 0.09);
  tail.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
  wobble.connect(tail).connect(mix);
  wobble.start(t);
  lfo.start(t);
  wobble.stop(t + 0.44);
  lfo.stop(t + 0.44);
}
