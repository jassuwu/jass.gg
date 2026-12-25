/** The words on the sheet: name tags, the caption that introduces the stage, a line at the foot of it, and the
 *  keys. haboku's own (app/labels.ts and app.css), but for the keys, which it lists on its Controls page. */
import { MAX_PLAYERS } from "../../shared/constants.ts";
import { PIGMENTS } from "../../shared/identity.ts";
import type { LevelDef } from "../../shared/levels/types.ts";
import { Phase, type RoomInfo, type World } from "../../shared/types.ts";
import type { Actors } from "../fighter/api.ts";
import type { InkRenderer } from "../gfx/api.ts";

/** From its Controls page, word for word. */
const KEYS: readonly [string[], string][] = [
  [["A", "D"], "Move"],
  [["W", "Space"], "Jump"],
  [["Mouse"], "Aim"],
  [["Left click"], "Attack"],
];

export const CSS = `
[data-haboku]{position:fixed;inset:0;z-index:50;overflow:hidden;pointer-events:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;font-family:Radley,"Iowan Old Style",Georgia,serif}
[data-haboku] canvas{position:absolute;inset:0;width:100%;height:100%;display:block}
[data-haboku] :is(p,b,i,span,kbd){margin:0;font-family:inherit}
[data-haboku] .tag{position:absolute;left:0;top:0;font:500 14px/1 Radley,serif;letter-spacing:.02em;white-space:nowrap;opacity:0;transition:opacity .35s;will-change:transform;text-shadow:0 0 4px #f0e6d2,0 0 4px #f0e6d2,0 0 8px #f0e6d2}
[data-haboku] .on{opacity:1!important}
[data-haboku] .cap{position:absolute;left:max(28px,env(safe-area-inset-left));bottom:max(26px,env(safe-area-inset-bottom));color:#17130f;opacity:0;transform:translateY(6px);transition:opacity .5s,transform .5s;text-shadow:1.5px 0 #f0e6d2,-1.5px 0 #f0e6d2,0 1.5px #f0e6d2,0 -1.5px #f0e6d2,0 0 5px #f0e6d2,0 0 9px #f0e6d2}
[data-haboku] .cap.on{transform:none;transition-delay:1.1s}
[data-haboku] .cap b{font-size:30px;font-weight:500;margin-right:12px}
[data-haboku] .cap i{font-size:17px;font-style:normal;color:#5b5044}
[data-haboku] .cap p{margin:8px 0 0;font-size:15px;line-height:1.45;color:#3a3128}
[data-haboku] .cap p span{display:block}
[data-haboku] .foot{position:absolute;left:50%;bottom:max(30px,env(safe-area-inset-bottom));max-width:80vw;transform:translate(-50%,6px);color:#17130f;font:400 24px/1.25 Radley,serif;text-align:center;opacity:0;transition:opacity .3s,transform .3s;padding:.3em 1.6em .35em;background:radial-gradient(closest-side,rgba(240,230,210,.96) 55%,rgba(240,230,210,0))}
[data-haboku] .foot.on{transform:translate(-50%,0)}
[data-haboku] .keys{position:absolute;left:50%;bottom:max(26px,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;gap:26px;padding:.5em 2.4em;white-space:nowrap;color:#3a3128;font-size:15px;line-height:1.3;opacity:0;transition:opacity .5s;background:radial-gradient(closest-side,rgba(240,230,210,.9) 55%,rgba(240,230,210,0))}
[data-haboku] .keys span{display:flex;gap:4px;align-items:center}
[data-haboku] .keys kbd{min-width:1.6em;padding:.1em .45em .15em;box-sizing:border-box;text-align:center;font-size:14px;line-height:1.35;color:#f7efdd;background:#17130f;border-radius:3px 4px 3px 5px}
[data-haboku] .keys i{font-style:normal;margin-left:4px}
@media (max-width:700px){[data-haboku] .cap{left:20px;bottom:max(18px,env(safe-area-inset-bottom))}[data-haboku] .foot{font-size:20px}}
@media (max-height:480px){[data-haboku] .foot{font-size:19px;bottom:14px}[data-haboku] .cap b{font-size:22px}[data-haboku] .cap p{display:none}}
`;

export interface Labels {
  update(w: World, room: RoomInfo, r: InkRenderer, actors: Actors): void;
  caption(level: LevelDef | null): void;
  note(line: string): void;
  keys(on: boolean): void;
  /** Every word off the sheet. */
  hush(): void;
  /** And allowed on it again. */
  reset(): void;
}

const put = (
  to: HTMLElement,
  tag: string,
  cls = "",
  text = "",
): HTMLElement => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  to.append(el);
  return el;
};

export function createLabels(box: HTMLElement): Labels {
  const tags = Array.from({ length: MAX_PLAYERS }, (_, i) => {
    const el = put(box, "span", "tag");
    el.style.color =
      "#" + (PIGMENTS[i]?.deep ?? 0).toString(16).padStart(6, "0");
    return { el, text: "", on: false };
  });
  const cap = put(box, "div", "cap");
  const foot = put(box, "p", "foot");
  const list = put(box, "div", "keys");
  for (const [ks, what] of KEYS) {
    const one = put(list, "span");
    for (const k of ks) put(one, "kbd", "", k);
    put(one, "i", "", what);
  }
  let said = "";
  let quiet = false;

  const show = (el: HTMLElement, on: boolean) =>
    el.classList.toggle("on", on && !quiet);

  return {
    update(w, room, r, actors) {
      const visible =
        !quiet &&
        ((w.phase === Phase.Intro && w.phaseT > 35) ||
          (w.phase === Phase.Fight && w.phaseT < 100));
      for (let i = 0; i < MAX_PLAYERS; i++) {
        const t = tags[i]!;
        const p = w.players[i];
        const m = room.members.find((m) => m.slot === i);
        const on = visible && !!p?.active && !!p.alive && !!m;
        if (on !== t.on) show(t.el, (t.on = on));
        if (!on || !m) continue;
        if (m.name !== t.text) t.el.textContent = t.text = m.name;
        const h = actors.anchor(i, "head");
        const s = r.toScreen(h.x, h.y - 40);
        t.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -100%)`;
      }
    },
    note(line) {
      if (line === said || quiet) return;
      said = line;
      // Keep the old words while they fade.
      if (line) foot.textContent = line;
      show(foot, !!line);
    },
    caption(l) {
      show(cap, !!l);
      if (!l) return;
      cap.textContent = "";
      put(cap, "b", "", l.romaji);
      put(cap, "i", "", l.meaning);
      const p = put(cap, "p");
      for (const t of l.haiku.en) put(p, "span", "", t);
    },
    keys: (on) => show(list, on),
    hush() {
      quiet = true;
      for (const t of tags) show(t.el, (t.on = false));
      for (const el of [cap, foot, list]) show(el, false);
    },
    reset() {
      quiet = false;
      said = "";
    },
  };
}
