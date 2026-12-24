/**
 * THE FRIEND'S VOICE (ticket 21). friend.ts is how the friend knows when to
 * lean; this is how it speaks when it does. The grammar, approved and not to
 * be re-derived here:
 *
 *   SILENCE IS THE RESTING STATE. No ambience, no loop. Sound only ever
 *   belongs to an act, so this module makes no sound of its own — it only
 *   lends a mouth to acts that earned one.
 *
 *   THE GATE. Browsers rightly refuse audio before the reader's first real
 *   gesture (hover is not user activation). The bus arms silently on import
 *   and wakes on the first pointerup/keydown anywhere; until then every
 *   play() is a no-op that does NOT queue — a sound whose moment passed
 *   ungated stays unplayed. Late is worse than never.
 *
 *   ONE MOUTH. A single bus; a new act ducks whatever was playing with a
 *   short ramp-out (never a click/pop). The friend never talks over itself.
 *
 *   THE LADDER IS CONSENT. Dwell acts whisper; click-armed acts speak at
 *   full. Muted or hidden tab: silent — dead acts make no sound.
 *
 *   ONE ROOM. Every cue used to leave the mouth dry and dead centre, so a
 *   recorded slash, a synthesized drop and a mewl sounded like three
 *   websites. Now they share a small room, and a recording speaks from where on
 *   the page it happened. Both are derived here (the room is arithmetic, the
 *   place is the reader's pointer), so no act has to ask and none ships a
 *   byte for it.
 */

import { isOccupied } from "./friend";

/**
 * How a sound leaves, as time constants in seconds. Exponential, because a
 * linear fade is heard as a stop. `out` is the reader leaving: gone in about
 * 60ms, short of a click. `duck` is one act yielding to the next: it sinks
 * under the newcomer instead of being cut off by it.
 */
const FADE = { out: 0.012, duck: 0.045 };

/**
 * The volume ladder. `whisper` is jass's tuning knob — the kill pass is his
 * ear on real speakers and a real phone; this value is a starting point,
 * not a verdict.
 */
export const GAIN = { whisper: 0.08, full: 1 };

/**
 * JASS'S KNOBS, with `GAIN` above. `room` is how much of the room every cue
 * gets unless it says otherwise, 0 to 1; 0 is the old dry sound. `width` is
 * how far the page spreads between the speakers: 0 is mono, 1 puts the
 * window's edges hard left and right.
 */
export const SPACE = { room: 0.16, width: 0.6 };

export interface Cue {
  tier: "whisper" | "full";
  /** The sound of something real, fetched on first play and cached. */
  url?: string;
  /** Zero-asset cues: handed the context and a gain staged to the tier. */
  synth?: (ctx: AudioContext, out: GainNode) => void;
  /**
   * How one hot cue sits under the tier without moving the ladder: a 0..1
   * trim multiplied into the staged gain, default 1. The ladder stays two
   * rungs; this is a cue admitting its source material runs loud.
   */
  level?: number;
  /**
   * Where on the page it happens: an element, or an x in client pixels. Left
   * unset, a recording is wherever the pointer is, because the reader's hand
   * is what started it, and a `synth` is dead centre, because an act that
   * builds its own sound may place the parts of it itself.
   */
  at?: Element | number;
  /** How much of the room, 0 to 1. Default `SPACE.room`; 0 for a cue that
   * brings its own. */
  room?: number;
}

/* The gate. Opened by the wake handler and by nothing else: a context can be
   made before it, but not heard. */
let awake = false;
let ctx: AudioContext | undefined;
/* The mouth: the gain node of whatever is speaking right now. */
let live: Mouth | undefined;
interface Mouth {
  g: GainNode;
  /** Everything downstream of `g` that has to be let go with it. */
  tail: AudioNode[];
  s?: AudioBufferSourceNode;
}
/* Decoded buffers by url. A failed fetch/decode caches null: that url is
   silent forever this visit — a missing sound fails to nothing, never to
   a retry storm or a console tantrum. */
