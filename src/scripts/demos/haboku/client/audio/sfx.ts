/** Effect voices: who gets to sound, how loud, and who has to make room. */
import type { Sfx } from "./api.ts";
import type { Bank } from "./bank.ts";
import type { Sound } from "./loudness.ts";
import { SFX, type SfxEntry } from "./manifest.ts";
import type { Mixer } from "./mixer.ts";

const MAX_VOICES = 30;
/** Loops the app stops asking for are let go after this long. */
const LOOP_PATIENCE = 0.16;

interface Live {
  name: Sfx;
  src: AudioBufferSourceNode;
  gain: GainNode;
  pan: StereoPannerNode;
  rate: number;
  start: number;
  end: number;
  priority: number;
  /** Loops only. */
  key: string | null;
  level: number;
  seen: number;
}

interface Strip {
  out: GainNode;
  last: number;
  /** Rises when the same sound is fired in bursts, so bursts do not add up to a wall. */
  heat: number;
  turn: number;
  order: number[];
}

export interface SfxPlayer {
  play(
    name: Sfx,
    o?: { pan?: number; gain?: number; rate?: number; delay?: number },
  ): void;
  loop(
    name: Sfx,
    key: string,
    on: boolean,
    o?: { pan?: number; gain?: number; rate?: number },
  ): void;
  slowmo(amount: number): void;
  sweep(): void;
  /** Everything that's still going. */
  stop(): void;
  readonly voices: number;
}

const clamp = (v: number, lo: number, hi: number) =>
  v < lo ? lo : v > hi ? hi : v;
/** One NaN in an AudioParam throws and would leave a voice stuck. */
const sane = (v: number | undefined, otherwise: number) =>
  Number.isFinite(v) ? v! : otherwise;

