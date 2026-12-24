/**
 * The sound of the name being signed again (ticket 21): a dry nib on paper,
 * locked to the stylesheet's pen stroke by stroke. It lives apart from the
 * wordmark so that a page nobody touches never downloads it.
 */

/* The letter windows, in seconds — the same arithmetic as the keyframe
   table in Wordmark.astro's style block (constant pen speed, the word in ~620ms).
   If the CSS timing ever moves, these move with it by hand: the scratch is
   the sound OF that pen, and a desynced nib is worse than silence. */
const STROKES = [
  [0.0, 0.128], // j — stem, top to bottom, round the hook
  [0.13, 0.273], // a — bowl and tail in one stroke
  [0.26, 0.405], // s — top curve, through the middle, out the bottom
  [0.405, 0.55], // s — again, an advance over
];
const DOT = 0.55; // the word finishes, then the j is dotted

/* Where the pen bites: each stroke's touch-down, plus the direction
   changes the letterforms actually have — the j rounding its hook, the a
   closing the bowl into the tail, each s reversing twice. Read off the
   glyphs, not measured; plausible beats exact, because the ear checks
   these against the ink as rhythm, not as coordinates. */
const TICKS = [
  [0.0, 0.09], // j — down, round the hook
  [0.13, 0.2], // a — down, the bowl closes into the tail
  [0.26, 0.32, 0.37], // s — down, reverse, reverse
  [0.405, 0.465, 0.515], // s again, an advance over
];

/* White noise, made once — the nib is the filter, not the buffer. */
let noise: AudioBuffer | undefined;

/* A nib is noise dragged through paper, and the dragging is the part a
   plain bandpass burst skips: smooth envelopes read as filtered hiss, not
   friction. Four things close the gap, each named where it is built —
   the paper, the barrel, the bite, the dab — all synthesis, because a
   recorded pen could never land on these exact windows; the timing IS
   the realism. Everything hangs off the gain the bus staged to whisper —
   the bus owns the speaker, the gate, the duck and the mute; this only
   shapes. */
export function scratch(ctx: AudioContext, out: GainNode) {
  if (!noise) {
    const n = Math.ceil(ctx.sampleRate * 0.7);
    noise = ctx.createBuffer(1, n, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  }
  const src = ctx.createBufferSource();
  src.buffer = noise;
  /* The animation clock starts one rAF after the dispatch below; a hair
     of lead keeps the first burst from landing before the ink. */
  const t0 = ctx.currentTime + 0.02;

  /* The paper. Everything sums here, and the summing gain is shaken at
     ~30–80Hz by a second copy of the noise banded down to a slow
     shudder — friction is a surface, not an envelope, and this flutter
     is what a clean ramp can never fake. Depth 6 because the band
     leaves almost nothing; it works out to roughly ±0.4 around 1. */
  const paper = ctx.createGain();
  const flutter = ctx.createBufferSource();
  flutter.buffer = noise;
  const slow = ctx.createBiquadFilter();
  slow.type = "bandpass";
  slow.frequency.value = 55;
  slow.Q.value = 0.7;
  const depth = ctx.createGain();
  depth.gain.value = 6;
  flutter.connect(slow);
  slow.connect(depth);
  depth.connect(paper.gain);

  /* The shelf sits last: up close a pen has no treble to spare, and
     rolling the top off is what moves the sound from "beside your ear"
     to "on the desk". */
  const shelf = ctx.createBiquadFilter();
  shelf.type = "highshelf";
  shelf.frequency.value = 5000;
  shelf.gain.value = -7;
  paper.connect(shelf);
  shelf.connect(out);

  /* The barrel: a quiet low-mid resonance riding each stroke's envelope
     under the scratch — the part of a pen you feel more than hear. It
     borrows the stroke gains below, so it lifts off when the nib does. */
  const barrel = ctx.createBiquadFilter();
  barrel.type = "bandpass";
  barrel.frequency.value = 560 + Math.random() * 160;
  barrel.Q.value = 0.9;
  const barrelTrim = ctx.createGain();
  barrelTrim.gain.value = 0.22;
  src.connect(barrel);
  barrel.connect(barrelTrim);

  /* The nib, per letter, as before: centre jittered per stroke, drifting
     down across it like a hand slowing into a curve, so no two strokes
     are the same pen twice. Fast on, a sag mid-letter, lifted at the
     end. */
  for (const [from, to] of STROKES) {
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.Q.value = 1.6;
    const f = 2300 + Math.random() * 900;
    bp.frequency.setValueAtTime(f, t0 + from);
    bp.frequency.linearRampToValueAtTime(f * 0.8, t0 + to);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t0 + from);
    g.gain.linearRampToValueAtTime(1.4, t0 + from + 0.012);
    g.gain.linearRampToValueAtTime(0.85, t0 + (from + to) / 2);
    g.gain.linearRampToValueAtTime(1.2, t0 + to - 0.02);
    g.gain.linearRampToValueAtTime(0, t0 + to);
    src.connect(bp);
    bp.connect(g);
    barrelTrim.connect(g);
    g.connect(paper);
  }

  /* The bite: the pen presses harder for an instant at every tick —
     brighter than the scratch, gone in 30ms. One filter, one gain, ten
     envelopes. */
  const bite = ctx.createBiquadFilter();
  bite.type = "bandpass";
  bite.frequency.value = 3800;
  bite.Q.value = 3;
  const bg = ctx.createGain();
  bg.gain.value = 0;
  src.connect(bite);
  bite.connect(bg);
  bg.connect(paper);
  for (const t of TICKS.flat()) {
    bg.gain.setValueAtTime(0, t0 + t);
    bg.gain.linearRampToValueAtTime(0.7, t0 + t + 0.004);
    bg.gain.linearRampToValueAtTime(0, t0 + t + 0.03);
  }

  /* The dab: a dot is felt pressed down and lifted, not a scratch —
     lower than the strokes, no bite, an envelope with shoulders. */
  const dab = ctx.createBiquadFilter();
  dab.type = "bandpass";
  dab.frequency.value = 1200;
  dab.Q.value = 1.1;
  const dg = ctx.createGain();
  dg.gain.setValueAtTime(0, t0 + DOT);
  dg.gain.linearRampToValueAtTime(0.9, t0 + DOT + 0.014);
  dg.gain.linearRampToValueAtTime(0, t0 + DOT + 0.075);
  src.connect(dab);
  dab.connect(dg);
  dg.connect(paper);

  src.start(t0);
  flutter.start(t0);
  src.stop(t0 + 0.68);
  flutter.stop(t0 + 0.68);
}