const cache = new Map<string, Promise<AudioBuffer | null>>();

/* The mute egg persists per visit under the friend's namespace. Storage
   throws in some privacy modes; the friend shrugs and keeps it in memory. */
let muted = false;
try {
  muted = sessionStorage.getItem("friend:muted") === "1";
} catch {
  /* no memory, no problem */
}

/* Opening the speakers stops the page in Chrome until they answer: 390ms for
   the first sound of the day, two seconds on a busy laptop, on the first click
   of the visit whatever it was for. A context that starts on no speakers takes
   half a millisecond, and moving it to the real ones happens elsewhere. */
type Sink = AudioContextOptions & { sinkId?: { type: "none" } };
type Movable = AudioContext & { setSinkId(id: string): Promise<void> };
const movable =
  typeof AudioContext === "function" && "setSinkId" in AudioContext.prototype;

function make(): AudioContext | undefined {
  /* Some browsers have none to give. That is silence too, not an error. */
  try {
    if (!movable) return new AudioContext();
    const c = new AudioContext({ sinkId: { type: "none" } } as Sink);
    (c as Movable).setSinkId("").then(
      () => {
        if (!board) return;
        /* Something is already playing. It is let in, not switched on. */
        const { gain } = board.dry;
        gain.setValueAtTime(0, c.currentTime);
        gain.linearRampToValueAtTime(1, c.currentTime + 0.04);
      },
      () => {
        /* It would not move. The old way always works. */
        void c.suspend().catch(() => {});
        ctx = new AudioContext();
        board = live = undefined;
      },
    );
    return c;
  } catch {
    return undefined;
  }
}

/** Somebody may be about to ask for a sound. The gate stays shut: this only
 * has the speakers found by the time the click comes. Nothing to gain where
 * they open at once. */
export function tune(): void {
  if (!movable || muted || ctx) return;
  const c = (ctx = make());
  /* The desk takes 30ms to wire up, and the click has better things to do. */
  if (c) window.setTimeout(() => ctx === c && (board ??= desk(c)));
  /* A press that opens a menu or drags a link never comes up again, and this
     is running by then. */
  doze();
}
/* A finger going down is usually a scroll. */
addEventListener(
  "pointerdown",
  (e) => {
    if (e.pointerType !== "touch") tune();
  },
  true,
);

/* pointerup, not pointerdown, and the difference is the whole gate: the HTML
   spec grants activation on the UP event for touch (pointerdown with a finger
   grants nothing), and a scroll gesture ends in pointercancel with no up at
   all — so waking on down let a mere scroll create a context the browser
   would never let speak, and the bus then played silence into it for the
   visit. On the up event every wake is a real, completed gesture on every
   input class. (Facts: .scratch/site-rewrite/research/touch-grammar.md §1.) */
function wake(): void {
  ctx ??= make();
  if (!ctx) return;
  if (!awake) {
    awake = true;
    for (const cb of waking.splice(0)) cb();
  }
  /* Asked for here, inside the gesture, because WebKit only listens here. An
     act that has to load first calls play() a moment later, from a promise,
     and by then Safari would say no. Every gesture asks again, since a tab
     that was hidden put it back to sleep. */
  if (ctx.state !== "running") void ctx.resume().catch(() => {});
  doze();
}

/* A context left running keeps the audio hardware awake for as long as the tab
   is open, whether or not anything is ever heard. So once nobody has the stage
   and nothing is sounding it goes to sleep; the next gesture, or the next
   play(), wakes it, as they do for a tab that was hidden. An act on stage may
   have notes still to come, so it is never put to sleep under one. */