export function createSfx(
  ctx: BaseAudioContext,
  mix: Mixer,
  bank: Bank,
  random = Math.random,
): SfxPlayer {
  const live: Live[] = [];
  const loops = new Map<string, Live>();
  const strips = new Map<Sfx, Strip>();
  let slow = 0;
  const drag = () => 1 - 0.45 * slow;

  const strip = (name: Sfx, e: SfxEntry): Strip => {
    let s = strips.get(name);
    if (!s) {
      const out = ctx.createGain();
      let end: AudioNode = out;
      if (e.cut) {
        const f = ctx.createBiquadFilter();
        f.type = "highpass";
        f.frequency.value = e.cut;
        end = out.connect(f);
      }
      end.connect(mix.sfx);
      const send = ctx.createGain();
      send.gain.value = e.room;
      end.connect(send).connect(mix.room);
      s = { out, last: -1, heat: 0, turn: 0, order: [] };
      strips.set(name, s);
    }
    return s;
  };

  const drop = (v: Live, fade: number) => {
    const t = ctx.currentTime;
    v.gain.gain.cancelScheduledValues(t);
    v.gain.gain.setTargetAtTime(0, t, fade / 4);
    try {
      v.src.stop(t + fade * 1.5);
    } catch {
      // Already stopped.
    }
    const i = live.indexOf(v);
    if (i >= 0) live.splice(i, 1);
    if (v.key) loops.delete(v.key);
  };

  /** Random order without playing the same take twice in a row. */
  const take = (s: Strip, set: Sound[]) => {
    if (s.turn >= s.order.length || s.order.length !== set.length) {
      const prev = s.order[s.order.length - 1];
      s.order = set.map((_, i) => i).sort(() => random() - 0.5);
      if (s.order.length > 1 && s.order[0] === prev)
        s.order.push(s.order.shift()!);
      s.turn = 0;
    }
    return set[s.order[s.turn++]];
  };

  /** Makes room for a voice, or says no. */
  const admit = (name: Sfx, e: SfxEntry, level: number): boolean => {
    let same = 0;
    let oldest: Live | undefined;
    for (const v of live) {
      if (v.name !== name) continue;
      same++;
      if (!oldest || v.start < oldest.start) oldest = v;
    }
    if (same >= e.voices && oldest) {
      // Six flamethrowers: the ones already burning keep burning unless this one is clearly nearer.
      if (oldest.key && level < oldest.level * 1.3) return false;
      drop(oldest, 0.03);
    }
    if (live.length < MAX_VOICES) return true;
    let weakest = live[0];
    for (const v of live)
      if (
        v.priority < weakest.priority ||
        (v.priority === weakest.priority && v.start < weakest.start)
      )
        weakest = v;
    if (weakest.priority > e.priority) return false;
    drop(weakest, 0.03);
    return true;
  };

  const start = (
    name: Sfx,
    e: SfxEntry,
    snd: Sound,
    at: number,
    level: number,
    pan: number,
    rate: number,
    key: string | null,
  ): Live => {
    const s = strip(name, e);
    const src = ctx.createBufferSource();
    src.buffer = snd.buffer;
    src.playbackRate.value = rate * drag();
    const gain = ctx.createGain();
    const p = ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    let node: AudioNode = src;
    // Quiet means far away here, and far away means dull.
    if (level < 0.34) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = 2200 + 34000 * level;
      node = node.connect(f);
    }
    node.connect(gain).connect(p).connect(s.out);
    const v: Live = {
      name,
      src,
      gain,
      pan: p,
      rate,
      start: at,
      end: key ? Infinity : at + (snd.end - snd.at) / src.playbackRate.value,
      priority: e.priority,
      key,
      level,
      seen: ctx.currentTime,
    };
    src.onended = () => {
      const i = live.indexOf(v);
      if (i >= 0) live.splice(i, 1);
      gain.disconnect();
      p.disconnect();
    };
    live.push(v);
    return v;
  };

  return {
    play(name, o = {}) {
      const e = SFX[name];
      const set = bank.sfx(name);
      if (!set?.length) return bank.want(name);
      const now = ctx.currentTime;
      const at = now + Math.max(0, sane(o.delay, 0));
      const level = clamp(sane(o.gain, 1), 0, 1.5);
      if (level < 0.004) return;
      const s = strip(name, e);
      if (Math.abs(at - s.last) < e.gap / 1000) return;
      s.heat = Math.max(0, s.heat - (at - s.last) * 5) + 1;
      s.last = at;
      if (!admit(name, e, level)) return;
      const snd = take(s, set);
      const crowd = Math.pow(Math.max(1, s.heat - 0.6), -0.35);
      const wobble = 1 + (random() * 2 - 1) * 0.1;
      const v = start(
        name,
        e,
        snd,
        at,
        level,
        sane(o.pan, 0),
        clamp(sane(o.rate, 1), 0.25, 4) * (1 + (random() * 2 - 1) * e.pitch),
        null,
      );
      v.gain.gain.value = snd.gain * e.gain * level * crowd * wobble;
      v.src.start(at, snd.at);
      if (e.duck)
        mix.duck(e.duck * Math.min(1, level), 0.18 + (at - now), 0.35);
    },

    loop(name, key, on, o = {}) {
      const id = `${name}:${key}`;
      const v = loops.get(id);
      if (!on) {
        if (v) drop(v, 0.14);
        return;
      }
      const e = SFX[name];
      const now = ctx.currentTime;
      const level = clamp(sane(o.gain, 1), 0, 1.5);
      const rate = clamp(sane(o.rate, 1), 0.25, 4);
      const pan = clamp(sane(o.pan, v ? v.pan.pan.value : 0), -1, 1);
      if (v) {
        v.seen = now;
        if (Math.abs(level - v.level) > 0.02) {
          v.gain.gain.setTargetAtTime(
            (v.gain.gain.value / Math.max(v.level, 1e-3)) * level,
            now,
            0.04,
          );
          v.level = level;
        }
        if (Math.abs(rate - v.rate) > 0.004) {
          v.rate = rate;
          v.src.playbackRate.setTargetAtTime(rate * drag(), now, 0.03);
        }
        if (Math.abs(pan - v.pan.pan.value) > 0.02)
          v.pan.pan.setTargetAtTime(pan, now, 0.04);
        return;
      }
      const set = bank.sfx(name);
      if (!set?.length) return bank.want(name);
      if (level < 0.004 || !admit(name, e, level)) return;
      const snd = take(strip(name, e), set);
      const fresh = start(name, e, snd, now, level, pan, rate, id);
      fresh.src.loop = true;
      fresh.src.loopStart = snd.loopStart;
      fresh.src.loopEnd = snd.loopEnd;
      const g = fresh.gain.gain;
      g.setValueAtTime(0, now);
      g.setTargetAtTime(snd.gain * e.gain * level, now, 0.012);
      fresh.src.start(now, snd.at);
      loops.set(id, fresh);
    },

    slowmo(amount) {
      amount = clamp(amount, 0, 1);
      if (Math.abs(amount - slow) < 0.01 && (amount !== 0 || slow === 0))
        return;
      slow = amount;
      for (const v of live)
        v.src.playbackRate.setTargetAtTime(
          v.rate * drag(),
          ctx.currentTime,
          0.02,
        );
    },

    sweep() {
      const now = ctx.currentTime;
      for (const v of [...loops.values()])
        if (now - v.seen > LOOP_PATIENCE) drop(v, 0.14);
    },
    stop() {
      for (const v of [...live]) drop(v, 0.03);
    },
    get voices() {
      return live.length;
    },
  };
}
