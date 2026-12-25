/**
 * Plays the score with a lookahead: bars are written just before they are due, notes are handed to the audio
 * clock a fraction of a second early, and a change of state waits for the next musical boundary.
 */
import type { MusicState } from "../api.ts";
import { createBand, type Band, type Instruments } from "./band.ts";
import {
  arrival,
  fill,
  PIECES,
  type Note,
  type Piece,
  type Rnd,
} from "./score.ts";

/** Long enough to ride out a dropped frame or three. */
const LOOKAHEAD = 0.22;

interface Section {
  state: MusicState;
  piece: Piece;
  bus: GainNode;
  hall: GainNode;
  band: Band;
  /** Start of the bar that will be written next. */
  next: number;
  bar: number;
  /** Any bar line of this piece: the grid. */
  grid: number;
  letGo?: (at: number, release: number) => void;
  end?: number;
}

export interface Sequencer {
  set(state: MusicState): void;
  pump(): void;
  /** Send the band home. What it's holding, it lets go of. */
  stop(): void;
}

export interface SequencerDeps {
  ctx: BaseAudioContext;
  instruments: () => Instruments | undefined;
  out: AudioNode;
  hall: AudioNode;
  random?: Rnd;
  /** Other music for the same band. Tests use it to solo one player. */
  pieces?: typeof PIECES;
}

const REST: Piece = {
  bpm: 120,
  beats: 4,
  swing: 0.5,
  leave: 1,
  gain: 0,
  tail: 0.6,
  bar: () => [],
};

export function createSequencer(d: SequencerDeps): Sequencer {
  const { ctx } = d;
  const r = d.random ?? Math.random;
  let wanted: MusicState = "silence";
  let cur: Section | null = null;
  let pending: { state: MusicState; at: number } | null = null;
  let fading: Section[] = [];
  const queue: { at: number; note: Note; to: Section }[] = [];

  const begin = (state: MusicState, at: number, entrance: boolean): Section => {
    const inst = d.instruments()!;
    const bus = ctx.createGain();
    bus.connect(d.out);
    const hall = ctx.createGain();
    hall.connect(d.hall);
    let piece = REST;
    const s = {
      state,
      piece,
      bus,
      hall,
      band: null!,
      next: at,
      bar: 0,
      grid: at,
    } as Section;
    if (state !== "silence") {
      piece = (d.pieces ?? PIECES)[state](r);
      bus.gain.value = piece.gain;
      hall.gain.value = bus.gain.value;
    }
    s.piece = piece;
    s.band = createBand(ctx, inst, bus, hall);
    if (piece.drone) s.letGo = s.band.drone(at, piece.drone);
    if (entrance)
      for (const note of arrival(state)) queue.push({ at, note, to: s });
    return s;
  };

  const leave = (s: Section, at: number) => {
    const { tail } = s.piece;
    s.letGo?.(at, tail);
    for (const { gain } of [s.bus, s.hall]) {
      gain.setValueAtTime(gain.value, at);
      gain.setTargetAtTime(0, at + 0.05, tail / 4);
    }
    s.end = at + tail * 3;
    fading.push(s);
  };

  const swung = (p: Piece, b: number) => {
    if (p.swing === 0.5) return b;
    const eighth = Math.floor(b * 2 + 1e-6) / 2;
    const f = (b - eighth) * 2;
    return (
      eighth +
      (f < 0.5 ? f * 2 * p.swing : p.swing + (f - 0.5) * 2 * (1 - p.swing)) / 2
    );
  };

  const perform = (at: number, n: Note, s: Section) => {
    const beat = 60 / s.piece.bpm;
    const { band } = s;
    if (n.i === "shaku") {
      band.blow({
        at,
        g: n.v,
        breath: n.breath,
        fall: n.fall,
        notes: n.line!.map((l) => ({
          t: l.b * beat,
          d: l.d * beat * (l === n.line![n.line!.length - 1] ? 0.92 : 1),
          p: l.p,
          v: l.v,
        })),
      });
    } else if (n.i === "sho") band.sho(at, n.d! * beat, n.chord!, n.v);
    else if (n.i === "shamisen" || n.i === "biwa" || n.i === "koto") {
      band.pluck(n.i, at, n.p!, n.v * (0.94 + r() * 0.12), {
        bend: n.bend,
        slide: n.slide,
        hold:
          n.i === "shamisen"
            ? Math.max(0.3, (n.d ?? 0.5) * beat * 1.6)
            : undefined,
      });
    } else band.hit(n.i, at, Math.min(1, n.v * (0.95 + r() * 0.1)));
  };

  const write = (s: Section) => {
    const beat = 60 / s.piece.bpm;
    s.grid = s.next;
    // Loose hands: a few ms either way, more when the music is slow.
    const sway = Math.min(0.012, beat * 0.01);
    for (const note of s.piece.bar(s.bar))
      queue.push({
        at:
          s.next +
          swung(s.piece, note.b) * beat +
          (note.b ? (r() - 0.5) * 2 * sway : 0),
        note,
        to: s,
      });
    s.next += s.piece.beats * beat;
    s.bar++;
  };

  const plan = (state: MusicState) => {
    const now = ctx.currentTime;
    const soon = now + LOOKAHEAD + 0.03;
    if (!cur || cur.state === "silence") {
      pending = { state, at: soon };
      return;
    }
    const p = cur.piece;
    const beat = 60 / p.bpm;
    const unit = p.leave * beat;
    // Leave time for at least a beat of fill, unless a beat is an age.
    const at =
      cur.grid +
      Math.ceil((soon + Math.min(beat, 0.5) - cur.grid) / unit - 1e-6) * unit;
    const from =
      cur.grid + Math.ceil((soon - cur.grid) / (beat / 2) - 1e-6) * (beat / 2);
    for (let i = queue.length - 1; i >= 0; i--)
      if (queue[i].at >= from - 0.02) queue.splice(i, 1);
    const crossing = cur;
    for (const note of fill((at - from) / beat, state))
      queue.push({ at: from + note.b * beat, note, to: crossing });
    pending = { state, at };
  };

  const pump = () => {
    if (!d.instruments()) return;
    const now = ctx.currentTime;
    const horizon = now + LOOKAHEAD;
    if (!pending && wanted !== (cur?.state ?? "silence")) plan(wanted);
    if (pending && pending.at <= horizon) {
      const at = Math.max(pending.at, now);
      const moving = !!cur && cur.state !== "silence";
      if (cur) leave(cur, at);
      cur = begin(pending.state, at, moving);
      pending = null;
    }
    if (cur && cur.state !== "silence") {
      if (cur.next < now - 0.5) cur.next = cur.grid = now + 0.05; // The clock jumped: pick the beat up from here.
      while (!pending && cur.next < horizon) write(cur);
    }
    for (let i = queue.length - 1; i >= 0; i--) {
      const q = queue[i];
      if (q.at > horizon) continue;
      queue.splice(i, 1);
      if (q.at > now - 0.03) perform(Math.max(q.at, now), q.note, q.to);
    }
    if (fading.length && fading[0].end! < now) {
      for (const s of fading)
        if (s.end! < now) {
          s.bus.disconnect();
          s.hall.disconnect();
        }
      fading = fading.filter((s) => s.end! >= now);
    }
  };

  return {
    set(state) {
      wanted = state;
      // Changed our mind before the fill ended: only the destination moves.
      if (pending && pending.state !== state) pending.state = state;
    },
    pump,
    stop() {
      queue.length = 0;
      for (const s of cur ? [cur, ...fading] : fading)
        s.letGo?.(ctx.currentTime, 0.05);
    },
  };
}
