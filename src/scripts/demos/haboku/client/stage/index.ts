/** The stage: the character people fight on and everything painted around it. */
import { LEVELS } from "../../shared/levels/index.ts";
import type { LevelDef } from "../../shared/levels/types.ts";
import { hash } from "../../shared/rng.ts";
import { Ev } from "../../shared/types.ts";
import type { World } from "../../shared/types.ts";
import type { CreateStage, Stage } from "./api.ts";
import { makeBackdrop } from "./backdrop/index.ts";
import type { Backdrop } from "./backdrop/index.ts";
import { makeBigBrush } from "./brush.ts";
import { drawFude } from "./fude.ts";
import { makeGround } from "./ground.ts";
import type { Ground } from "./ground.ts";
import { makeScript } from "./script.ts";
import type { Script, Tip } from "./script.ts";

export const createStage: CreateStage = () => stageFrom((i) => LEVELS[i]);

/** Same thing over any set of levels; the dev page uses it for hand-made ones. */
export function stageFrom(
  levelOf: (index: number) => LevelDef | undefined,
): Stage & { busy(): boolean } {
  let level: LevelDef | undefined;
  let ground: Ground | null = null;
  let script: Script | null = null;
  let sheet: Backdrop | null = null;
  const brush = makeBigBrush();
  const tip: Tip = { x: 0, y: 0, down: 0, up: 1, dx: 0, dy: 0, r: 40 };
  let clock = 0;
  let step = 0;
  /** Break events arrive in clumps; only so many deserve a splash each frame. */
  let spray = 0;

  const open = (w: World): void => {
    const next = levelOf(w.level);
    if (!next || next === level) return;
    level = next;
    ground = makeGround(next);
    script = makeScript(next);
    brush.reset();
  };

  return {
    /** The sheet is still being painted. */
    busy: () => sheet !== null,

    enter(r, w) {
      level = undefined;
      open(w);
      if (!level) return;
      sheet = makeBackdrop(
        r,
        level,
        (w.rng ^ Math.imul(w.round + 1, 0x9e3779b1)) >>> 0,
      );
      sheet.step();
    },

    update(w, dt, time) {
      open(w);
      clock = time;
      step = dt;
      spray = 0;
      ground?.update(dt);
    },

    onEvent(e, _w, r) {
      if (!level || !ground) return;
      if (e.t === Ev.Break) {
        if (spray++ > 9) return;
        const color = ground.colorOf(e.v);
        const size = level.strokes[e.v]?.pts[2] ?? 30;
        r.burst({
          x: e.x,
          y: e.y,
          color,
          count: 9,
          dx: e.dx,
          dy: e.dy - 0.3,
          speed: 420,
          cone: 2.4,
          size: [2, size * 0.24],
          gravity: 1500,
          life: 0.9,
          stain: 0.7,
        });
        r.splat({
          x: e.x,
          y: e.y,
          r: size * (0.45 + hash(e.k, e.tick) * 0.35),
          color,
          ink: 0.4,
          wet: 0.6,
          seed: e.k * 7 + 3,
        });
      } else if (e.t === Ev.Bounce) {
        ground.spring(e.x, e.y, e.dx, e.dy, Math.abs(e.v));
      }
    },

    draw(r, w, written) {
      open(w);
      if (!level || !ground || !script) return;
      if (sheet && !sheet.step()) sheet = null;

      ground.draw(r, w.chunks, w.levelT, clock, written, script);
      if (w.paint.length) drawFude(r, w);

      brush.follow(
        written < 1 && script.tip(written, w.levelT, tip) ? tip : null,
        step,
        w.players,
      );
      brush.draw(r);
    },

    brushTip(w, written) {
      open(w);
      return script?.tip(written, w.levelT, tip) ? tip : null;
    },
  };
}
