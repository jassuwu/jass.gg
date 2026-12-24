import type { Heard } from "./view";

// Everything you hear is somebody's recording. Whose, and which seconds of it,
// is in public/sounds/quilt/ATTRIBUTION.txt.
const CLIPS = ["brush", "comb", "evening", "night", "wind"] as const;
export type Clips = Record<(typeof CLIPS)[number], AudioBuffer>;

/**
 * All five, decoded. Not through the bus's own cache, which keeps what it has
 * for as long as the page is open: these are 40 MB once they're unpacked.
 */
export async function fetchClips(signal: AbortSignal): Promise<Clips> {
  // it can be decoded before there's been a click, and played after
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const all = CLIPS.map(async (name) => {
    const got = await fetch(`/sounds/quilt/${name}.mp3`, { signal });
    if (!got.ok) throw new Error(`${got.status} for ${name}`);
    return [name, await ctx.decodeAudioData(await got.arrayBuffer())] as const;
  });
  return Object.fromEntries(await Promise.all(all)) as Clips;
}

type Hand = NonNullable<Heard["hand"]>;

export interface Playing {
  /** Every animation frame. `at` is ctx time, for scheduling against. */
  frame(heard: Heard, at: number): void;
  /** Everything it started, stopped. The fade has been done by then. */
  stop(): void;
}

/** How loud each of them is, over what it was recorded at. */
const LEVELS = {
  evening: 0.28,
  night: 0.24,
  wind: 0.5,
  grass: 0.45,
  dry: 0.19,
};
/** Hand widths a second that count as a brisk stroke. */
const BRISK = 14;
/**
 * Seconds for the grass to get going under a hand, and to settle behind it. It
 * goes on moving after the hand has gone, so it can't stop when the hand does.
 */
const STIRS = 0.045;
const SETTLES = 0.28;
/** Seconds for one piece of a recording to give way to the next. */
const OVERLAP = 0.35;
/**
 * An mp3 decoder may add up to 50 ms in front, and they don't agree on how much.
 * So the loops carry a tenth of a second of themselves past either end.
 */
const LOOP_FROM = 0.05;
const SECONDS = { evening: 24, night: 24, wind: 10 };

const clamp = (v: number, lo: number, hi: number): number =>
  Math.max(lo, Math.min(hi, v));
const smooth = (from: number, to: number, v: number): number => {
  const t = clamp((v - from) / (to - from), 0, 1);
  return t * t * (3 - 2 * t);
};

/** 0 by day, 1 once the crickets have it to themselves. */
export const nightAt = (hour: number): number =>
  hour > 12 ? smooth(19.4, 21.2, hour) : 1 - smooth(4.4, 6.2, hour);

/** How much of a stroke this is, 0 to a bit over 1. */
export const stirOf = (hand: Hand | null): number =>
  hand && hand.speed > 0.15 ? clamp(hand.speed / BRISK, 0, 1.2) ** 0.7 : 0;

/** How much there is under a hand to make a sound: living grass, and dry. */
export function underOf(hand: Hand): { grass: number; dry: number } {
  if (hand.on === "stubble") return { grass: 0, dry: hand.near };
  if (hand.on === "soil") return { grass: 0, dry: 0.12 * hand.near };
  const much = Math.sqrt(hand.density) * (0.3 + 0.7 * hand.height) * hand.near;
  return { grass: much, dry: much * hand.stiffness * 0.4 };
}

/**
 * A recording that can be heard for as long as anybody wants, from anywhere in
 * it: pieces of a second or two, each fading into the next. Never two at once
 * for longer than that, because rustling on top of rustling is only hiss.
 */
class Bank {
  readonly out: GainNode;
  #until = 0;
  #playing = new Set<AudioBufferSourceNode>();

  constructor(
    readonly ctx: BaseAudioContext,
    readonly buffer: AudioBuffer,
    to: AudioNode,
  ) {
    this.out = new GainNode(ctx, { gain: 0 });
    this.out.connect(to);
  }

