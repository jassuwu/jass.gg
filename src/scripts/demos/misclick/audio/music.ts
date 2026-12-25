// The sequencer. pump() writes the next fraction of a second onto the audio clock; layers come and go with `heat`.

import type { Desk } from "./desk";
import type { Kit } from "./kit";
import { createBand } from "./band";
import { hz, lerp, note, type Dice, type Key } from "./theory";
import { THEMES, type Theme, type Tune } from "./themes";

export interface Music {
  /** The theme everything is currently in, playing or not. */
  readonly key: Key & Theme;
  readonly playing: Tune | null;
  /** Change key without playing yet. */
  tune(t: Tune): void;
  start(t: Tune, at: number): void;
  stop(at: number, tau: number): void;
  /** Leave out the drums and the tune for this long. */
  hole(at: number, seconds: number): void;
  pump(heat: number, storm: boolean): void;
}

const AHEAD = 0.16;
const level = (p: string, i: number) => {
  const c = p.charCodeAt(i) - 48;
  return c > 0 && c < 10 ? c / 9 : 0;
};

export function createMusic(desk: Desk, kit: Kit, d: Dice): Music {
  const band = createBand(desk, kit, d);
  let theme: Theme = THEMES.flail,
    playing: Tune | null = null;
  let step = 0,
    bar = 0,
    next = 0,
    emptyFrom = 0,
    emptyTo = 0;
  let chords: readonly number[] = theme.chords[0],
    kick = "",
    snare = "",
    hat = "",
    bass: string[] = [],
    stab = "",
    lead = "";
  let motif: number[] = [],
    tone = -1;

  /** Eight notes that wander round the chord. Leaps are followed by a step back. */
  const compose = () => {
    motif = [];
    let at = d.pick([0, 2, 4]);
    for (let i = 0; i < 8; i++) {
      motif.push(at);
      const jump = i % 4 === 3 ? d.pick([-3, 3, 4]) : d.pick([-1, 1, 1, 2, -2]);
      at = Math.max(-2, Math.min(9, at + jump));
    }
    motif[4] = motif[0];
  };
  const shuffle = () => {
    kick = d.pick(theme.kick);
    snare = d.pick(theme.snare);
    hat = d.pick(theme.hat);
    stab = d.pick(theme.stab);
    lead = d.pick(theme.lead);
    bass = d.pick(theme.bass).split(" ");
  };

  const play = (t: number, heat: number, storm: boolean) => {
    const T = theme;
    const len = 60 / T.bpm / T.beat,
      when = t + (step % 2 ? T.swing * len : 0) + d() * 0.003;
    const chord = chords[bar % chords.length],
      empty = t >= emptyFrom && t < emptyTo,
      last = bar % 4 === 3;
    const g = T.level * d.range(0.93, 1.05);

    if (!empty) {
      const k = level(kick, step),
        s = level(snare, step);
      if (k && (k > 0.6 || heat > 0.3)) band.kick(when, k * 0.6 * g);
      if (s && (s > 0.5 || heat > 0.45)) band.snare(when, s * 0.62 * g);
      // A run into the next four bars.
      if (last && heat > 0.35 && step >= T.steps - T.beat && !s)
        band.snare(when, (0.16 + 0.07 * (step - T.steps + T.beat)) * g);
    }
    const h = level(hat, step);
    if (h)
      band.hat(
        when,
        h * lerp(0.62, 0.95, heat) * g,
        heat > 0.55 && step % (T.beat * 2) === T.beat && T.steps === 16,
      );
    else if (heat > 0.75 && !empty) band.hat(when, 0.26 * g, false);

    const b = bass[step % bass.length];
    if (b !== "." && b !== "-") {
      let n = 1;
      while (bass[step + n] === "-") n++;
      band.bass(
        when,
        note(T, chord + Number(b)),
        n * len,
        0.32 * g,
        T.bassTone,
      );
    }

    const c = level(stab, step);
    if (c && heat > 0.28) {
      const base = T.root < 40 ? 2 : 1;
      band.stab(
        when,
        T.voicing.map((v) => note(T, chord + v, base)),
        len * 2,
        c * lerp(0.36, 0.5, heat) * g,
        T.stabTone,
      );
    }

    if (lead[step] === "x" && !empty && heat > 0.42) {
      const m = motif[(step + (bar % 2) * 3) % motif.length],
        up = T.root < 40 ? 3 : 2;
      band.lead(
        when,
        note(T, chord + m, up),
        len * (T.leadTone === "whistle" ? 2.6 : 1),
        lerp(0.24, 0.5, (heat - 0.38) * 1.8) * g,
        T.leadTone,
      );
    }
    // While pop-ups rain, an error code nags across the beat.
    if (storm && step % 3 === 0 && T.steps === 16)
      band.lead(
        when,
        note(T, bar % 2 ? 1 : 0, 3) + 12,
        len * 0.6,
        0.2 * g,
        "stepper",
      );
    if (step === T.steps - T.beat * 2 && last && d.chance(0.7))
      band.seek(when, 0.26 * g);
  };

  return {
    get key() {
      return theme;
    },
    get playing() {
      return playing;
    },
    tune(t) {
      theme = THEMES[t];
    },
    start(t, at) {
      theme = THEMES[t];
      playing = t;
      step = bar = 0;
      next = at;
      emptyFrom = emptyTo = 0;
      chords = d.pick(theme.chords);
      shuffle();
      compose();
      band.echo(at, (60 / theme.bpm) * (theme.beat === 3 ? 2 / 3 : 0.75));
      desk.musicOn(at, true, 0.004);
    },
    stop(at, tau) {
      playing = null;
      desk.musicOn(at, false, tau);
    },
    hole(at, seconds) {
      emptyFrom = at;
      emptyTo = at + seconds;
    },
    pump(heat, storm) {
      const now = desk.ctx.currentTime;
      if (heat !== tone) {
        tone = heat;
        desk.tone.frequency.setTargetAtTime(lerp(5200, 15000, heat), now, 0.4);
      }
      if (!playing) return;
      const len = 60 / theme.bpm / theme.beat;
      // After a stall, pick the beat up where it would have been rather than playing everything missed.
      while (next < now - 0.03) {
        next += len;
        if (++step >= theme.steps) {
          step = 0;
          bar++;
        }
      }
      while (next < now + AHEAD) {
        play(next, heat, storm);
        next += len;
        if (++step >= theme.steps) {
          step = 0;
          bar++;
          if (bar % 4 === 0) shuffle();
          else if (d.chance(0.3)) bass = d.pick(theme.bass).split(" ");
          if (bar % 8 === 0) {
            chords = d.pick(theme.chords);
            compose();
          }
        }
      }
    },
  };
}

/** The root of the current key as a frequency, for things that hum. */
export const rootHz = (k: Key) => hz(k.root);
