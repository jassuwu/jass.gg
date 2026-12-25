/** haboku's keyboard and mouse, folded into one (buttons, aim) pair per frame. */
import { Btn } from "../../shared/types.ts";

export const KEYS: Record<string, number> = {
  KeyA: Btn.Left,
  ArrowLeft: Btn.Left,
  KeyD: Btn.Right,
  ArrowRight: Btn.Right,
  KeyW: Btn.Jump,
  ArrowUp: Btn.Jump,
  Space: Btn.Jump,
  KeyS: Btn.Down,
  ArrowDown: Btn.Down,
  KeyJ: Btn.Attack,
  KeyK: Btn.Block,
  ShiftLeft: Btn.Block,
  KeyE: Btn.Throw,
  KeyF: Btn.Throw,
  KeyQ: Btn.Throw,
};
/** By the button's number on the mouse. */
export const CLICKS = [Btn.Attack, Btn.Throw, Btn.Block] as const;

/** A press shorter than this is stretched, so a tap between two ticks still counts. */
const MIN_PRESS_MS = 24;

export class Hands {
  private held = new Map<string, number>(); // source -> bit
  private until = new Map<number, number>(); // bit -> time it must stay down until
  x = innerWidth / 2;
  y = innerHeight / 2;

  press(src: string, bit: number): void {
    this.held.set(src, bit);
    this.until.set(bit, performance.now() + MIN_PRESS_MS);
  }
  lift(src: string): void {
    this.held.delete(src);
  }
  drop(): void {
    this.held.clear();
  }
  /** `origin` is the fighter's chest in CSS pixels. */
  sample(
    now: number,
    origin: { x: number; y: number },
  ): { buttons: number; aim: number } {
    let buttons = 0;
    for (const bit of this.held.values()) buttons |= bit;
    for (const [bit, t] of this.until) if (t > now) buttons |= bit;
    return { buttons, aim: Math.atan2(this.y - origin.y, this.x - origin.x) };
  }
}