const DOZE_MS = 5000;
let dozing: number | undefined;
function doze(): void {
  window.clearTimeout(dozing);
  dozing = window.setTimeout(() => {
    if (ctx?.state !== "running") return;
    if (isOccupied() || loudness()) doze();
    else void ctx.suspend().catch(() => {});
  }, DOZE_MS);
}
/* Not Escape: the HTML spec's activation-triggering keys exclude it, so a
   context born of an Escape (the first thing a reader may press, to end a
   dwell-borne takeover) would sit suspended — awake by this module's count,
   mute by the browser's — and the friend's murmur would retract on a
   gesture that unlocked nothing. */
function wakeKey(e: KeyboardEvent): void {
  if (e.key !== "Escape") wake();
}
addEventListener("pointerup", wake, true);
addEventListener("keydown", wakeKey, true);

/* Hidden tab: silent — even mid-cue. The context sleeps too, once the fade
   is out: a running one keeps the audio hardware awake for a page nobody is
   looking at. play() has always resumed it. */
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) return;
  stopAll();
  setTimeout(() => {
    if (document.hidden) void ctx?.suspend().catch(() => {});
  }, 120);
});

/* Where the reader's hand is. A cue that names no place speaks from here. */
let handX: number | undefined;
const hand = (e: PointerEvent): void => {
  handX = e.clientX;
};
addEventListener("pointermove", hand, { capture: true, passive: true });
addEventListener("pointerdown", hand, { capture: true, passive: true });

/* ---- the desk: what every mouth plugs into ---- */

interface Desk {
  dry: GainNode;
  room: AudioNode;
  /** The room's way back out, shut when the reader leaves mid-ring. */
  back: GainNode;
  ear: AnalyserNode;
}
let board: Desk | undefined;

/* A convolver scales its impulse to a loudness of its own choosing, 20dB
   under what went in. This puts it back, so `SPACE.room` reads as what it
   is: 1 is as much room as voice. */
const WET = 10;

/**
 * The room, as arithmetic: a plastered workroom about four metres across.
 * Six early reflections, alternating walls, then noise that dies in under
 * half a second and loses its treble first, which is the part that says
 * plaster rather than tile. Seeded, so it is the same room every visit.
 */
function plaster(c: BaseAudioContext): AudioBuffer {
  const rate = c.sampleRate;
  const n = Math.ceil(rate * 0.5);
  const buf = c.createBuffer(2, n, rate);
  let seed = 20260815;
  const noise = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    return seed / 2147483648;
  };
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    let rumble = 0;
    for (let i = Math.ceil(rate * 0.014); i < n; i++) {
      const t = i / rate;
      lp += (noise() - lp) * (0.08 + 0.6 * Math.exp(-t / 0.07));
      rumble += (lp - rumble) * 0.02;
      d[i] = (lp - rumble) * Math.exp(-t / 0.075) * Math.min(1, t / 0.03);
    }
    [7.3, 11.9, 17.1, 23.7, 29.3, 37.9].forEach((ms, k) => {
      const near = k % 2 === ch;
      const i = Math.round((rate * (ms + (near ? 0 : 0.6))) / 1000);
      d[i] = (d[i] ?? 0) + (near ? 0.5 : 0.28) * Math.pow(0.78, k);
    });
  }
  return buf;
}

/**
 * THE MASTER. A limiter that no single act ever wakes, for the moments two
 * tails and a new cue pile up, then a ceiling the sum cannot pass. Web
 * Audio's compressor also adds make-up gain nobody asked for, so `PLAIN`
 * takes exactly that back out: under the threshold this whole stage is a
 * wire, and every level jass set by ear is still the level that plays.
 * (Measured: .scratch/overnight/reports/sound.md.)
 */
