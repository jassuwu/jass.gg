/**
 * WHAT THE PAGE SOUNDS LIKE WHEN IT GIVES WAY. No files: every sound is made
 * from the thing that is happening. A plastic mouse click for the agent. A
 * wood block for a line landing, pitched by how long the line is and struck
 * as hard as the solver says it was. A creak that only sounds while the page
 * is leaning. In the collapse each word is a small hard tile, voiced by its
 * own size, and the heap is the sum of the contacts that really happened,
 * loudest first, never more than a couple of dozen ringing at once. The
 * wordmark gets a low boom. During the second instruction there is nothing.
 *
 * Everything runs into one compressor and one trim, so a hundred words
 * landing together stays under the ceiling.
 */
const VOICES = 26;

export interface Noise {
  click(up?: boolean): void;
  knock(v: number, size: number, pan: number): void;
  tile(v: number, size: number, pan: number): void;
  creak(amount: number): void;
  boom(v: number): void;
  tick(i: number, pan: number): void;
  hush(): void;
}

export function noise(ctx: AudioContext, out: GainNode): Noise {
  const bus = ctx.createDynamicsCompressor();
  bus.threshold.value = -9;
  bus.knee.value = 10;
  bus.ratio.value = 6;
  bus.attack.value = 0.002;
  bus.release.value = 0.16;
  const trim = ctx.createGain();
  trim.gain.value = 0.66;
  bus.connect(trim);
  trim.connect(out);

  const len = Math.floor(ctx.sampleRate * 1.2);
  const hiss = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

  let live = 0;
  const pan = (p: number): StereoPannerNode => {
    const n = ctx.createStereoPanner();
    n.pan.value = Math.max(-0.8, Math.min(0.8, p));
    n.connect(bus);
    return n;
  };
  const burst = (
    to: AudioNode,
    hz: number,
    q: number,
    gain: number,
    decay: number,
    type: BiquadFilterType = "bandpass",
  ): void => {
    const t = ctx.currentTime;
    const s = ctx.createBufferSource();
    s.buffer = hiss;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    s.connect(f).connect(g).connect(to);
    s.start(t, Math.random() * 0.9, decay + 0.02);
  };
  const ring = (
    to: AudioNode,
    hz: number,
    gain: number,
    decay: number,
    bend = 1,
  ): void => {
    const t = ctx.currentTime;
    const s = ctx.createOscillator();
    s.frequency.setValueAtTime(hz * bend, t);
    if (bend !== 1) s.frequency.exponentialRampToValueAtTime(hz, t + 0.03);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.0008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    s.connect(g).connect(to);
    live++;
    s.onended = () => {
      live--;
    };
    s.start(t);
    s.stop(t + decay + 0.01);
  };

  /* The creak: a slow, uneven sawtooth (stick, slip, stick) through three
     narrow resonances. Built once, silent until something leans. */
  const saw = ctx.createOscillator();
  saw.type = "sawtooth";
  saw.frequency.value = 26;
  const wander = ctx.createOscillator();
  wander.frequency.value = 2.3;
  const depth = ctx.createGain();
  depth.gain.value = 9;
  wander.connect(depth).connect(saw.frequency);
  const groan = ctx.createGain();
  groan.gain.value = 0;
  for (const [hz, q, g] of [
    [290, 14, 1],
    [540, 18, 0.7],
    [1130, 20, 0.35],
  ]) {
    const f = ctx.createBiquadFilter();
    f.type = "bandpass";
    f.frequency.value = hz;
    f.Q.value = q;
    const k = ctx.createGain();
    k.gain.value = g;
    saw.connect(f).connect(k).connect(groan);
  }
  groan.connect(bus);
  saw.start();
  wander.start();

  let groaning = 0;
  return {
    click(up = false) {
      burst(bus, up ? 2300 : 1700, 2, up ? 0.7 : 1, 0.012);
      ring(bus, up ? 3400 : 2600, 0.08, 0.012);
    },
    knock(v, size, p) {
      if (live > VOICES) return;
      const a = Math.min(1, v / 620);
      if (a < 0.06) return;
      const hz = 880 - Math.min(560, size * 1.05);
      const to = pan(p);
      const g = 0.34 * a ** 1.2;
      ring(to, hz, g, 0.11, 1.12);
      ring(to, hz * 2.71, g * 0.34, 0.05);
      ring(to, hz * 0.5, g * 0.6, 0.09);
      burst(to, 1500, 0.8, g * 0.7, 0.018);
    },
    tile(v, size, p) {
      if (live > VOICES) return;
      const a = Math.min(1, v / 800);
      if (a < 0.07) return;
      const hz =
        (2900 - Math.min(1900, size * 26)) * (0.94 + Math.random() * 0.12);
      const to = pan(p);
      const g = 0.36 * a ** 1.05;
      ring(to, hz, g, 0.05 + size * 0.0007);
      if (live < VOICES * 0.6) {
        ring(to, hz * 2.32, g * 0.35, 0.028);
        burst(to, 900, 0.7, g * 0.9, 0.022);
      }
    },
    creak(amount) {
      if (Math.abs(amount - groaning) < 0.02) return;
      groaning = amount;
      const t = ctx.currentTime;
      groan.gain.setTargetAtTime(amount * 5, t, 0.09);
      saw.frequency.setTargetAtTime(17 + amount * 30, t, 0.25);
    },
    boom(v) {
      const a = Math.min(1, v / 900);
      ring(bus, 41, 1.0 * a + 0.2, 1.05, 2.6);
      ring(bus, 63, 0.5 * a, 0.5, 1.9);
      burst(bus, 190, 0.5, 1.1 * a, 0.3, "lowpass");
    },
    tick(i, p) {
      if (live > VOICES) return;
      ring(pan(p), 1500 + ((i * 137) % 900), 0.05, 0.03);
    },
    hush() {
      groan.gain.cancelScheduledValues(ctx.currentTime);
      groan.gain.setTargetAtTime(0, ctx.currentTime, 0.02);
      groaning = 0;
      const t = ctx.currentTime + 0.3;
      saw.stop(t);
      wander.stop(t);
    },
  };
}
