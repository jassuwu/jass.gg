/**
 * A LOUDSPEAKER, SEEN FROM THE FRONT, for the page to be. It has the parts one
 * has: a cap in the middle that the bass moves, a cone the sound runs out
 * over, a roll that holds the cone, and round the outside the whole song as a
 * ring, one lap from the top, which is also where you are in it.
 *
 *   how far out     how long ago: a hit leaves the cap and reaches the roll
 *                   most of a second later
 *   how far round   how high: bass at the foot, treble at the top
 *   which side      which ear: the left channel is the left half
 *
 * HANDS. On the ring, a press is a place in the song. Anywhere else it is a
 * hand on a speaker, and it sounds like one: the top goes out of it.
 *
 * NOTHING HERE CAN FLASH. A hit raises the blocks and the colour together, and
 * then its part of the sound may not hit again for `REST` seconds: until then it
 * can only swell. So no patch of the cone comes up more than 2.4 times in a
 * second, whatever is on the record, and a drum roll is a swell.
 *
 * It is played through the site's one mouth (sound.ts), from an object URL, so
 * a long file is streamed off the disk and never held. The ring needs all of
 * it, so a file small enough is also decoded once, coarsely, and dropped.
 */
import { context, isMuted, play } from "@/scripts/sound";

export interface Shape {
  cols: number;
  rows: number;
  /** How high each block stands, 0 to 1. */
  high: Float32Array;
  there: Uint8Array;
  /** What 1 is, in blocks. */
  tall: number;
  /** The light it throws on the paper round it, linear. */
  aura: [number, number, number];
}

const BANDS = 18;
/** Seconds of sound that are on the cone at once, and how finely. */
const ACROSS = 1.05;
const RATE = 60;
/** Bands that hit together, how long a hit may take, and the wait for more. */
const CREW = 3;
const HIT = 0.06;
const REST = 0.42;
const KEEP = Math.ceil((ACROSS + 0.2) * RATE);
/** Where one part ends and the next begins, from the middle. */
const CAP = 0.2;
const CONE = 0.77;
const ROLL = 0.86;
const RING = 0.885;
const LAP = 240;
const CLEAR = 20_000;
const MUFFLED = 380;

const clamp = (v: number, a = 0, b = 1): number => (v < a ? a : v > b ? b : v);

/** Bass to treble. Not a green among them: that one is spoken for. */
const HUES = [
  [255, 138, 20],
  [255, 52, 26],
  [255, 20, 108],
  [178, 40, 255],
  [58, 84, 255],
  [20, 200, 255],
] as const;
const hue = (f: number): [number, number, number] => {
  const k = clamp(f) * (HUES.length - 1);
  const i = Math.min(HUES.length - 2, Math.floor(k));
  const a = HUES[i]!;
  const b = HUES[i + 1]!;
  return [0, 1, 2].map((c) => a[c]! + (b[c]! - a[c]!) * (k - i)) as [
    number,
    number,
    number,
  ];
};

export interface Speaker {
  face: HTMLCanvasElement;
  shape: Shape;
  tick(now: number): boolean;
  begin(): void;
  leave(): void;
  /** At 0..1 across it. True if the press is the thing's own. */
  grip(x: number, y: number, how: "down" | "move" | "up"): boolean;
  /** Seconds, either way. */
  skip(s: number): void;
  readonly state: "waiting" | "playing" | "over";
  close(): void;
}