const PLAIN = 0.8456;
export function desk(c: BaseAudioContext): Desk {
  const sum = c.createGain();
  const limit = c.createDynamicsCompressor();
  limit.threshold.value = -4;
  limit.knee.value = 4;
  limit.ratio.value = 12;
  limit.attack.value = 0.002;
  limit.release.value = 0.14;
  const plain = c.createGain();
  plain.gain.value = PLAIN / 2;
  const ceiling = c.createWaveShaper();
  const curve = new Float32Array(4097);
  for (let i = 0; i < curve.length; i++) {
    const x = (i / 2048 - 1) * 2;
    const a = Math.abs(x);
    curve[i] =
      a < 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18));
  }
  ceiling.curve = curve;
  sum.connect(limit).connect(plain).connect(ceiling).connect(c.destination);

  const room = c.createConvolver();
  room.buffer = plaster(c);
  const back = c.createGain();
  back.gain.value = WET;
  room.connect(back).connect(sum);

  const ear = c.createAnalyser();
  ear.fftSize = 2048;
  ear.smoothingTimeConstant = 0;
  return { dry: sum, room, back, ear };
}

/**
 * A seat between the speakers for an x on the page. Constant power and unity
 * in the middle, so nothing gets louder or quieter for having a place. Two
 * gains rather than a StereoPannerNode, whose mono and stereo laws disagree
 * by 3dB; this one treats both alike.
 */
export function seat(
  c: BaseAudioContext,
  x: number | undefined,
): { in: AudioNode; out: AudioNode } {
  const p =
    x === undefined
      ? 0
      : Math.max(-1, Math.min(1, (x / innerWidth) * 2 - 1)) * SPACE.width;
  const split = c.createChannelSplitter(2);
  const merge = c.createChannelMerger(2);
  const at = ((p + 1) * Math.PI) / 4;
  [Math.cos(at), Math.sin(at)].forEach((v, ch) => {
    const g = c.createGain();
    g.gain.value = v * Math.SQRT2;
    split.connect(g, ch).connect(merge, 0, ch);
  });
  /* Explicit stereo, so a mono cue arrives in both ears before it is placed. */
  const both = c.createGain();
  both.channelCount = 2;
  both.channelCountMode = "explicit";
  both.connect(split);
  return { in: both, out: merge };
}

/* ---- what a picture can read ---- */

/**
 * The ear: whatever is speaking right now, BEFORE the ladder turns it down,
 * so a picture that follows it moves as much at a whisper as at full. Its
 * fftSize is 2048 and its smoothing is off; smooth it yourself. Undefined
 * before the gate, and silent whenever the bus is, so an act needs its own
 * way to move when there is nothing to hear.
 */
export function ear(): AnalyserNode | undefined {
  return board?.ear;
}

const wave = new Float32Array(1024);
/** How loud it is, 0 to 1 across speech's range, -50 to -12 dBFS. Read it
 * once a frame. 0 when silent, muted or not yet awake. */
export function loudness(): number {
  if (!board || !live) return 0;
  board.ear.getFloatTimeDomainData(wave);
  let sum = 0;
  for (const v of wave) sum += v * v;
  const db = 10 * Math.log10(sum / wave.length + 1e-12);
  return Math.max(0, Math.min(1, (db + 50) / 38));
}

/**
 * Fetch and decode ahead of the moment. Works before the gate, because an
 * offline context may decode without a gesture and an AudioBuffer belongs to
 * no context; so the click that opens the gate can also be the click that is
 * heard. Null means silent for the visit, same as a failed play().
 */
export function load(url: string): Promise<AudioBuffer | null> {
  let p = cache.get(url);
  if (!p) {
    p = fetch(url)
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
      .then((b) =>
        (ctx ?? new OfflineAudioContext(1, 1, 48000)).decodeAudioData(b),
      )
      .catch(() => null);
    cache.set(url, p);
  }
  return p;
}

/**
 * The bus's context, or nothing before the gate. A cue whose samples must be
 * decoded BEFORE its moment arrives asks here — decoding takes a context and
 * there must only ever be one, since a second would defeat the gate this
 * module exists to hold. Handing it out is not permission to play: `play()`
 * is still the only way to make a sound, and it still owns the one mouth.
 */
