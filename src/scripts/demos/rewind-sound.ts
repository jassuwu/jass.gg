/**
 * PAPER, BY EAR. A sheet turned slowly is a long dry breath; turned fast it is
 * a tick, and forty of those are what a thumb down the edge of a book sounds
 * like. All of it is one strip of noise through one moving filter.
 */
import { play } from "@/scripts/sound";

interface Mouth {
  c: AudioContext;
  out: GainNode;
  noise: AudioBuffer;
}

let hiss: AudioBuffer | undefined;
function noise(c: BaseAudioContext): AudioBuffer {
  if (hiss) return hiss;
  hiss = c.createBuffer(1, c.sampleRate, c.sampleRate);
  const d = hiss.getChannelData(0);
  let low = 0;
  for (let i = 0; i < d.length; i++) {
    const w = Math.random() * 2 - 1;
    low += (w - low) * 0.35;
    d[i] = w * 0.55 + low * 0.9;
  }
  return hiss;
}

export class Riffle {
  private mouth: Mouth | undefined;
  private last = -1;

  /** One breath of noise: how long, how bright at each end, how loud. */
  private breath(
    m: Mouth,
    at: number,
    long: number,
    from: number,
    to: number,
    q: number,
    loud: number,
    soft: number,
  ): void {
    const s = m.c.createBufferSource();
    s.buffer = m.noise;
    const f = m.c.createBiquadFilter();
    f.type = "bandpass";
    f.Q.value = q;
    f.frequency.setValueAtTime(from, at);
    f.frequency.exponentialRampToValueAtTime(to, at + long);
    const g = m.c.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(loud, at + soft);
    g.gain.exponentialRampToValueAtTime(0.0001, at + long);
    s.connect(f).connect(g).connect(m.out);
    s.start(at, Math.random() * 0.6, long + 0.02);
  }

  /** Nothing to speak through until a press has woken the bus. */
  private get voice(): Mouth | undefined {
    if (!this.mouth)
      play({
        tier: "full",
        level: 0.5,
        room: 0.22,
        synth: (c, out) => (this.mouth = { c, out, noise: noise(c) }),
      });
    return this.mouth;
  }

  /** A sheet has gone over. `speed` in sheets a second. */
  flick(speed: number): void {
    const m = this.voice;
    if (!m) return;
    const t = m.c.currentTime;
    if (t - this.last < 0.026) return;
    this.last = t;
    const fast = Math.min(1, speed / 16);
    const j = 0.8 + Math.random() * 0.4;
    /* The lift, then the edge letting go. */
    const long = 0.26 - 0.2 * fast;
    if (fast < 0.7)
      this.breath(m, t, long, 900 * j, 2900 * j, 0.7, 0.1, long * 0.6);
    this.breath(
      m,
      t + (1 - fast) * long * 0.7,
      0.03 + 0.03 * (1 - fast),
      (2600 + 1900 * fast) * j,
      1500 * j,
      0.9,
      0.24 - 0.1 * fast,
      0.002,
    );
  }

  /** The pad comes down, with today on top. */
  land(): void {
    const m = this.voice;
    if (!m) return;
    const t = m.c.currentTime + 0.005;
    const o = m.c.createOscillator();
    const g = m.c.createGain();
    o.frequency.setValueAtTime(150, t);
    o.frequency.exponentialRampToValueAtTime(62, t + 0.09);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.55, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(g).connect(m.out);
    o.start(t);
    o.stop(t + 0.2);
    this.breath(m, t, 0.11, 1100, 260, 0.5, 0.5, 0.002);
  }
}