/** The whole song as a lap of loudness, if it is small enough to ask. */
async function lap(file: File, seconds: number): Promise<Float32Array | null> {
  /* It is unpacked whole before it is small, so a phone is asked for less. A
     length nobody knows is not asked for at all. */
  const small = matchMedia("(pointer: coarse)").matches;
  if (file.size > (small ? 14e6 : 40e6)) return null;
  if (!(seconds < (small ? 420 : 1200))) return null;
  const room = new OfflineAudioContext(1, 1, 8000);
  const all = await room.decodeAudioData(await file.arrayBuffer());
  const out = new Float32Array(LAP);
  const d = all.getChannelData(0);
  const n = d.length / LAP;
  let top = 1e-4;
  for (let i = 0; i < LAP; i++) {
    let s = 0;
    const from = Math.floor(i * n);
    const to = Math.floor((i + 1) * n);
    for (let k = from; k < to; k += 3) s += d[k]! * d[k]!;
    out[i] = Math.sqrt((s * 3) / Math.max(1, to - from));
    top = Math.max(top, out[i]!);
  }
  return out.map((v) => Math.pow(v / top, 0.8));
}

export async function speaker(
  file: File,
  light: boolean,
  calm: boolean,
  soon: <T>(w: Promise<T>) => Promise<T>,
): Promise<Speaker> {
  const url = URL.createObjectURL(file);
  const audio = new Audio();
  let shut = false;
  const free = (): void => {
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    URL.revokeObjectURL(url);
  };
  try {
    audio.preload = "auto";
    audio.src = url;
    await soon(
      new Promise<void>((yes, no) => {
        /* Its length is all that is needed, and all an iPhone will give before
           somebody presses play. */
        audio.onloadedmetadata = () => yes();
        audio.onerror = () => no(new Error("no sound"));
      }),
    );
  } catch (e) {
    free();
    throw e;
  }

  /* ---- its body ---- */
  const S = innerWidth < 700 ? 52 : 78;
  const n = S * S;
  const high = new Float32Array(n);
  const there = new Uint8Array(n);
  const rest = new Float32Array(n);
  const part = new Uint8Array(n);
  /* Which band and which moment a block of the cone listens to. */
  const band = new Float32Array(n);
  const ago = new Float32Array(n);
  const ear = new Uint8Array(n);
  const turn = new Float32Array(n);
  const tint = new Float32Array(n * 3);
  const base = new Float32Array(n);
  for (let y = 0, i = 0; y < S; y++)
    for (let x = 0; x < S; x++, i++) {
      const dx = ((x + 0.5) / S) * 2 - 1;
      const dy = ((y + 0.5) / S) * 2 - 1;
      const r = Math.hypot(dx, dy);
      if (r > 1) continue;
      there[i] = 1;
      const f = Math.acos(clamp(dy / Math.max(r, 1e-3), -1, 1)) / Math.PI;
      band[i] = f * (BANDS - 1);
      ear[i] = dx < 0 ? 0 : 1;
      turn[i] = (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1;
      const out = clamp((r - CAP) / (CONE - CAP));
      ago[i] = out * ACROSS * RATE;
      if (r < CAP) {
        part[i] = 0;
        rest[i] = 0.2 + 0.26 * Math.sqrt(1 - (r / CAP) ** 2);
        base[i] = 0.5;
      } else if (r < CONE) {
        part[i] = 1;
        rest[i] = 0.05 + 0.45 * out ** 1.4;
        base[i] = 0.22 + 0.1 * out;
      } else if (r < ROLL) {
        part[i] = 2;
        rest[i] = 0.46 + 0.2 * Math.sin((Math.PI * (r - CONE)) / (ROLL - CONE));
        base[i] = 0.2;
      } else if (r < RING) {
        part[i] = 3;
        rest[i] = 0.1;
        base[i] = 0.14;
      } else {
        part[i] = 4;
        rest[i] = 0.24;
        base[i] = 0.36;
      }
      tint.set(
        part[i] === 4 ? hue(0.34) : hue(part[i] === 0 ? 0.06 : f),
        i * 3,
      );
      /* On white the same parts are porcelain. */
      if (light) base[i] = 0.98 - (0.5 - base[i]!) * 0.5;
    }
  const shape: Shape = {
    cols: S,
    rows: S,
    high: high.map((_, i) => rest[i]!),
    there,
    tall: (S > 60 ? 10 : 7.5) * (light ? 0.75 : 1),
    aura: [0, 0, 0],
  };

  const face = document.createElement("canvas");
  face.width = face.height = S;
  const pen = face.getContext("2d")!;
  const px = pen.createImageData(S, S);

  /* ---- what it hears ---- */
  const fast = new Float32Array(KEEP * BANDS * 2);
  const slow = new Float32Array(KEEP * BANDS * 2);
  const nowFast = new Float32Array(BANDS * 2);
  const nowMean = new Float32Array(BANDS * 2);
  const nowSlow = new Float32Array(BANDS * 2);
  const heard = new Float32Array(BANDS * 2);
  /* On white every shadow counts, so there the whole cone hits as one. */
  const crew = light ? BANDS : CREW;
  const since = new Float32Array(BANDS / crew).fill(9);
  let head = 0;
  let top = 0.5;
  let song: Float32Array | null = null;
  const lapNow = new Float32Array(LAP).fill(0);
  let ringUp = 0;
  let last = 0;
  let owed = 0;
  let hand = false;
  let held: number | undefined;
  let asked = 0;
  let leaving = false;
  let started = false;
  const long = (): number =>
    Number.isFinite(audio.duration) ? audio.duration : 0;
  void lap(file, audio.duration).then(
    (l) => (song = l),
    () => {},
  );

  let ears: AnalyserNode[] = [];
  let cloth: BiquadFilterNode | undefined;
  let level: GainNode | undefined;
  let nodes: AudioNode[] = [];
  const bins = new Float32Array(1024);
  let edges: [number, number][] = [];

  /** Into the mouth, once there is one. A muted page still gets to look. */
  const wire = (): boolean => {
    const c = context();
    if (!c) return false;
    if (level) return true;
    const from = c.createMediaElementSource(audio);
    const both = c.createGain();
    both.channelCount = 2;
    both.channelCountMode = "explicit";
    const split = c.createChannelSplitter(2);
    from.connect(both).connect(split);
    ears = [0, 1].map((k) => {
      const a = c.createAnalyser();
      a.fftSize = 2048;
      a.smoothingTimeConstant = 0;
      split.connect(a, k);
      return a;
    });
    cloth = c.createBiquadFilter();
    cloth.type = "lowpass";
    cloth.frequency.value = CLEAR;
    cloth.Q.value = 0.4;
    level = c.createGain();
    level.gain.value = 0;
    level.gain.setTargetAtTime(1, c.currentTime, 0.03);
    both.connect(cloth).connect(level);
    nodes = [from, both, split, cloth, level, ...ears];
    const hz = c.sampleRate / 2048;
    edges = Array.from({ length: BANDS }, (_, b) => {
      const at = (k: number): number => 42 * (11_000 / 42) ** (k / BANDS);
      const a = Math.max(1, Math.round(at(b) / hz));
      return [a, Math.max(a + 1, Math.round(at(b + 1) / hz))];
    });
    /* Records are loud; the page has never been. It brings its own room. */
    play({
      tier: "full",
      level: 0.62,
      room: 0,
      synth: (_, out) => level!.connect(out),
    });
    return true;
  };
  const start = (): void => {
    if (shut || leaving || !wire()) return;
    void context()!.resume();
    audio.play().then(
      () => (started = true),
      () => {},
    );
  };

  const listen = (dt: number): void => {
    for (let ch = 0; ch < 2; ch++) {
      const a = ears[ch];
      if (a && !audio.paused) a.getFloatFrequencyData(bins);
      else bins.fill(-160);
      for (let b = 0; b < BANDS; b++) {
        const [from, to] = edges[b] ?? [1, 2];
        let p = 0;
        for (let k = from; k < to; k++) p += 10 ** (bins[k]! / 10);
        const db = 10 * Math.log10(p / (to - from) + 1e-16);
        /* Music thins out going up, and an ear does not mind. */
        heard[ch * BANDS + b] = clamp((db + 74 + (b / BANDS) * 26) / 56);
      }
    }
    let most = 0;
    for (const v of heard) most = Math.max(most, v);
    top = Math.max(0.42, most, top * Math.exp(-dt / 5));
    for (let g = 0; g < since.length; g++) {
      since[g] = since[g]! + dt;
      if (since[g]! < REST) continue;
      for (let k = g * crew; k < (g + 1) * crew; k++)
        for (const i of [k, k + BANDS])
          if (heard[i]! / top > nowFast[i]! + 0.1) since[g] = 0;
    }
    const swell = 1 - Math.exp(-dt / 0.9);
    const rise = 1 - Math.exp(-dt / 0.028);
    for (let k = 0; k < heard.length; k++) {
      const v = heard[k]! / top;
      const s = since[Math.floor((k % BANDS) / crew)]!;
      const up = s < HIT || s >= REST ? rise : swell;
      nowFast[k] =
        v > nowFast[k]!
          ? nowFast[k]! + (v - nowFast[k]!) * up
          : Math.max(v, nowFast[k]! * Math.exp(-dt / 0.2));
      nowMean[k] = nowMean[k]! + (v - nowMean[k]!) * (1 - Math.exp(-dt / 0.3));
      const goal = clamp((v - 0.3) / 0.62) ** 1.5;
      nowSlow[k] =
        goal > nowSlow[k]!
          ? nowSlow[k]! + (goal - nowSlow[k]!) * up
          : nowSlow[k]! * Math.exp(-dt / (light ? 1.1 : 0.6));
    }
  };

  /** A moment ago, a band, an ear, from a history that is a ring. */
  const past = (h: Float32Array, i: number): number => {
    const t = ago[i]!;
    const t0 = Math.floor(t);
    const ft = t - t0;
    const b0 = Math.floor(band[i]!);
    const fb = band[i]! - b0;
    const b1 = Math.min(BANDS - 1, b0 + 1);
    const e = ear[i]! * BANDS;
    const r0 = ((head - t0 + KEEP * 2) % KEEP) * BANDS * 2 + e;
    const r1 = ((head - t0 - 1 + KEEP * 2) % KEEP) * BANDS * 2 + e;
    const a = h[r0 + b0]! * (1 - fb) + h[r0 + b1]! * fb;
    const b = h[r1 + b0]! * (1 - fb) + h[r1 + b1]! * fb;
    return a * (1 - ft) + b * ft;
  };

  const paint = (dt: number): void => {
    let bass = 0;
    let warm = 0;
    for (const k of [0, 1, 2, 3])
      for (const e of [0, BANDS]) {
        bass +=
          (Math.max(0, nowFast[k + e]! - nowMean[k + e]!) * 1.5 +
            nowFast[k + e]! * 0.3) /
          8;
        warm += nowSlow[k + e]! / 8;
      }
    const at = held ?? (long() ? audio.currentTime / long() : 0);
    ringUp += ((song ? 1 : 0) - ringUp) * (1 - Math.exp(-dt * 4));
    if (!song && long()) {
      /* Too long to know beforehand, so it is written down as it goes by. */
      let all = 0;
      for (const v of nowFast) all += v / nowFast.length;
      const i = Math.min(LAP - 1, Math.floor(at * LAP));
      lapNow[i] = Math.max(lapNow[i]!, all * 1.3);
    }
    const d = px.data;
    const sum = [0, 0, 0];
    const { high: h } = shape;
    for (let i = 0; i < n; i++) {
      if (!there[i]) continue;
      const p = part[i]!;
      let up = rest[i]!;
      let e = 0;
      if (p === 0) {
        up += 0.5 * bass;
        e = warm;
      } else if (p === 1) {
        const far = ago[i]! / (ACROSS * RATE);
        const f = past(fast, i);
        /* The cone itself goes with the bass, stiffly, and less further out. */
        up += (0.9 - 0.3 * far) * f + 0.2 * bass * (1 - far) - 0.06;
        e = past(slow, i) * (1 - 0.25 * far);
      } else if (p === 2) up += 0.1 * bass;
      else if (p === 4) {
        const k = turn[i]! * LAP;
        const j = Math.floor(k) % LAP;
        const v = song ? song[j]! * ringUp : lapNow[j]!;
        up += 0.62 * v;
        const gone = clamp((at - turn[i]!) * 60 + 0.5);
        const here = Math.max(0, 1 - Math.abs(at - turn[i]!) * 70);
        e = started || held !== undefined ? Math.max(gone * 0.85, here) : 0;
        up += 0.2 * here;
      }
      if (calm && p < 4) up = rest[i]!;
      h[i] = clamp(up, 0, 1.5);
      const o = i * 4;
      const c = i * 3;
      const b0 = base[i]! * 255;
      for (let k = 0; k < 3; k++) {
        const v = b0 + (tint[c + k]! - b0) * e;
        d[o + k] = v;
        const g = (tint[c + k]! / 255) * e;
        sum[k] = sum[k]! + g * g;
      }
      d[o + 3] = 255;
    }
    for (const k of [0, 1, 2] as const) shape.aura[k] = (sum[k]! / n) * 2.2;
    pen.putImageData(px, 0, 0);
  };
  paint(0);

  const seek = (t: number): void => {
    if (!long()) return;
    audio.currentTime = clamp(t, 0, long() - 0.05);
  };
  return {
    face,
    shape,
    get state() {
      /* One that breaks halfway never says that it has ended. */
      if (audio.error || (audio.ended && held === undefined)) return "over";
      return started && !audio.paused ? "playing" : "waiting";
    },
    begin: start,
    tick(now) {
      const dt = clamp((now - (last || now)) / 1000, 0, 0.1);
      last = now;
      owed += dt * RATE;
      const steps = Math.floor(owed);
      owed -= steps;
      if (steps) listen(steps / RATE);
      for (let k = 0; k < steps; k++) {
        head = (head + 1) % KEEP;
        fast.set(nowFast, head * BANDS * 2);
        slow.set(nowSlow, head * BANDS * 2);
      }
      if (held !== undefined && now - asked > 70) {
        asked = now;
        seek(held * long());
      }
      paint(dt);
      return true;
    },
    grip(x, y, how) {
      const dx = x * 2 - 1;
      const dy = y * 2 - 1;
      const a = (Math.atan2(dx, -dy) / (Math.PI * 2) + 1) % 1;
      const c = context();
      if (how === "down") {
        const r = Math.hypot(dx, dy);
        if (!started) start();
        if (r > ROLL && r < 1.12 && long()) {
          held = a;
          asked = 0;
          return true;
        }
        hand = r <= ROLL;
        if (hand && c)
          cloth?.frequency.setTargetAtTime(MUFFLED, c.currentTime, 0.03);
        return !started;
      }
      if (held !== undefined) {
        /* Past either end of the song is still that end of it. */
        if (Math.abs(a - held) < 0.5) held = a;
        else held = held > 0.5 ? 0.999 : 0;
        if (how === "up") {
          seek(held * long());
          held = undefined;
          if (audio.paused) start();
        }
        return true;
      }
      if (how === "up" && hand) {
        hand = false;
        if (!started) start();
        if (c) cloth?.frequency.setTargetAtTime(CLEAR, c.currentTime, 0.05);
      }
      return false;
    },
    skip(s) {
      seek(audio.currentTime + s);
    },
    leave() {
      leaving = true;
      const c = context();
      if (c) level?.gain.setTargetAtTime(0, c.currentTime, 0.32);
    },
    close() {
      if (shut) return;
      shut = true;
      const c = context();
      if (c && level) {
        level.gain.cancelScheduledValues(c.currentTime);
        level.gain.setTargetAtTime(0, c.currentTime, 0.012);
      }
      /* Cut off, it would click; so it is faded first, and then it is gone. */
      setTimeout(
        () => {
          for (const x of nodes) x.disconnect();
          free();
        },
        level && !isMuted() ? 90 : 0,
      );
      face.width = face.height = 1;
    },
  };
}