export function context(): AudioContext | undefined {
  return awake ? ctx : undefined;
}

/* Callbacks parked until the gate opens. Flushed once, in wake(), and never
   consulted again — after that onWake() runs its callback on the spot. */
const waking: Array<() => void> = [];

/**
 * Whether the gate has opened. Read-only on purpose: it opens in exactly one
 * place, inside the wake handler. Nothing outside this module gets to change
 * that fact — only ask it.
 */
export function isAwake(): boolean {
  return awake;
}

/**
 * Run `cb` the moment the gate opens — or now, if it already has. For
 * things that must react to the first real gesture without being a sound:
 * the friend's murmur retracts on it. Registering here queues no audio and
 * creates nothing; the gate philosophy is untouched.
 */
export function onWake(cb: () => void): void {
  if (awake) cb();
  else waking.push(cb);
}

export function isMuted(): boolean {
  return muted;
}

/** "All rights reserved, none exercised", made literal when exercised. */
export function setMuted(m: boolean): void {
  muted = m;
  if (m) stopAll();
  try {
    sessionStorage.setItem("friend:muted", m ? "1" : "0");
  } catch {
    /* no memory, no problem */
  }
}

/** Let the mouth go over `tau`. Never a hard cut: cuts pop. */
function hush(m: Mouth, tau: number): void {
  const t = ctx!.currentTime;
  const gone = tau * 7;
  m.g.gain.cancelScheduledValues(t);
  m.g.gain.setValueAtTime(m.g.gain.value, t);
  m.g.gain.setTargetAtTime(0, t, tau);
  m.s?.stop(t + gone);
  setTimeout(
    () => {
      m.g.disconnect();
      for (const n of m.tail) n.disconnect();
    },
    gone * 1000 + 60,
  );
}

/** The reader left: the voice goes, and the room does not ring on after it. */
export function stopAll(): void {
  if (!ctx || !live) return;
  hush(live, FADE.out);
  live = undefined;
  board?.back.gain.setTargetAtTime(0, ctx.currentTime, FADE.out);
}

/**
 * Speak. Before the gate, muted, or hidden: nothing, and nothing queued.
 * Otherwise the previous act is ducked — one mouth — and this cue takes it.
 */
export function play(cue: Cue): void {
  const c = ctx;
  if (!c || !awake || muted || document.hidden) return;
  void c.resume();
  doze();
  board ??= desk(c);
  if (live) hush(live, FADE.duck);
  board.back.gain.cancelScheduledValues(c.currentTime);
  board.back.gain.setTargetAtTime(WET, c.currentTime, 0.004);

  const g = c.createGain();
  const staged = GAIN[cue.tier] * (cue.level ?? 1);
  g.gain.value = staged;

  const at = cue.at ?? (cue.synth ? undefined : handX);
  const box = at instanceof Element ? at.getBoundingClientRect() : undefined;
  const place = seat(c, box ? box.left + box.width / 2 : (at as number));
  g.connect(place.in);
  place.out.connect(board.dry);

  const send = c.createGain();
  send.gain.value = cue.room ?? SPACE.room;
  place.out.connect(send).connect(board.room);

  const probe = c.createGain();
  probe.gain.value = staged > 0 ? 1 / staged : 0;
  g.connect(probe).connect(board.ear);

  const mouth: Mouth = { g, tail: [place.in, place.out, send, probe] };
  live = mouth;
  if (cue.synth) return cue.synth(c, g);
  if (!cue.url) return;
  void load(cue.url).then((buf) => {
    /* While we loaded, a newer act may have taken the mouth, the reader may
       have muted, or the tab may have gone dark. The moment owns the sound;
       a stale one plays nothing. */
    if (!buf || live !== mouth || muted || document.hidden) return;
    const s = c.createBufferSource();
    s.buffer = buf;
    s.connect(g);
    s.start();
    mouth.s = s;
  });
}
