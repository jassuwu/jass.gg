/**
 * WHAT THE ROOM SOUNDS LIKE. Mains hum at the fifty cycles it would be in this
 * country, air, relays, a degauss coil, and a flat hand on a television. All of
 * it is arithmetic, and it plugs into the one mouth `play()` hands out.
 */
export interface Voice {
  /** Every frame: how worked up the room is, and how fast the reader moves. */
  room(alert: number, speed: number): void;
  open(): void;
  relay(x: number, loud?: number): void;
  slap(n: number): void;
  found(): void;
  whole(): void;
  creak(): void;
  dark(x: number): void;
  close(): void;
  /** Let every motor in it stop, once it has faded. */
  end(): void;
}

export function voice(ctx: AudioContext, out: GainNode): Voice {
  const master = ctx.createGain();
  master.gain.value = 0.7;
  master.connect(out);
  const rate = ctx.sampleRate;
  const air = ctx.createBuffer(1, rate * 2, rate);
  const d = air.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const now = (): number => ctx.currentTime;

  const gain = (v: number, to: AudioNode = master): GainNode => {
    const g = ctx.createGain();
    g.gain.value = v;
    g.connect(to);
    return g;
  };
  const sift = (
    type: BiquadFilterType,
    f: number,
    q: number,
    to: AudioNode,
  ): BiquadFilterNode => {
    const n = ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    n.connect(to);
    return n;
  };
  const side = (x: number): AudioNode => {
    const p = ctx.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, x)) * 0.8;
    p.connect(master);
    return p;
  };
  const hiss = (
    to: AudioNode,
    at: number,
    len: number,
    peak: number,
    tail: number,
  ): void => {
    const s = ctx.createBufferSource();
    s.buffer = air;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, at + tail);
    s.connect(g).connect(to);
    s.start(at, Math.random() * 1.5);
    s.stop(at + len);
  };
  const tone = (
    type: OscillatorType,
    a: number,
    b: number,
    at: number,
    len: number,
    peak: number,
    to: AudioNode = master,
    up = 0.004,
  ): void => {
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(a, at);
    o.frequency.exponentialRampToValueAtTime(b, at + len);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + up);
    g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(to);
    o.start(at);
    o.stop(at + len + 0.02);
  };

  const running: AudioScheduledSourceNode[] = [];
  const run = (n: AudioScheduledSourceNode): void => {
    n.start();
    running.push(n);
  };
  /* the bed */
  const humG = gain(0);
  const dull = sift("lowpass", 190, 0.7, humG);
  for (const [f, v] of [
    [50, 0.5],
    [100, 0.34],
    [150.4, 0.1],
    [200, 0.07],
  ] as const) {
    const o = ctx.createOscillator();
    o.type = f < 120 ? "sine" : "triangle";
    o.frequency.value = f;
    o.connect(gain(v, dull));
    run(o);
  }
  const airG = gain(0);
  const loop = ctx.createBufferSource();
  loop.buffer = air;
  loop.loop = true;
  loop.connect(sift("bandpass", 420, 0.35, airG));
  run(loop);
  /* and what rises out of it */
  const dreadG = gain(0);
  const lid = sift("lowpass", 160, 3, dreadG);
  for (const f of [55, 55.35, 82.6]) {
    const o = ctx.createOscillator();
    o.type = "sawtooth";
    o.frequency.value = f;
    o.connect(gain(0.2, lid));
    run(o);
  }
  /* the motors that turn the cameras */
  const servoG = gain(0);
  const servo = ctx.createOscillator();
  servo.type = "triangle";
  servo.frequency.value = 240;
  servo.connect(sift("bandpass", 700, 1.4, servoG));
  run(servo);
  const to = (p: AudioParam, v: number, tau: number): void => {
    p.setTargetAtTime(v, now(), tau);
  };

  return {
    room(alert, speed) {
      to(humG.gain, 0.16, 0.5);
      to(airG.gain, 0.03, 0.8);
      to(dreadG.gain, 0.02 + alert * alert * 0.16, 0.6);
      to(lid.frequency, 120 + alert * 520, 0.6);
      const k = Math.min(1, speed / 1800);
      to(servoG.gain, k * 0.05 * (0.3 + alert), 0.07);
      to(servo.frequency, 180 + k * 420, 0.09);
    },
    open() {
      const t = now();
      /* the coil: fifty cycles let go of, with the chassis ringing after it */
      const wob = gain(1, sift("lowpass", 420, 1.2, master));
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = 50;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.75, t + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
      o.connect(g).connect(wob);
      o.start(t);
      o.stop(t + 1.6);
      tone("sine", 74, 41, t, 0.6, 0.6);
      tone("sine", 612, 604, t + 0.02, 1.1, 0.03);
    },
    relay(x, loud = 1) {
      const t = now();
      hiss(
        sift("bandpass", 2300 + Math.random() * 1500, 5, side(x)),
        t,
        0.05,
        0.22 * loud,
        0.03,
      );
      hiss(
        sift("bandpass", 900, 4, side(x)),
        t + 0.012,
        0.05,
        0.14 * loud,
        0.035,
      );
    },
    slap(n) {
      const t = now();
      hiss(sift("bandpass", 1150, 0.8, master), t, 0.16, 1.1, 0.055);
      tone("sine", 168, 62, t, 0.2, 0.95);
      tone("square", 238, 212, t, 0.12, 0.09, sift("lowpass", 700, 1, master));
      /* something loose in there */
      for (let i = 0; i < 5 + n * 2; i++)
        hiss(
          sift("bandpass", 1900 + (i % 3) * 720, 14, master),
          t + 0.05 + i * 0.034 + Math.random() * 0.012,
          0.05,
          0.22 / (1 + i * 0.35),
          0.03,
        );
      hiss(sift("highpass", 2600, 0.6, master), t + 0.06, 0.6, 0.06, 0.45);
    },
    found() {
      const t = now();
      hiss(sift("lowpass", 900, 1, master), t, 0.4, 0.2, 0.3);
      tone("sine", 220, 220.5, t + 0.05, 2.6, 0.09, master, 0.3);
      tone("sine", 277.2, 277, t + 0.12, 2.5, 0.07, master, 0.4);
    },
    whole() {
      const t = now();
      tone("sine", 41, 36, t, 2.6, 0.75, master, 0.05);
      tone(
        "sawtooth",
        110,
        109,
        t,
        3.2,
        0.12,
        sift("lowpass", 480, 2, master),
        0.5,
      );
      tone(
        "sawtooth",
        164.8,
        165.4,
        t,
        3.2,
        0.09,
        sift("lowpass", 520, 2, master),
        0.6,
      );
    },
    creak() {
      const t = now();
      const f = sift("bandpass", 640, 9, master);
      for (let i = 0; i < 26; i++) {
        const k = i / 26;
        tone(
          "sawtooth",
          150 + 90 * Math.sin(k * 3.1),
          140,
          t + 0.1 + k * 1.5 + Math.random() * 0.02,
          0.05,
          0.2 * Math.sin(k * 3.14),
          f,
          0.003,
        );
      }
    },
    dark(x) {
      const t = now();
      tone("sine", 2600, 180, t, 0.22, 0.05, side(x));
      hiss(sift("bandpass", 1500, 3, side(x)), t, 0.04, 0.16, 0.025);
    },
    close() {
      const t = now();
      for (const g of [humG, airG, dreadG, servoG])
        g.gain.setTargetAtTime(0, t, 0.3);
      tone("sine", 90, 38, t, 0.7, 0.4);
    },
    end() {
      for (const n of running.splice(0)) n.stop(now() + 0.4);
    },
  };
}
