/** The desk: buses, two rooms, ducking, slow motion, and a limiter nobody gets past. */
import { RATE, seeded, toBuffer } from "./synth/kit.ts";

export interface Mixer {
  sfx: AudioNode;
  voice: AudioNode;
  music: AudioNode;
  /** Short wooden room, shared by effects and announcer. */
  room: AudioNode;
  /** Temple hall, for the score. */
  hall: AudioNode;
  /** Take `db` off the music from now, hold, then let it breathe back. */
  duck(db: number, hold: number, release: number): void;
  /** The announcer is talking until `seconds` from now. */
  duckForVoice(seconds: number): void;
  slowmo(amount: number): void;
}

const db = (v: number) => Math.pow(10, v / 20);

export function createMixer(ctx: BaseAudioContext, dest: AudioNode): Mixer {
  const gain = (g: number, to?: AudioNode) => {
    const n = ctx.createGain();
    n.gain.value = g;
    if (to) n.connect(to);
    return n;
  };

  const clip = ctx.createWaveShaper();
  clip.curve = ceiling();
  clip.connect(dest);
  // Browsers add make-up gain to the compressor on their own; take it straight back out.
  const makeup = gain(db(-2.6), clip);
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -5;
  limiter.knee.value = 4;
  limiter.ratio.value = 16;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.16;
  limiter.connect(makeup);
  // Faders at their defaults leave a fight around -20 LUFS, with the limiter only catching the big moments.
  const lift = gain(db(3.5), limiter);
  const master = gain(1, lift);

  const sfxVol = gain(1, master);
  const voiceVol = gain(1, master);
  const musicVol = gain(0.7, master);
  const sfxUnderVoice = gain(1, sfxVol);
  const sfx = gain(0.8, sfxUnderVoice);
  const voice = gain(0.9, voiceVol);

  const underVoice = gain(1, musicVol);
  const underBooms = gain(1, underVoice);
  const veil = ctx.createBiquadFilter();
  veil.type = "lowpass";
  veil.frequency.value = 20000;
  veil.Q.value = 0.4;
  veil.connect(underBooms);
  const music = gain(1, veil);

  const convolve = (
    seconds: number,
    dark: number,
    pre: number,
    seed: number,
    to: AudioNode,
  ) => {
    const c = ctx.createConvolver();
    c.normalize = false;
    c.buffer = room(seconds, dark, pre, seed);
    c.connect(to);
    // Fed in mono: half the work, and the two sides of the tail are different anyway.
    const feed = gain(1, c);
    feed.channelCount = 1;
    feed.channelCountMode = "explicit";
    return feed;
  };
  const roomIn = convolve(0.75, 0.32, 0.006, 11, sfxUnderVoice);
  const hallIn = convolve(2.6, 0.5, 0.018, 23, veil);

  const ducks = [underBooms, underVoice, sfxUnderVoice].map((node) => ({
    node,
    level: 1,
    until: 0,
  }));
  const push = (
    d: (typeof ducks)[number],
    level: number,
    hold: number,
    attack: number,
    release: number,
  ) => {
    const now = ctx.currentTime;
    const active = d.until > now;
    // A small bang inside a big one must not lift the duck.
    d.level = active ? Math.min(d.level, level) : level;
    d.until = Math.max(d.until, now + hold);
    const p = d.node.gain;
    p.cancelScheduledValues(now);
    p.setTargetAtTime(d.level, now, attack);
    p.setTargetAtTime(1, d.until, release);
  };

  let slow = 0;
  return {
    sfx,
    voice,
    music,
    room: roomIn,
    hall: hallIn,
    duck: (amount, hold, release) =>
      push(ducks[0], db(-amount), hold, 0.012, release),
    duckForVoice(seconds) {
      push(ducks[1], db(-8), seconds, 0.05, 0.3);
      push(ducks[2], db(-3), seconds, 0.05, 0.2);
    },
    slowmo(amount) {
      if (Math.abs(amount - slow) < 0.004) return;
      slow = amount;
      veil.frequency.setTargetAtTime(
        20000 * Math.pow(320 / 20000, amount),
        ctx.currentTime,
        0.04,
      );
    },
  };
}

/** Straight up to -4 dB, then rounds off just below full scale. */
function ceiling(): Float32Array<ArrayBuffer> {
  const n = 4097;
  const c = new Float32Array(n);
  const knee = 0.63;
  const top = 0.965;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    const a = Math.abs(x);
    c[i] =
      Math.sign(x) *
      (a < knee
        ? a
        : knee + (top - knee) * Math.tanh((a - knee) / (top - knee)));
  }
  return c;
}

/** Impulse response: a few early reflections, then a tail that loses its highs first. */
function room(
  seconds: number,
  dark: number,
  pre: number,
  seed: number,
): AudioBuffer {
  const n = Math.floor(seconds * RATE);
  const chans = [new Float32Array(n), new Float32Array(n)];
  chans.forEach((d, c) => {
    const r = seeded(seed + c * 7);
    let lp = 0;
    let energy = 0;
    const p = Math.floor(pre * RATE);
    for (let i = p; i < n; i++) {
      const u = (i - p) / (n - p);
      const k = 1 - dark - (0.93 - dark) * Math.sqrt(u);
      lp += Math.max(0.03, k) * (r() * 2 - 1 - lp);
      d[i] = lp * Math.exp(-6.9 * u) * Math.min(1, (i - p) / (RATE * 0.004));
    }
    for (let e = 0; e < 7; e++)
      d[Math.floor((pre + 0.003 + r() * 0.028) * RATE)] +=
        (r() > 0.5 ? 0.3 : -0.3) * (1 - e * 0.1);
    for (let i = 0; i < n; i++) energy += d[i] * d[i];
    const g = 0.9 / Math.sqrt(energy);
    for (let i = 0; i < n; i++) d[i] *= g;
  });
  return toBuffer(chans);
}
