import type { Quality } from "./render";

const FULL: Quality = {
  ratio: 2,
  samples: 4,
  far: 0.22,
  taps: 36,
  thin: 1,
  ground: 10,
  lumps: 56,
};
/** A phone gets the same bed from fewer, wider blades. */
const PHONE: Quality = {
  ratio: 2,
  samples: 4,
  far: 0.18,
  taps: 24,
  thin: 0.7,
  ground: 7,
  lumps: 36,
};

export const qualityOf = (): Quality =>
  matchMedia("(pointer: coarse)").matches ? PHONE : FULL;

/** Milliseconds a frame may take before the picture gets coarser. */
const BUSY = 13;
/** And what one step sharper may cost at most, so it doesn't go there and back. */
const ROOM = 10.8;
const START = 1.25;
/** On a plain screen. A sharp one never goes under half of what it could. */
const COARSEST = 0.7;
/** Frames to leave it be after a step that was too much. */
const REST = 120;

/**
 * Trades sharpness for speed, and back when there's room. It starts light and
 * sharpens, so nobody's first second here is a stutter.
 */
export class Pace {
  ratio: number;
  private frames = 0;
  /** Not coarser again before this frame. */
  private hold = 0;
  private before: { ratio: number; ms: number } | null = null;
  /** Where it was before it last tried being sharper, not knowing the cost. */
  private tried: { ratio: number; gap: number; gpu: number } | null = null;
  /** When it last did, and how long to leave it be if that's a mistake. */
  private stepped = -1e4;
  private rest = REST;
  /** Until when, and what the timer said, right or wrong. */
  private resting = { until: 0, gpu: 0 };
  /** At its coarsest and still late, it's asked whether that helps at all. */
  private asked: { gap: number } | null = null;
  private askAgain = 0;
  /** How sharp it was before somebody else got busy. */
  private was = 0;
  private leap = true;
  private readonly coarsest: number;

  constructor(
    private readonly sharpest: number,
    /** Told how sharp to be, so it stays that way. */
    private readonly fixed: boolean,
  ) {
    this.coarsest = Math.max(COARSEST, sharpest / 2);
    this.ratio = fixed ? sharpest : Math.min(sharpest, START);
  }

  /**
   * After every frame: what it cost the graphics card if it says so (Safari's
   * doesn't), how long since the one before, and whether the camera's moving.
   */
  note(gpu: number | null, gap: number, moving: boolean): void {
    if (this.fixed || ++this.frames % 24) return;
    // more than the gap and still keeping up? then the timer's counting
    // everybody else on the card too, and says nothing about this
    const cost = gpu !== null && gpu < gap ? gpu : null;
    // on time is on time, whatever it cost
    const ms = Math.min(cost ?? Infinity, gap * 0.7);
    if (moving) {
      // what it cost from there says nothing about here
      if (this.asked) this.ratio = this.coarsest;
      this.before = this.tried = this.asked = null;
    }
    const { before, tried, asked, ratio } = this;
    this.before = this.asked = null;
    if (asked) {
      // no later than it was? then it's somebody else, so at least look good
      if (gap < asked.gap * 1.2) this.hold = this.frames + 1200;
      else [this.ratio, this.askAgain] = [this.coarsest, this.frames + 1800];
    } else if (before && ms > before.ms * 0.88) {
      // coarser wasn't quicker. frames come one or two screens apart and
      // nothing between, so that's only sure once it's as coarse as it gets
      const all = ratio <= this.coarsest;
      this.ratio = all ? before.ratio : this.coarsest;
      if (all) this.hold = this.frames + 1200;
      else this.before = before;
    } else if (tried) {
      // the gap's an average, so it's given a while to show
      if (this.frames % 72) return;
      this.tried = null;
      this.leap = gap < tried.gap * 1.2;
      if (this.leap) return;
      this.ratio = tried.ratio;
      // the average's still late from that, which isn't a reason to go coarser
      this.hold = Math.max(this.hold, this.frames + 72);
      this.mistaken(tried.gpu);
    } else if (ms > BUSY) {
      if (this.frames < this.hold) return;
      if (ratio <= this.coarsest) {
        if (moving || this.frames < this.askAgain) return;
        this.asked = { gap };
        this.ratio = Math.min(this.sharpest, Math.max(ratio, START));
        return;
      }
      this.before = { ratio, ms };
      if (this.frames - this.stepped < 900) {
        this.was = 0;
        this.mistaken(gpu ?? 0);
      } else [this.was, this.rest] = [Math.max(this.was, ratio), REST];
      const down = Math.max(0.72, Math.sqrt((BUSY * 0.9) / ms));
      this.ratio = Math.max(this.coarsest, ratio * down);
      // the gap's an average, and has to have settled before it's compared
      this.askAgain = Math.max(this.askAgain, this.frames + 72);
    } else if (!moving && ratio < this.sharpest) {
      const room = cost === null ? 0 : Math.min(1.5, Math.sqrt(ROOM / cost));
      if (room > 1.05) {
        // as far as it'll go in one step: every one of them is a new canvas
        this.ratio = Math.min(this.sharpest, ratio * room);
        return;
      }
      // sixty a second says nothing about how much room is left, so try it:
      // what it managed before, or if that didn't work a bit at a time. a card
      // that's on time has up to two frames going at once, so the timer can
      // say twice the gap before it's full
      const calmer = gpu !== null && gpu < this.resting.gpu * 0.7;
      if (this.frames % 48 || (this.frames < this.resting.until && !calmer))
        return;
      this.tried = { ratio, gap, gpu: gpu ?? 0 };
      this.stepped = this.frames;
      const step = gpu ? Math.sqrt((gap * 1.6) / gpu) : 0;
      const next = ratio * Math.min(1.5, Math.max(1.12, step));
      this.ratio = Math.min(
        this.sharpest,
        Math.max(next, this.leap ? this.was : 0),
      );
    }
  }

  /** That was too sharp. Not again for a while, and longer every time. */
  private mistaken(gpu: number): void {
    this.resting = { until: this.frames + this.rest, gpu };
    this.rest = Math.min(1800, this.rest * 2);
  }
}
