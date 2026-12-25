// Everything that is not the fight: the window the game sits in, and the words. It is all drawn in the world.
// From misclick's src/ui/desktop.ts, without the lobby, the buttons and the scoreboard.

import { CONFIG } from "./sim/config";
import { H, SLOTS, W } from "./sim/types";
import { paint, PLAYER, PLAYER_NAMES } from "./render/palette";
import type { View } from "./render/scene";
import type { RGB, Stage } from "./render/stage";

const WHITE: RGB = [1, 1, 1],
  BLACK: RGB = [0.02, 0.02, 0.025];

/** How much of the window the frame takes, in the game's pixels: the bars, and the slabs inside them. */
export const FRAME = { top: 21, bottom: 19, side: 6 };

export function createDesktop(stage: Stage) {
  const { atlas } = stage;

  /** Label ink is pure shade, so colour it through a tinted copy. */
  const inked = (t: string, x: number, y: number, tint: RGB, align = 0) => {
    const w = atlas.smallWidth(t),
      s = atlas.custom(
        `ink:${t}`,
        Math.max(1, w),
        8,
        (px, py, k) => k.small(t, px, py, k.INK.body),
        false,
        "#ff0",
      );
    stage.over(s, x + (align === 0 ? w / 2 : align === 1 ? 0 : -w / 2), y, {
      tint,
    });
  };
  const big = (
    t: string,
    x: number,
    y: number,
    scale: number,
    tint: RGB,
    alpha = 1,
  ) => {
    const s = atlas.custom(
      `big:${t}:${scale}`,
      atlas.text(t, scale).w,
      14 * scale,
      (px, py, k) => {
        k.ctx.font = `${(56 / 3) * scale}px "Jersey 10"`;
        k.ctx.fillStyle = k.INK.body;
        k.ctx.fillText(t, px, py + 11 * scale);
      },
      false,
      "#ff0",
    );
    stage.over(s, x + scale / 2, y, { tint: BLACK, alpha: alpha * 0.8 });
    stage.over(s, x, y - scale / 2, { tint, alpha });
  };
  /** A tooltip, as big as there is room for. */
  const tip = (t: string, y: number) => {
    const s = atlas.tag(t);
    stage.over(s, W / 2, y, { scale: s.w * 2 < W - 8 ? 2 : 1 });
  };

  function chrome(view: View) {
    const { s, now } = view;
    stage.solid(
      atlas.custom(`titlebar:${W}`, W + 12, 16, (x, y, k) => {
        k.px(x, y, W + 12, 16, k.INK.black);
        k.px(x + 1, y + 1, W + 10, 14, k.INK.white);
        for (let i = 3; i < 13; i += 2)
          k.px(x + 4, y + i, W + 4, 1, k.INK.grey);
      }),
      W / 2,
      -13,
      { emit: [0.1, 0.1, 0.11] },
    );
    stage.solid(
      atlas.custom(`statusbar:${W}`, W + 12, 14, (x, y, k) => {
        k.px(x, y, W + 12, 14, k.INK.black);
        k.px(x + 1, y + 1, W + 10, 12, k.INK.white);
      }),
      W / 2,
      H + 12,
      { emit: [0.34, 0.34, 0.36] },
    );
    const plate = (x: number, w: number) =>
      stage.over(atlas.pixel(), x, -13, {
        tint: [0.8, 0.8, 0.83],
        sx: w / 4,
        sy: 13 / 4,
      });
    const title = "misclick",
      roomy = W > 420;
    if (roomy) {
      plate(W / 2, atlas.smallWidth(title) + 16);
      inked(title, W / 2, -12, BLACK, 1);
    }
    let left = 0,
      right = 0;
    for (let i = 0; i < SLOTS; i++) {
      const seat = view.roster[i];
      if (!seat || !s.players[i].on) continue;
      const isLeft = i % 2 === 0,
        name = seat.name,
        nw = atlas.smallWidth(name),
        w = nw + 22 + s.goal * 7,
        at = isLeft ? 8 + left : W - 8 - right,
        dir = isLeft ? 1 : -1,
        c = paint(PLAYER[i]);
      plate(at + (dir * w) / 2, w);
      stage.over(atlas.pixel(), at + dir * 8, -13, { tint: BLACK, scale: 2.5 });
      stage.over(atlas.pixel(), at + dir * 8, -13, { tint: c, scale: 2 });
      inked(name, at + dir * 16, -12, BLACK, isLeft ? 0 : -1);
      for (let k = 0; k < s.goal; k++) {
        const x = at + dir * (nw + 22 + k * 7),
          won = k < s.wins[i],
          fresh = won && s.phase === "outro" && Math.floor(now * 3) % 2;
        stage.over(atlas.pixel(), x, -13, { tint: BLACK, scale: 1.5 });
        stage.over(atlas.pixel(), x, -13, {
          tint: won && !fresh ? c : WHITE,
          scale: 1,
        });
      }
      if (isLeft) left += w + 8;
      else right += w + 8;
    }
    inked(CONFIG[s.mode].hint, 4, H + 13, BLACK);
    if (roomy) inked("end match", W - 4, H + 13, BLACK, -1);
  }

  function during(view: View) {
    const { s } = view;
    if (s.phase === "intro" && s.time > 0.55)
      tip(CONFIG[s.mode].hint, H * 0.4 + 86);
    if (s.phase === "outro" && s.time > 0.75) {
      const w = s.winners,
        t = !w.length
          ? "NOBODY"
          : view.roster[w[0]]?.name || PLAYER_NAMES[w[0]];
      const u = Math.min(1, (s.time - 0.75) / 0.18),
        c = w.length ? paint(PLAYER[w[0]]) : WHITE;
      const word = t.toUpperCase(),
        scale = [5, 3, 2, 1].find((n) => atlas.text(word, n).w < W * 0.82) ?? 1;
      big(word, W / 2, H / 2 - 12 + (1 - u) * (1 - u) * 40, scale, c, u);
      if (s.time > 1.05)
        tip(
          w.length
            ? TAUNTS[(s.rng >>> 8) % TAUNTS.length]
            : "a tie. how polite.",
          H / 2 + 36,
        );
    }
    const storm = CONFIG[s.mode].storm;
    if (s.phase === "fight" && storm && s.time > storm && s.time < storm + 2.2)
      tip("pop-ups are no longer blocked.", 24);
  }

  return {
    draw(view: View) {
      during(view);
      chrome(view);
    },
  };
}

const TAUNTS = [
  "works on their machine.",
  "have you tried turning it off and on again?",
  "user error.",
  "as designed.",
  "it was the mouse, obviously.",
  "saved over.",
  "no undo.",
  "this has been reported.",
  "force quit.",
  "a clean install.",
  "not a bug.",
  "drag, drop, dead.",
  "recommended by nobody.",
  "you may now close this window.",
];