  /** Keeps it going. Not calling this lets it run out. */
  run(at: number, rate: number): void {
    for (const source of this.#playing)
      source.playbackRate.setTargetAtTime(rate, at, 0.08);
    if (at < this.#until - OVERLAP) return;
    // after a rest the hand's own gain does the fading in
    const fade = at > this.#until ? 0.01 : OVERLAP;
    const seconds = 1.5 + Math.random();
    const source = new AudioBufferSourceNode(this.ctx, {
      buffer: this.buffer,
      playbackRate: rate,
    });
    const gain = new GainNode(this.ctx, { gain: 0 });
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(1, at + fade);
    gain.gain.setValueAtTime(1, at + seconds - OVERLAP);
    gain.gain.linearRampToValueAtTime(0, at + seconds);
    source.connect(gain).connect(this.out);
    const last = this.buffer.duration - 0.2 - seconds * 1.4;
    source.start(at, 0.1 + Math.random() * Math.max(0, last));
    source.stop(at + seconds);
    this.#until = at + seconds;
    this.#playing.add(source);
    source.onended = () => {
      this.#playing.delete(source);
      gain.disconnect();
    };
  }

  stop(): void {
    for (const source of this.#playing) source.stop();
    this.out.disconnect();
  }
}

/** Builds itself on `ctx`, playing into `out`. */
export function start(
  ctx: BaseAudioContext,
  out: AudioNode,
  { brush, comb, evening, night, wind }: Clips,
): Playing {
  // ---- what's there anyway ----

  const loop = (buffer: AudioBuffer, seconds: number, to: AudioNode) => {
    const source = new AudioBufferSourceNode(ctx, {
      buffer,
      loop: true,
      loopStart: LOOP_FROM,
      loopEnd: LOOP_FROM + seconds,
    });
    const gain = new GainNode(ctx, { gain: 0 });
    source.connect(gain).connect(to);
    source.start(0, LOOP_FROM);
    return { source, gain: gain.gain };
  };
  const air = new GainNode(ctx);
  air.connect(out);
  const gusts = new StereoPannerNode(ctx);
  gusts.connect(air);
  const loops = {
    evening: loop(evening, SECONDS.evening, air),
    night: loop(night, SECONDS.night, air),
    wind: loop(wind, SECONDS.wind, gusts),
  };

  // ---- and what a hand does ----

  const hand = new StereoPannerNode(ctx);
  hand.connect(out);
  const soft = new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.3 });
  soft.connect(hand);
  /** Pushed through quickly, and combed through slowly. */
  const quick = new Bank(ctx, brush, soft);
  const slow = new Bank(ctx, comb, soft);
  /** Dry stalks have no body to them. */
  const thin = new BiquadFilterNode(ctx, { type: "highpass", frequency: 450 });
  thin.connect(hand);
  const dry = new Bank(ctx, comb, thin);

  let stir = 0;
  let under = { grass: 0, dry: 0 };
  let tall = 0.5;
  let first = true;

  return {
    frame({ dt, hour, gust, gustPan, altitude, hand: h }, at) {
      const near = 1 - 0.35 * altitude;
      const late = nightAt(hour);
      // it opens at the level it's going to have, and changes slowly
      const slowly = first ? 0.001 : 0.5;
      first = false;
      const to = (p: AudioParam, v: number, t: number) =>
        p.setTargetAtTime(v, at, t);
      to(air.gain, near, slowly);
      to(loops.evening.gain, LEVELS.evening * (1 - late), slowly);
      to(loops.night.gain, LEVELS.night * late, slowly);
      to(loops.wind.gain, LEVELS.wind * Math.max(0, gust - 0.1) ** 1.4, 0.3);
      to(gusts.pan, clamp(gustPan * 0.7, -1, 1), 0.2);

      const now = stirOf(h);
      stir +=
        (now - stir) * (1 - Math.exp(-dt / (now > stir ? STIRS : SETTLES)));
      if (h && now) {
        const next = underOf(h);
        const k = 1 - Math.exp(-dt / 0.07);
        under = {
          grass: under.grass + (next.grass - under.grass) * k,
          dry: under.dry + (next.dry - under.dry) * k,
        };
        tall += (h.height - tall) * k;
        to(hand.pan, clamp(h.pan * 0.75, -1, 1), 0.05);
      }
      const fast = smooth(0.3, 0.85, stir);
      const grass = LEVELS.grass * near * under.grass * stir;
      to(quick.out.gain, grass * Math.sqrt(fast), 0.015);
      to(slow.out.gain, grass * Math.sqrt(1 - fast), 0.015);
      to(dry.out.gain, LEVELS.dry * near * under.dry * stir, 0.015);
      // A quick hand makes it brighter, long grass makes it deeper.
      to(soft.frequency, 5200 * 2.4 ** stir * (1.25 - 0.4 * tall), 0.03);
      if (stir < 0.004) return;
      const rate = 0.86 + 0.24 * stir - 0.12 * (tall - 0.5);
      if (under.grass > 0.01) {
        if (fast > 0) quick.run(at, rate);
        if (fast < 1) slow.run(at, rate);
      }
      if (under.dry > 0.01) dry.run(at, 1.1 + 0.15 * stir);
    },
    stop() {
      for (const { source } of Object.values(loops)) source.stop();
      for (const bank of [quick, slow, dry]) bank.stop();
      for (const node of [air, hand]) node.disconnect();
    },
  };
}
